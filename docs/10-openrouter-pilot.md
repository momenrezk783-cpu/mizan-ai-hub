
# Selected provider: OpenRouter (owner reports existing account)

Owner has an account and reports $5 minimum top-up. Public terms confirm $5 minimum https://openrouter.ai/terms/ ; Standard card fee 5.5% with $0.80 minimum https://openrouter.ai/blog/insights/governing-team-ai-spend/ . At a planning FX ceiling EGP 60/USD, $5 credit + $0.80 fee = EGP 348 before bank charges. A EGP 499 payment would leave EGP 151 before other costs; this is NOT sufficient for a full separate cash refund reserve. Do not accept payment until a safe refundable funding path or separate reserve is verified, or a justified revised offer/cap is approved. Confirm actual FX, wallet business eligibility, OpenRouter account/payment/usage terms and upstream endpoint data processing and commercial usage permission.

Public model listing https://openrouter.ai/openai/gpt-oss-20b/pricing quotes rates starting around $0.02 input/$0.10 output per million; actual rates depend on exact endpoint and may change. Candidate model only, not verified operational. Select a single eligible zero-data-retention endpoint with actual cost and token usage verified before launch. Example configuration below is a template, not approved live pricing. Replace ENDPOINT with the verified provider slug. Example ceilings $0.05/$0.20 per million and retail EGP 7/26 per million at assumed FX 60. If the chosen endpoint costs more, adjust quote after review. Source https://openrouter.ai/blog/tutorials/how-to-get-the-lowest-cost-llm-inference-on-openrouter/ documents per-million price caps.

UPSTREAM_URL=https://openrouter.ai/api/v1/chat/completions
MODEL_CATALOG:
```json
[{"id":"mizan-text","input":7000000,"output":26000000,"inputLimit":8192,"outputLimit":512,"routes":[{"provider":"compatible","model":"openai/gpt-oss-20b","openrouter":{"endpoint":"ENDPOINT","promptUsd":0.05,"completionUsd":0.2,"keyLimitUsd":5,"fxCeiling":60}}]}]
```

Use a dedicated API key, with non-resetting lifetime cap at most $5, no automatic recharge and no BYOK. Set UPSTREAM_API_KEY securely as a Worker secret after owner approval. Do not send the key in chat or commit it. The adapter checks the current key's bounded non-resetting limit and remaining balance before inference, pins provider and pricing, disallows fallbacks, requires ZDR and denies training collection. Local worst-case reservation, merchant settlement and probe gates still apply. Key limit is not proof of account funding: actual credit purchase and receipt plus owner settlement attestation remain required. Check actual provider terms/limits and paid inference usage under authorization before sale. The key status endpoint adds one request per inference; if it fails, inference fails closed. No account access, purchase, deployment or live request occurred in this change.

References: https://openrouter.ai/docs/api/api-reference/api-keys/get-current-api-key ; https://openrouter.ai/blog/insights/model-routing/ ; https://openrouter.ai/settings/keys .
