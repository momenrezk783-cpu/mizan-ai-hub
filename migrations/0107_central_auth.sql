-- Central Mizan authentication and identity (AI Hub is the source of truth).
--
-- Google is only the external identity provider. Mizan owns the account, its tenant
-- memberships, roles, product access and every authorization decision. Nothing here
-- stores a Google password or a Google refresh/access token: only the stable Google
-- "sub" identifier and non-sensitive profile claims are kept.
--
-- This migration reuses the existing `tenants` and `customer_sessions` tables. It does not
-- create a second session system or duplicate account tables; `mizan_accounts` is the
-- identity layer above the email-keyed `commercial_accounts` row that already exists.

CREATE TABLE mizan_accounts (
  id TEXT PRIMARY KEY,
  primary_email TEXT NOT NULL UNIQUE,        -- lowercased; display/contact only, never an auth key
  display_name TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  default_tenant_id TEXT REFERENCES tenants(id),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX mizan_accounts_tenant ON mizan_accounts (default_tenant_id);

-- One row per external identity. (provider, subject) is the ONLY external identity key;
-- an email is never sufficient to authenticate. `email` is the claim as last seen.
CREATE TABLE mizan_identities (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES mizan_accounts(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  subject TEXT NOT NULL,                    -- Google's stable "sub"
  email TEXT NOT NULL,
  email_verified INTEGER NOT NULL CHECK (email_verified IN (0,1)),
  display_name TEXT,
  picture TEXT,
  linked_at INTEGER NOT NULL,
  last_login_at INTEGER,
  UNIQUE (provider, subject)
);
CREATE INDEX mizan_identities_account ON mizan_identities (account_id);
CREATE INDEX mizan_identities_email ON mizan_identities (email);

-- Membership (user -> tenant) with a role. A user may belong to many tenants; a tenant has
-- many users. Roles are per membership, never global. New Google users get no membership.
CREATE TABLE mizan_memberships (
  account_id TEXT NOT NULL REFERENCES mizan_accounts(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('member','admin','owner')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','invited','suspended')),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (account_id, tenant_id)
);
CREATE INDEX mizan_memberships_tenant ON mizan_memberships (tenant_id);

-- Product entitlements are separate from authentication. Absence of a row is "no access".
CREATE TABLE mizan_product_access (
  tenant_id TEXT NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  product TEXT NOT NULL,                    -- 'ai-hub', 'voice', ...
  status TEXT NOT NULL DEFAULT 'none' CHECK (status IN ('none','trial','active','suspended')),
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (tenant_id, product)
);

-- Login transactions bind state/nonce/PKCE/redirect to one browser and one product.
CREATE TABLE mizan_login_states (
  hash TEXT PRIMARY KEY,                    -- sha256(pepper || state)
  nonce TEXT NOT NULL,                      -- nonce sent to Google and checked in the ID token
  google_verifier TEXT NOT NULL,            -- PKCE verifier for the Google leg (never sent to the browser)
  client_id TEXT,
  redirect_uri TEXT,
  product_challenge TEXT,                  -- the product's S256 challenge, bound into the issued code
  product_state TEXT,                      -- the product's opaque state, echoed back untouched
  product TEXT NOT NULL DEFAULT 'ai-hub',
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER
);

-- Registered first-party products that may use the central contract.
CREATE TABLE mizan_auth_clients (
  id TEXT PRIMARY KEY,                     -- client_id
  name TEXT NOT NULL,
  product TEXT NOT NULL,
  redirect_uris TEXT NOT NULL CHECK (json_valid(redirect_uris)),   -- JSON array, exact match
  secret_hash TEXT,                        -- sha256(pepper || client_secret); NULL = public client (PKCE only)
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_at INTEGER NOT NULL
);

-- Short-lived, single-use, client-bound authorization codes.
CREATE TABLE mizan_auth_codes (
  hash TEXT PRIMARY KEY,                    -- sha256(pepper || code); the code itself is never stored
  client_id TEXT NOT NULL REFERENCES mizan_auth_clients(id),
  account_id TEXT NOT NULL REFERENCES mizan_accounts(id) ON DELETE CASCADE,
  tenant_id TEXT NOT NULL REFERENCES tenants(id),
  product TEXT NOT NULL,
  redirect_uri TEXT NOT NULL,
  code_challenge TEXT NOT NULL,             -- S256 PKCE challenge
  nonce TEXT,
  scope TEXT NOT NULL DEFAULT '',
  expires_at INTEGER NOT NULL,
  consumed_at INTEGER,
  session_hash TEXT
);
CREATE INDEX mizan_auth_codes_client ON mizan_auth_codes (client_id, expires_at);

-- Per-session revision. Bumping a row revokes every product session that pinned it.
CREATE TABLE mizan_session_revisions (
  account_id TEXT PRIMARY KEY REFERENCES mizan_accounts(id) ON DELETE CASCADE,
  revision TEXT NOT NULL
);

-- Minimal audit trail. Never contains tokens, codes, secrets or full emails beyond actor.
CREATE TABLE mizan_auth_events (
  id TEXT PRIMARY KEY,
  account_id TEXT,
  event TEXT NOT NULL,                      -- login, link, link_refused, code_issued, code_redeemed, code_rejected, logout, revoke
  detail TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL
);
CREATE INDEX mizan_auth_events_account ON mizan_auth_events (account_id, created_at);
