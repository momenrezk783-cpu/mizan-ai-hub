import test from "node:test";
import assert from "node:assert/strict";
import { createSchemaCache, validateArguments } from "../src/integrations/zoho-mcp/schema.js";

// A schema in the same nesting mizan-zoho-server publishes for executeTool.
function billingReportSchema(enumValues) {
  return {
    type: "object",
    properties: {
      body: {
        type: "object",
        properties: {
          arguments: {
            type: "object",
            properties: {
              query_params: {
                type: "object",
                required: ["organization_id", "page", "per_page", "filter_by"],
                properties: {
                  organization_id: { type: "string" },
                  page: { type: "integer" },
                  per_page: { type: "integer" },
                  filter_by: { type: "string", enum: enumValues },
                },
              },
            },
          },
        },
      },
    },
  };
}

const FILTERS = ["CancelledDate.Today", "CancelledDate.ThisMonth", "CancelledDate.ThisYear"];

test("a schema-valid argument set passes validation", () => {
  const problems = validateArguments(billingReportSchema(FILTERS), {
    query_params: { organization_id: "60000000001", page: 1, per_page: 1, filter_by: "CancelledDate.ThisMonth" },
  });
  assert.deepEqual(problems, []);
});

test("missing required parameters are reported by name", () => {
  const problems = validateArguments(billingReportSchema(FILTERS), { query_params: { page: 1 } });
  assert.ok(problems.some((p) => p.includes('"organization_id"')));
  assert.ok(problems.some((p) => p.includes('"filter_by"')));
});

test("an enum value outside the schema is rejected with the allowed values", () => {
  const problems = validateArguments(billingReportSchema(FILTERS), {
    query_params: { organization_id: "60000000001", page: 1, per_page: 1, filter_by: "Status.All" },
  });
  assert.equal(problems.length, 1);
  assert.ok(problems[0].includes("CancelledDate.ThisYear"));
  assert.ok(problems[0].includes("Status.All"));
});

test("the allowed filter set comes from the schema, not from a hardcoded value", () => {
  // A different server could publish a different enum; validation follows it.
  const other = ["Status.All", "Status.Active"];
  const problems = validateArguments(billingReportSchema(other), {
    query_params: { organization_id: "60000000001", page: 1, per_page: 1, filter_by: "CancelledDate.ThisYear" },
  });
  assert.equal(problems.length, 1);
  assert.ok(problems[0].includes("Status.All"));
});

test("wrong primitive types are rejected", () => {
  const problems = validateArguments(billingReportSchema(FILTERS), {
    query_params: { organization_id: "60000000001", page: "1", per_page: 1, filter_by: "CancelledDate.Today" },
  });
  assert.ok(problems.some((p) => p.includes("page must be integer")));
});

test("a flat schema (query_params at the top level) is validated too", () => {
  const flat = { type: "object", properties: { query_params: {
    type: "object", required: ["organization_id", "filter_by"],
    properties: { organization_id: { type: "string" }, filter_by: { type: "string", enum: ["CancelledDate.ThisYear"] } } } } };
  assert.deepEqual(validateArguments(flat, { query_params: { organization_id: "60000000001", filter_by: "CancelledDate.ThisYear" } }), []);
  assert.equal(validateArguments(flat, { query_params: { organization_id: "60000000001", filter_by: "bad" } }).length, 1);
});

test("a schema is cached after one fetch and refreshed only when asked", async () => {
  let loads = 0;
  const cache = createSchemaCache({ load: async (service, tool) => { loads++; return { inputSchema: { type: "object" } }; } });
  await cache.get("ZohoCRM", "ZohoCRM_getRecords");
  await cache.get("ZohoCRM", "ZohoCRM_getRecords");
  assert.equal(loads, 1);
  await cache.get("ZohoCRM", "ZohoCRM_getRecords", { refresh: true });
  assert.equal(loads, 2);
});

test("a failed schema fetch is not cached and surfaces as schema_unavailable", async () => {
  let loads = 0;
  const cache = createSchemaCache({ load: async () => { loads++; return null; } });
  await assert.rejects(cache.get("ZohoBooks", "ZohoBooks_list_invoices"), (error) => error.code === "schema_unavailable");
  await assert.rejects(cache.get("ZohoBooks", "ZohoBooks_list_invoices"), (error) => error.code === "schema_unavailable");
  // retried on the second call because the failure was never cached
  assert.equal(loads, 2);
  assert.equal(cache.has("ZohoBooks", "ZohoBooks_list_invoices"), false);
});
