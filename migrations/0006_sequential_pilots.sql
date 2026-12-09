
-- Additive migration: preserve original foreign keys and all legacy offer evidence.
CREATE TABLE launch_cycle (
  id TEXT PRIMARY KEY,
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
  commercial_tenant_id TEXT,
  key_hash TEXT UNIQUE,
  last_probe_at INTEGER,
  closed_at INTEGER,
  closure_ref TEXT,
  CHECK ((closed_at IS NULL AND closure_ref IS NULL) OR (closed_at IS NOT NULL AND closure_ref IS NOT NULL))
);

INSERT INTO launch_cycle (id,tenant_id,catalog,upstream_url,model_id,route_key,amount_piastres,activation_deadline,state,accepted_at,settlement_ref,net_piastres,capacity_ref,capacity_at,budget_micros,exposed_micros,valid_until,revision,commercial_tenant_id) SELECT id,tenant_id,catalog,upstream_url,model_id,route_key,amount_piastres,activation_deadline,state,accepted_at,settlement_ref,net_piastres,capacity_ref,capacity_at,budget_micros,exposed_micros,valid_until,revision,commercial_tenant_id FROM launch_offer;
CREATE UNIQUE INDEX launch_single_open_cycle ON launch_cycle ((1)) WHERE closed_at IS NULL;
ALTER TABLE credit_topups ADD COLUMN cycle_offer_id TEXT REFERENCES launch_cycle(id);
UPDATE credit_topups SET cycle_offer_id=launch_offer_id WHERE launch_offer_id IS NOT NULL;
CREATE UNIQUE INDEX launch_cycle_payment ON credit_topups(cycle_offer_id) WHERE cycle_offer_id IS NOT NULL;
ALTER TABLE inference_reservations ADD COLUMN cycle_offer_id TEXT REFERENCES launch_cycle(id);
UPDATE inference_reservations SET cycle_offer_id=launch_offer_id WHERE launch_offer_id IS NOT NULL;
DROP TRIGGER launch_budget_guard;
DROP TRIGGER launch_budget_debit;
DROP TRIGGER launch_usage_projection;
CREATE TRIGGER launch_budget_guard BEFORE INSERT ON inference_reservations
WHEN NEW.cycle_offer_id IS NOT NULL BEGIN
  SELECT CASE WHEN NOT EXISTS (
    SELECT 1 FROM launch_cycle o JOIN credit_topups p ON p.cycle_offer_id = o.id
    WHERE o.id = NEW.cycle_offer_id AND o.tenant_id = NEW.tenant_id
      AND o.model_id = NEW.model AND o.closed_at IS NULL AND o.state = 'active' AND o.valid_until > unixepoch()
      AND p.state = 'paid' AND p.return_from_refund = 0 AND p.mode = 'live'
      AND NOT EXISTS (SELECT 1 FROM credit_refunds r WHERE r.topup_id = p.id AND r.state IN ('submitting','review','succeeded'))
      AND o.budget_micros - o.exposed_micros >= NEW.ceiling
  ) THEN RAISE(ABORT, 'launch_capacity_unavailable') END;
END;
CREATE TRIGGER launch_budget_debit AFTER INSERT ON inference_reservations
WHEN NEW.cycle_offer_id IS NOT NULL BEGIN
  UPDATE launch_cycle SET exposed_micros = exposed_micros + NEW.ceiling WHERE id = NEW.cycle_offer_id;
END;
CREATE TRIGGER launch_usage_projection AFTER UPDATE OF state ON inference_reservations
WHEN OLD.state = 'held' AND NEW.state = 'settled' AND NEW.cycle_offer_id IS NOT NULL BEGIN
  INSERT OR IGNORE INTO launch_glassbox_outbox(event_id,tenant_id,payload)
  SELECT 'hub_usage_' || NEW.id, o.commercial_tenant_id, json_object(
    'schema_version','1.0','event_id','hub_usage_' || NEW.id,'tenant_id',o.commercial_tenant_id,
    'product','ai_hub','run_id',NEW.id,'occurred_at',strftime('%Y-%m-%dT%H:%M:%fZ','now'),
    'category','usage','status','completed','outcome_code','inference_settled',
    'model_id',NEW.model,'duration_ms',NEW.latency_ms,
    'usage',json_object('input_tokens',NEW.input_tokens,'output_tokens',NEW.output_tokens))
  FROM launch_cycle o WHERE o.id = NEW.cycle_offer_id AND o.commercial_tenant_id IS NOT NULL;
END;

CREATE TRIGGER legacy_topup_insert_guard BEFORE INSERT ON credit_topups
WHEN NEW.launch_offer_id IS NOT NULL BEGIN
  SELECT RAISE(ABORT,'legacy_offer_read_only');
END;
CREATE TRIGGER legacy_inference_insert_guard BEFORE INSERT ON inference_reservations
WHEN NEW.launch_offer_id IS NOT NULL BEGIN
  SELECT RAISE(ABORT,'legacy_offer_read_only');
END;
CREATE TRIGGER cycle_topup_guard BEFORE INSERT ON credit_topups
WHEN NEW.cycle_offer_id IS NOT NULL BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM launch_cycle o WHERE o.id=NEW.cycle_offer_id
    AND o.tenant_id=NEW.tenant_id AND o.amount_piastres=NEW.piastres AND o.closed_at IS NULL
    AND o.state='accepted' AND o.activation_deadline>unixepoch() AND NEW.mode='live')
    THEN RAISE(ABORT,'cycle_payment_unavailable') END;
END;
CREATE TRIGGER cycle_close_guard BEFORE UPDATE OF closed_at ON launch_cycle
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL BEGIN
  SELECT CASE WHEN OLD.state NOT IN ('cancelled','refund_requested','suspended')
    AND NOT (OLD.state='offered' AND OLD.activation_deadline<=unixepoch())
    THEN RAISE(ABORT,'cycle_not_terminal') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM credit_topups p WHERE p.cycle_offer_id=OLD.id
    AND NOT (p.state='refunded' AND p.return_from_refund=p.piastres)
    AND NOT (p.state='paid' AND p.return_from_refund=0 AND EXISTS
      (SELECT 1 FROM credit_wallets w WHERE w.tenant_id=OLD.tenant_id AND w.balance=0 AND w.reserved=0)))
    THEN RAISE(ABORT,'cycle_payment_unreconciled') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM credit_wallets w WHERE w.tenant_id=OLD.tenant_id AND w.balance=0 AND w.reserved=0)
    OR EXISTS (SELECT 1 FROM inference_reservations i WHERE i.cycle_offer_id=OLD.id AND i.state='held')
    OR EXISTS (SELECT 1 FROM credit_refunds r WHERE r.tenant_id=OLD.tenant_id AND r.state IN ('submitting','review'))
    OR (OLD.last_probe_at IS NOT NULL AND OLD.last_probe_at>unixepoch()-120)
    OR (OLD.budget_micros>0 AND OLD.key_hash IS NULL)
    THEN RAISE(ABORT,'cycle_reconciliation_required') END;
END;
CREATE TRIGGER cycle_close_reset AFTER UPDATE OF closed_at ON launch_cycle
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL BEGIN
  DELETE FROM provider_health WHERE route=OLD.route_key;
  DELETE FROM provider_funding WHERE provider='compatible';
  INSERT INTO audit_log(actor,action,detail) VALUES ('admin','launch.closed',
    json_object('offer_id',OLD.id,'closure_ref',NEW.closure_ref));
END;
CREATE TRIGGER cycle_closed_immutable BEFORE UPDATE ON launch_cycle
WHEN OLD.closed_at IS NOT NULL BEGIN
  SELECT RAISE(ABORT,'closed_cycle_immutable');
END;
DROP TRIGGER manual_wallet_refund_audit;
CREATE TRIGGER manual_wallet_refund_audit AFTER UPDATE OF return_from_refund ON credit_topups
WHEN NEW.provider='manual-wallet' AND NEW.return_from_refund>OLD.return_from_refund BEGIN
  INSERT INTO audit_log(actor,action,detail) VALUES ('admin','wallet.refund.recorded',
    json_object('offer_id',NEW.cycle_offer_id,'refund_reference',NEW.manual_refund_reference));
END;
