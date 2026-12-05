import { DatabaseSync } from "node:sqlite";
import { once } from "node:events";
import { createServer } from "node:http";
import { Readable } from "node:stream";
import worker from "../src/index.js";

export async function sqlitePreview({ port, bindings }) {
  const sql = new DatabaseSync(":memory:");
  const runStatement = Symbol("runStatement");
  const db = {
    prepare(query) {
      const statement = sql.prepare(query);
      const bind = (...params) => ({
        async first() { return statement.get(...params) ?? null; },
        async all() { return { results: statement.all(...params) }; },
        async run() { return this[runStatement](); },
        [runStatement]() { return { meta: statement.run(...params) }; },
        bind,
      });
      return bind();
    },
    async batch(statements) {
      sql.exec("BEGIN");
      try {
        const results = statements.map((statement) => statement[runStatement]());
        sql.exec("COMMIT");
        return results;
      } catch (error) {
        sql.exec("ROLLBACK");
        throw error;
      }
    },
  };

  const server = createServer(async (incoming, outgoing) => {
    try {
      const request = new Request("http://" + incoming.headers.host + incoming.url, {
        method: incoming.method, headers: incoming.headers,
        ...(["GET", "HEAD"].includes(incoming.method) ? {} :
          { body: Readable.toWeb(incoming), duplex: "half" }),
      });
      const response = await worker.fetch(request, { ...bindings, DB: db }, {
        waitUntil(promise) { promise.catch(console.error); },
      });
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
      else outgoing.end();
    } catch {
      outgoing.writeHead(500).end();
    }
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const origin = "http://127.0.0.1:" + server.address().port;
  const runtime = {
    ready: Promise.resolve(new URL(origin)),
    getD1Database: async () => db,
    dispatchFetch: (url, init) => fetch(url, init),
    async dispose() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
      sql.close();
    },
  };
  return runtime;
}
