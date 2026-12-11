import test from "node:test";
import assert from "node:assert/strict";
import { nativeToolPlan, nativeToolRoute, decodeNativeCall } from "../src/commercial/native-tool-calling.js";
const route={provider:"compatible",toolCalling:true};
const DB={prepare(sql){assert.match(sql,/WHERE tenant_id=\?/);return {bind(tenant){return {all:async()=>({results:tenant==="a"?[{tool_id:"text-stats",version:"1"},{tool_id:"json-format",version:"0"}]:[]})}}}}};
const env={DB,MIZAN_NATIVE_TOOL_CALLING_ENABLED:"true"};
const call=(name,args='{"text":"hello"}')=>({id:"call_1",type:"function",function:{name,arguments:args}});
test("native orchestration is explicitly enabled for a compatible route",async()=>{
 assert.equal(nativeToolRoute({},route),false);
 assert.equal(nativeToolRoute(env,{provider:"workers-ai",toolCalling:true}),false);
 assert.deepEqual(await nativeToolPlan({}, "a", null, undefined),[]);
 await assert.rejects(nativeToolPlan({}, "a",route,["text-stats"]),{status:400});
});
test("only tenant-granted pinned native tools enter the model schema",async()=>{
 const plan=await nativeToolPlan(env,"a",route,["text-stats"]);
 assert.equal(plan[0].schema.function.name,"mizan_text_stats");
 await assert.rejects(nativeToolPlan(env,"b",route,["text-stats"]),{status:403});
 await assert.rejects(nativeToolPlan(env,"a",route,["json-format"]),{status:403});
 await assert.rejects(nativeToolPlan(env,"a",route,["gmail-profile"]),{status:400});
 await assert.rejects(nativeToolPlan(env,"a",route,["text-stats","text-stats"]),{status:400});
});
test("model calls cannot escape the allowlist or argument bounds",async()=>{
 const plan=await nativeToolPlan(env,"a",route,["text-stats"]);
 assert.deepEqual(decodeNativeCall(plan,[call("mizan_text_stats")]).args,{text:"hello"});
 assert.throws(()=>decodeNativeCall(plan,[call("mizan_json_format")]),{status:403});
 assert.throws(()=>decodeNativeCall(plan,[call("mizan_text_stats"),call("mizan_text_stats")]),{status:400});
 assert.throws(()=>decodeNativeCall(plan,[call("mizan_text_stats",'{"text":"x","tenant_id":"b"}')]),{status:400});
 assert.throws(()=>decodeNativeCall(plan,[call("mizan_text_stats","not JSON")]),{status:400});
 assert.throws(()=>decodeNativeCall(plan,[call("mizan_text_stats",JSON.stringify({text:"x".repeat(6001)}))]),{status:400});
});
