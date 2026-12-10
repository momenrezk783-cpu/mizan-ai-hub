import { fail, json } from "../lib/http.js";
import { bodyJson, rate } from "./shared.js";

const apps = Object.freeze(["gmail","googlesheets","googledrive","github","telegram","zohocrm"]);
const base = "https://backend.composio.dev/api/v3.1";
const validId = value => typeof value==="string" && /^[a-zA-Z0-9_-]{3,150}$/.test(value);
export function connectionConfig(env){
  if(env.COMPOSIO_CONNECTIONS_ENABLED!=="true" || env.COMPOSIO_CALLBACK_VERIFIER_CONFIGURED!=="true" || !env.COMPOSIO_API_KEY) return {};
  try{
    const raw=JSON.parse(env.COMPOSIO_AUTH_CONFIGS||"{}");
    return Object.fromEntries(apps.filter(app=>validId(raw?.[app])).map(app=>[app,raw[app]]));
  }catch{return {};}
}
export function privateMatch(item,tenantId,config){
  return item?.user_id==="mizan-hub:"+tenantId && validId(item?.id) &&
    item?.experimental?.account_type==="PRIVATE" &&
    typeof item?.toolkit?.slug==="string" &&
    Object.hasOwn(config,item.toolkit.slug.toLowerCase()) &&
    config[item.toolkit.slug.toLowerCase()]===item?.auth_config?.id;
}
export function safeLink(raw){
  try{
    const u=new URL(raw);
    return u.origin==="https://connect.composio.dev"&&!u.username&&!u.password?u.href:null;
  }catch{return null;}
}
async function call(env,path,method="GET",body,fetcher=fetch){
  const response=await fetcher(base+path,{method,headers:{"x-api-key":env.COMPOSIO_API_KEY,
    "content-type":"application/json",accept:"application/json"},redirect:"error",signal:AbortSignal.timeout(10000),
    ...(body?{body:JSON.stringify(body)}:{})});
  if(!response.ok)throw fail(502,"connection_provider_error","Connection provider could not complete the request.");
  try{return await response.json();}catch{throw fail(502,"connection_provider_error","Invalid connection provider response.");}
}
export async function connectionAccount({env,account,request},action,fetcher=fetch){
  const config=connectionConfig(env), tenantId=account.id, user_id="mizan-hub:"+tenantId;
  const supported=apps.map(id=>({id,enabled:Object.hasOwn(config,id)}));
  if(!Object.keys(config).length){
    if(action==="list")return json({apps:supported,connections:[]});
    throw fail(503,"connections_disabled","Account connections are not configured.");
  }
  await rate(env.DB,"connections:"+tenantId,12,60);
  if(action==="list"){
    const params=new URLSearchParams({user_ids:user_id,account_type:"PRIVATE",limit:"100"});
    const response=await call(env,"/connected_accounts?"+params,"GET",null,fetcher);
    const connections=(Array.isArray(response.items)?response.items:[]).filter(item=>privateMatch(item,tenantId,config))
      .map(item=>({id:item.id,app:item.toolkit.slug.toLowerCase(),status:item.status==="ACTIVE"?"connected":item.status==="REVOKED"?"revoked":"pending"}));
    return json({apps:supported,connections});
  }
  const body=await bodyJson(request,4096);
  if(action==="connect"){
    if(typeof body.app!=="string"||!Object.hasOwn(config,body.app))throw fail(400,"app_unavailable","Application is not configured.");
    const data=await call(env,"/connected_accounts/link","POST",{auth_config_id:config[body.app],user_id},fetcher);
    const url=safeLink(data.redirect_url);
    if(!url)throw fail(502,"invalid_connection_link","Invalid connection link.");
    return json({redirect_url:url});
  }
  if(action==="complete"){
    if(typeof body.session_uri!=="string"||!body.session_uri||body.session_uri.length>2048)throw fail(400,"invalid_session","Invalid authorization session.");
    const data=await call(env,"/connected_accounts/complete_auth","POST",{session_uri:body.session_uri,user_id},fetcher);
    if(!validId(data.connected_account_id))throw fail(502,"invalid_connection","Connection could not be verified.");
    const item=await call(env,"/connected_accounts/"+encodeURIComponent(data.connected_account_id),"GET",null,fetcher);
    if(!privateMatch(item,tenantId,config)||item.status!=="ACTIVE")throw fail(403,"connection_not_verified","Connection ownership was not verified.");
    return json({connected:true,app:item.toolkit.slug.toLowerCase()});
  }
  if(action==="revoke"){
    if(!validId(body.id))throw fail(400,"invalid_connection","Invalid connection.");
    const path="/connected_accounts/"+encodeURIComponent(body.id);
    const item=await call(env,path,"GET",null,fetcher);
    if(!privateMatch(item,tenantId,config))throw fail(404,"connection_not_found","Connection not found.");
    const result=await call(env,path+"/revoke","POST",{},fetcher);
    if(result?.connected_account?.status!=="REVOKED")throw fail(502,"revocation_unconfirmed","Revocation was not confirmed.");
    return json({revoked:true});
  }
  throw fail(404,"not_found","Connection action not found.");
}
