// Public discovery and indicative quotes only. Never used to authorize inference or settle credits.
export const pricingPolicy = Object.freeze({
  version: "egp-v1", fx_egp_per_usd: 60, input_multiplier: 2.1, output_multiplier: 2.05,
});
const source = "https://openrouter.ai/api/v1/models";
const decimal = value => {
  if (typeof value !== "string" || !/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return null;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};
export function quoteRate(raw, direction) {
  const usd = decimal(raw);
  if (usd === null) return null;
  const gross = usd * 1e6 * pricingPolicy.fx_egp_per_usd *
    (direction === "input" ? pricingPolicy.input_multiplier : pricingPolicy.output_multiplier);
  // Whole pounds for ordinary rates, piastres below one pound; never round a positive cost to zero.
  const micros = Math.ceil(gross >= 1 ? gross : gross * 100) * (gross >= 1 ? 1e6 : 1e4);
  return Number.isSafeInteger(micros) && micros >= 0 ? micros : null;
}
export function catalogQuotes(data) {
  if (!Array.isArray(data)) throw Error("Invalid model catalog");
  const seen = new Set(), models = [];
  for (const m of data) {
    if (!m || typeof m.id !== "string" || !m.id || m.id.length > 240 || seen.has(m.id)) continue;
    const input = quoteRate(m.pricing?.prompt, "input");
    const output = quoteRate(m.pricing?.completion, "output");
    const inputs = m.architecture?.input_modalities;
    const outputs = m.architecture?.output_modalities;
    const text = Array.isArray(inputs) && inputs.includes("text") && Array.isArray(outputs) && outputs.includes("text");
    // Dynamic routers, non-text models and conditional/request pricing cannot be sold on a flat text-token quote.
    const extra = m.pricing?.request;
    const requestFee = extra == null ? 0 : decimal(extra);
    const internalReasoning = m.pricing?.internal_reasoning;
    const reasoningFee = internalReasoning == null ? 0 : decimal(internalReasoning);
    const conditional = m.pricing?.overrides;
    const simple = text && input !== null && output !== null && requestFee === 0 && reasoningFee === 0 &&
      (conditional == null || (Array.isArray(conditional) && !conditional.length));
    seen.add(m.id);
    models.push({id:m.id,name:typeof m.name === "string" ? m.name.slice(0,240) : m.id,
      input_micros_per_million:simple?input:null, output_micros_per_million:simple?output:null,
      context_length:Number.isSafeInteger(m.context_length)&&m.context_length>0?m.context_length:null,
      text_token_quote:simple, quote_only:true});
  }
  return models.sort((a,b)=>a.name.localeCompare(b.name)||a.id.localeCompare(b.id));
}
export async function fetchPublicCatalog(fetcher=fetch) {
  const response = await fetcher(source, {headers:{accept:"application/json"}, redirect:"error",
    signal:AbortSignal.timeout(8000), cf:{cacheEverything:true,cacheTtl:300}});
  if (!response.ok) throw Error("Catalog unavailable");
  const models = catalogQuotes((await response.json()).data);
  if (!models.length) throw Error("Empty model catalog");
  return {currency:"EGP", unit:"million_text_tokens", policy:pricingPolicy, quote_only:true,
    source:"OpenRouter", models};
}
