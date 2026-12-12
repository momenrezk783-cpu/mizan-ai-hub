// Origin and policy helpers for Website Intelligence.
//
// A scan has exactly one origin. Every subsequent request is checked against it, so a
// sitemap entry, a robots.txt reference or an A2A card cannot walk the scanner onto a
// different site (or an internal one) without passing through the same address check.

import { assertSafeTarget } from "./safe-fetch.js";

/** Accepts a bare domain or a full URL and returns a normalized origin URL. */
export function normalizeTarget(input) {
  if (typeof input !== "string" || !input.trim() || input.length > 2048) {
    throw Object.assign(new Error('Provide a website URL such as "https://example.com".'),
      { status: 400, code: "invalid_target" });
  }
  let text = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) text = "https://" + text;
  let url;
  try {
    url = new URL(text);
  } catch {
    throw Object.assign(new Error("That is not a valid URL."), { status: 400, code: "invalid_target" });
  }
  if (url.username || url.password) {
    throw Object.assign(new Error("URLs with embedded credentials are refused."), { status: 400, code: "unsafe_url" });
  }
  url.hash = "";
  url.search = "";
  // A scan is of one origin: a submitted deep link is reduced to the site it belongs to.
  url.pathname = "/";
  return url;
}

/** Same-origin in scheme, host and port. Case-insensitive host, default port normalized. */
export function sameOrigin(url, origin) {
  try {
    const candidate = new URL(url, origin);
    const base = new URL(origin);
    const port = (u) => u.port || (u.protocol === "https:" ? "443" : u.protocol === "http:" ? "80" : "");
    return candidate.protocol === base.protocol && candidate.hostname.toLowerCase() === base.hostname.toLowerCase() &&
      port(candidate) === port(base);
  } catch {
    return false;
  }
}

export function resolveWithin(origin, reference) {
  try {
    const url = new URL(reference, origin);
    url.hash = "";
    return sameOrigin(url, origin) ? url : null;
  } catch {
    return null;
  }
}

/**
 * Parses robots.txt into groups of (user-agents, allow[], disallow[]). This is a policy
 * signal, never a security boundary: a disallowed path is skipped by a polite scan, but the
 * scanner's SSRF controls do not depend on it, and a site that allows everything is not
 * thereby trusted.
 */
export function parseRobots(text) {
  const groups = [];
  let current = null;
  let lastWasAgent = false;
  for (const rawLine of String(text ?? "").split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, "").trim();
    if (!line) continue;
    const match = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!match) continue;
    const field = match[1].toLowerCase();
    const value = match[2].trim();
    if (field === "user-agent") {
      if (!current || !lastWasAgent) {
        current = { agents: [], allow: [], disallow: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!current) continue;
    if (field === "allow" && value) current.allow.push(value);
    if (field === "disallow" && value) current.disallow.push(value);
  }
  return groups;
}

/** The rules that apply to a named crawler, falling back to "*" when it has no group. */
export function rulesFor(groups, userAgent) {
  const agent = userAgent.toLowerCase();
  const specific = groups.filter((group) => group.agents.some((entry) => entry !== "*" && agent.includes(entry)));
  if (specific.length) return merge(specific);
  return merge(groups.filter((group) => group.agents.includes("*")));
}

function merge(groups) {
  return {
    allow: groups.flatMap((group) => group.allow),
    disallow: groups.flatMap((group) => group.disallow),
  };
}

function longestMatch(patterns, path) {
  let best = -1;
  for (const raw of patterns) {
    const anchored = raw.endsWith("$");
    const pattern = anchored ? raw.slice(0, -1) : raw;
    if (!pattern) continue;
    const target = anchored ? path === pattern || path.startsWith(pattern) && path === pattern : path.startsWith(pattern);
    if (target && pattern.length > best) best = pattern.length;
  }
  return best;
}

/** Most-specific-match wins; Allow wins ties, per RFC 9309. */
export function isAllowed(groups, userAgent, path) {
  const rules = rulesFor(groups, userAgent);
  const allow = longestMatch(rules.allow, path);
  const disallow = longestMatch(rules.disallow, path);
  if (disallow === -1) return true;
  return allow >= disallow;
}

export function sitemapUrls(text) {
  return [...String(text ?? "").matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)].map((match) => match[1]);
}
