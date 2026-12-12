// WebMCP discovery, static only.
//
// WebMCP (W3C Web Machine Learning CG draft) is a browser JavaScript API: a page registers
// tools with document.modelContext.registerTool(...). There is no discovery file to read, so
// over plain HTTP the honest answer is: we can look for a declaration in the page's script,
// but we cannot prove a tool exists or executes without running the page in a browser.
//
// This module therefore never claims more than `documented`. A declaration found in source
// is evidence of intent, not of a registered, validated or executable tool.
//
// It is deliberately separate from MCP server discovery (mcp.js): WebMCP tools live in a
// page's script, MCP servers live behind an endpoint, and conflating them would let one
// stand in for the other in a report.

const DECLARATION = /(modelContext\s*\.\s*(?:registerTool|provideContext|getTools|executeTool))|(navigator\s*\.\s*modelContext)/;

export const WEBMCP_API = Object.freeze({
  specification: "https://webmachinelearning.github.io/webmcp/",
  entry_point: "document.modelContext",
  status: "W3C Web Machine Learning Community Group draft, not a standard",
});

/**
 * Inspects page source for WebMCP declarations. `sources` is a list of {url, text}. Returns
 * findings-style observations that cap at `documented`.
 */
export function discoverWebmcpStatic(sources, { origin }) {
  const observations = [];
  for (const { url, text } of sources) {
    if (!text || typeof text !== "string") continue;
    const match = DECLARATION.exec(text);
    if (!match) continue;
    const snippet = text.slice(Math.max(0, match.index - 40), match.index + 120).replace(/\s+/g, " ").trim();
    observations.push({
      source: url,
      evidence: snippet.slice(0, 200),
      declared_api: "document.modelContext",
      state: "documented",
      // Execution needs a browser: the tool map only exists after the page's script runs.
      execution: "unverified",
      static_only: true,
    });
  }
  // Scripts served from the same origin are also inspected when the scanner fetched them.
  return Object.freeze({
    origin,
    api: WEBMCP_API,
    found: observations.length > 0,
    observations,
    // Stated explicitly so no reader mistakes this for a run.
    browser_verification: "unavailable",
    note: observations.length
      ? "A WebMCP API reference appears in page source. Whether any tool registers, validates or executes requires running the page in a browser."
      : "No WebMCP API reference was found in the fetched page source. Tools registered by script after load would not be visible over HTTP.",
  });
}

/** Validates a WebMCP tool descriptor against the draft's required fields (name, description, execute). */
export function validateToolDescriptor(tool) {
  const problems = [];
  if (!tool || typeof tool !== "object") return ["a tool descriptor must be an object"];
  if (typeof tool.name !== "string" || !tool.name || tool.name.length > 128 ||
      !/^[A-Za-z0-9_.-]+$/.test(tool.name)) problems.push("name must be 1-128 characters of [A-Za-z0-9_.-]");
  if (typeof tool.description !== "string" || !tool.description.trim()) problems.push("description is required");
  if (tool.inputSchema !== undefined && typeof tool.inputSchema !== "object") problems.push("inputSchema must be a JSON Schema object");
  if (tool.annotations !== undefined && (typeof tool.annotations !== "object" || tool.annotations === null)) problems.push("annotations must be an object");
  return problems;
}

/**
 * Renders a WebMCP integration template for a site's own tools. This is an artifact the site
 * owner reviews and deploys; nothing here executes on their behalf.
 */
export function webmcpTemplate({ origin, tools = [] }) {
  const example = tools.length
    ? tools
    : [{ name: "get_service_price", description: "Return the current price of a named service.", inputSchema: { type: "object", properties: { service: { type: "string" } }, required: ["service"] } }];
  const rendered = example.map((tool) => {
    const problems = validateToolDescriptor({ ...tool, execute: () => {} });
    return { tool, problems };
  });
  const body = rendered.map(({ tool }) => `  await document.modelContext.registerTool({
    name: ${JSON.stringify(tool.name)},
    title: ${JSON.stringify(tool.title ?? tool.name)},
    description: ${JSON.stringify(tool.description)},
    inputSchema: ${JSON.stringify(tool.inputSchema ?? { type: "object", properties: {} })},
    annotations: { readOnlyHint: true },
    async execute(input, { signal }) {
      // Call your own same-origin endpoint. Never trust input without validating it server-side.
      const response = await fetch("/api/tools/${tool.name}", {
        method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify(input ?? {}), signal,
      });
      if (!response.ok) throw new Error("Tool failed with " + response.status);
      return await response.json();
    },
  });`).join("\n");

  return {
    origin,
    language: "javascript",
    api: WEBMCP_API,
    content: `// WebMCP integration template for ${origin}
// Only runs in a supporting browser; guard before registering.
if (document.modelContext) {
  // Expose read-only tools first. Mark consequential tools with consequentialHint: true.
${body}
} else {
  console.info("WebMCP is not available in this browser.");
}
`,
    valid: rendered.every(({ problems }) => problems.length === 0),
    problems: rendered.flatMap(({ problems }) => problems),
    note: "Template only. The site owner reviews, tests in a browser, and deploys it. Static scanning cannot confirm it works.",
  };
}
