// Per-product organization discovery for the Zoho MCP provider.
//
// Zoho Books and Zoho Billing each own their organization list, and the two lists are not
// the same: a Books organization id is not a Billing organization id. This module discovers
// each product's organizations through that product's own MCP operation and keeps the
// results separate per product and per connection scope.
//
// The organization a request runs under is chosen server-side from the resolved tenant
// connection. Client-supplied arguments can never select it: an organization id is taken
// only from the discovered context, and a conflicting client value is refused rather than
// honoured. Organization ids are never included in an error message or evidence.

import { fail } from "../../lib/http.js";

// Product-specific discovery operations, verified against the connected server. Each is a
// read; none creates or changes anything.
export const ORGANIZATION_SOURCES = Object.freeze({
  ZohoBooks: Object.freeze({ tool: "ZohoBooks_list_organizations", extract: (data) => data?.organizations ?? data?.data ?? [] }),
  ZohoBilling: Object.freeze({ tool: "ZohoBilling_List_all_Organizations", extract: (data) => data?.organizations ?? data?.data ?? [] }),
  ZohoMail: Object.freeze({ tool: "ZohoMail_list_accounts", extract: (data) => {
    const primary = data?.data?.primaryAccount ?? data?.primaryAccount;
    const accounts = data?.data?.accounts ?? data?.accounts ?? [];
    return primary ? [primary, ...accounts] : accounts;
  } }),
});

// Some tools are organization-scoped even though their product has no organization list.
// They borrow the organization from the product that does own it, at the service level.
const ORGANIZATION_ALIASES = Object.freeze({ ZohoBilling: "ZohoBilling" });

// Mail addresses its mailbox by accountId rather than an organization. It is resolved the
// same way: from the connection, never from the caller.
const MAIL_ACCOUNT_SOURCE = Object.freeze({ tool: "ZohoMail_list_accounts", product: "ZohoMail" });

const ORG_ID_PATTERN = /^[A-Za-z0-9_-]{3,64}$/;

function idOf(entry) {
  const id = entry?.organization_id ?? entry?.accountId ?? entry?.id;
  return typeof id === "string" && ORG_ID_PATTERN.test(id) ? id : null;
}

async function callRead(client, service, tool, args) {
  return client.callTool("ZohoMCP_executeTool", { body: { service_name: service, tool_name: tool, arguments: args } });
}

/**
 * Creates the organization resolver. `cache` (optional) is a Map-like store keyed by
 * scope+product; `configured(scope, product)` may return a trusted organization id from
 * deployment configuration, which is preferred over discovery.
 */
export function createOrganizationResolver({ cache = new Map(), configured, includeServices = null } = {}) {
  async function discover(scope, product, client) {
    const source = ORGANIZATION_SOURCES[product];
    if (!source) return [];
    try {
      const result = await callRead(client, product, source.tool, {});
      const list = source.extract(result?.data ?? result);
      const ids = [...new Set((Array.isArray(list) ? list : []).map(idOf).filter(Boolean))];
      if (ids.length > 0) cache.set(scope + "::" + product, Object.freeze(ids));
      return ids;
    } catch {
      // A product whose connection cannot list organizations simply has no context; the
      // capability that needs one reports organization_required instead of a false success.
      return [];
    }
  }

  async function idsFor(scope, product, client) {
    const trusted = configured?.(scope, product);
    if (typeof trusted === "string" && ORG_ID_PATTERN.test(trusted)) return [trusted];
    if (cache.has(scope + "::" + product)) return cache.get(scope + "::" + product);
    return discover(scope, product, client);
  }

  /** Returns the single organization a product-scoped request must use. Values are never surfaced. */
  async function resolve(scope, product, client) {
    const service = ORGANIZATION_ALIASES[product] ?? product;
    const ids = await idsFor(scope, service, client);
    if (ids.length === 0) {
      throw fail(409, "organization_required", "No organization is available for this product on this connection.", { product });
    }
    if (ids.length > 1) {
      throw fail(409, "organization_ambiguous", "This connection has more than one organization; configure the intended one.", { product });
    }
    return ids[0];
  }

  /** The primary mail account id for this connection, or null. Never surfaced in an error. */
  async function resolveMailAccount(scope, client) {
    const trusted = configured?.(scope, MAIL_ACCOUNT_SOURCE.product);
    if (typeof trusted === "string" && ORG_ID_PATTERN.test(trusted)) return trusted;
    const key = scope + "::mail-account";
    if (cache.has(key)) return cache.get(key)[0] ?? null;
    try {
      const result = await callRead(client, "ZohoMail", MAIL_ACCOUNT_SOURCE.tool, {});
      const source = ORGANIZATION_SOURCES.ZohoMail.extract(result?.data ?? result);
      const ids = [...new Set((Array.isArray(source) ? source : []).map(idOf).filter(Boolean))];
      if (ids.length > 0) cache.set(key, Object.freeze(ids));
      return ids[0] ?? null;
    } catch { return null; }
  }

  async function discoverAll(scope, client) {
    const products = includeServices ?? Object.keys(ORGANIZATION_SOURCES);
    const out = {};
    for (const product of products) {
      if (ORGANIZATION_SOURCES[product]) out[product] = Object.freeze({ organizations: (await idsFor(scope, product, client)).length });
    }
    return out;
  }

  return Object.freeze({ resolve, resolveMailAccount, discoverAll, clear: () => cache.clear() });
}
