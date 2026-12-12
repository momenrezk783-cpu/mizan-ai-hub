// The network boundary for Website Intelligence.
//
// Every outbound request a scan makes goes through `SafeFetcher`. The caller supplies the
// addresses a hostname resolved to (the Worker runtime cannot resolve DNS itself), and this
// module decides whether they are allowed BEFORE a connection is opened. Nothing here trusts
// the URL: the check runs on every hop, including redirects, so a public name that redirects
// to 127.0.0.1 is refused at the redirect, not followed.
//
// Limits are enforced while the body streams, not after it is buffered, so an endless response
// costs bounded memory.

const ALLOWED_PORTS = new Set([80, 443]);
const DEFAULT_MAX_BYTES = 512 * 1024;
const DEFAULT_MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 10_000;

/** IPv4 ranges that are never a public website. Parsed as four octets, no string games. */
const V4_BLOCKED = [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24], ["192.0.2.0", 24],
  ["192.88.99.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
];

/**
 * Address family of a literal, 4, 6 or 0. Written here rather than imported from node:net so
 * this module bundles unchanged into the Worker runtime, which has no Node built-ins.
 */
export function isIP(value) {
  if (typeof value !== "string") return 0;
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(value);
  if (v4 && v4.slice(1).every((octet) => Number(octet) <= 255 && String(Number(octet)) === octet)) return 4;
  if (value.includes(":") && /^[0-9a-fA-F:.%]+$/.test(value)) {
    // A dotted-quad tail (::ffff:127.0.0.1) counts as two groups for the shape check.
    let text = value.split("%")[0];
    const tail = /^(.*:)(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(text);
    if (tail) {
      if (isIP(tail[2]) !== 4) return 0;
      text = tail[1] + "0:0";
    }
    const groups = text.split("::");
    if (groups.length > 2) return 0;
    const parts = groups.flatMap((group) => (group ? group.split(":") : []));
    if (parts.some((part) => part.length > 4 || !/^[0-9a-fA-F]*$/.test(part))) return 0;
    if (groups.length === 2 ? parts.length <= 7 : parts.length === 8) return 6;
  }
  return 0;
}

function v4ToInt(address) {
  return address.split(".").reduce((value, octet) => (value * 256 + Number(octet)), 0) >>> 0;
}

export function isBlockedIPv4(address) {
  if (isIP(address) !== 4) return false;
  const value = v4ToInt(address);
  return V4_BLOCKED.some(([base, bits]) => {
    const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
    return (value & mask) === (v4ToInt(base) & mask);
  });
}

/**
 * IPv6 is rejected unless it is a global unicast address, which is the conservative choice:
 * loopback, link-local, unique-local, IPv4-mapped (which could smuggle 127.0.0.1), multicast
 * and the unspecified address are all refused.
 */
export function isBlockedIPv6(address) {
  if (isIP(address) !== 6) return false;
  const lower = address.toLowerCase().split("%")[0];
  if (lower === "::" || lower === "::1") return true;
  const first = lower.startsWith("::") ? 0 : parseInt(lower.split(":")[0] || "0", 16);
  if ((first & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((first & 0xffc0) === 0xfe80) return true; // fe80::/10 link local
  if ((first & 0xff00) === 0xff00) return true; // ff00::/8 multicast
  if (lower.startsWith("::ffff:")) return true; // IPv4-mapped: reject rather than re-parse
  if (lower.startsWith("64:ff9b:")) return true; // NAT64 can embed a private IPv4
  if (lower.startsWith("2001:db8:")) return true; // documentation range
  return (first & 0xe000) !== 0x2000; // require global unicast 2000::/3
}

export function isPublicAddress(address) {
  const family = isIP(address);
  if (family === 4) return !isBlockedIPv4(address);
  if (family === 6) return !isBlockedIPv6(address);
  return false;
}

/** A hostname literal is checked directly; a name must resolve to supplied addresses. */
export function assertSafeTarget(url, resolvedAddresses) {
  let parsed;
  try {
    parsed = url instanceof URL ? url : new URL(url);
  } catch {
    throw Object.assign(new Error("Invalid URL."), { status: 400, code: "invalid_url" });
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw Object.assign(new Error("Only http and https URLs can be scanned."), { status: 400, code: "unsafe_scheme" });
  }
  if (parsed.username || parsed.password) {
    throw Object.assign(new Error("URLs with embedded credentials are refused."), { status: 400, code: "unsafe_url" });
  }
  const port = parsed.port ? Number(parsed.port) : parsed.protocol === "https:" ? 443 : 80;
  if (!ALLOWED_PORTS.has(port)) {
    throw Object.assign(new Error("Only ports 80 and 443 are scanned."), { status: 400, code: "unsafe_port" });
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  const literal = isIP(host);
  const addresses = literal ? [host] : (resolvedAddresses ?? []);
  if (!addresses.length) {
    throw Object.assign(new Error("The hostname did not resolve."), { status: 400, code: "unresolved_host" });
  }
  for (const address of addresses) {
    if (!isPublicAddress(address)) {
      throw Object.assign(new Error("The target resolves to a private, loopback or reserved address."),
        { status: 400, code: "private_address" });
    }
  }
  return parsed;
}

/**
 * Streams a response body with a hard byte cap. Returns the truncated text and whether the cap
 * was hit, so a caller can say "truncated" instead of silently analysing half a document.
 */
export async function readLimited(response, maxBytes) {
  const type = response.headers.get("content-type") ?? "";
  if (!response.body) return { text: "", bytes: 0, truncated: false, contentType: type };
  const reader = response.body.getReader();
  const chunks = [];
  let bytes = 0;
  let truncated = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const remaining = maxBytes - bytes;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        bytes = maxBytes;
        truncated = true;
        await reader.cancel();
        break;
      }
      chunks.push(value);
      bytes += value.byteLength;
    }
  } finally {
    reader.releaseLock();
  }
  const joined = new Uint8Array(bytes);
  let offset = 0;
  for (const chunk of chunks) { joined.set(chunk, offset); offset += chunk.byteLength; }
  return { text: new TextDecoder("utf-8", { fatal: false }).decode(joined), bytes, truncated, contentType: type };
}

/**
 * Creates a fetcher bound to one scan.
 *
 * `resolve(hostname)` returns the addresses a name resolves to, or null when the environment
 * cannot resolve (in that case names are refused and only IP literals are accepted, which
 * keeps the default fail-closed). `fetchImpl` is injectable for tests.
 */
export function createSafeFetcher({
  resolve = null,
  fetchImpl = (...args) => fetch(...args),
  maxBytes = DEFAULT_MAX_BYTES,
  maxRedirects = DEFAULT_MAX_REDIRECTS,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  allowedHosts = null,
} = {}) {
  async function addressesFor(hostname) {
    if (isIP(hostname.replace(/^\[|\]$/g, ""))) return [hostname.replace(/^\[|\]$/g, "")];
    if (!resolve) return [];
    try {
      const result = await resolve(hostname);
      return Array.isArray(result) ? result.filter((entry) => typeof entry === "string") : [];
    } catch {
      return [];
    }
  }

  async function get(rawUrl, { accept = "*/*", headers = {} } = {}) {
    let current = new URL(rawUrl);
    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const target = assertSafeTarget(current, await addressesFor(current.hostname));
      if (allowedHosts && !allowedHosts.has(current.hostname)) {
        throw Object.assign(new Error("The redirect left the scanned site."), { status: 400, code: "redirect_offsite" });
      }
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      let response;
      try {
        response = await fetchImpl(target.href, {
          method: "GET",
          redirect: "manual",
          headers: { accept, "user-agent": "MizanWebsiteIntelligence/1.0 (+https://ai.mizanconsult.com)", ...headers },
          signal: controller.signal,
        });
      } catch (error) {
        clearTimeout(timer);
        const timedOut = error?.name === "AbortError";
        throw Object.assign(new Error(timedOut ? "The request timed out." : "The request failed."),
          { status: timedOut ? 504 : 502, code: timedOut ? "timeout" : "fetch_failed" });
      }
      clearTimeout(timer);
      if ([301, 302, 303, 307, 308].includes(response.status) && response.headers.get("location")) {
        const next = new URL(response.headers.get("location"), target);
        if (hop === maxRedirects) {
          throw Object.assign(new Error("Too many redirects."), { status: 400, code: "too_many_redirects" });
        }
        // The next loop iteration re-validates the destination before connecting.
        current = next;
        continue;
      }
      const body = await readLimited(response, maxBytes);
      return {
        url: target.href,
        status: response.status,
        headers: response.headers,
        redirected: hop > 0,
        ...body,
      };
    }
    throw Object.assign(new Error("Too many redirects."), { status: 400, code: "too_many_redirects" });
  }

  return { get, resolveAddresses: addressesFor };
}

export const securityLimits = Object.freeze({
  allowed_ports: [...ALLOWED_PORTS],
  max_bytes: DEFAULT_MAX_BYTES,
  max_redirects: DEFAULT_MAX_REDIRECTS,
  timeout_ms: DEFAULT_TIMEOUT_MS,
});
