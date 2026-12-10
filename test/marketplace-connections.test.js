import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { connectionConfig, privateMatch, safeLink, connectionAccount } from "../src/commercial/connections.js";
import { marketplacePage } from "../src/web/marketplace.js";

const env={COMPOSIO_CONNECTIONS_ENABLED:"true",COMPOSIO_CALLBACK_VERIFIER_CONFIGURED:"true",COMPOSIO_API_KEY:"mock",
  COMPOSIO_AUTH_CONFIGS:'{"gmail":"ac_gmail","untrusted":"ac_other"}',
  DB:{prepare(){return {bind(){return {first:async()=>({hits:1})};}}}}};
const match={id:"ca_example",user_id:"mizan-hub:tenant_a",toolkit:{slug:"gmail"},
  auth_config:{id:"ac_gmail"},experimental:{account_type:"PRIVATE"},status:"ACTIVE"};
const request=(body)=>new Request("https://example.com/v1/account/connections",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
test("config requires explicit feature and verified callback settings",()=>{
  assert.deepEqual(connectionConfig({...env,COMPOSIO_CALLBACK_VERIFIER_CONFIGURED:"false"}),{});
  assert.deepEqual(connectionConfig(env),{gmail:"ac_gmail"});
  assert.equal(safeLink("https://connect.composio.dev/link/example"),"https://connect.composio.dev/link/example");
  for(const url of ["https://connect.composio.dev.evil.com/","http://connect.composio.dev","https://a@connect.composio.dev/"]) assert.equal(safeLink(url),null);
});
test("strictly checks ownership and private connection before use",()=>{
  const config=connectionConfig(env);
  assert.equal(privateMatch(match,"tenant_a",config),true);
  assert.equal(privateMatch(match,"tenant_b",config),false);
  assert.equal(privateMatch({...match,experimental:{account_type:"SHARED"}},"tenant_a",config),false);
  assert.equal(privateMatch({...match,auth_config:{id:"ac_other"}},"tenant_a",config),false);
});
test("connect link is generated from session tenant, not request identity",async()=>{
  const res=await connectionAccount({env,account:{id:"tenant_a"},request:request({app:"gmail",user_id:"tenant_b"})},"connect",async(url,options)=>{
    assert.match(url,/\/connected_accounts\/link$/);
    assert.deepEqual(JSON.parse(options.body),{auth_config_id:"ac_gmail",user_id:"mizan-hub:tenant_a"});
    return Response.json({redirect_url:"https://connect.composio.dev/link/example"});
  });
  assert.equal((await res.json()).redirect_url,"https://connect.composio.dev/link/example");
});
test("cross-tenant revoke refuses without upstream mutation",async()=>{
  let calls=0;
  await assert.rejects(connectionAccount({env,account:{id:"tenant_b"},request:request({id:match.id})},"revoke",async(url,options)=>{
    calls++;assert.equal(options.method,"GET");return Response.json(match);
  }),{status:404});
  assert.equal(calls,1);
});
test("callback checks provider connection after identity verification",async()=>{
  let calls=0;
  const result=await connectionAccount({env,account:{id:"tenant_a"},request:request({session_uri:"session_example"})},"complete",async(url,options)=>{
    if(++calls===1){assert.equal(JSON.parse(options.body).user_id,"mizan-hub:tenant_a");return Response.json({connected_account_id:match.id});}
    return Response.json(match);
  });
  assert.deepEqual(await result.json(),{connected:true,app:"gmail"});
});
test("browser scripts compile",()=>{
  for(const ar of [false,true])assert.doesNotThrow(()=>new vm.Script(marketplacePage({ar,baseUrl:"https://example.com"}).split("<script>")[1].split("</script>")[0]));
});
