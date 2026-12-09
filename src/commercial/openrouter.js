
import { external } from "./shared.js";
export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";
export function isOpenRouter(env) {
  try { return new URL(env.UPSTREAM_URL).hostname.toLowerCase() === "openrouter.ai"; }
  catch { return false; }
}
export function openRouterPolicy(env, model, route) {
  if (env.UPSTREAM_URL !== OPENROUTER_URL || route?.provider !== "compatible" ||
      route.model !== "openai/gpt-oss-20b") return null;
  const p=route.openrouter;
  if (!p || typeof p.endpoint !== "string" || !/^[a-zA-Z0-9_.\/-]{1,100}$/.test(p.endpoint) ||
      !Number.isFinite(p.promptUsd) || p.promptUsd<=0 || p.promptUsd>0.08 ||
      !Number.isFinite(p.completionUsd) || p.completionUsd<=0 || p.completionUsd>0.35 ||
      !Number.isFinite(p.keyLimitUsd) || p.keyLimitUsd<=0 || p.keyLimitUsd>5 ||
      !Number.isFinite(p.fxCeiling) || p.fxCeiling<1 || p.fxCeiling>100 ||
      model.input < Math.ceil(p.promptUsd*p.fxCeiling*1e6*1.25) ||
      model.output < Math.ceil(p.completionUsd*p.fxCeiling*1e6*1.25)) return null;
  return p;
}
export function routingPayload(p) {
  return {provider:{only:[p.endpoint],order:[p.endpoint],allow_fallbacks:false,
    require_parameters:true,data_collection:"deny",zdr:true,
    max_price:{prompt:p.promptUsd,completion:p.completionUsd,request:0}}};
}
export function keyWithinBudget(data,p) {
  return !!data && data.is_free_tier===false && data.is_management_key===false &&
    Number.isFinite(data.limit) && data.limit>0 && data.limit<=p.keyLimitUsd &&
    data.limit_reset==null && Number.isFinite(data.limit_remaining) &&
    data.limit_remaining>0 && data.limit_remaining<=data.limit;
}
export async function verifyOpenRouterKey(env,p) {
  const result=await external("https://openrouter.ai/api/v1/key",
    {headers:{authorization:"Bearer "+env.UPSTREAM_API_KEY}});
  if(!keyWithinBudget(result?.data,p)) throw new Error("OpenRouter key lacks bounded non-resetting credits");
}
