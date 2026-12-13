// Zero-cost Free Gateway.
//
// A dedicated inference path for models whose route is verified to cost Mizan nothing. It is
// deliberately separate from paid inference (inference.js):
//
//   - It re-checks free eligibility on every call, against the catalog it is given; an id
//     that is not an explicit ":free" zero-price entry is refused, so a model that becomes
//     paid stops being served immediately.
//   - It pins OpenRouter to the free endpoint and never sends a fallback list, so a
//     rate-limited or unavailable free model can never fall back to a billed one.
//   - It never touches a customer's paid balance, credit wallet or Mizan's paid settlement;
//     usage is counted in its own free_usage table with per-user/per-tenant/day quotas.
//   - It fails closed: if pricing, routing or the catalog cannot be verified, the request is
//     refused rather than served.
//
// It does not replace the paid gateway; paid inference is unchanged.

import { fail } from "../lib/http.js";
import { eligibleModel } from "./free-models.js";

export const FREE_DEFAULTS = Object.freeze({
  perUserPerDay: 40,       // below OpenRouter's 50/day free cap so the platform keeps headroom
  perTenantPerDay: 200,    // aggregate ceiling across a tenant's users
  maxInputChars: 8000,     // bounded prompt
  maxOutputTokens: 1024,   // bounded completion
});

const FREE_UPSTREAM = "https://openrouter.ai/api/v1/chat/completions";

function dayKey(now) {
  return new Date(now * 1000).toISOString().slice(0, 10);
}

function limits(env) {
  const read = (name, fallback) => {
    const value = Number(env?.[name]);
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
  };
  return {
    perUserPerDay: read("FREE_USER_DAILY_LIMIT", FREE_DEFAULTS.perUserPerDay),
    perTenantPerDay: read("FREE_TENANT_DAILY_LIMIT", FREE_DEFAULTS.perTenantPerDay),
    maxInputChars: read("FREE_MAX_INPUT_CHARS", FREE_DEFAULTS.maxInputChars),
    maxOutputTokens: read("FREE_MAX_OUTPUT_TOKENS", FREE_DEFAULTS.maxOutputTokens),
  };
}

/**
 * Runs one free chat completion.
 * @param {{env: object, tenantId: string, userId: string, body: object, entries: object[],
 *          fetcher?: typeof fetch, now?: () => number}} input
 *   entries: raw OpenRouter catalog entries (id + pricing + architecture) used for eligibility.
 */
export async function runFreeCompletion({ env, tenantId, userId, body, entries, fetcher = fetch, db = env?.DB, now = () => Math.floor(Date.now() / 1000) }) {
  if (typeof tenantId !== "string" || !tenantId) throw fail(401, "authentication_required", "Sign in to use free models.");
  if (typeof userId !== "string" || !userId) throw fail(401, "authentication_required", "Sign in to use free models.");
  if (!env?.UPSTREAM_API_KEY) throw fail(503, "free_unavailable", "Free models are not configured on this deployment.");

  const modelId = typeof body?.model === "string" ? body.model.trim() : "";
  if (!modelId) throw fail(400, "model_required", "Choose a free model.");

  // Eligibility is re-established now, not trusted from the client.
  const model = eligibleModel(entries, modelId);
  if (!model) throw fail(404, "model_not_free", "That model is not available as a free model.");

  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!messages.length) throw fail(400, "messages_required", "Provide at least one message.");
  const inputChars = messages.reduce((total, m) => total + (typeof m?.content === "string" ? m.content.length : 0), 0);
  const { maxInputChars, maxOutputTokens, perUserPerDay, perTenantPerDay } = limits(env);
  if (inputChars > maxInputChars) throw fail(413, "prompt_too_long", `Keep the prompt under ${maxInputChars} characters.`);

  const day = dayKey(now());
  await reserveFreeQuota(db, { tenantId, userId, day, perUserPerDay, perTenantPerDay });

  const payload = {
    model: modelId,
    messages: messages.slice(0, 40).map((m) => ({ role: m.role, content: String(m.content ?? "").slice(0, maxInputChars) })),
    max_tokens: maxOutputTokens,
    stream: false,
    // Pin the free endpoint; no `models` fallback list, so a paid model can never be reached.
    provider: { allow_fallbacks: false, data_collection: "deny", zdr: true },
  };

  let response;
  try {
    response = await fetcher(FREE_UPSTREAM, {
      method: "POST",
      headers: { authorization: "Bearer " + env.UPSTREAM_API_KEY, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw fail(502, "free_provider_unreachable", "The free model is temporarily unavailable.");
  }
  if (response.status === 429) throw fail(429, "free_rate_limited", "The free model is busy. Try again later or pick another free model.");
  if (!response.ok) throw fail(502, "free_provider_error", "The free model is temporarily unavailable.");

  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;
  if (typeof content !== "string" || !content) throw fail(502, "free_provider_error", "The free model returned no response.");
  const usage = result?.usage ?? {};
  await recordFreeUsage(db, { tenantId, userId, day, model: modelId,
    inputTokens: Number.isSafeInteger(usage.prompt_tokens) ? usage.prompt_tokens : 0,
    outputTokens: Number.isSafeInteger(usage.completion_tokens) ? usage.completion_tokens : 0 });
  return Object.freeze({ model: modelId, content, usage: { prompt_tokens: usage.prompt_tokens ?? null, completion_tokens: usage.completion_tokens ?? null } });
}

// Atomic quota reservation in the free_usage table: one row per (tenant, user, day).
async function reserveFreeQuota(db, { tenantId, userId, day, perUserPerDay, perTenantPerDay }) {
  const user = await db.prepare(`INSERT INTO free_usage (tenant_id, user_id, day, requests, input_tokens, output_tokens)
    VALUES (?, ?, ?, 1, 0, 0) ON CONFLICT (tenant_id, user_id, day) DO UPDATE SET requests = requests + 1
    WHERE requests < ? RETURNING requests`).bind(tenantId, userId, day, perUserPerDay).first();
  if (!user) throw fail(429, "free_quota_exhausted", "Your daily free limit is used up. It resets at midnight UTC.");
  const tenant = await db.prepare("SELECT COALESCE(SUM(requests), 0) AS total FROM free_usage WHERE tenant_id = ? AND day = ?")
    .bind(tenantId, day).first();
  if ((tenant?.total ?? 0) > perTenantPerDay) {
    await db.prepare("UPDATE free_usage SET requests = requests - 1 WHERE tenant_id = ? AND user_id = ? AND day = ?")
      .bind(tenantId, userId, day).run();
    throw fail(429, "free_quota_exhausted", "The free limit for this account is used up. It resets at midnight UTC.");
  }
}

async function recordFreeUsage(db, { tenantId, userId, day, model, inputTokens, outputTokens }) {
  await db.prepare(`INSERT INTO free_usage (tenant_id, user_id, day, requests, input_tokens, output_tokens)
    VALUES (?, ?, ?, 0, ?, ?) ON CONFLICT (tenant_id, user_id, day) DO UPDATE SET
      input_tokens = input_tokens + excluded.input_tokens, output_tokens = output_tokens + excluded.output_tokens`)
    .bind(tenantId, userId, day, inputTokens, outputTokens).run();
}

/** Remaining quota for display, without consuming any. */
export async function freeQuotaStatus(db, { tenantId, userId, env, now = () => Math.floor(Date.now() / 1000) }) {
  const { perUserPerDay, perTenantPerDay } = limits(env);
  const day = dayKey(now());
  const user = await db.prepare("SELECT requests FROM free_usage WHERE tenant_id = ? AND user_id = ? AND day = ?").bind(tenantId, userId, day).first();
  const tenant = await db.prepare("SELECT COALESCE(SUM(requests), 0) AS total FROM free_usage WHERE tenant_id = ? AND day = ?").bind(tenantId, day).first();
  return Object.freeze({
    day, resets_at: day + "T24:00:00Z",
    user_remaining: Math.max(0, perUserPerDay - (user?.requests ?? 0)),
    tenant_remaining: Math.max(0, perTenantPerDay - (tenant?.total ?? 0)),
  });
}

