import { nativeToolPlan, nativeToolRoute, decodeNativeCall } from "./native-tool-calling.js";
import { runTool } from "./marketplace-tools.js";
import { skillMessages } from "./marketplace.js";
import { currentPeriod, fail, json } from "../lib/http.js";
import { readMessages } from "../services/ai-api.js";
import { bodyJson, external, fixture, now, rate, s } from "./shared.js";
import { liveLaunch, liveOfferReady, reserveProbe, offerRow } from "./launch.js";
import { isOpenRouter, openRouterPolicy, routingPayload, verifyOpenRouterKey } from "./openrouter.js";

const HEALTH_AGE = 420;
const MAX_CEILING = 100_000_000;

function adapter(env, provider, model, route) {
  if (provider === "fixture" && fixture(env)) return async () => ({
    response: "Local inference fixture", usage: { prompt_tokens: 12, completion_tokens: 4 },
  });
  if (provider === "workers-ai" && env.AI?.run) {
    return (model, input) => env.AI.run(model, input);
  }
  if (provider === "compatible" && env.UPSTREAM_URL && env.UPSTREAM_API_KEY) {
    const url = new URL(env.UPSTREAM_URL);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (isOpenRouter(env)) {
      const policy = openRouterPolicy(env, model, route);
      if (!policy) return null;
      return async (modelId, input) => {
        await verifyOpenRouterKey(env, policy);
        return external(url, {method:"POST",headers:{authorization:"Bearer "+env.UPSTREAM_API_KEY},
          body:{model:modelId,...input,...routingPayload(policy)}});
      };
    }
    return (model, input) => external(url, {
      method: "POST", headers: { authorization: "Bearer " + env.UPSTREAM_API_KEY },
      body: { model, ...input },
    });
  }
  return null;
}

function models(env) {
  if (fixture(env)) return [{
    id: "mizan-fixture", input: 2_000_000, output: 8_000_000, inputLimit: 16000, outputLimit: 512,
    routes: [{ provider: "fixture", model: "fixture" }],
  }];
  let result;
  try {
    result = JSON.parse(env.MODEL_CATALOG || "[]");
  } catch {
    throw fail(503, "catalog_unavailable", "Model pricing or routing is misconfigured.");
  }
  if (!Array.isArray(result)) throw fail(503, "catalog_unavailable", "Model pricing or routing is misconfigured.");
  const ids = new Set();
  for (const model of result) {
    const validInt = (n, max) => Number.isSafeInteger(n) && n > 0 && n <= max;
    if (!model || typeof model !== "object" || Array.isArray(model) ||
      typeof model.id !== "string" || !model.id || ids.has(model.id) ||
      !validInt(model.input, 1_000_000_000) || !validInt(model.output, 1_000_000_000) ||
      !validInt(model.inputLimit, 64000) || !validInt(model.outputLimit, 8192) ||
      !Array.isArray(model.routes) || !model.routes.length || model.routes.length > 3 ||
      model.routes.some((route) => !route || typeof route !== "object" ||
        !["workers-ai", "compatible"].includes(route.provider) ||
        typeof route.model !== "string" || !route.model)) {
      throw fail(503, "catalog_unavailable", "Model pricing or routing is misconfigured.");
    }
    ids.add(model.id);
  }
  return result;
}

const routeKey = (id, route) => JSON.stringify([id, route.provider, route.model]);

async function available(env, tenantId) {
  const catalog = models(env);
  if (!catalog.length || (!fixture(env) && (env.INFERENCE_ENABLED !== "true" || (!liveLaunch(env) && env.COMMERCIAL_MODE !== "sandbox") || (liveLaunch(env) && !(await liveOfferReady(env,tenantId)))))) return catalog.map((model) => ({
    ...model, ready: [],
  }));
  if(liveLaunch(env)) {
    const o=await liveOfferReady(env,tenantId);
    return catalog.map(model=>({...model,ready:o && o.probe_ok_at>=now()-HEALTH_AGE && o.probe_ok_at<=now() && model.id===o.model_id ? model.routes.filter(route=>routeKey(model.id,route)===o.route_key && adapter(env,route.provider,model,route)) : []}));
  }
  const { results } = await s(env.DB, `SELECT route FROM provider_health WHERE healthy = 1 AND checked_at > ?
    AND checked_at <= ?`, now() - HEALTH_AGE, now()).all();
  const healthy = new Set(results.map((row) => row.route));
  const { results: funding } = await s(env.DB, "SELECT provider FROM provider_funding WHERE confirmed_until > ?", now()).all();
  const funded = new Set(funding.map((row) => row.provider));
  return catalog.map((model) => ({
    ...model, ready: model.routes.filter((route) =>
      adapter(env, route.provider, model, route) && (route.provider === "fixture" || funded.has(route.provider)) &&
      healthy.has(routeKey(model.id, route))),
  }));
}

export async function modelStatus(env,tenantId) {
  const catalog = await available(env,tenantId);
  return catalog.map((model) => ({
    id: model.id,
    input_micros_per_million: model.input,
    output_micros_per_million: model.output,
    available: model.ready.length > 0,
    input_limit: model.inputLimit, output_limit: model.outputLimit, streaming: false,
    native_tool_calling: nativeToolRoute(env,model.ready[0]),
  }));
}

async function health(env, key, healthy, timestamp = now()) {
  await s(env.DB, `INSERT INTO provider_health VALUES (?, ?, ?) ON CONFLICT (route) DO UPDATE
    SET healthy = excluded.healthy, checked_at = excluded.checked_at WHERE excluded.checked_at >= checked_at`,
  key, Number(healthy), timestamp).run();
}

async function infer(env, route, payload, model) {
  const timeout = AbortSignal.timeout(15000);
  let abort;
  try {
    const result = await Promise.race([
      adapter(env, route.provider, model, route)(route.model, payload),
      new Promise((_, reject) => {
        abort = () => reject(new Error("Inference timed out"));
        timeout.addEventListener("abort", abort, { once: true });
      }),
    ]);
    const choice = result?.choices?.[0];
    const content = result?.response ?? choice?.message?.content;
    const input = result?.usage?.prompt_tokens;
    const output = result?.usage?.completion_tokens;
    const calls = choice?.message?.tool_calls;
    const hasCalls = choice?.finish_reason === "tool_calls" && payload.tools && Array.isArray(calls) && calls.length > 0;
    if ((!hasCalls && (typeof content !== "string" || !content.trim() || calls != null || choice?.finish_reason === "tool_calls")) || !Number.isSafeInteger(input) ||
        input <= 0 || !Number.isSafeInteger(output) || output <= 0 || output > payload.max_tokens) {
      throw new Error("Invalid inference or usage response");
    }
    return { content: typeof content === "string" ? content : "", input, output, calls: hasCalls ? calls : null, finish: hasCalls ? "tool_calls" : choice?.finish_reason === "length" ? "length" : "stop" };
  } finally {
    if (abort) timeout.removeEventListener("abort", abort);
  }
}

export async function probe(env, target) {
  if (env.INFERENCE_ENABLED !== "true" && !fixture(env)) return [];
  const timestamp = now();
  if(liveLaunch(env)) {
    if(!target?.tenant_id || !target?.id) return []; // Never automatically spend for every tenant.
    const o=await offerRow(env,target.tenant_id,target.id);
    const model=models(env).find(m=>m.id===o?.model_id), route=model?.routes.find(r=>routeKey(model.id,r)===o.route_key);
    if(!o || !route || !adapter(env,route.provider,model,route) || !(await reserveProbe(env,model,o.route_key,cost(model,model.inputLimit,8),o.tenant_id,o.id))) return [];
    const healthy=await infer(env,route,{messages:[{role:"user",content:"Reply with OK"}],max_tokens:8},model).then(()=>true,()=>false);
    await s(env.DB,"UPDATE launch_cycle SET probe_ok_at=? WHERE id=? AND closed_at IS NULL AND revision=?",healthy?timestamp:null,o.id,o.revision).run();
    return [{id:o.id,model:model.id,provider:route.provider,healthy}];
  }
  const { results } = await s(env.DB, "SELECT provider FROM provider_funding WHERE confirmed_until > ?", timestamp).all();
  const funded = new Set(results.map((row) => row.provider));
  const checks = [];
  for (const model of models(env)) {
    for (const route of model.routes) {
      let healthy = false;
      if (adapter(env, route.provider, model, route) && (route.provider === "fixture" || funded.has(route.provider))) {
        const probeCeiling = cost(model, model.inputLimit, 8);
        if (liveLaunch(env) && !(await reserveProbe(env, model, routeKey(model.id, route), probeCeiling))) {
          await health(env, routeKey(model.id, route), false, timestamp);
          continue;
        }
        if (!fixture(env) && !liveLaunch(env) && env.COMMERCIAL_MODE !== "sandbox") continue;
        healthy = await infer(env, route, {
          messages: [{ role: "user", content: "Reply with OK" }], max_tokens: 8,
        }, model).then(() => true, () => false);
      }
      await health(env, routeKey(model.id, route), healthy, timestamp);
      checks.push({ model: model.id, provider: route.provider, healthy });
    }
  }
  return checks;
}

const cost = (model, input, output) => Math.ceil((model.input * input + model.output * output) / 1_000_000);

export async function complete({ env, auth, request, requestId, legacy }) {
  const started = Date.now();
  const db = env.DB;
  await rate(db, "inference:" + auth.tenantId, 60);
  const body = await bodyJson(request);
  const requestedMessages = readMessages({
    ...body, messages: Array.isArray(body.messages) ? body.messages.map((message) =>
      message?.role === "developer" ? { ...message, role: "system" } : message) : body.messages,
  });
  if (body.stream || body.tools || body.functions || (body.n !== undefined && body.n !== 1) ||
    (body.response_format && body.response_format.type !== "text")) {
    throw fail(400, "unsupported_option", "Only single-choice, non-streaming text chat is available.");
  }
  const catalog = await available(env,auth.tenantId);
  if (!catalog.some((entry) => entry.ready.length)) {
    throw fail(503, "inference_unavailable", "Model inference is currently unavailable.");
  }
  const requested = typeof body.model === "string" ? body.model.trim() : "";
  const model = catalog.find((entry) => entry.id === (requested || env.DEFAULT_AI_MODEL)) ??
    (!requested && (legacy || fixture(env)) ? catalog[0] : null);
  if (!model && requested) throw fail(404, "model_not_found", "This model is not in the Mizan catalog.");
  if (!model?.ready.length) throw fail(503, "inference_unavailable", "This model is currently unavailable.");
  const maxTokens = body.max_completion_tokens ?? body.max_tokens ?? Math.min(256, model.outputLimit);
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || maxTokens > model.outputLimit) {
    throw fail(400, "invalid_max_tokens", "The requested output limit is outside this model's limits.");
  }
  const sampling = {};
  for (const [field, maximum] of [["temperature", 2], ["top_p", 1]]) {
    const value = body[field];
    if (value === undefined || value === null) continue;
    if (!Number.isFinite(value) || value < 0 || value > maximum) {
      throw fail(400, "invalid_field", field + " is outside the supported range.");
    }
    sampling[field] = value;
  }
  const plan = await nativeToolPlan(env,auth.tenantId,model.ready[0],body.mizan_tools);
  const toolOptions = plan.length ? {tools:plan.map(t=>t.schema),tool_choice:"auto",parallel_tool_calls:false} : {};
  const messages = readMessages({messages:await skillMessages(db,auth.tenantId,body.mizan_skill,requestedMessages)});
  const encoder = new TextEncoder();
  const inputCeiling = 64 + messages.reduce((sum, message) => sum + encoder.encode(message.content).length + 64, 0) + (plan.length ? encoder.encode(JSON.stringify(toolOptions)).length + 128 : 0);
  if (inputCeiling > model.inputLimit) throw fail(413, "input_too_large", "Input exceeds this model's limit.");
  const mode = fixture(env) || env.COMMERCIAL_MODE === "sandbox" ? "test" : "live";
  if (auth.mode !== mode) throw fail(403, "key_mode_mismatch", "This key is for a different environment.");
  const ceiling = cost(model, inputCeiling, maxTokens);
  if (ceiling > MAX_CEILING) throw fail(400, "request_limit", "Request cost exceeds the per-request limit.");
  const launch = liveLaunch(env) ? await liveOfferReady(env, auth.tenantId) : null;
  if (liveLaunch(env) && !launch) throw fail(403, "service_not_ready", "Your account is awaiting verified activation.");
  const period = currentPeriod();
  const hold = await s(db, `INSERT INTO inference_reservations
    (id, tenant_id, api_key_id, period, model, ceiling, expires_at, cycle_offer_id)
    SELECT ?, w.tenant_id, ?, ?, ?, ?, ?, ? FROM credit_wallets w
    JOIN tenants t ON t.id = w.tenant_id JOIN api_keys k ON k.tenant_id = w.tenant_id AND k.id = ?
    WHERE w.tenant_id = ? AND t.status = 'active' AND k.revoked_at IS NULL
      AND w.balance - w.reserved >= ?
      AND w.monthly_limit >= ? + COALESCE((
        SELECT SUM(CASE WHEN state = 'held' THEN ceiling ELSE charge END)
        FROM inference_reservations WHERE tenant_id = w.tenant_id AND period = ?
          AND state IN ('held','settled')
      ), 0)
      AND (SELECT COUNT(*) FROM inference_reservations
           WHERE tenant_id = w.tenant_id AND state = 'held') < 4
      AND NOT EXISTS (SELECT 1 FROM credit_topups WHERE tenant_id = w.tenant_id AND state = 'review')
    RETURNING id`, requestId, auth.keyId, period, model.id, ceiling, now() + 120,
  launch?.id ?? null, auth.keyId, auth.tenantId, ceiling, ceiling, period).first().catch(error => {
    if (/launch_capacity_unavailable|pool_capacity_unavailable/.test(String(error))) throw fail(503,"capacity_unavailable","Funded capacity is unavailable.");
    throw error;
  });
  if (!hold) throw fail(402, "credit_limit", "Verify your account and check your available balance and spending limits.");

  let settled = false;
  try {
    let result;
    // Never retry a potentially billed request on another provider.
    for (const route of model.ready.slice(0, 1)) {
      try {
        result = await infer(env, route, { messages, max_tokens: maxTokens, ...sampling, ...toolOptions }, model);
        if (result.input > inputCeiling) throw new Error("Provider usage exceeds reservation");
        break;
      } catch {
        result = null;
      }
    }
    if (!result) throw fail(502, "upstream_error", "Inference failed. No credits were charged.");
    const actualCharge = cost(model, result.input, result.output);
    const charged = await s(db, `UPDATE inference_reservations SET state = 'settled',
      charge = ?, input_tokens = ?, output_tokens = ?, latency_ms = ?
      WHERE id = ? AND tenant_id = ? AND state = 'held' AND expires_at > ?
        AND EXISTS (SELECT 1 FROM credit_wallets w WHERE w.tenant_id = inference_reservations.tenant_id
          AND balance - reserved + inference_reservations.ceiling >= ?
          AND monthly_limit >= ? + COALESCE((SELECT SUM(i.charge) FROM inference_reservations i
             WHERE i.tenant_id = w.tenant_id AND i.period = inference_reservations.period AND i.state = 'settled'), 0))
        AND NOT EXISTS (SELECT 1 FROM credit_topups
          WHERE tenant_id = inference_reservations.tenant_id AND state = 'review')
        RETURNING id`,
    actualCharge, result.input, result.output, Date.now() - started,
    requestId, auth.tenantId, now(), actualCharge, actualCharge).first();
    if (!charged) throw fail(503, "reservation_released", "The request could not be settled. No credits were charged.");
    settled = true;
    let execution, call;
    if (result.calls) {
      try {
        const chosen=decodeNativeCall(plan,result.calls);
        call=chosen.call;
        const toolRequest=new Request(request.url,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tool_id:chosen.id,arguments:chosen.args})});
        // Reuse the existing grant check, atomic tool-attempt reservation and receipt path.
        const response=await runTool({env,auth,request:toolRequest});
        execution=await response.json();
      } catch (e) {
        execution={status:"failed",code:e?.status?e.code:"tool_execution_failed",...(e?.extra?.receipt_id?{receipt_id:e.extra.receipt_id}:{})};
      }
    }
    return json({
      id: "chatcmpl_" + requestId.replaceAll("-", "").slice(0, 24),
      object: "chat.completion", created: now(), model: model.id,
      choices: [{ index: 0, message: { role: "assistant", content: result.content, ...(call?{tool_calls:[call]}:{}) }, finish_reason: call?"tool_calls":result.finish==="tool_calls"?"stop":result.finish }],
      ...(execution?{mizan_tool_execution:execution}:{}),
      usage: { prompt_tokens: result.input, completion_tokens: result.output, total_tokens: result.input + result.output },
    });
  } finally {
    if (!settled) await s(db, `UPDATE inference_reservations SET state = 'released'
      WHERE id = ? AND tenant_id = ? AND state = 'held'`, requestId, auth.tenantId).run().catch(() => {});
  }
}
