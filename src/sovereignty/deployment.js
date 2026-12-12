// Deployment choices and their honest boundaries.
//
// No option is advertised as zero-access or air-gapped. BYOC and customer key custody stay
// unavailable until commercial terms and customer deployment requirements are approved.

import { fail } from "../lib/http.js";

export const DEPLOYMENT_MODES = Object.freeze({
  "mizan-managed": Object.freeze({
    id: "mizan-managed",
    name: "Mizan-managed integrations",
    summary: "Mizan operates AI Hub and the integration provider's cloud deployment.",
    integrationInfrastructure: "Composio Cloud (or another approved integration provider)",
    keyCustody: "provider-managed",
    zeroAccess: false,
    airGapped: false,
    responsibilities: Object.freeze({
      mizan: ["Operate the Hub, tenant identity, grants, receipts and Glass Box metadata",
        "Enforce tenant and tool scoping in the integration path"],
      customer: ["Authorize each integration with its own provider account",
        "Revoke provider consent and local grants when access is no longer wanted"],
      provider: ["Host connected accounts, encrypted credentials, logs and the tool runtime"],
    }),
    pricingDependencies: ["Integration provider subscription", "Inference usage"],
    limitations: [
      "The integration provider holds encrypted credentials and decrypts them to execute tools.",
      "Mizan holds a project API key that can administer connected accounts unless a narrower credential is agreed.",
      "Support access at the provider follows the provider's controls.",
    ],
  }),
  byoc: Object.freeze({
    id: "byoc",
    name: "Enterprise BYOC",
    summary: "The integration provider runs in a cloud account the customer owns.",
    integrationInfrastructure: "Composio BYOC on AWS, Google Cloud or Azure",
    keyCustody: "customer-managed",
    zeroAccess: false,
    airGapped: false,
    responsibilities: Object.freeze({
      mizan: ["Operate the Hub and the customer experience", "Hold and exercise only the integration credential agreed with the customer"],
      customer: ["Own the cloud account, IAM, network, approvals and bill",
        "Create its own OAuth apps and approve every release and support session"],
      provider: ["Deploy and operate the integration software in the customer account",
        "Request releases and support sessions that the customer approves"],
    }),
    pricingDependencies: ["Enterprise BYOC agreement", "Customer cloud consumption", "Possible support fee"],
    limitations: [
      "Not air-gapped: provider APIs, the release registry, Temporal Cloud for background jobs and optionally external search models are still reached over the network.",
      "The integration provider still decrypts credentials in memory to execute tools.",
      "Customer cloud administrators can read the deployment's secrets.",
      "An approved support shell can reach credentials; support access can be turned off at install.",
      "Mizan still receives tool results unless the customer hosts the execution path as well.",
    ],
  }),
  "customer-managed-keys": Object.freeze({
    id: "customer-managed-keys",
    name: "Customer-managed keys",
    summary: "The integration deployment stays with the provider; credential decryption moves to a proxy in the customer cloud.",
    integrationInfrastructure: "Composio Cloud with a customer-cloud key proxy",
    keyCustody: "customer-managed",
    zeroAccess: false,
    airGapped: false,
    responsibilities: Object.freeze({
      mizan: ["Operate the Hub", "Document which data is still processed outside the customer cloud"],
      customer: ["Operate the key proxy and its cloud account", "Own key rotation, availability and recovery"],
      provider: ["Operate the integration cloud", "Use the proxy for credential decryption where supported"],
    }),
    pricingDependencies: ["Enterprise agreement", "Customer cloud consumption for the proxy"],
    limitations: [
      "This is not BYOC: connected accounts, metadata and the tool runtime remain in the provider cloud.",
      "It reduces one access path; it does not make the deployment operator-blind by guarantee.",
      "Where a feature does not support the proxy, the limitation must be stated before purchase.",
    ],
  }),
  "customer-hosted": Object.freeze({
    id: "customer-hosted",
    name: "Customer-hosted execution (future)",
    summary: "A future option where the execution path runs in the customer's environment.",
    integrationInfrastructure: "Customer-hosted, provider-neutral",
    keyCustody: "customer-hosted",
    zeroAccess: false,
    airGapped: false,
    responsibilities: Object.freeze({
      mizan: ["Provide the Hub control plane and metadata-only Glass Box"],
      customer: ["Operate execution, credentials and keys", "Approve updates and access"],
      provider: ["Provide software or none, depending on the final architecture"],
    }),
    pricingDependencies: ["Not offered", "Requires a separate architecture and commercial approval"],
    limitations: [
      "Not implemented. Listed so the architecture is not mistaken for a shipped capability.",
      "Even a customer-hosted execution path may call external model or provider APIs unless the customer chooses otherwise.",
    ],
  }),
});

const MODE_IDS = new Set(Object.keys(DEPLOYMENT_MODES));
const PROVIDER = /^[a-z][a-z0-9-]{1,40}$/;
const REGION = /^[a-z0-9-]{2,40}$/;
const KEY_CUSTODY = new Set(["provider-managed", "customer-managed", "customer-hosted"]);

export function deploymentOption(id) {
  return DEPLOYMENT_MODES[id] ?? null;
}

/** Whether the commercial flags allow offering an option. Default is no. */
export function deploymentAvailability(env, id) {
  if (id === "mizan-managed") return true;
  if (id === "byoc") return env.BYOC_ENABLED === "true" && env.BYOC_TERMS_APPROVED === "true";
  if (id === "customer-managed-keys") {
    return env.CUSTOMER_MANAGED_KEYS_ENABLED === "true" && env.BYOC_TERMS_APPROVED === "true";
  }
  if (id === "customer-hosted") return env.CUSTOMER_HOSTED_ENABLED === "true";
  return false;
}

/** The integration endpoint actually configured. BYOC requires a customer-controlled host. */
export function integrationEndpoint(env) {
  const raw = env.MIZAN_INTEGRATION_ENDPOINT || env.COMPOSIO_BASE_URL || "https://backend.composio.dev/api/v3.1";
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) {
      return { url: null, host: null, customer_controlled: false };
    }
    return {
      url: url.origin + url.pathname.replace(/\/$/, ""),
      host: url.host,
      customer_controlled: !["backend.composio.dev", "connect.composio.dev"].includes(url.hostname),
    };
  } catch {
    return { url: null, host: null, customer_controlled: false };
  }
}

export function deploymentProfile(env) {
  const mode = MODE_IDS.has(env.MIZAN_DEPLOYMENT_MODE) ? env.MIZAN_DEPLOYMENT_MODE : "mizan-managed";
  return {
    mode,
    provider: PROVIDER.test(env.MIZAN_INTEGRATION_PROVIDER ?? "") ? env.MIZAN_INTEGRATION_PROVIDER : "none",
    region: REGION.test(env.MIZAN_INTEGRATION_REGION ?? "") ? env.MIZAN_INTEGRATION_REGION : null,
    key_custody: KEY_CUSTODY.has(env.MIZAN_KEY_CUSTODY) ? env.MIZAN_KEY_CUSTODY : "provider-managed",
    zero_access: false,
    air_gapped: false,
  };
}

export function publicDeploymentOptions(env) {
  return {
    principle: "AI Freedom. Customer Control. Verifiable Accountability.",
    claims: {
      zero_access: false,
      air_gapped: false,
      note: "No option is advertised as complete zero-access or air-gapped operation. " +
        "Technical dependencies are listed per option.",
    },
    options: Object.values(DEPLOYMENT_MODES).map((option) => ({
      id: option.id,
      name: option.name,
      summary: option.summary,
      integration_infrastructure: option.integrationInfrastructure,
      key_custody: option.keyCustody,
      available: deploymentAvailability(env, option.id),
      zero_access: option.zeroAccess,
      air_gapped: option.airGapped,
      responsibilities: option.responsibilities,
      pricing_dependencies: option.pricingDependencies,
      limitations: option.limitations,
    })),
  };
}

export async function tenantDeployment(db, tenantId, env) {
  const row = await db.prepare(`SELECT tenant_id, mode, provider, region, key_custody, updated_at
    FROM tenant_deployment_profiles WHERE tenant_id = ?`).bind(tenantId).first();
  if (!row) {
    return { tenant_id: tenantId, ...deploymentProfile(env), available: true, updated_at: null };
  }
  return {
    tenant_id: row.tenant_id, mode: row.mode, provider: row.provider, region: row.region,
    key_custody: row.key_custody, zero_access: false, air_gapped: false,
    available: deploymentAvailability(env, row.mode), updated_at: row.updated_at,
  };
}

export async function setTenantDeployment(db, { tenantId, mode, provider, region, keyCustody, glassbox }, env) {
  if (!MODE_IDS.has(mode)) throw fail(400, "invalid_deployment_mode", "Unknown deployment mode.");
  if (!deploymentAvailability(env, mode)) {
    throw fail(409, "deployment_option_unavailable",
      "This deployment option is not available yet. Commercial terms must be approved first.");
  }
  if ((mode === "byoc" || mode === "customer-hosted") && !integrationEndpoint(env).customer_controlled) {
    throw fail(409, "deployment_endpoint_required",
      "Point the integration endpoint at the customer deployment before selecting this mode.");
  }
  if (!PROVIDER.test(provider ?? "")) {
    throw fail(400, "invalid_provider", "Name an integration provider or \"none\".");
  }
  if (region !== undefined && region !== null && !REGION.test(region)) {
    throw fail(400, "invalid_region", "Use a cloud region identifier such as eu-west-1.");
  }
  if (!KEY_CUSTODY.has(keyCustody)) throw fail(400, "invalid_key_custody", "Unknown key custody.");
  const expected = mode === "customer-hosted" ? "customer-hosted"
    : mode === "mizan-managed" ? "provider-managed" : "customer-managed";
  if (keyCustody !== expected) {
    throw fail(400, "key_custody_mismatch", `Key custody for ${mode} must be ${expected}.`);
  }
  await db.prepare(`INSERT INTO tenant_deployment_profiles
    (tenant_id, mode, provider, region, key_custody, updated_at) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET mode = excluded.mode, provider = excluded.provider,
      region = excluded.region, key_custody = excluded.key_custody, updated_at = excluded.updated_at`)
    .bind(tenantId, mode, provider, region ?? null, keyCustody, Math.floor(Date.now() / 1000)).run();
  await glassbox?.record({
    event: "deployment.updated", status: "succeeded", permission_scope: `deployment:${mode}`,
    provider: provider === "none" ? null : provider,
  });
  return tenantDeployment(db, tenantId, env);
}
