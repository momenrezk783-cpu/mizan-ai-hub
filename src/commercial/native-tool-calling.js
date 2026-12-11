import { fail } from "../lib/http.js";
import { s } from "./shared.js";
const names=Object.freeze({"text-stats":"mizan_text_stats","json-format":"mizan_json_format"});
const descriptions=Object.freeze({"text-stats":"Count Unicode characters, UTF-8 bytes and whitespace-separated words.","json-format":"Validate and format JSON text."});
export function nativeToolRoute(env,route){
 return env.MIZAN_NATIVE_TOOL_CALLING_ENABLED==="true"&&route?.provider==="compatible"&&route.toolCalling===true;
}
export async function nativeToolPlan(env,tenantId,route,requested){
 if(requested===undefined)return [];
 if(!nativeToolRoute(env,route))throw fail(400,"tool_calling_unavailable","This model route is not enabled for native tool calling.");
 if(!Array.isArray(requested)||!requested.length||requested.length>2||
    requested.some(t=>typeof t!=="string"||!Object.hasOwn(names,t))||new Set(requested).size!==requested.length)
   throw fail(400,"invalid_tools","Select one or two supported native tool IDs.");
 const {results}=await s(env.DB,"SELECT tool_id,version FROM marketplace_tool_grants WHERE tenant_id=?",tenantId).all();
 if(requested.some(t=>!results.some(g=>g.tool_id===t&&g.version==="1")))
   throw fail(403,"tool_not_granted","Grant the requested native tools first.");
 return requested.map(id=>({id,schema:{type:"function",function:{name:names[id],description:descriptions[id],parameters:{type:"object",properties:{text:{type:"string",maxLength:6000}},required:["text"],additionalProperties:false}}}}));
}
export function decodeNativeCall(plan,calls){
 if(!Array.isArray(calls)||calls.length!==1)throw fail(400,"invalid_tool_call","Exactly one tool call is allowed.");
 const call=calls[0];
 const selected=plan.find(t=>t.schema.function.name===call?.function?.name);
 if(!selected||call.type!=="function"||typeof call.id!=="string"||! /^[A-Za-z0-9_-]{1,128}$/.test(call.id))
   throw fail(403,"tool_not_granted","Model requested a tool outside its authorization.");
 const raw=call.function.arguments;
 if(typeof raw!=="string"||raw.length>16000)throw fail(400,"invalid_tool_args","Invalid tool arguments.");
 let args;try{args=JSON.parse(raw)}catch{throw fail(400,"invalid_tool_args","Invalid tool arguments.");}
 if(!args||typeof args!=="object"||Array.isArray(args)||Object.keys(args).length!==1||typeof args.text!=="string"||args.text.length>6000)
   throw fail(400,"invalid_tool_args","Provide text up to 6000 characters.");
 return {id:selected.id,args,call:{id:call.id,type:"function",function:{name:selected.schema.function.name,arguments:JSON.stringify(args)}}};
}
