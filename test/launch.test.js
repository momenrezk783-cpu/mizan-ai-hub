
import test from "node:test";
import assert from "node:assert/strict";
import { customerOffer, paid, singleCatalog } from "../src/commercial/launch.js";
const t=2000000000;
const row={id:"offer_1",model_id:"mizan-text",amount_piastres:4900,state:"accepted",revision:2,activation_deadline:t+100,valid_until:t+200,budget_micros:100,exposed_micros:0,payment_state:"paid",provider_payment:"tx",return_from_refund:0,refund_hold:0};
test("verified payment is not service activation",()=>{assert.equal(customerOffer(row,t).state,"verified_payment");assert.equal(customerOffer({...row,state:"settled"},t).state,"capacity_pending");assert.equal(customerOffer({...row,state:"provisioning"},t).state,"provider_activation");});
test("active requires unrefunded payment and remaining nonexpired capacity",()=>{const active={...row,state:"active"};assert.equal(customerOffer(active,t).state,"service_ready");assert.equal(customerOffer({...active,exposed_micros:100},t).state,"suspended");assert.equal(customerOffer({...active,valid_until:t},t).state,"suspended");assert.equal(paid({...active,refund_hold:1}),false);assert.equal(customerOffer({...active,payment_state:"refunded"},t).state,"refunded");});
test("catalog permits one bounded compatible route only",()=>{const m={id:"mizan-text",input:22000000,output:45000000,inputLimit:8192,outputLimit:512,routes:[{provider:"compatible",model:"upstream"}]};const env={UPSTREAM_URL:"https://example.com/v1/chat/completions",UPSTREAM_API_KEY:"fixture",MODEL_CATALOG:JSON.stringify([m])};assert.ok(singleCatalog(env));assert.equal(singleCatalog({...env,MODEL_CATALOG:JSON.stringify([m,m])}),null);assert.equal(singleCatalog({...env,UPSTREAM_URL:"http://example.com"}),null);assert.equal(singleCatalog({...env,MODEL_CATALOG:JSON.stringify([{...m,routes:[...m.routes,...m.routes]}])}),null);});

test("SQL enforces exact funded pilot, atomic exposure and refund suspension", async t => {
  const {previewRuntime} = await import("../scripts/preview-runtime.mjs");
  const {adminLaunch,customerLaunch,offerRow,liveOfferReady,reserveProbe} = await import("../src/commercial/launch.js");
  const preview=await previewRuntime(); t.after(()=>preview.runtime.dispose());
  const db=preview.db, ts=Math.floor(Date.now()/1000);
  const m={id:"mizan-text",input:22000000,output:45000000,inputLimit:8192,outputLimit:512,routes:[{provider:"compatible",model:"upstream"}]};
  const env={DB:db,COMMERCIAL_MODE:"live",MODEL_CATALOG:JSON.stringify([m]),UPSTREAM_URL:"https://example.com/v1/chat/completions"};
  const req=body=>new Request("https://example.com/",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
  const exec=async body=>adminLaunch({env,request:req({tenant_id:"tenant_a",...body})});
  for(const id of ["tenant_a","tenant_b"]) {
    await db.prepare("INSERT INTO tenants (id,slug,name,email) VALUES (?,?,?,?)").bind(id,id,id,id+"@example.test").run();
    await db.prepare("INSERT INTO commercial_accounts VALUES (?,?, 'en', unixepoch())").bind(id+"@example.test",id).run();
    await db.prepare("INSERT INTO credit_wallets (tenant_id) VALUES (?)").bind(id).run();
    await db.prepare("INSERT INTO api_keys (id,tenant_id,prefix,secret_hash,mode) VALUES (?,?,?,?,'live')").bind("key_"+id,id,id,"hash_"+id).run();
  }
  await exec({action:"offer",tenant_id:"tenant_a",amount_piastres:4900,activation_deadline:ts+7200});
  let o=await offerRow(env,"tenant_a");
  await assert.rejects(customerLaunch({env,request:req({id:o.id,revision:o.revision,accept_terms:true}),account:{id:"tenant_b"}},"accept"),{status:404});
  await customerLaunch({env,request:req({id:o.id,revision:o.revision,accept_terms:true}),account:{id:"tenant_a"}},"accept");
  o=await offerRow(env,"tenant_a");
  await assert.rejects(exec({action:"settlement",id:o.id,revision:o.revision,settlement_ref:"payout",net_piastres:4500,transaction_id:"tx"}),{status:409});
  await db.prepare("INSERT INTO credit_topups(id,tenant_id,idem_key,provider,mode,piastres,state,provider_order,provider_payment,cycle_offer_id) VALUES ('top_test','tenant_a','idem','paymob','live',4900,'pending','order','tx',?)").bind(o.id).run();
  await db.prepare("UPDATE credit_topups SET state='paid' WHERE id='top_test'").run();
  await exec({action:"settlement",id:o.id,revision:o.revision,settlement_ref:"payout",net_piastres:4500,transaction_id:"tx"});
  o=await offerRow(env,"tenant_a");
  assert.equal(await liveOfferReady(env,"tenant_a"),null);
  env.UPSTREAM_API_KEY="test-only-not-called";
  const pool=(await (await exec({action:"pool",confirm_funded:true,funding_ref:"funded_1",budget_micros:2000,valid_until:ts+7200})).json()).pool;
  await exec({action:"capacity",pool_id:pool.id,confirm_isolated_capacity:true,id:o.id,revision:o.revision,capacity_ref:"provider_receipt",budget_micros:1000,valid_until:ts+3600});
  o=await offerRow(env,"tenant_a");
  await assert.rejects(exec({action:"activate",id:o.id,revision:o.revision}),{status:409});
  assert.equal(await reserveProbe(env,m,o.route_key,100,"tenant_a",o.id),true);
  await db.prepare("INSERT INTO provider_funding VALUES ('compatible',unixepoch()+3600)").run();
  await db.prepare("UPDATE launch_cycle SET probe_ok_at=unixepoch() WHERE id=?").bind(o.id).run();
  await exec({action:"activate",id:o.id,revision:o.revision});
  assert.ok(await liveOfferReady(env,"tenant_a"));
  assert.equal(await liveOfferReady(env,"tenant_b"),null);
  const insert=(id,tenant,ceiling)=>db.prepare("INSERT INTO inference_reservations(id,tenant_id,api_key_id,period,model,ceiling,expires_at,cycle_offer_id) VALUES (?,?,?,'2026-12','mizan-text',?,unixepoch()+120,?)").bind(id,tenant,"key_"+tenant,ceiling,o.id).run();
  await assert.rejects(insert("foreign","tenant_b",1));
  const burst=await Promise.allSettled([insert("one","tenant_a",600),insert("two","tenant_a",600)]);
  assert.equal(burst.filter(x=>x.status==="fulfilled").length,1);
  o=await offerRow(env,"tenant_a"); assert.equal(o.exposed_micros,700);
  await db.prepare("UPDATE credit_topups SET state='refunded',return_from_refund=4900 WHERE id='top_test'").run();
  assert.equal(await liveOfferReady(env,"tenant_a"),null);
  await assert.rejects(insert("after_refund","tenant_a",1));
});
