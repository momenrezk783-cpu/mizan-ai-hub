// Provider-neutral integration contract.
//
// Mizan Core never imports a provider's execution code. A provider declares what it is, where
// it runs, what crosses its boundary and which capabilities it offers; an adapter implements
// those capabilities. A descriptor that claims zero-access or air-gapped operation without
// evidence fails at load time, because such a claim is a security statement, not marketing.

const ID = /^[a-z][a-z0-9-]{1,40}$/;
const MODES = new Set(["mizan-managed", "byoc", "customer-managed-keys", "customer-hosted"]);
const CLOUDS = new Set(["aws", "gcp", "azure"]);
const CAPABILITIES = new Set([
  "list_connections", "connect", "complete_auth", "revoke", "verify_ownership", "execute_tool",
]);

function text(value, field) {
  if (typeof value !== "string" || !value.trim()) throw new TypeError(`integration ${field} is required`);
  return value.trim();
}

function list(value, field) {
  if (!Array.isArray(value)) throw new TypeError(`integration ${field} must be an array`);
  return value.map((entry) => text(entry, field));
}

export function defineIntegrationProvider(manifest) {
  if (!manifest || typeof manifest !== "object") throw new TypeError("integration manifest must be an object");
  if (!ID.test(manifest.id ?? "")) throw new TypeError("integration id must match " + ID);
  if (!Array.isArray(manifest.deploymentModes) || !manifest.deploymentModes.length) {
    throw new TypeError(`integration "${manifest.id}": deploymentModes is required`);
  }
  for (const mode of manifest.deploymentModes) {
    if (!MODES.has(mode)) throw new TypeError(`integration "${manifest.id}": unknown deployment mode ${mode}`);
  }
  const byocClouds = manifest.byocClouds ?? [];
  for (const cloud of byocClouds) {
    if (!CLOUDS.has(cloud)) throw new TypeError(`integration "${manifest.id}": unknown cloud ${cloud}`);
  }
  if (typeof manifest.zeroAccess !== "boolean" || typeof manifest.airGapped !== "boolean") {
    throw new TypeError(`integration "${manifest.id}": zeroAccess and airGapped must be explicit booleans`);
  }
  if (manifest.zeroAccess && !manifest.zeroAccessEvidence) {
    throw new TypeError(`integration "${manifest.id}": a zeroAccess claim requires verifiable evidence`);
  }
  if (manifest.airGapped && !manifest.airGappedEvidence) {
    throw new TypeError(`integration "${manifest.id}": an airGapped claim requires verifiable evidence`);
  }
  const capabilities = manifest.capabilities ?? [];
  for (const capability of capabilities) {
    if (!CAPABILITIES.has(capability)) {
      throw new TypeError(`integration "${manifest.id}": unknown capability ${capability}`);
    }
  }
  const dependencies = (manifest.mandatoryDependencies ?? []).map((entry) => ({
    service: text(entry?.service, "dependency.service"),
    purpose: text(entry?.purpose, "dependency.purpose"),
    data: text(entry?.data, "dependency.data"),
    mandatory: entry?.mandatory !== false,
  }));
  const flows = (manifest.crossBoundaryFlows ?? []).map((entry) => ({
    destination: text(entry?.destination, "flow.destination"),
    data: text(entry?.data, "flow.data"),
    when: text(entry?.when, "flow.when"),
  }));
  return Object.freeze({
    id: manifest.id,
    name: text(manifest.name, "name"),
    kind: "integration-infrastructure",
    deploymentModes: Object.freeze([...manifest.deploymentModes]),
    byocClouds: Object.freeze([...byocClouds]),
    customerManagedKeys: manifest.customerManagedKeys === true,
    credentialCustody: text(manifest.credentialCustody, "credentialCustody"),
    zeroAccess: manifest.zeroAccess,
    airGapped: manifest.airGapped,
    supportAccess: Object.freeze({
      possible: manifest.supportAccess?.possible !== false,
      customerApproval: manifest.supportAccess?.customerApproval !== false,
      note: manifest.supportAccess?.note ? text(manifest.supportAccess.note, "supportAccess.note") : null,
    }),
    capabilities: Object.freeze([...capabilities]),
    mandatoryDependencies: Object.freeze(dependencies),
    crossBoundaryFlows: Object.freeze(flows),
    ...(manifest.notes ? { notes: list(manifest.notes, "notes") } : {}),
  });
}

const ADAPTER_METHODS = Object.freeze([
  "configuredApps", "userRef", "isOwned", "safeLink", "list", "link", "complete", "get",
  "revoke", "execute",
]);

export function assertAdapter(adapter, descriptor) {
  if (!adapter || typeof adapter !== "object") throw new TypeError("integration adapter must be an object");
  for (const method of ADAPTER_METHODS) {
    if (typeof adapter[method] !== "function") {
      throw new TypeError(`integration "${descriptor.id}" adapter is missing ${method}()`);
    }
  }
  return adapter;
}
