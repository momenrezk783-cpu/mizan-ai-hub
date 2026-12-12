// Retention policy and enforcement for metadata Mizan stores.
//
// Customer content is not in this list because Mizan does not persist it: prompts, tool
// arguments, tool results, files and credentials pass through memory only. What remains is
// metadata with a bounded lifetime. Backups and provider-side logs follow the infrastructure
// provider's retention and are disclosed separately.

export const RETENTION_POLICY = Object.freeze({
  glassbox_events: Object.freeze({
    seconds: 365 * 86400,
    description: "Glass Box metadata events are kept for one year.",
  }),
  support_access_grants: Object.freeze({
    seconds: 30 * 86400,
    description: "Support grants are deleted 30 days after expiry. Revocation is immediate.",
  }),
  marketplace_tool_runs: Object.freeze({
    seconds: 180 * 86400,
    description: "Tool receipts (metadata only) are kept for 180 days.",
  }),
  customer_content: Object.freeze({
    seconds: 0,
    description: "Not stored: prompts, messages, tool arguments, tool results, files, OAuth tokens and provider credentials.",
  }),
});

const DAY = 86400;

export async function purgeExpired(db, timestamp = Math.floor(Date.now() / 1000)) {
  const statements = [
    db.prepare("DELETE FROM glassbox_events WHERE created_at < ?")
      .bind(timestamp - RETENTION_POLICY.glassbox_events.seconds),
    db.prepare("DELETE FROM support_access_grants WHERE expires_at < ?")
      .bind(timestamp - RETENTION_POLICY.support_access_grants.seconds),
    db.prepare("DELETE FROM marketplace_tool_runs WHERE created_at < ?")
      .bind(timestamp - RETENTION_POLICY.marketplace_tool_runs.seconds),
    // The existing reconciliation deletes expired sessions, challenges and rate windows.
    db.prepare("DELETE FROM login_challenges WHERE expires_at <= ?").bind(timestamp),
    db.prepare("DELETE FROM customer_sessions WHERE expires_at <= ?").bind(timestamp),
    db.prepare("DELETE FROM rate_windows WHERE window < ?").bind(timestamp - 2 * DAY),
  ];
  const results = await db.batch(statements);
  return {
    glassbox_events: results[0]?.meta?.changes ?? 0,
    support_access_grants: results[1]?.meta?.changes ?? 0,
    marketplace_tool_runs: results[2]?.meta?.changes ?? 0,
  };
}
