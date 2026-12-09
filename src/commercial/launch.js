
import { fail, json } from "../lib/http.js";
import { bodyJson, hash, id, now, PIASTRE, s } from "./shared.js";
import { isOpenRouter, openRouterPolicy } from "./openrouter.js";

export const liveLaunch = env => env.COMMERCIAL_MODE === "live";
const opaque = x => typeof x === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(x);
const positive = x => Number.isSafeInteger(x) && x > 0;

export function singleCatalog(env) {
  let list;
  try { list = JSON.parse(env.MODEL_CATALOG || "[]"); } catch { return null; }
  const m = Array.isArray(list) && list.length === 1 ? list[0] : null;
  if (!m || !opaque(m.id) || !positive(m.input) || !positive(m.output) ||
      m.input > 1e9 || m.output > 1e9 || !positive(m.inputLimit) || m.inputLimit > 64000 ||
      !positive(m.outputLimit) || m.outputLimit > 8192 || m.routes?.length !== 1 ||
      m.routes[0]?.provider !== "compatible" || typeof m.routes[0].model !== "string" ||
      !m.routes[0].model || !env.UPSTREAM_URL) return null;
  try { const u = new URL(env.UPSTREAM_URL); if (u.protocol !== "https:" || u.username || u.password) return null; }
  catch { return null; }
  if (isOpenRouter(env) && !openRouterPolicy(env,m,m.routes[0])) return null;
  return { model: m, routeKey: JSON.stringify([m.id, "compatible", m.routes[0].model]) };
}

export async function offerRow(env, tenantId, cycleId) {
  if (!tenantId && !cycleId) return null;
  return s(env.DB, `SELECT o.*, p.id AS payment_id, p.state AS payment_state, p.provider_payment, p.provider AS payment_provider,
    p.return_from_refund, EXISTS (SELECT 1 FROM credit_refunds r WHERE r.topup_id = p.id
      AND r.state IN ('submitting','review','succeeded')) AS refund_hold
    FROM launch_cycle o LEFT JOIN credit_topups p ON p.cycle_offer_id = o.id
    WHERE o.closed_at IS NULL AND (? IS NULL OR o.tenant_id = ?) AND (? IS NULL OR o.id=?)`, tenantId ?? null, tenantId ?? null, cycleId ?? null, cycleId ?? null).first();
}

export function currentOffer(env, o) {
  return !!o && o.catalog === env.MODEL_CATALOG && o.upstream_url === env.UPSTREAM_URL && !!singleCatalog(env);
}
export function paid(o) {
  return o?.payment_state === "paid" && !!o.provider_payment && o.return_from_refund === 0 && !o.refund_hold;
}
export function customerOffer(o, timestamp = now()) {
  if (!o) return null;
  let state = o.state;
  if (["offered","accepted"].includes(state) && timestamp >= o.activation_deadline) state = paid(o) ? "refund_requested" : "expired";
  else if (state === "accepted") state = paid(o) ? "verified_payment" : "payment_pending";
  else if (state === "settled") state = timestamp >= o.activation_deadline ? "refund_requested" : "capacity_pending";
  else if (state === "provisioning") state = timestamp >= o.activation_deadline ? "refund_requested" : "provider_activation";
  else if (state === "active") state = paid(o) && o.valid_until > timestamp && o.budget_micros > o.exposed_micros ? "service_ready" : "suspended";
  if (o.payment_state === "refunded") state = "refunded";
  else if (o.payment_state === "partially_refunded" || o.payment_state === "review" || o.refund_hold) state = "under_review";
  return { id:o.id, model_id:o.model_id, amount_piastres:o.amount_piastres, state,
    revision:o.revision, activation_deadline:new Date(o.activation_deadline*1000).toISOString(),
    terms:"Payment does not activate service. Capacity is provisioned only after funds settle. If activation fails or is cancelled before use, request a full refund through support. No unlimited usage. One open funded cycle per customer, funded capacity expires within seven days of provisioning; no automatic renewal. Unused credits after expiry require manual reconciliation and any applicable refund.",
    valid_until:o.valid_until ? new Date(o.valid_until*1000).toISOString() : null };
}
export async function fundedPool(env,o) {
  if (!o?.pool_id || !env.UPSTREAM_API_KEY) return null;
  return s(env.DB,"SELECT * FROM launch_provider_pool WHERE id=? AND key_hash=? AND valid_until>?",o.pool_id,await hash(env.UPSTREAM_API_KEY),now()).first();
}
export async function liveOfferReady(env, tenantId) {
  if (!liveLaunch(env)) return null;
  const o = await offerRow(env, tenantId);
  return currentOffer(env,o) && !!(await fundedPool(env,o)) && paid(o) && o.state === "active" && o.valid_until > now() &&
    o.budget_micros > o.exposed_micros ? o : null;
}
export async function preorderAllowed(env, tenantId, amount, allowExisting = false) {
  if (!liveLaunch(env) || env.MANUAL_WALLET_ENABLED === "true" || env.PREORDER_MERCHANT_VERIFIED !== "true") return null;
  const o = await offerRow(env, tenantId);
  return currentOffer(env,o) && o.state === "accepted" && o.activation_deadline > now() &&
    (!o.payment_id || (allowExisting && ["creating","pending"].includes(o.payment_state))) && (amount === undefined || o.amount_piastres === amount) ? o : null;
}

export async function customerLaunch({env, request, account}, action) {
  const o = await offerRow(env,account.id);
  if (!o) throw fail(404,"offer_not_found","No launch offer exists for your account.");
  const body = await bodyJson(request,4096);
  if (body.id !== o.id || body.revision !== o.revision) throw fail(409,"offer_changed","Refresh the offer.");
  let target;
  if (action === "accept" && o.state === "offered" && currentOffer(env,o) &&
      o.activation_deadline > now() && body.accept_terms === true) target = "accepted";
  if (action === "cancel" && ["offered","accepted","settled","provisioning"].includes(o.state))
    target = o.payment_id ? "refund_requested" : "cancelled";
  if (!target) throw fail(409,"offer_transition","This action is unavailable.");
  const updated = await s(env.DB,`UPDATE launch_cycle SET state = ?, revision = revision + 1,
    accepted_at = CASE WHEN ? = 'accepted' THEN ? ELSE accepted_at END
    WHERE closed_at IS NULL AND id = ? AND tenant_id = ? AND revision = ? RETURNING id`,target,target,now(),o.id,account.id,o.revision).first();
  if (!updated) throw fail(409,"offer_changed","Refresh the offer.");
  return json({offer:customerOffer(await offerRow(env,account.id))});
}

export async function adminLaunch({env, request}) {
  if (!liveLaunch(env)) throw fail(409,"launch_mode","The pilot requires live-mode configuration; checkout remains separately disabled.");
  const body = await bodyJson(request,8192);
  const db = env.DB, t = now(), catalog = singleCatalog(env);
  if (body.action === "pool") {
    if (!catalog || !env.UPSTREAM_API_KEY || body.confirm_funded !== true || !opaque(body.funding_ref) ||
        !positive(body.budget_micros) || body.budget_micros>100000000000 ||
        !Number.isSafeInteger(body.valid_until) || body.valid_until<=t || body.valid_until>t+7*86400)
      throw fail(400,"invalid_pool","Attest independently funded bounded provider capacity.");
    const keyHash=await hash(env.UPSTREAM_API_KEY);
    const policy=isOpenRouter(env)?openRouterPolicy(env,catalog.model,catalog.model.routes[0]):null;
    if (policy && body.budget_micros>Math.floor(policy.keyLimitUsd*policy.fxCeiling*1000000))
      throw fail(400,"pool_limit","Pool exceeds configured provider key ceiling.");
    const pool=await s(db,`INSERT OR IGNORE INTO launch_provider_pool(id,key_hash,funding_ref,budget_micros,valid_until)
      SELECT ?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM launch_cycle WHERE key_hash=?)
      AND NOT EXISTS (SELECT 1 FROM launch_cycle c JOIN launch_provider_pool p ON p.id=c.pool_id
        WHERE c.closed_at IS NULL AND p.key_hash<>?) RETURNING id,budget_micros,valid_until`,
      id("pool_"),keyHash,body.funding_ref,body.budget_micros,body.valid_until,keyHash,keyHash).first();
    if(!pool) throw fail(409,"pool_conflict","Funding evidence or key already used, or prior pool still has open cycles.");
    return json({pool},{status:201});
  }
  if (body.action === "offer") {
    if (!catalog || !opaque(body.tenant_id) || !positive(body.amount_piastres) ||
        body.amount_piastres < 2500 || body.amount_piastres > 49900 ||
        !Number.isSafeInteger(body.activation_deadline) || body.activation_deadline < t+3600 ||
        body.activation_deadline > t+14*86400) throw fail(400,"invalid_offer","Configure one compatible model and a bounded offer with an activation deadline.");
    const inserted = await s(db,`INSERT OR IGNORE INTO launch_cycle
      (id,tenant_id,catalog,upstream_url,model_id,route_key,amount_piastres,activation_deadline,state)
      SELECT ?,tenant_id,?,?,?,?,?,?,'offered' FROM commercial_accounts WHERE tenant_id = ? AND EXISTS (SELECT 1 FROM tenants t WHERE t.id=tenant_id AND t.status='active') RETURNING id`,
      id("offer_"),env.MODEL_CATALOG,env.UPSTREAM_URL,catalog.model.id,catalog.routeKey,body.amount_piastres,body.activation_deadline,body.tenant_id).first();
    if (!inserted) throw fail(409,"pilot_exists","Close this customer’s current reconciled cycle before opening another.");
    return json({offer:customerOffer(await offerRow(env,body.tenant_id))},{status:201});
  }
  const o = await offerRow(env,body.tenant_id,body.id);
  if (!body.tenant_id || !body.id || !o || body.id !== o.id || body.revision !== o.revision) throw fail(409,"offer_changed","Refresh the offer.");
  let sql, args;
  if (body.action === "close" && body.confirm_reconciled === true && opaque(body.closure_ref)) {
    // No transfer: operator attests all balances and receipts reconciled, late transfers checked, the prior customer allocation reconciled (shared key may serve other customers).
    sql="closed_at=?, closure_ref=?"; args=[t,body.closure_ref];
  } else if (body.action === "settlement" && o.state === "accepted" && paid(o) &&
      opaque(body.settlement_ref) && positive(body.net_piastres) && body.net_piastres <= o.amount_piastres &&
      body.transaction_id === o.provider_payment && o.activation_deadline > t) {
    sql="state='settled', settlement_ref=?, net_piastres=?"; args=[body.settlement_ref,body.net_piastres];
  } else if (body.action === "capacity" && o.state === "settled" && paid(o) && currentOffer(env,o) && !!env.UPSTREAM_API_KEY &&
      opaque(body.capacity_ref) && body.confirm_isolated_capacity === true && positive(body.budget_micros) && body.budget_micros <= o.net_piastres*PIASTRE &&
      Number.isSafeInteger(body.valid_until) && body.valid_until > t && body.valid_until <= t+7*86400 &&
      o.activation_deadline > t) {
    if(!opaque(body.pool_id)) throw fail(409,"pool_required","Select verified funded provider pool.");
    const pool=await fundedPool(env,{pool_id:body.pool_id});
    if(!pool || pool.valid_until<body.valid_until) throw fail(409,"pool_capacity_unavailable","Pool is unavailable or expires too soon.");
    sql="state='provisioning', capacity_ref=?, capacity_at=?, budget_micros=?, valid_until=?, pool_id=?";
    args=[body.capacity_ref,t,body.budget_micros,body.valid_until,pool.id];
  } else if (body.action === "activate" && o.state === "provisioning" && paid(o) && currentOffer(env,o) && !!env.UPSTREAM_API_KEY &&
      !!(await fundedPool(env,o)) && o.activation_deadline > t && o.valid_until > t && o.budget_micros > o.exposed_micros) {
    if (!o.probe_ok_at || o.probe_ok_at<Math.max(t-420,o.capacity_at) || o.probe_ok_at>t) throw fail(409,"provider_not_ready","A fresh funded inference probe is required.");
    sql="state='active'"; args=[];
  } else if (body.action === "suspend" && o.state === "active") {
    sql="state='suspended'"; args=[];
  } else if (body.action === "map_identity" && !o.commercial_tenant_id && opaque(body.commercial_tenant_id)) {
    // Operator must independently verify ownership with the shared control plane. Never match by email.
    sql="commercial_tenant_id=?"; args=[body.commercial_tenant_id];
  } else throw fail(409,"offer_transition","Missing evidence or invalid lifecycle transition.");
  const changed = await s(db,`UPDATE launch_cycle SET ${sql}, revision=revision+1 WHERE closed_at IS NULL AND id=? AND revision=? RETURNING id`,
    ...args,o.id,o.revision).first().catch(error=>{
    if (/cycle_(not_terminal|payment_unreconciled|reconciliation_required)/.test(String(error))) throw fail(409,"closure_blocked","Reconcile payments, reservations and provider allocation before closing.");
    if(String(error).includes("pool_capacity_unavailable")) throw fail(409,"pool_capacity_unavailable","Aggregate funded allocation exhausted or another provider pool is in use.");
    if(String(error).includes("canonical_identity_conflict")) throw fail(409,"canonical_identity_conflict","Canonical tenant identity conflicts with verified historical mapping.");
    if(String(error).includes("UNIQUE constraint failed: launch_cycle.key_hash")) throw fail(409,"capacity_key_reused","Use a new isolated provider key.");
    throw error;
  });
  if (!changed) throw fail(409,"offer_changed","Refresh the offer.");
  return json({offer:customerOffer(await offerRow(env,o.tenant_id,o.id))});
}

export async function reserveProbe(env, model, routeKey, ceiling, tenantId, cycleId) {
  const o = await offerRow(env,tenantId,cycleId);
  if (!currentOffer(env,o) || !(await fundedPool(env,o)) || !paid(o) || !["provisioning","active"].includes(o.state) ||
      o.route_key !== routeKey || o.model_id !== model.id || o.valid_until <= now() ||
      (o.state === "provisioning" && o.activation_deadline <= now())) return false;
  return !!await s(env.DB,`UPDATE launch_cycle SET exposed_micros=exposed_micros+?,last_probe_at=unixepoch()
    WHERE closed_at IS NULL AND id=? AND revision=? AND budget_micros-exposed_micros>=? AND valid_until>?
    AND EXISTS (SELECT 1 FROM credit_topups p WHERE p.cycle_offer_id=launch_cycle.id AND p.state='paid'
      AND p.return_from_refund=0 AND NOT EXISTS (SELECT 1 FROM credit_refunds r WHERE r.topup_id=p.id
        AND r.state IN ('submitting','review','succeeded'))) RETURNING id`,ceiling,o.id,o.revision,ceiling,now()).first().catch(error=>{if(String(error).includes("pool_capacity_unavailable"))return null;throw error;});
}
