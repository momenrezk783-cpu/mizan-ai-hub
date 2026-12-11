import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { toolCatalog, runNative, runTool } from "../src/commercial/marketplace-tools.js";
import { marketplacePage } from "../src/web/marketplace.js";

const request=(body)=>new Request("https://example.com/v1/tools/call",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
test("native tools run without provider calls and bound inputs and outputs",()=>{
  assert.deepEqual(runNative("text-stats",{text:"أهلا Mizan"}),{characters:10,utf8_bytes:14,words:2});
  assert.deepEqual(runNative("json-format",{text:'{"a":1}'}),{formatted:'{\n  "a": 1\n}'});
  assert.throws(()=>runNative("json-format",{text:"not json"}),{status:400});
  assert.throws(()=>runNative("json-format",{text:"[".repeat(34)+"0"+"]".repeat(34)}),{status:413});
  assert.throws(()=>runNative("text-stats",{text:"x".repeat(6001)}),{status:400});
});
test("external tool is disabled unless explicit version, connection configuration and cap are set",()=>{
  const config={COMPOSIO_CONNECTIONS_ENABLED:"true",COMPOSIO_CALLBACK_VERIFIER_CONFIGURED:"true",COMPOSIO_API_KEY:"mock",COMPOSIO_AUTH_CONFIGS:'{"gmail":"ac_gmail"}',COMPOSIO_TOOLS_ENABLED:"true",COMPOSIO_GMAIL_PROFILE_VERSION:"20251111_00",COMPOSIO_TOOL_DAILY_LIMIT:"10"};
  const gmail=env=>toolCatalog(env).find(t=>t.id==="gmail-profile");
  assert.equal(gmail({}).enabled,false);
  assert.equal(gmail(config).enabled,true);
  assert.equal(gmail({...config,COMPOSIO_GMAIL_PROFILE_VERSION:"00000000_00"}).enabled,false);
  assert.equal(gmail({...config,COMPOSIO_TOOL_DAILY_LIMIT:"0"}).enabled,false);
});
test("unauthorized tools do not call providers or reserve receipts",async()=>{
  const env={DB:{prepare(sql){assert.match(sql,/tenant_id=\? AND tool_id=\?/);return {bind(tenant,tool){assert.equal(tenant,"a");assert.equal(tool,"text-stats");return {first:async()=>null};}};}}};
  await assert.rejects(runTool({env,auth:{tenantId:"a",mode:"live"},request:request({tool_id:"text-stats",arguments:{text:"hello"}})},()=>{throw Error("provider must not be called");}),{status:403});
});
test("marketplace browser script is valid for both languages",()=>{
  for(const ar of [true,false])assert.doesNotThrow(()=>new vm.Script(marketplacePage({ar,baseUrl:"https://example.com"}).split("<script>")[1].split("</script>")[0]));
});
