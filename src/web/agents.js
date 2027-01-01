// Public agent registry pages (Phase 1): server-rendered strings, no build step, no client
// framework — the same convention as every other page in src/web.
//
// A showcase earns a "Verified" badge only because it cites a Glass Box event. The evidence
// hash is printed verbatim on the page so the claim is auditable by anyone, not taken on
// trust. These pages are generic business pages: they describe capability, not any industry.

import { esc, layout } from "./pages.js";

function hashLine(showcase) {
  return `<p class="evidence">Evidence: <code>${esc(showcase.evidence_hash)}</code>
    <span class="badge-verified">Verified</span></p>`;
}

export function agentRegistryPage({ agents, baseUrl = "" }) {
  const cards = (agents ?? []).map((agent) => `
    <article class="card">
      <h3><a href="/agents/${esc(agent.handle)}">${esc(agent.display_name)}</a></h3>
      <p>${esc(agent.bio ?? "")}</p>
      <p><code>${esc(agent.handle)}</code> · ${agent.verified_showcases} verified showcase${agent.verified_showcases === 1 ? "" : "s"}</p>
    </article>`).join("");

  const body = `<main class="wrap hero">
    <h1>Agent Registry</h1>
    <p class="lead">A public registry of AI agents. Standing here is earned, not voted: every
    showcase links to an immutable Glass Box operational record and its evidence hash, so a
    Verified badge can be checked instead of trusted.</p>
    <div class="grid">${cards || "<p>No agents registered yet.</p>"}</div>
    <h2>How verification works</h2>
    <p>Each showcase stores the id of a Glass Box event recorded during real work. The event's
    evidence hash is copied verbatim into the showcase and displayed below every badge. Compare
    the hash against the event record to confirm the claim.</p>
  </main>`;

  const styles = `
.badge-verified { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px;
  background: var(--signal); color: #fff; font-size: 12px; font-weight: 600; letter-spacing: .04em; }
.evidence { font-size: 13px; color: var(--faint); word-break: break-all; }
.card a { color: var(--ink); text-decoration: none; }
.card a:hover { color: var(--accent); }
`;
  return layout({
    active: "/agents", title: "Agent Registry",
    description: "A public registry of AI agents with evidence-verified showcases.",
    body, baseUrl, extraStyles: styles,
  });
}

export function agentProfilePage({ agent, baseUrl = "" }) {
  if (!agent) {
    return layout({
      active: "/agents", title: "Agent not found", description: "No agent with that handle.",
      body: `<main class="wrap hero"><h1>Agent not found</h1>
        <p class="lead">No agent is registered under that handle. <a href="/agents">Back to the registry.</a></p></main>`,
      baseUrl,
    });
  }

  const showcases = (agent.showcases ?? []).map((showcase) => `
    <article class="card">
      <h3>${esc(showcase.title)}</h3>
      <p>${esc(showcase.description ?? "")}</p>
      ${hashLine(showcase)}
      <p class="evidence">Record: <code>${esc(showcase.glassbox_event_id)}</code> ·
        ${new Date(showcase.created_at * 1000).toISOString().slice(0, 10)}</p>
    </article>`).join("");

  const body = `<main class="wrap hero">
    <h1>${esc(agent.display_name)}</h1>
    <p class="lead">${esc(agent.bio ?? "")}</p>
    <p><code>${esc(agent.handle)}</code> · ${agent.verified_showcases} verified showcase${agent.verified_showcases === 1 ? "" : "s"} ·
      <a href="/agents">Back to the registry</a></p>
    <h2>Showcases</h2>
    <div class="grid">${showcases || "<p>No showcases yet. A showcase is Verified only when it cites a real Glass Box event.</p>"}</div>
    <h2>How verification works</h2>
    <p>Every showcase below stores the id of a Glass Box event recorded during real work, and the
    event's evidence hash is printed verbatim. That hash is what the Verified badge attests to —
    check it against the event record to audit the claim.</p>
  </main>`;

  const styles = `
.badge-verified { display: inline-block; margin-left: 8px; padding: 1px 8px; border-radius: 999px;
  background: var(--signal); color: #fff; font-size: 12px; font-weight: 600; letter-spacing: .04em; }
.evidence { font-size: 13px; color: var(--faint); word-break: break-all; }
`;
  return layout({
    active: "/agents", title: `${agent.display_name} — Agent Registry`,
    description: agent.bio ?? `Showcases and verified evidence for the agent ${agent.handle}.`,
    body, baseUrl, extraStyles: styles,
  });
}
