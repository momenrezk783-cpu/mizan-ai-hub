// Tests for the agent settlement seed: minimal double-signed netting statements.
//
// The chain under test: determinism of the statement hash over the same receipts, the
// netting math in both directions, the two-signature model, and the 404s on unknown
// agents/statements. The line data is never copied — the statements are re-derivable
// summaries, so the fake D1 mirrors the query shapes the seed uses.

import test from "node:test";
import assert from "node:assert/strict";

import worker from "../src/index.js";
import { canonicalJson } from "../src/agents/settlement.js";

const ORIGIN = "https://ai.example.com";
const T0 = 1_767_225_600; // 2026-01-01T00:00:00Z
const DAY = 86400;

/** Minimal in-memory D1 covering only the query shapes the settlement seed uses. */
function fakeDb(seedEvents = []) {
  const events = [...seedEvents];
  const statements = [];
  return {
    _events: events, _statements: statements,
    prepare(sql) {
      return {
        bind(...params) {
          return {
            async first() {
              if (sql.includes("FROM settlement_statements WHERE id")) {
                return statements.find((row) => row.id === params[0]) ?? null;
              }
              return null;
            },
            async all() {
              if (sql.includes("actor_ref IN")) {
                const [start, end, a, b] = params;
                const rows = events
                  .filter((event) => event.created_at >= start && event.created_at < end
                    && (event.actor_ref === a || event.actor_ref === b)
                    && event.resource_units > 0)
                  .sort((x, y) => x.created_at - y.created_at || (x.id < y.id ? -1 : 1));
                return { results: rows };
              }
              if (sql.includes("agent_a = ? OR agent_b = ?")) {
                const rows = statements
                  .filter((row) => row.agent_a === params[0] || row.agent_b === params[0])
                  .sort((x, y) => y.created_at - x.created_at);
                return { results: rows };
              }
              return { results: [] };
            },
            async run() {
              if (sql.startsWith("INSERT INTO settlement_statements")) {
                statements.push({
                  id: params[0], agent_a: params[1], agent_b: params[2],
                  period_start: params[3], period_end: params[4], statement_hash: params[5],
                  signatures: params[6], line_count: params[7], total_units: params[8],
                  created_at: params[9],
                });
              }
              if (sql.startsWith("UPDATE settlement_statements")) {
                const row = statements.find((entry) => entry.id === params[1]);
                if (row) row.signatures = params[0];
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
    ENVIRONMENT: "test", ALLOWED_ORIGINS: "*",
    DB: db,
  };
}

const call = (path, init, database) =>
  worker.fetch(new Request(`${ORIGIN}${path}`, init), env(database ?? fakeDb()), {});

const post = (path, body, database) =>
  call(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, database);

const seedPair = () => fakeDb([
  { id: "gbx_a1", actor_ref: "alpha-agent", resource_units: 40, created_at: T0 + 100, evidence_hash: "sha256:" + "1".repeat(64) },
  { id: "gbx_a2", actor_ref: "alpha-agent", resource_units: 60, created_at: T0 + 200, evidence_hash: null },
  { id: "gbx_b1", actor_ref: "beta-agent", resource_units: 30, created_at: T0 + 300, evidence_hash: null },
  // Out of period and out of pair — must never enter the statement.
  { id: "gbx_old", actor_ref: "alpha-agent", resource_units: 999, created_at: T0 - 10, evidence_hash: null },
  { id: "gbx_c1", actor_ref: "gamma-agent", resource_units: 999, created_at: T0 + 100, evidence_hash: null },
  { id: "gbx_zero", actor_ref: "alpha-agent", resource_units: 0, created_at: T0 + 100, evidence_hash: null },
]);

const build = (database, agentA = "alpha-agent", agentB = "beta-agent") =>
  post("/v1/settlement/statements",
    { agent_a: agentA, agent_b: agentB, period_start: T0, period_end: T0 + DAY }, database);

test("canonical JSON sorts object keys so the encoding is deterministic", () => {
  assert.equal(canonicalJson({ b: 1, a: { d: 2, c: [3, { z: 4, y: 5 }] } }),
    '{"a":{"c":[3,{"y":5,"z":4}],"d":2},"b":1}');
});

test("building a statement nets the pair: alpha owes beta 70 units", async () => {
  const db = seedPair();
  const response = await build(db);
  assert.equal(response.status, 201);
  const { statement } = await response.json();
  assert.equal(statement.gross["alpha-agent"], 100);
  assert.equal(statement.gross["beta-agent"], 30);
  assert.equal(statement.net_units, 70);
  assert.deepEqual(statement.net_payable, { debtor: "alpha-agent", creditor: "beta-agent", units: 70 });
  assert.equal(statement.line_count, 3);
  assert.equal(statement.total_units, 130);
  assert.equal(statement.status, "draft");
  // The response carries the auditable line set citing the underlying glassbox events;
  // only the hash and summary are persisted.
  assert.equal(statement.lines.length, 3);
  assert.deepEqual(statement.lines.map((line) => line.event_id), ["gbx_a1", "gbx_a2", "gbx_b1"]);
});

test("reversing the pair swaps the net payable direction and nothing else of substance", async () => {
  const db = seedPair();
  const { statement: ab } = await (await build(db, "alpha-agent", "beta-agent")).json();
  const { statement: ba } = await (await build(db, "beta-agent", "alpha-agent")).json();
  assert.deepEqual(ba.net_payable, { debtor: "alpha-agent", creditor: "beta-agent", units: 70 });
  assert.equal(ba.net_units, ab.net_units);
  assert.equal(ba.total_units, ab.total_units);
});

test("balanced exchange nets to zero and nobody owes anything", async () => {
  const db = fakeDb([
    { id: "gbx_a1", actor_ref: "alpha-agent", resource_units: 50, created_at: T0 + 100, evidence_hash: null },
    { id: "gbx_b1", actor_ref: "beta-agent", resource_units: 50, created_at: T0 + 200, evidence_hash: null },
  ]);
  const { statement } = await (await build(db)).json();
  assert.equal(statement.net_payable, null);
  assert.equal(statement.net_units, 0);
});

test("the same receipts always produce the same statement hash (build determinism)", async () => {
  const first = await (await build(seedPair())).json();
  const second = await (await build(seedPair())).json();
  assert.equal(first.statement.statement_hash, second.statement.statement_hash);
  assert.match(first.statement.statement_hash, /^sha256:[0-9a-f]{64}$/);
});

test("a different period or receipts produce a different hash", async () => {
  const base = await (await build(seedPair())).json();
  const shifted = await (await post("/v1/settlement/statements", {
    agent_a: "alpha-agent", agent_b: "beta-agent",
    period_start: T0 + 1, period_end: T0 + DAY,
  }, seedPair())).json();
  assert.notEqual(base.statement.statement_hash, shifted.statement.statement_hash);
});

test("two distinct signatures flip the statement to double_signed; duplicates and third parties are refused", async () => {
  const db = seedPair();
  const { statement } = await (await build(db)).json();
  const id = statement.id;

  const one = await post(`/v1/settlement/statements/${id}/sign`,
    { signer: "alpha-agent", signature: "sig-alpha" }, db);
  assert.equal(one.status, 200);
  assert.equal((await one.json()).statement.status, "draft");

  const duplicate = await post(`/v1/settlement/statements/${id}/sign`,
    { signer: "alpha-agent", signature: "sig-alpha-again" }, db);
  assert.equal(duplicate.status, 409);

  const two = await post(`/v1/settlement/statements/${id}/sign`,
    { signer: "beta-agent", signature: "sig-beta" }, db);
  const signed = (await two.json()).statement;
  assert.equal(signed.status, "double_signed");
  assert.equal(signed.signatures.length, 2);

  const third = await post(`/v1/settlement/statements/${id}/sign`,
    { signer: "gamma-agent", signature: "sig-gamma" }, db);
  assert.equal(third.status, 409);
});

test("signing or fetching an unknown statement is a 404", async () => {
  const sign = await post("/v1/settlement/statements/sst_missing/sign",
    { signer: "alpha-agent", signature: "sig" }, fakeDb());
  assert.equal(sign.status, 404);
  const get = await call("/v1/settlement/statements/sst_missing", {}, fakeDb());
  assert.equal(get.status, 404);
});

test("invalid input is a 400: same agents, inverted period, missing signer", async () => {
  const same = await build(seedPair(), "alpha-agent", "alpha-agent");
  assert.equal(same.status, 400);
  const inverted = await post("/v1/settlement/statements", {
    agent_a: "alpha-agent", agent_b: "beta-agent",
    period_start: T0 + DAY, period_end: T0,
  }, seedPair());
  assert.equal(inverted.status, 400);
  const db = seedPair();
  const { statement } = await (await build(db)).json();
  const noSigner = await post(`/v1/settlement/statements/${statement.id}/sign`,
    { signature: "sig" }, db);
  assert.equal(noSigner.status, 400);
});

test("listing filters by agent and GET returns the signed statement with derived status", async () => {
  const db = seedPair();
  const { statement } = await (await build(db)).json();
  await post(`/v1/settlement/statements/${statement.id}/sign`,
    { signer: "alpha-agent", signature: "sig-alpha" }, db);
  await post(`/v1/settlement/statements/${statement.id}/sign`,
    { signer: "beta-agent", signature: "sig-beta" }, db);

  const listed = await call("/v1/settlement/statements?agent=beta-agent", {}, db);
  assert.equal(listed.status, 200);
  const { statements } = await listed.json();
  assert.equal(statements.length, 1);
  assert.equal(statements[0].status, "double_signed");

  const missingAgent = await call("/v1/settlement/statements", {}, db);
  assert.equal(missingAgent.status, 400);
});
