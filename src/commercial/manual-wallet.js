
import { fail, json } from "../lib/http.js";
import { bodyJson, id, now, rate, s } from "./shared.js";
import { currentOffer, liveLaunch, offerRow, customerOffer } from "./launch.js";
const ref = value => typeof value === "string" && /^[A-Za-z0-9_-]{4,100}$/.test(value);
export function walletEnabled(env) {
  return liveLaunch(env) && env.MANUAL_WALLET_ENABLED === "true" &&
    /^01[0125]\d{8}$/.test(env.MANUAL_WALLET_NUMBER || "");
}
export function walletInstructions(env,o) {
  if (!walletEnabled(env) || !currentOffer(env,o) || o.state !== "accepted" ||
      o.activation_deadline <= now() || o.payment_id) return null;
  return {number:env.MANUAL_WALLET_NUMBER, amount_piastres:o.amount_piastres,
    message:"Transfer the exact offer amount once. Submit the transaction reference. A transfer claim does not add credit or activate service."};
}
export async function reportWallet({env,request,account}) {
  if (!walletEnabled(env)) throw fail(503,"wallet_unavailable","Manual wallet payments are unavailable.");
  await rate(env.DB,"wallet:"+account.id,5,3600);
  const body=await bodyJson(request,4096), o=await offerRow(env,account.id);
  if (!o || o.id!==body.id || !ref(body.reference)) throw fail(400,"invalid_report","Enter a valid offer and transfer reference.");
  if (o.payment_provider==="manual-wallet" && o.payment_id) {
    const prior=await s(env.DB,"SELECT provider_order FROM credit_topups WHERE id=?",o.payment_id).first();
    if (prior?.provider_order===body.reference) return json({received:true,state:o.payment_state});
    throw fail(409,"report_exists","A transfer is already reported. Contact support to correct it.");
  }
  if (!walletInstructions(env,o)) throw fail(409,"offer_unavailable","No payable wallet offer.");
  const inserted=await s(env.DB,`INSERT OR IGNORE INTO credit_topups
    (id,tenant_id,idem_key,provider,mode,piastres,state,provider_order,cycle_offer_id)
    SELECT ?,tenant_id,id,'manual-wallet','live',amount_piastres,'pending',?,id
    FROM launch_cycle WHERE id=? AND tenant_id=? AND state='accepted' AND activation_deadline>?
    AND closed_at IS NULL AND revision=? RETURNING id`,id("top_"),body.reference,o.id,account.id,now(),o.revision).first();
  if (!inserted) throw fail(409,"report_conflict","Report already exists or offer changed.");
  return json({received:true,state:"pending"},{status:202});
}
export async function walletAdmin({env,request},action) {
  if (!liveLaunch(env)) throw fail(409,"launch_mode","Live pilot mode required.");
  const body=await bodyJson(request,4096), o=await offerRow(env,body.tenant_id,body.id), db=env.DB;
  if (!body.tenant_id || !o || o.id!==body.id || o.revision!==body.revision || o.payment_provider!=="manual-wallet")
    throw fail(409,"offer_changed","Refresh the wallet offer.");
  const p=await s(db,"SELECT * FROM credit_topups WHERE id=?",o.payment_id).first();
  if (action==="confirm") {
    // Only an administrator who independently checked the wallet statement may attest receipt.
    if (body.confirm_received!==true || !ref(body.transaction_id) || body.transaction_id!==p.provider_order ||
      body.amount_piastres!==p.piastres || !["accepted","refund_requested","cancelled"].includes(o.state))
      throw fail(400,"receipt_mismatch","Match the actual wallet transaction and exact amount.");
    if (p.state==="paid" && p.provider_payment===body.transaction_id) return json({offer:customerOffer(o)});
    if (p.state!=="pending") throw fail(409,"receipt_state","Payment is not pending.");
    const result=await s(db,`UPDATE credit_topups SET state='paid',provider_payment=?,paid_at=?
      WHERE id=? AND provider='manual-wallet' AND state='pending' AND provider_order=?
      AND EXISTS (SELECT 1 FROM launch_cycle WHERE closed_at IS NULL AND id=? AND revision=?)
      RETURNING id`,body.transaction_id,now(),p.id,body.transaction_id,o.id,o.revision).first();
    if(!result) throw fail(409,"receipt_conflict","Refresh payment status.");
    // The existing paid trigger credits the wallet and queues receipt/invoice exactly once.
    return json({offer:customerOffer(await offerRow(env,o.tenant_id,o.id))});
  }
  if (action==="refund") {
    // Records an independently completed manual refund; this endpoint never sends funds.
    if (body.confirm_refunded!==true || !ref(body.refund_reference) ||
      body.amount_piastres!==p.piastres || !["refund_requested","cancelled","accepted","settled","provisioning"].includes(o.state))
      throw fail(400,"refund_mismatch","Match a full wallet refund before recording it.");
    if (p.state==="refunded") {
      if (p.manual_refund_reference !== body.refund_reference) throw fail(409,"refund_reference_conflict","Refund was recorded with different evidence; reconcile manually.");
      return json({offer:customerOffer(o)});
    }
    if (body.refund_reference === p.provider_payment) throw fail(400,"refund_mismatch","Use the separate outgoing refund transaction reference.");
    const changed=await s(db,`UPDATE credit_topups SET state='refunded',return_from_refund=piastres,manual_refund_reference=?,manual_refunded_at=?
      WHERE id=? AND state='paid' AND return_from_refund=0
      AND EXISTS (SELECT 1 FROM launch_cycle WHERE closed_at IS NULL AND id=? AND revision=? AND state<>'active')
      AND EXISTS (SELECT 1 FROM credit_wallets WHERE tenant_id=? AND balance-reserved>=?)
      AND NOT EXISTS (SELECT 1 FROM inference_reservations WHERE cycle_offer_id=? AND state IN ('held','settled'))
      RETURNING id`,body.refund_reference,now(),p.id,o.id,o.revision,o.tenant_id,p.piastres*10000,o.id).first().catch(error=>{
      if(String(error).includes("UNIQUE constraint failed: credit_topups.manual_refund_reference")) throw fail(409,"refund_reference_conflict","Refund reference already recorded.");
      throw error;
    });
    if(!changed) throw fail(409,"refund_review","Refund needs manual reconciliation.");
    return json({offer:customerOffer(await offerRow(env,o.tenant_id,o.id))});
  }
  throw fail(404,"not_found","Unknown wallet action.");
}
