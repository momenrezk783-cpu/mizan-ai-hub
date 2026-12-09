
-- Single first-customer pilot. No second payment ledger: credit_topups remains authoritative.
CREATE TABLE launch_offer (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  id TEXT NOT NULL UNIQUE,
  tenant_id TEXT NOT NULL REFERENCES commercial_accounts(tenant_id),
  catalog TEXT NOT NULL,
  upstream_url TEXT NOT NULL,
  model_id TEXT NOT NULL,
  route_key TEXT NOT NULL,
  amount_piastres INTEGER NOT NULL CHECK (amount_piastres BETWEEN 2500 AND 49900),
  activation_deadline INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('offered','accepted','settled','provisioning','active','cancelled','refund_requested','suspended')),
  accepted_at INTEGER,
  settlement_ref TEXT,
  net_piastres INTEGER CHECK (net_piastres > 0 AND net_piastres <= amount_piastres),
  capacity_ref TEXT,
  capacity_at INTEGER,
  budget_micros INTEGER NOT NULL DEFAULT 0 CHECK (budget_micros >= 0),
  exposed_micros INTEGER NOT NULL DEFAULT 0 CHECK (exposed_micros >= 0 AND exposed_micros <= budget_micros),
  valid_until INTEGER,
  revision INTEGER NOT NULL DEFAULT 1,
  commercial_tenant_id TEXT
);
ALTER TABLE credit_topups ADD COLUMN launch_offer_id TEXT REFERENCES launch_offer(id);
CREATE UNIQUE INDEX launch_offer_payment ON credit_topups(launch_offer_id) WHERE launch_offer_id IS NOT NULL;
ALTER TABLE inference_reservations ADD COLUMN launch_offer_id TEXT REFERENCES launch_offer(id);

-- Worst-case exposure is debited once at dispatch reservation; never restore it on ambiguous failures.
-- The customer wallet continues to charge actual successful usage only.
CREATE TRIGGER launch_budget_guard BEFORE INSERT ON inference_reservations
WHEN NEW.launch_offer_id IS NOT NULL BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM launch_offer o JOIN credit_topups p ON p.launch_offer_id = o.id
    WHERE o.id = NEW.launch_offer_id AND o.tenant_id = NEW.tenant_id
      AND o.model_id = NEW.model AND o.state = 'active' AND o.valid_until > unixepoch()
      AND p.state = 'paid' AND p.return_from_refund = 0 AND p.mode = 'live'
      AND NOT EXISTS (SELECT 1 FROM credit_refunds r WHERE r.topup_id = p.id AND r.state IN ('submitting','review','succeeded'))
      AND o.budget_micros - o.exposed_micros >= NEW.ceiling
  ) THEN RAISE(ABORT, 'launch_capacity_unavailable') END;
END;
CREATE TRIGGER launch_budget_debit AFTER INSERT ON inference_reservations
WHEN NEW.launch_offer_id IS NOT NULL BEGIN
  UPDATE launch_offer SET exposed_micros = exposed_micros + NEW.ceiling WHERE id = NEW.launch_offer_id;
END;
CREATE TABLE launch_glassbox_outbox (
  event_id TEXT PRIMARY KEY,
  tenant_id TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at INTEGER NOT NULL DEFAULT (unixepoch())
);
CREATE TRIGGER launch_usage_projection AFTER UPDATE OF state ON inference_reservations
WHEN OLD.state = 'held' AND NEW.state = 'settled' AND NEW.launch_offer_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO launch_glassbox_outbox(event_id,tenant_id,payload)
  SELECT 'hub_usage_' || NEW.id, o.commercial_tenant_id, json_object(
    'schema_version','1.0','event_id','hub_usage_' || NEW.id,'tenant_id',o.commercial_tenant_id,
    'product','ai_hub','run_id',NEW.id,'occurred_at',strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    'category','usage','status','completed','outcome_code','inference_settled',
    'model_id',NEW.model,'duration_ms',NEW.latency_ms,
    'usage',json_object('input_tokens',NEW.input_tokens,'output_tokens',NEW.output_tokens))
  FROM launch_offer o WHERE o.id = NEW.launch_offer_id AND o.commercial_tenant_id IS NOT NULL;
END;
