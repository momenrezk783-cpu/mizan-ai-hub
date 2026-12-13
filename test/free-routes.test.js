import test from "node:test";
import assert from "node:assert/strict";
import { previewRuntime } from "../scripts/preview-runtime.mjs";

// HTTP-surface coverage for the Free Models / discovery routes merged from PR #27.
// These never require inference credentials: provider discovery is public and independent
// of the paid inference gateway. The preview runtime supplies a real migrated D1 database.

async function freshPreview(t) {
  const preview = await previewRuntime();
  t.after(() => preview.runtime.dispose());
  return preview;
}

test("GET /v1/free/providers is public and needs no inference credentials", async (t) => {
  const preview = await freshPreview(t);
  assert.equal(preview.bindings.UPSTREAM_API_KEY, undefined);
  assert.equal(preview.bindings.INFERENCE_ENABLED, undefined);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/providers", { headers: {} });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.groups && typeof body.groups === "object");
  assert.match(body.note, /Mizan does not provide inference/);
});

test("GET /v1/free/providers filters by the type query without error", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/providers?type=free_api", { headers: {} });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.ok(body.groups.free_api);
});

test("GET /v1/free/models is public and never exposes a paid model as free", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/models", { headers: {} });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.quote_only, true);
  assert.ok(Array.isArray(body.models));
  assert.ok(body.models.every((model) => model.id.endsWith(":free")));
});

test("GET /v1/free/quota requires an authenticated account", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/quota", { headers: {} });
  assert.equal(response.status, 401);
});

test("POST /v1/free/chat requires an authenticated account before any provider call", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/free/chat", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ model: "x:free", messages: [{ role: "user", content: "hi" }] }),
  });
  assert.equal(response.status, 401);
});

test("admin free-source routes require the operator token", async (t) => {
  const preview = await freshPreview(t);
  for (const [path, init] of [["/v1/admin/free-sources", {}], ["/v1/admin/free-sources/sync", { method: "POST" }]]) {
    const anonymous = await preview.runtime.dispatchFetch(preview.origin + path, init);
    assert.notEqual(anonymous.status, 200, `${path} must not be readable anonymously`);
  }
  const authorized = await preview.runtime.dispatchFetch(preview.origin + "/v1/admin/free-sources", { headers: { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN } });
  assert.equal(authorized.status, 200);
  const body = await authorized.json();
  assert.ok(Array.isArray(body.sources) && body.summary);
});

test("an unknown admin free-source sub-route is a 404, not a fallthrough", async (t) => {
  const preview = await freshPreview(t);
  const response = await preview.runtime.dispatchFetch(preview.origin + "/v1/admin/free-sources/nope/nope", {
    method: "POST", headers: { authorization: "Bearer " + preview.bindings.ADMIN_TOKEN, "content-type": "application/json" }, body: "{}",
  });
  assert.equal(response.status, 404);
});
