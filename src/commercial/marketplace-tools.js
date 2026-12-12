import { fail,json } from "../lib/http.js";
import { bodyJson,fixture,id,now,rate,s } from "./shared.js";
import { connectionConfig } from "./connections.js";
import { integrationProvider } from "../integrations/registry.js";
import { connectedAccountReference } from "../sovereignty/glassbox.js";

const toolDefs=Object.freeze([
 {id:"text-stats",provider:"native",version:"1",name:"Text statistics",name_ar:"إحصاءات النص",description:"Count characters, UTF-8 bytes and words.",description_ar:"احسب الحروف والبايتات والكلمات."},
 {id:"json-format",provider:"native",version:"1",name:"Format JSON",name_ar:"تنسيق JSON",description:"Validate and format JSON text.",description_ar:"تحقق من JSON ونسّقه."},
 {id:"gmail-profile",provider:"composio",name:"Gmail profile",name_ar:"ملف Gmail",description:"Read the connected mailbox profile only.",description_ar:"اقرأ معلومات صندوق البريد المتصل فقط."},
].map(Object.freeze));
function externalVersion(env){
 const v=env.COMPOSIO_GMAIL_PROFILE_VERSION;
 const limit=Number(env.COMPOSIO_TOOL_DAILY_LIMIT);
 return integrationProvider(env).id==="composio" && env.COMPOSIO_TOOLS_ENABLED==="true" &&
   connectionConfig(env).gmail && typeof v==="string" && /^\d{8}_\d{2}$/.test(v) &&
   v!=="00000000_00" && Number.isSafeInteger(limit)&&limit>0&&limit<=1000?v:null;
}
export function toolCatalog(env){
 return toolDefs.map(t=>{
   const version=t.provider==="native"?t.version:externalVersion(env);
   return {...t,version,enabled:!!version,read_only:true};
 });
}
function selected(env,id){
 const t=toolCatalog(env).find(t=>t.id===id);
 if(!t)throw fail(404,"tool_not_found","Tool not found.");
 if(!t.enabled)throw fail(503,"tool_unavailable","Tool is not available.");
 return t;
}
async function granted(db,tenantId){
 const {results}=await s(db,"SELECT tool_id,version FROM marketplace_tool_grants WHERE tenant_id=?",tenantId).all();
 return results;
}
export function requireToolMode(env,auth){
 const expected=fixture(env)||env.COMMERCIAL_MODE==="sandbox"?"test":"live";
 if(auth.mode!==expected)throw fail(403,"key_mode_mismatch","This key is for a different environment.");
}
export async function discoverTools(env,auth){
 requireToolMode(env,auth);
 const grants=await granted(env.DB,auth.tenantId);
 return toolCatalog(env).map(t=>{
   const grantedVersion=grants.find(g=>g.tool_id===t.id)?.version??null;
   const granted=!!t.version&&grantedVersion===t.version;
   const enabled=t.enabled&&(t.provider==="native"||auth.mode==="live");
   return {...t,enabled,granted,granted_version:grantedVersion,
     state:!enabled?"unavailable":!granted?"grant_required":t.provider==="native"?"ready":"connection_required_at_execution"};
 });
}
export async function toolReceipt(env,auth,receiptId){
 requireToolMode(env,auth);
 if(typeof receiptId!=="string"||!/^tool_[a-f0-9]{32}$/.test(receiptId))throw fail(404,"receipt_not_found","Receipt not found.");
 const row=await s(env.DB,"SELECT id AS receipt_id,tool_id,version,provider,status,created_at,finished_at FROM marketplace_tool_runs WHERE tenant_id=? AND id=?",auth.tenantId,receiptId).first();
 if(!row)throw fail(404,"receipt_not_found","Receipt not found.");
 return json(row,{headers:{"cache-control":"no-store"}});
}
export async function toolsAccount({env,account,request},method){
 const db=env.DB, tenantId=account.id;
 if(method!=="GET"){
   await rate(db,"tool-grants:"+tenantId,20,60);
   const body=await bodyJson(request,2048);
   if(method==="DELETE"){
     if(!toolDefs.some(t=>t.id===body.tool_id))throw fail(404,"tool_not_found","Tool not found.");
     await s(db,"DELETE FROM marketplace_tool_grants WHERE tenant_id=? AND tool_id=?",tenantId,body.tool_id).run();
   }else{
     const t=selected(env,body.tool_id);
     await s(db,"INSERT INTO marketplace_tool_grants(tenant_id,tool_id,version,granted_at) VALUES(?,?,?,?) ON CONFLICT(tenant_id,tool_id) DO UPDATE SET version=excluded.version,granted_at=excluded.granted_at",tenantId,t.id,t.version,now()).run();
   }
 }
 const grants=await granted(db,tenantId);
 return json({tools:toolCatalog(env).map(t=>({...t,granted:grants.some(g=>g.tool_id===t.id&&g.version===t.version)}))});
}
export function runNative(tool,args){
 if(!args||typeof args!=="object"||Array.isArray(args)||typeof args.text!=="string"||args.text.length>6000||
    Object.keys(args).some(k=>k!=="text"))throw fail(400,"invalid_tool_args","Provide text up to 6000 characters.");
 if(tool==="text-stats")return {characters:[...args.text].length,utf8_bytes:new TextEncoder().encode(args.text).length,words:args.text.trim()?args.text.trim().split(/\s+/u).length:0};
 if(tool==="json-format"){
   let value;
   try{value=JSON.parse(args.text);}catch{throw fail(400,"invalid_json","Invalid JSON text.");}
   const stack=[[value,0]];
   while(stack.length){
     const [node,depth]=stack.pop();
     if(depth>32)throw fail(413,"json_depth","JSON is nested too deeply.");
     if(node&&typeof node==="object")for(const child of Object.values(node))stack.push([child,depth+1]);
   }
   const formatted=JSON.stringify(value,null,2);
   if(formatted.length>40000)throw fail(413,"result_too_large","Formatted JSON is too large.");
   return {formatted};
 }
 throw fail(404,"tool_not_found","Tool not found.");
}
export async function runTool({env,auth,request,glassbox},fetcher=fetch){
 requireToolMode(env,auth);
 const db=env.DB,tenantId=auth.tenantId;
 const body=await bodyJson(request,20000), t=selected(env,body.tool_id);
 const grant=await s(db,"SELECT version FROM marketplace_tool_grants WHERE tenant_id=? AND tool_id=?",tenantId,t.id).first();
 if(grant?.version!==t.version){
   await glassbox?.record({event:"tool.denied",status:"denied",tool_id:t.id,provider:t.provider,
     error_code:"tool_not_granted",permission_scope:"tool:execute"}).catch(()=>{});
   throw fail(403,"tool_not_granted","Enable this version in your customer account first.");
 }
 const external=t.provider==="composio";
 const provider=integrationProvider(env,fetcher), adapter=provider.adapter;
 if(external&&provider.id!=="composio")throw fail(503,"tool_unavailable","External tools require an approved integration provider.");
 if(external&&auth.mode!=="live")throw fail(403,"external_tool_live_only","External tools require a live key.");
 if(external&&(!/^[a-zA-Z0-9_-]{3,150}$/.test(body.connected_account_id||"")||
   !body.arguments||typeof body.arguments!=="object"||Array.isArray(body.arguments)||Object.keys(body.arguments).length))
   throw fail(400,"invalid_tool_args","Select your connected Gmail account and use empty arguments.");
 await rate(db,"tool-calls:"+tenantId,30,60);
 const runId=id("tool_"),ts=now(),day=Math.floor(ts/86400);
 const limit=external?Number(env.COMPOSIO_TOOL_DAILY_LIMIT):100000;
 // Reserve a slot before touching the provider. Count started, failed and uncertain attempts too.
 const receipt=await s(db,`INSERT INTO marketplace_tool_runs(id,tenant_id,tool_id,version,provider,day,status,created_at)
 SELECT ?,?,?,?,?,?,'started',? WHERE
 (SELECT COUNT(*) FROM marketplace_tool_runs WHERE provider=? AND day=?)<?
 AND (SELECT COUNT(*) FROM marketplace_tool_runs WHERE provider=? AND day=? AND tenant_id=?)<?
 AND EXISTS(SELECT 1 FROM marketplace_tool_grants WHERE tenant_id=? AND tool_id=? AND version=?)
 RETURNING id`,runId,tenantId,t.id,t.version,t.provider,day,ts,t.provider,day,limit,t.provider,day,tenantId,external?Math.min(limit,20):500,tenantId,t.id,t.version).first();
 if(!receipt){
   await glassbox?.record({event:"tool.denied",status:"denied",tool_id:t.id,provider:t.provider,
     error_code:"tool_limit",permission_scope:"tool:execute"}).catch(()=>{});
   throw fail(429,"tool_limit","Tool execution limit reached or permission changed.");
 }
 let status="failed", result;
 try{
   await glassbox?.record({event:"tool.started",status:"started",tool_id:t.id,provider:t.provider,
     permission_scope:"tool:execute",resource_ref:runId,resource_units:0});
   if(!external)result=runNative(t.id,body.arguments);
   else{
     const accountId=body.connected_account_id;
     const item=await adapter.get(accountId);
     if(!adapter.isOwned(item,tenantId,adapter.configuredApps())||item.id!==accountId||item.toolkit.slug.toLowerCase()!=="gmail"||item.status!=="ACTIVE")throw fail(403,"connection_not_verified","Active connection ownership was not verified.");
     const currentGrant=await s(db,"SELECT version FROM marketplace_tool_grants WHERE tenant_id=? AND tool_id=?",tenantId,t.id).first();
     if(currentGrant?.version!==t.version)throw fail(403,"tool_not_granted","Tool grant changed before execution.");
     status="uncertain";
     const data=await adapter.execute("GMAIL_GET_PROFILE",{connected_account_id:accountId,user_id:adapter.userRef(tenantId),version:t.version,arguments:{}});
     if(data.successful!==true){status="failed";throw fail(502,"tool_failed","Provider rejected the tool call.");}
     const p=data.data?.response??data.data;
     if(typeof p?.emailAddress!=="string")throw fail(502,"invalid_tool_result","Provider returned an unexpected profile.");
     result={emailAddress:p.emailAddress,messagesTotal:p.messagesTotal??null,threadsTotal:p.threadsTotal??null};
   }
   status="succeeded";
 }catch(e){
   await glassbox?.record({event:"tool.failed",status:"failed",tool_id:t.id,provider:t.provider,
     error_code:e?.code??"tool_failed",permission_scope:"tool:execute",resource_ref:runId}).catch(()=>{});
   if(e?.status)throw fail(e.status,e.code,e.message,{receipt_id:runId});
   throw fail(502,"tool_failed","Tool execution could not be confirmed.",{receipt_id:runId});
 }finally{
   await s(db,"UPDATE marketplace_tool_runs SET status=?,finished_at=? WHERE id=? AND tenant_id=? AND status='started'",status,now(),runId,tenantId).run();
 }
 await glassbox?.record({event:"tool.succeeded",status:"succeeded",tool_id:t.id,provider:t.provider,
   connected_account_ref:external?await connectedAccountReference(tenantId,body.connected_account_id):null,
   permission_scope:"tool:execute",resource_ref:runId,resource_units:1});
 return json({receipt_id:runId,tool_id:t.id,status,result});
}
