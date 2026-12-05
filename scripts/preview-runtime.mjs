import { build } from "esbuild";
import { readFile, readdir } from "node:fs/promises";
import { Miniflare } from "miniflare";

export function previewBackend() {
  const musl = process.platform === "linux" && !process.report.getReport().header.glibcVersionRuntime;
  return process.env.MIZAN_PREVIEW_RUNTIME || (musl && Number(process.versions.node.split(".")[0]) >= 22
    ? "sqlite" : "workerd");
}

export async function previewRuntime({ port = 0, bindings = {} } = {}) {
  const root = new URL("../", import.meta.url);
  const localBindings = {
    ENVIRONMENT: "local-preview",
    COMMERCIAL_MODE: "fixture",
    DEFAULT_AI_MODEL: "mizan-fixture",
    API_KEY_PEPPER: "local-fixture-key-pepper",
    ADMIN_TOKEN: "local-fixture-admin",
    FIXTURE_WEBHOOK_SECRET: "local-fixture-webhook",
    ...bindings,
  };
  const runtime = previewBackend() === "sqlite"
    ? await (await import("./sqlite-preview.mjs")).sqlitePreview({ port, bindings: localBindings })
    : await workerdPreview(root, port, localBindings);
  try {
    const db = await runtime.getD1Database("DB");
    const dir = new URL("migrations/", root);
    for (const filename of (await readdir(dir)).filter((name) => name.endsWith(".sql")).sort()) {
      // The real SQLite engine parses each entire migration, including trigger bodies.
      const sql = await readFile(new URL(filename, dir), "utf8");
      for (const statement of statements(sql)) await db.prepare(statement).run();
    }
    return { runtime, db, bindings: localBindings, origin: (await runtime.ready).origin };
  } catch (error) {
    await runtime.dispose();
    throw error;
  }
}

async function workerdPreview(root, port, bindings) {
  const { outputFiles } = await build({
    entryPoints: [new URL("src/index.js", root).pathname],
    bundle: true, write: false, format: "esm", platform: "browser",
    logLevel: "silent",
  });
  return new Miniflare({
    script: outputFiles[0].text, modules: true, compatibilityDate: "2025-01-01",
    host: "127.0.0.1", port, bindings,
    d1Databases: { DB: "mizan-isolated-local-preview" },
  });
}

function statements(sql) {
  const result = [];
  let lines = [];
  let trigger = false;
  for (const line of sql.split("\n")) {
    if (!lines.length && (!line.trim() || line.trimStart().startsWith("--"))) continue;
    if (!lines.length) trigger = line.startsWith("CREATE TRIGGER ");
    lines.push(line);
    if (trigger ? line === "END;" : line.trimEnd().endsWith(";")) {
      result.push(lines.join("\n"));
      lines = [];
    }
  }
  if (lines.length) throw new Error("Incomplete migration statement");
  return result;
}
