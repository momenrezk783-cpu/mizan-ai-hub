// DNS resolution for the scanner's address check.
//
// The Worker runtime cannot perform raw DNS lookups, so the production resolver asks a
// DNS-over-HTTPS JSON endpoint (Cloudflare's public resolver by default) via the platform
// fetch. The addresses it returns are what the SSRF check validates before any connection to
// the target is opened.
//
// This reduces, but does not by itself eliminate, rebinding: the target connection's own
// address is not observable from JavaScript. Deployments that need a hard guarantee should
// put the scanner behind an egress control (see docs/website-intelligence.md).

const DOH_ENDPOINT = "https://cloudflare-dns.com/dns-query";

/** Returns a resolver(hostname) -> string[] bound to a fetch implementation. */
export function createDohResolver({ fetchImpl = (...args) => fetch(...args), endpoint = DOH_ENDPOINT } = {}) {
  return async function resolve(hostname) {
    const name = String(hostname).replace(/^\[|\]$/g, "");
    const query = async (type) => {
      const url = new URL(endpoint);
      url.searchParams.set("name", name);
      url.searchParams.set("type", type);
      const response = await fetchImpl(url.href, { headers: { accept: "application/dns-json" }, redirect: "error" });
      if (!response.ok) return [];
      const body = await response.json();
      return (body?.Answer ?? []).filter((answer) => answer.type === 1 || answer.type === 28)
        .map((answer) => String(answer.data));
    };
    const [a, aaaa] = await Promise.all([query("A"), query("AAAA")]);
    return [...a, ...aaaa];
  };
}
