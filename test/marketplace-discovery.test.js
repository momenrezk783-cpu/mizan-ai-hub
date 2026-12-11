import test from "node:test";
import assert from "node:assert/strict";
import { discoverTools, toolReceipt, runTool } from "../src/commercial/marketplace-tools.js";
const auth={tenantId:"a",mode:"live"};
const request=new Request("https://example.com/v1/tools/call",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tool_id:"text-stats",arguments:{text:"hi"}})});
test("discovery distinguishes tenant grants from configuration",async()=>{
 const DB={prepare(sql){assert.match(sql,/WHERE tenant_id=\?/);return {bind(tenant){assert.equal(tenant,"a");return {all:async()=>({results:[{tool_id:"text-stats",version:"1"},{tool_id:"json-format",version:"0"}]})}}}}};
 const tools=await discoverTools({DB},auth);
 assert.equal(tools.find(t=>t.id==="text-stats").state,"ready");
 assert.equal(tools.find(t=>t.id==="json-format").state,"grant_required");
 assert.equal(tools.find(t=>t.id==="gmail-profile").state,"unavailable");
});
test("receipt lookup is tenant-scoped and excludes payloads",async()=>{
 const receiptId="tool_"+"a".repeat(32);
 const DB={prepare(sql){assert.match(sql,/WHERE tenant_id=\? AND id=\?/);assert.doesNotMatch(sql,/SELECT \*/);return {bind(tenant,id){assert.equal(id,receiptId);return {first:async()=>tenant==="a"?{receipt_id:id,status:"succeeded"}:null}}}}};
 const response=await toolReceipt({DB},auth,receiptId);
 assert.equal(response.headers.get("cache-control"),"no-store");
 assert.equal((await response.json()).status,"succeeded");
 await assert.rejects(toolReceipt({DB},{...auth,tenantId:"b"},receiptId),{status:404});
});
test("test key cannot execute against live environment",async()=>{
 await assert.rejects(runTool({env:{},auth:{...auth,mode:"test"},request}),{status:403});
});
