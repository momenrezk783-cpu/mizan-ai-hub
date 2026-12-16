import test from "node:test";
import assert from "node:assert/strict";
import {
  INTEGRATION_APPS, INTEGRATION_CATALOG, appById, appForTool, appForToolkit, canonicalAppId,
  isToolAllowed, operationEffect,
} from "../src/integrations/catalog.js";

const EXPECTED = [
  "gmail", "googlesheets", "googledrive", "github", "telegram",
  "whatsapp", "facebook", "instagram",
  "zohocrm", "zohodesk", "zohobookings", "zohobooks", "zohobilling", "zohomail",
];
const AUTH = new Set(["oauth2", "api_key", "oauth2_or_api_key"]);

test("catalog registers every requested integration under one stable id", () => {
  assert.deepEqual([...INTEGRATION_APPS], EXPECTED);
  for (const id of INTEGRATION_APPS) {
    const app = INTEGRATION_CATALOG[id];
    assert.equal(app.id, id);
    assert.ok(app.name.length > 0, id + " name");
    assert.match(app.toolkit, /^[a-z0-9_]+$/, id + " toolkit");
    assert.ok(AUTH.has(app.auth), id + " auth");
    assert.ok(Array.isArray(app.scopes.read) && Array.isArray(app.scopes.write), id + " scopes");
    assert.ok(app.operations.read.length > 0, id + " read operations");
    assert.equal(canonicalAppId(app.id), id);
    assert.equal(canonicalAppId(app.toolkit), id);
    for (const alias of app.aliases) assert.equal(canonicalAppId(alias), id);
  }
  assert.equal(appForToolkit("zoho"), "zohocrm");
  assert.equal(appForTool("ZOHO_BOOKINGS_LIST_APPOINTMENTS"), "zohobookings");
  assert.equal(appForTool("ZOHO_BOOKINGS_CREATE_APPOINTMENT"), "zohobookings");
  assert.equal(appForTool("UNKNOWN_TOOL"), null);
  assert.equal(appById("zohocrm").toolkit, "zoho");
});

test("toolkit slugs and aliases resolve to exactly one app", () => {
  const seen = new Map();
  for (const id of INTEGRATION_APPS) {
    const app = INTEGRATION_CATALOG[id];
    for (const key of [app.toolkit, ...app.aliases].map((value) => value.toLowerCase())) {
      assert.equal(seen.get(key) ?? id, id, key + " is ambiguous");
      seen.set(key, id);
    }
  }
});

test("scopes are least-privilege: no ALL or wildcard grants", () => {
  for (const id of INTEGRATION_APPS) {
    const app = INTEGRATION_CATALOG[id];
    for (const scope of [...app.scopes.read, ...app.scopes.write]) {
      assert.doesNotMatch(scope, /\.ALL$|(^|\.)\*$/, id + " scope " + scope);
    }
  }
  const crm = INTEGRATION_CATALOG.zohocrm;
  assert.ok(crm.scopes.read.includes("ZohoCRM.modules.READ"));
  assert.ok(!crm.scopes.read.some((scope) => scope.includes(".ALL")));
  const github = INTEGRATION_CATALOG.github;
  for (const broad of ["gist", "notifications", "project", "workflow", "codespace"]) {
    assert.ok(!github.scopes.write.includes(broad), "GitHub should not request " + broad);
  }
  assert.ok(INTEGRATION_CATALOG.gmail.scopes.read.includes("gmail.readonly"));
  assert.ok(INTEGRATION_CATALOG.googlesheets.scopes.read.includes("spreadsheets.readonly"));
});

test("every writable app declares writes and every read-only app declares none", () => {
  for (const id of INTEGRATION_APPS) {
    const app = INTEGRATION_CATALOG[id];
    if (app.readOnly) {
      assert.equal(app.operations.write.length, 0, id + " write operations");
      assert.equal(app.scopes.write.length, 0, id + " write scopes");
    } else {
      assert.ok(app.operations.write.length > 0, id + " write operations");
      if (app.auth === "api_key") {
        // API-key providers such as Telegram have no OAuth scope list.
        assert.equal(app.scopes.write.length, 0, id + " write scopes");
      } else {
        assert.ok(app.scopes.write.length > 0, id + " write scopes");
      }
    }
  }
});

test("Zoho Bookings is read-only and fails closed for every mutating tool", () => {
  const bookings = INTEGRATION_CATALOG.zohobookings;
  assert.equal(bookings.readOnly, true);
  assert.equal(bookings.toolkit, "zoho_bookings");
  assert.equal(operationEffect("zohobookings", "ZOHO_BOOKINGS_LIST_APPOINTMENTS"), "read");
  assert.equal(operationEffect("zohobookings", "ZOHO_BOOKINGS_GET_APPOINTMENT"), "read");
  assert.equal(isToolAllowed("zohobookings", "ZOHO_BOOKINGS_LIST_APPOINTMENTS"), true);
  assert.equal(isToolAllowed("zohobookings", "ZOHO_BOOKINGS_CREATE_APPOINTMENT"), false);
  assert.equal(isToolAllowed("zohobookings", "ZOHO_BOOKINGS_UNKNOWN"), false);
  assert.equal(operationEffect("zohobookings", "ZOHO_BOOKINGS_CREATE_APPOINTMENT"), "write");
  assert.ok(bookings.scopeNotes.some((note) => note.includes("read-only")));
});

test("known operations are classified and unknown operations fail closed", () => {
  assert.equal(operationEffect("zohocrm", "ZOHO_SEARCH_CONTACTS"), "read");
  assert.equal(operationEffect("zohocrm", "ZOHO_CREATE_CONTACT"), "write");
  assert.equal(isToolAllowed("zohocrm", "ZOHO_CREATE_CONTACT"), true);
  assert.equal(operationEffect("zohocrm", "ZOHO_DELETE_RECORD"), "unknown");
  assert.equal(isToolAllowed("zohocrm", "ZOHO_DELETE_RECORD"), false);
  assert.equal(isToolAllowed("unknown", "ANY_TOOL"), false);
  assert.equal(appById("unknown"), null);
});
