// Tests for the evidence-based agent reputation registry (Phase 1).
//
// Reputation here is derived from showcases that cite real Glass Box events, so the tests
// assert the full chain: handle rules, the verbatim evidence hash copy, the 404 on a
// missing event, the verified counts in the listing and the auditable hash on the pages.

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";

import worker from "../src/index.js";
import { agentRegistryPage, agentProfilePage } from "../src/web/agents.js";

const ORIGIN = "https://ai.example.com";

/** Minimal in-memory D1 covering only the query shapes the registry uses. */
function fakeDb() {
  const agents = [];
  const showcases = [];
  const events = [{ id: "gbx_event1", evidence_hash: "sha256:" + "a".repeat(64) }];
  return {
    _agents: agents, _showcases: showcases, _events: events,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.includes("FROM glassbox_events")) {
                return events.find((event) => event.id === params[0]) ?? null;
              }
              if (sql.includes("FROM agents WHERE handle")) {
                return agents.find((agent) => agent.handle === params[0]) ?? null;
              }
              return null;
            },
            async all() {
              if (sql.includes("FROM agent_showcases WHERE agent_id")) {
                return { results: showcases.filter((showcase) => showcase.agent_id === params[0]) };
              }
              if (sql.includes("FROM agents a")) {
                const rows = agents.map((agent) => ({
                  ...agent,
                  verified_showcases: showcases.filter((s) => s.agent_id === agent.id).length,
                }));
                return { results: rows.sort((a, b) => b.verified_showcases - a.verified_showcases) };
              }
              return { results: [] };
            },
            async run() {
              if (sql.startsWith("INSERT INTO agents")) agents.push({ id: params[0], handle: params[1] });
              if (sql.startsWith("INSERT INTO agent_showcases")) {
                showcases.push({ id: params[0], agent_id: params[1], evidence_hash: params[5], created_at: params[6] });
              }
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}

function env(db) {
  return {
    ENVIRONMENT: "test", ALLOWED_ORIGINS: "*", API_KEY_PEPPER: "test-pepper",
    ADMIN_TOKEN: "test-admin-token", DB: db,
  };
}

const call = (path, init, database) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init), env(database ?? fakeDb()), {});

const post = (path, body, database) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, database);

const register = (database, handle = "alpha-agent") =>
  post("/v1/agents/register", { handle, display_name: "Alpha Agent", bio: "Does useful work." }, database);

test("a valid registration returns 201 and the handle is normalized to lowercase", async () => {
  const db = fakeDb();
  const response = await register(db, "Alpha-Agent");
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.equal(body.agent.handle, "alpha-agent");
  assert.equal(body.agent.tenant_id, null);
});

test("invalid handles are rejected with 400 and duplicate handles with 409", async () => {
  for (const handle of ["ab", "UPPER_case", "x".repeat(33), "spaces here"]) {
    const response = await register(fakeDb(), handle);
    assert.equal(response.status, 400, handle);
  }
  const db = fakeDb();
  await register(db);
  const duplicate = await register(db);
  assert.equal(duplicate.status, 409);
});

test("a showcase copies the evidence hash verbatim from the cited Glass Box event", async () => {
  const db = fakeDb();
  await register(db);
  const response = await post("/v1/agents/alpha-agent/showcases",
    { title: "Shipped a report", description: "Done.", glassbox_event_id: "gbx_event1" }, db);
  assert.equal(response.status, 201);
  const { showcase } = await response.json();
  assert.equal(showcase.verified, true);
  assert.equal(showcase.evidence_hash, "sha256:" + "a".repeat(64));
});

test("a showcase citing a missing Glass Box event is a 404", async () => {
  const db = fakeDb();
  await register(db);
  const response = await post("/v1/agents/alpha-agent/showcases",
    { title: "Not real", glassbox_event_id: "gbx_missing" }, db);
  assert.equal(response.status, 404);
});

test("the listing reports verified showcase counts and the profile exposes the evidence hash", async () => {
  const db = fakeDb();
  await register(db);
  await register(db, "beta");
  await post("/v1/agents/alpha-agent/showcases", { title: "One", glassbox_event_id: "gbx_event1" }, db);

  const list = await (await call("/v1/agents", {}, db)).json();
  assert.equal(list.agents.find((agent) => agent.handle === "alpha-agent").verified_showcases, 1);
  assert.equal(list.agents.find((agent) => agent.handle === "beta").verified_showcases, 0);

  const profile = await (await call("/v1/agents/alpha-agent", {}, db)).json();
  assert.equal(profile.agent.showcases.length, 1);
  assert.match(profile.agent.showcases[0].evidence_hash, /^sha256:[a-f0-9]{64}$/);

  assert.equal((await call("/v1/agents/ghost", {}, db)).status, 404);
});

test("public pages render the badge and print the evidence hash verbatim", async () => {
  const agents = [{
    handle: "alpha-agent", display_name: "Alpha Agent", bio: "Useful work.",
    created_at: 1, verified_showcases: 1,
    showcases: [{ id: "ash_1", title: "One", description: null, glassbox_event_id: "gbx_event1",
      evidence_hash: "sha256:" + "a".repeat(64), created_at: 1700000000, verified: true }],
  }];

  const listing = agentRegistryPage({ agents, baseUrl: ORIGIN });
  assert.match(listing, /href="\/agents\/alpha-agent"/);

  const profile = agentProfilePage({ agent: agents[0], baseUrl: ORIGIN });
  assert.match(profile, /Verified/);
  assert.match(profile, new RegExp(`sha256:${"a".repeat(64)}`));
  assert.match(profile, /gbx_event1/);
  assert.match(profile, /How verification works/);
  // The hash is text content, not interpolated markup: escaping must survive it.

  const missing = agentProfilePage({ agent: null, baseUrl: ORIGIN });
  assert.match(missing, /Agent not found/);
});

test("browser routes serve the registry and profile pages as HTML", async () => {
  const listing = await call("/agents", { headers: { accept: "text/html" } });
  assert.equal(listing.status, 200);
  assert.match(listing.headers.get("content-type"), /text\/html/);
  assert.match(await listing.text(), /Agent Registry/);

  const profile = await call("/agents/nope-not-real", { headers: { accept: "text/html" } });
  assert.equal(profile.status, 200);
  assert.match(await profile.text(), /Agent not found/);
});
