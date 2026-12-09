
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

test("two paid tenants contend atomically for one funded pool, then reserve concurrently without crossing balances or identity",async t=>{
 const {previewRuntime}=await import("../scripts/preview-runtime.mjs");
 const {adminLaunch,customerLaunch,offerRow,liveOfferReady,reserveProbe}=await import("../src/commercial/launch.js");
 const preview=await previewRuntime();t.after(()=>preview.runtime.dispose());
 const db=preview.db, ts=Math.floor(Date.now()/1000);
 const m={id:"multi-text",input:1000000,output:2000000,inputLimit:8192,outputLimit:512,routes:[{provider:"compatible",model:"fixture-only"}]};
 const env={DB:db,COMMERCIAL_MODE:"live",UPSTREAM_API_KEY:"synthetic-shared-key",UPSTREAM_URL:"https://example.test/v1/chat/completions",MODEL_CATALOG:JSON.stringify([m])};
 const req=b=>new Request("https://example.test/",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(b)});
 const exec=b=>adminLaunch({env,request:req(b)});
 for(const tenant of ["multi_a","multi_b"]){
   await db.prepare("INSERT INTO tenants(id,slug,name,email) VALUES (?,?,?,?)").bind(tenant,tenant,tenant,tenant+"@example.test").run();
   await db.prepare("INSERT INTO commercial_accounts VALUES (?,?,'en',unixepoch())").bind(tenant+"@example.test",tenant).run();
   await db.prepare("INSERT INTO credit_wallets(tenant_id) VALUES (?)").bind(tenant).run();
   await db.prepare("INSERT INTO api_keys(id,tenant_id,prefix,secret_hash,mode) VALUES (?,?,?,?,'live')").bind("key_"+tenant,tenant,tenant,"hash_"+tenant).run();
   await exec({action:"offer",tenant_id:tenant,amount_piastres:4900,activation_deadline:ts+7200});
   const o=await offerRow(env,tenant);
   await customerLaunch({env,account:{id:tenant},request:req({id:o.id,revision:o.revision,accept_terms:true})},"accept");
   await db.prepare("INSERT INTO credit_topups(id,tenant_id,idem_key,provider,mode,piastres,state,provider_order,provider_payment,cycle_offer_id) VALUES (?,?,?,'manual-wallet','live',4900,'pending',?,?,?)").bind("pay_"+tenant,tenant,"idem_"+tenant,"order_"+tenant,"tx_"+tenant,o.id).run();
   await db.prepare("UPDATE credit_topups SET state='paid' WHERE id=?").bind("pay_"+tenant).run();
   const fresh=await offerRow(env,tenant);
   await exec({action:"settlement",tenant_id:tenant,id:fresh.id,revision:fresh.revision,settlement_ref:"settle_"+tenant,transaction_id:"tx_"+tenant,net_piastres:4900});
 }
 assert.equal(await offerRow(env),null);
 const pool=(await(await exec({action:"pool",confirm_funded:true,funding_ref:"shared_funds",budget_micros:1000,valid_until:ts+7200})).json()).pool;
 const capacity=async(tenant,budget)=>{const o=await offerRow(env,tenant);return exec({action:"capacity",tenant_id:tenant,id:o.id,revision:o.revision,pool_id:pool.id,confirm_isolated_capacity:true,capacity_ref:"capacity_"+tenant,budget_micros:budget,valid_until:ts+3600});};
 const contenders=await Promise.allSettled([capacity("multi_a",600),capacity("multi_b",600)]);
 assert.equal(contenders.filter(x=>x.status==="fulfilled").length,1);
 assert.equal(contenders.filter(x=>x.status==="rejected").length,1);
 const loser=contenders[0].status==="rejected"?"multi_a":"multi_b";
 await capacity(loser,400);
 const a=await offerRow(env,"multi_a"),b=await offerRow(env,"multi_b");
 assert.equal(a.budget_micros+b.budget_micros,1000);
 await assert.rejects(exec({action:"activate",tenant_id:"multi_b",id:a.id,revision:a.revision}),{status:409});
 for(const o of [a,b]){
   assert.equal(await reserveProbe(env,m,o.route_key,50,o.tenant_id,o.id),true);
   await db.prepare("UPDATE launch_cycle SET probe_ok_at=unixepoch() WHERE id=?").bind(o.id).run();
   await exec({action:"activate",tenant_id:o.tenant_id,id:o.id,revision:o.revision});
 }
 const activeA=await liveOfferReady(env,"multi_a"),activeB=await liveOfferReady(env,"multi_b");
 assert.ok(activeA&&activeB);
 assert.equal(await liveOfferReady({...env,UPSTREAM_API_KEY:"different-key"},"multi_a"),null);
 const ins=(o,tenant,id,ceiling)=>db.prepare("INSERT INTO inference_reservations(id,tenant_id,api_key_id,period,model,ceiling,expires_at,cycle_offer_id) VALUES (?,?,?,'2026-12','multi-text',?,unixepoch()+120,?)").bind(id,tenant,"key_"+tenant,ceiling,o.id).run();
 await assert.rejects(ins(activeA,"multi_b","foreign_hold",1));
 await Promise.all([ins(activeA,"multi_a","hold_a",activeA.budget_micros-50),ins(activeB,"multi_b","hold_b",activeB.budget_micros-50)]);
 await assert.rejects(ins(activeA,"multi_a","over_a",1));
 const total=await db.prepare("SELECT SUM(exposed_micros) AS total FROM launch_cycle WHERE pool_id=?").bind(pool.id).first();
 assert.equal(total.total,1000);
 const wa=await db.prepare("SELECT reserved FROM credit_wallets WHERE tenant_id='multi_a'").first();
 const wb=await db.prepare("SELECT reserved FROM credit_wallets WHERE tenant_id='multi_b'").first();
 assert.equal(wa.reserved,activeA.budget_micros-50);assert.equal(wb.reserved,activeB.budget_micros-50);
 await exec({action:"map_identity",tenant_id:"multi_a",id:activeA.id,revision:activeA.revision,commercial_tenant_id:"canonical_a"});
 await assert.rejects(exec({action:"map_identity",tenant_id:"multi_b",id:activeB.id,revision:activeB.revision,commercial_tenant_id:"canonical_a"}),{status:409});
 await exec({action:"map_identity",tenant_id:"multi_b",id:activeB.id,revision:activeB.revision,commercial_tenant_id:"canonical_b"});
});
