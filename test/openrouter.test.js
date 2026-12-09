
import test from "node:test";
import assert from "node:assert/strict";
import {OPENROUTER_URL,openRouterPolicy,routingPayload,keyWithinBudget} from "../src/commercial/openrouter.js";
import {singleCatalog} from "../src/commercial/launch.js";
const route={provider:"compatible",model:"openai/gpt-oss-20b",openrouter:{endpoint:"example-provider",promptUsd:0.05,completionUsd:0.2,keyLimitUsd:5,fxCeiling:60}};
const model={id:"mizan-text",input:7000000,output:26000000,inputLimit:8192,outputLimit:512,routes:[route]};
const env={UPSTREAM_URL:OPENROUTER_URL,MODEL_CATALOG:JSON.stringify([model])};
test("OpenRouter pilot requires pinned priced route in immutable catalog",()=>{
 assert.ok(singleCatalog(env));
 assert.equal(openRouterPolicy(env,model,{...route,openrouter:undefined}),null);
 assert.equal(openRouterPolicy(env,{...model,input:1},route),null);
 assert.equal(openRouterPolicy({...env,UPSTREAM_URL:OPENROUTER_URL+"?x=y"},model,route),null);
 const body=routingPayload(route.openrouter);
 assert.deepEqual(body.provider.only,["example-provider"]); assert.equal(body.provider.allow_fallbacks,false);
 assert.equal(body.provider.zdr,true); assert.equal(body.provider.max_price.request,0);
});
test("reject unlimited, resetting and exhausted upstream keys",()=>{
 const p=route.openrouter, key={is_free_tier:false,is_management_key:false,limit:5,limit_remaining:4,limit_reset:null};
 assert.ok(keyWithinBudget(key,p));
 for(const x of [{limit:null},{limit:6},{limit_reset:"daily"},{limit_remaining:0},{is_free_tier:true},{is_management_key:true}])
   assert.equal(keyWithinBudget({...key,...x},p),false);
});
