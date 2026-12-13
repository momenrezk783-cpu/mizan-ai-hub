-- Free provider discovery: imported third-party catalog data plus Mizan's own decisions.
-- Upstream imports never delete rows (history is kept) and never touch the mizan_* columns.

CREATE TABLE free_provider_sources (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  source_repo TEXT,
  source_url TEXT NOT NULL,
  schema_url TEXT,
  data_version TEXT,
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  last_error TEXT,
  providers_seen INTEGER NOT NULL DEFAULT 0,
  health TEXT NOT NULL DEFAULT 'unknown' CHECK (health IN ('unknown','ok','degraded','down'))
);

CREATE TABLE free_providers (
  id TEXT PRIMARY KEY,                -- stable, derived from source id + provider name
  source_id TEXT NOT NULL REFERENCES free_provider_sources(id),
  name TEXT NOT NULL,
  website TEXT,
  docs_url TEXT,
  signup_url TEXT,
  base_url TEXT,
  -- Two independent dimensions, never merged into one enum:
  free_access_type TEXT CHECK (free_access_type IN ('free_api','free_website_only','trial_credits','promo')),
  connection_method TEXT CHECK (connection_method IN ('oauth','own_api_key','direct_signup','external_only')),
  -- Upstream claims:
  upstream_free_type TEXT,
  upstream_access_method TEXT,
  upstream_channel TEXT,
  card_required INTEGER,             -- 1 yes, 0 no, NULL unknown
  notes TEXT,
  upstream_status TEXT,
  upstream_verified TEXT,
  upstream_verified_method TEXT,
  -- Evidence and policy (NULL = unknown, never guessed):
  evidence_urls TEXT NOT NULL DEFAULT '[]',
  retention_policy TEXT,
  training_policy TEXT,
  -- Mizan's own classification and verification:
  verification TEXT NOT NULL DEFAULT 'imported' CHECK (verification IN ('imported','pending_review','validated','rejected')),
  verified_at INTEGER,
  -- Mizan operator decisions; synchronization never overwrites these:
  mizan_enabled INTEGER NOT NULL DEFAULT 0,
  mizan_approved INTEGER NOT NULL DEFAULT 0,
  mizan_note TEXT,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  changed_at INTEGER NOT NULL,
  content_hash TEXT NOT NULL
);

CREATE TABLE free_provider_models (
  provider_id TEXT NOT NULL REFERENCES free_providers(id),
  name TEXT NOT NULL,
  cost TEXT,
  context_tokens INTEGER,
  modality TEXT,
  rpm TEXT, tpm TEXT, rpd TEXT, tpd TEXT,
  upstream_verified TEXT,
  content_hash TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL,
  last_seen_at INTEGER NOT NULL,
  PRIMARY KEY (provider_id, name)
);

CREATE TABLE free_provider_history (
  id TEXT PRIMARY KEY,
  provider_id TEXT NOT NULL,
  event TEXT NOT NULL,               -- added, changed, removed_upstream, disabled, enabled, approved, rejected, sync_failed
  detail TEXT NOT NULL DEFAULT '{}',
  actor TEXT NOT NULL DEFAULT 'sync',
  created_at INTEGER NOT NULL
);
CREATE INDEX free_provider_history_provider ON free_provider_history (provider_id, created_at);
