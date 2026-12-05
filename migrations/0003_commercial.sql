-- Prepaid Hub balances are integer micro-EGP (10,000 per piastre).
CREATE TABLE commercial_environment (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  mode TEXT NOT NULL CHECK (mode IN ('sandbox','live','fixture'))
);
CREATE TABLE commercial_accounts (
  email TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL UNIQUE REFERENCES tenants(id),
  locale TEXT NOT NULL CHECK (locale IN ('en','ar')),
  verified_at INTEGER NOT NULL
);
CREATE TABLE login_challenges (
  hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  locale TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  legacy_key_id TEXT REFERENCES api_keys(id),
  used_by TEXT
);
CREATE TABLE customer_sessions (
  hash TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES commercial_accounts(tenant_id),
  expires_at INTEGER NOT NULL
);
CREATE TABLE rate_windows (
  key TEXT NOT NULL,
  window INTEGER NOT NULL,
  hits INTEGER NOT NULL,
  PRIMARY KEY (key, window)
);
CREATE TABLE credit_wallets (
  tenant_id TEXT PRIMARY KEY REFERENCES commercial_accounts(tenant_id),
  balance INTEGER NOT NULL DEFAULT 0,
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved >= 0),
  monthly_limit INTEGER NOT NULL DEFAULT 499000000 CHECK (monthly_limit >= 0)
);
CREATE TABLE credit_ledger (
  tenant_id TEXT NOT NULL REFERENCES credit_wallets(tenant_id),
  kind TEXT NOT NULL CHECK (kind IN ('topup','inference','refund')),
  reference TEXT NOT NULL,
  amount INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  PRIMARY KEY (tenant_id, kind, reference)
);
CREATE TRIGGER credit_ledger_balance AFTER INSERT ON credit_ledger BEGIN
  UPDATE credit_wallets SET balance = balance + NEW.amount WHERE tenant_id = NEW.tenant_id;
END;

CREATE TABLE inference_reservations (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES credit_wallets(tenant_id),
  api_key_id TEXT NOT NULL REFERENCES api_keys(id),
  period TEXT NOT NULL,
  model TEXT NOT NULL,
  ceiling INTEGER NOT NULL CHECK (ceiling > 0),
  expires_at INTEGER NOT NULL,
  state TEXT NOT NULL DEFAULT 'held' CHECK (state IN ('held','released','settled')),
  charge INTEGER CHECK (charge BETWEEN 0 AND ceiling),
  input_tokens INTEGER,
  output_tokens INTEGER,
  latency_ms INTEGER
);
CREATE INDEX inference_period ON inference_reservations(tenant_id, period, state);
CREATE INDEX inference_tenant_state ON inference_reservations(tenant_id, state);
CREATE INDEX inference_expiry ON inference_reservations(state, expires_at);
CREATE TRIGGER inference_hold AFTER INSERT ON inference_reservations BEGIN
  UPDATE credit_wallets SET reserved = reserved + NEW.ceiling WHERE tenant_id = NEW.tenant_id;
END;
CREATE TRIGGER inference_complete AFTER UPDATE OF state ON inference_reservations
WHEN OLD.state = 'held' AND NEW.state IN ('released','settled') BEGIN
  UPDATE credit_wallets SET reserved = reserved - NEW.ceiling WHERE tenant_id = NEW.tenant_id;
  INSERT INTO credit_ledger (tenant_id, kind, reference, amount)
    SELECT NEW.tenant_id, 'inference', NEW.id, -NEW.charge WHERE NEW.state = 'settled';
  INSERT INTO usage_events
    (tenant_id, service_id, api_key_id, units, billable, status, latency_ms, request_id, period)
    SELECT NEW.tenant_id, 'ai-api', NEW.api_key_id, NEW.input_tokens + NEW.output_tokens,
           1, 200, NEW.latency_ms, NEW.id, NEW.period WHERE NEW.state = 'settled';
  INSERT INTO usage_counters (tenant_id, service_id, period, units, requests, updated_at)
    SELECT NEW.tenant_id, 'ai-api', NEW.period, NEW.input_tokens + NEW.output_tokens, 1,
           strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE NEW.state = 'settled'
    ON CONFLICT (tenant_id, service_id, period) DO UPDATE SET
      units = units + excluded.units, requests = requests + 1, updated_at = excluded.updated_at;
END;

CREATE TABLE provider_health (
  route TEXT PRIMARY KEY,
  healthy INTEGER NOT NULL,
  checked_at INTEGER NOT NULL
);
CREATE TABLE provider_funding (
  provider TEXT PRIMARY KEY,
  confirmed_until INTEGER NOT NULL
);
CREATE TABLE credit_topups (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES credit_wallets(tenant_id),
  idem_key TEXT NOT NULL,
  provider TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('sandbox','live','fixture')),
  piastres INTEGER NOT NULL CHECK (piastres BETWEEN 2500 AND 49900),
  state TEXT NOT NULL DEFAULT 'creating' CHECK (state IN
    ('creating','pending','expired','paid','partially_refunded','refunded','review')),
  provider_order TEXT,
  provider_payment TEXT,
  checkout_url TEXT,
  paid_at INTEGER,
  return_from_refund INTEGER NOT NULL DEFAULT 0 CHECK (return_from_refund BETWEEN 0 AND piastres),
  created_at INTEGER NOT NULL DEFAULT (unixepoch()),
  checked_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE (tenant_id, idem_key),
  UNIQUE (provider, mode, provider_order),
  UNIQUE (provider, mode, provider_payment)
);
CREATE INDEX credit_topups_recon ON credit_topups(state, checked_at);
CREATE TABLE credit_refunds (
  topup_id TEXT PRIMARY KEY REFERENCES credit_topups(id),
  tenant_id TEXT NOT NULL REFERENCES credit_wallets(tenant_id),
  piastres INTEGER NOT NULL CHECK (piastres > 0),
  state TEXT NOT NULL DEFAULT 'submitting' CHECK (state IN ('submitting','succeeded','failed','review')),
  provider_refund TEXT,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER refund_hold AFTER INSERT ON credit_refunds BEGIN
  UPDATE credit_wallets SET reserved = reserved + NEW.piastres * 10000 WHERE tenant_id = NEW.tenant_id;
END;
CREATE TRIGGER refund_release AFTER UPDATE OF state ON credit_refunds
WHEN OLD.state IN ('submitting','review') AND NEW.state IN ('failed','succeeded') BEGIN
  UPDATE credit_wallets SET reserved = reserved - NEW.piastres * 10000 WHERE tenant_id = NEW.tenant_id;
END;

CREATE TABLE commercial_jobs (
  id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL REFERENCES commercial_accounts(tenant_id),
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'ready' CHECK (state IN ('ready','running','done','review')),
  attempts INTEGER NOT NULL DEFAULT 0,
  available_at INTEGER NOT NULL DEFAULT (unixepoch()),
  result TEXT
);
CREATE INDEX commercial_jobs_ready ON commercial_jobs(state, available_at);
CREATE TABLE zoho_customer_links (
  tenant_id TEXT PRIMARY KEY REFERENCES commercial_accounts(tenant_id),
  contact_id TEXT NOT NULL UNIQUE
);

CREATE TRIGGER topup_confirmed AFTER UPDATE OF state ON credit_topups
WHEN OLD.state IN ('creating','pending','expired') AND NEW.state = 'paid' BEGIN
  INSERT INTO credit_ledger (tenant_id, kind, reference, amount)
    VALUES (NEW.tenant_id, 'topup', NEW.id, NEW.piastres * 10000);
  INSERT INTO commercial_jobs (id, tenant_id, kind, payload)
    VALUES ('invoice:' || NEW.id, NEW.tenant_id, 'invoice', NEW.id),
           ('receipt:' || NEW.id, NEW.tenant_id, 'receipt', NEW.id);
END;
CREATE TRIGGER topup_refunded AFTER UPDATE OF return_from_refund ON credit_topups
WHEN OLD.return_from_refund < NEW.return_from_refund BEGIN
  INSERT INTO credit_ledger (tenant_id, kind, reference, amount)
    VALUES (NEW.tenant_id, 'refund', NEW.id || ':' || NEW.return_from_refund,
            (OLD.return_from_refund - NEW.return_from_refund) * 10000);
  UPDATE credit_refunds SET state = 'succeeded'
    WHERE topup_id = NEW.id AND state IN ('submitting','review') AND piastres <= NEW.return_from_refund;
  INSERT INTO commercial_jobs (id, tenant_id, kind, payload)
    VALUES ('refund-mail:' || NEW.id || ':' || NEW.return_from_refund, NEW.tenant_id, 'refund-mail', NEW.id || ':' || (NEW.return_from_refund - OLD.return_from_refund));
  INSERT OR IGNORE INTO commercial_jobs (id, tenant_id, kind, payload, state)
    VALUES ('refund-invoice:' || NEW.id, NEW.tenant_id, 'refund-invoice', NEW.id, 'review');
END;
