
import test from "node:test";
import assert from "node:assert/strict";
import { walletEnabled,walletInstructions } from "../src/commercial/manual-wallet.js";
const m={id:"pilot",input:1,output:1,inputLimit:256,outputLimit:8,routes:[{provider:"compatible",model:"upstream"}]};
const env={COMMERCIAL_MODE:"live",MANUAL_WALLET_ENABLED:"true",MANUAL_WALLET_NUMBER:"01000000000",MODEL_CATALOG:JSON.stringify([m]),UPSTREAM_URL:"https://example.com/v1/chat/completions"};
const offer={catalog:env.MODEL_CATALOG,upstream_url:env.UPSTREAM_URL,state:"accepted",activation_deadline:Math.floor(Date.now()/1000)+600,amount_piastres:4900};
test("wallet instructions require configured live mode and accepted unpaid offer",()=>{
 assert.equal(walletEnabled({...env,MANUAL_WALLET_NUMBER:""}),false);
 assert.equal(walletEnabled({...env,COMMERCIAL_MODE:"sandbox"}),false);
 assert.equal(walletInstructions(env,{...offer,state:"offered"}),null);
 assert.equal(walletInstructions(env,{...offer,payment_id:"top_1"}),null);
 assert.equal(walletInstructions(env,offer).amount_piastres,4900);
});
