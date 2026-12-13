-- Last good public model catalog snapshot. Populated at runtime from OpenRouter and read
-- when the source is unavailable, so a Worker restart keeps serving a recent catalog.
CREATE TABLE catalog_snapshots (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);
