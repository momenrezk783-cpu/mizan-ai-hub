
-- One open commercial cycle per tenant; one independently funded allocation per upstream key generation.
DROP INDEX launch_single_open_cycle;
CREATE UNIQUE INDEX launch_tenant_open_cycle ON launch_cycle(tenant_id) WHERE closed_at IS NULL;
CREATE TABLE launch_provider_pool (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  funding_ref TEXT NOT NULL UNIQUE,
  budget_micros INTEGER NOT NULL CHECK(budget_micros>0 AND budget_micros<=100000000000),
  valid_until INTEGER NOT NULL,
  created_at INTEGER NOT NULL DEFAULT(unixepoch())
);
ALTER TABLE launch_cycle ADD COLUMN pool_id TEXT REFERENCES launch_provider_pool(id);
ALTER TABLE launch_cycle ADD COLUMN probe_ok_at INTEGER;
CREATE INDEX launch_cycle_pool ON launch_cycle(pool_id);
CREATE TRIGGER launch_pool_immutable BEFORE UPDATE ON launch_provider_pool BEGIN
  SELECT RAISE(ABORT,'pool_immutable');
END;
CREATE TRIGGER launch_pool_no_delete BEFORE DELETE ON launch_provider_pool BEGIN
  SELECT RAISE(ABORT,'pool_immutable');
END;
CREATE TRIGGER launch_pool_allocate BEFORE UPDATE OF pool_id,budget_micros ON launch_cycle
WHEN NEW.pool_id IS NOT NULL BEGIN
  SELECT CASE WHEN OLD.pool_id IS NOT NULL AND (NEW.pool_id<>OLD.pool_id OR NEW.budget_micros<>OLD.budget_micros)
    THEN RAISE(ABORT,'pool_allocation_immutable') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM launch_provider_pool p WHERE p.id=NEW.pool_id
    AND p.valid_until>=NEW.valid_until AND p.valid_until>unixepoch()
    AND NOT EXISTS (SELECT 1 FROM launch_cycle c WHERE c.closed_at IS NULL AND c.pool_id IS NOT NULL AND c.pool_id<>p.id)
    AND NEW.budget_micros>0 AND NEW.budget_micros+COALESCE((SELECT SUM(c.budget_micros)
      FROM launch_cycle c WHERE c.pool_id=p.id AND c.id<>NEW.id),0)<=p.budget_micros)
    THEN RAISE(ABORT,'pool_capacity_unavailable') END;
END;
CREATE TRIGGER launch_pool_exposure BEFORE UPDATE OF exposed_micros ON launch_cycle
WHEN NEW.exposed_micros>OLD.exposed_micros BEGIN
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM launch_provider_pool p WHERE p.id=NEW.pool_id
    AND p.valid_until>unixepoch() AND NEW.valid_until>unixepoch()
    AND NEW.exposed_micros+COALESCE((SELECT SUM(c.exposed_micros) FROM launch_cycle c
      WHERE c.pool_id=p.id AND c.id<>NEW.id),0)<=p.budget_micros)
    THEN RAISE(ABORT,'pool_capacity_unavailable') END;
END;
CREATE TRIGGER launch_pool_exposure_monotonic BEFORE UPDATE OF exposed_micros ON launch_cycle
WHEN NEW.exposed_micros<OLD.exposed_micros BEGIN
  SELECT RAISE(ABORT,'pool_exposure_immutable');
END;
CREATE TRIGGER launch_pool_no_unbind BEFORE UPDATE OF pool_id ON launch_cycle
WHEN OLD.pool_id IS NOT NULL AND NEW.pool_id IS NULL BEGIN
  SELECT RAISE(ABORT,'pool_allocation_immutable');
END;
DROP TRIGGER cycle_close_reset;
CREATE TRIGGER cycle_close_reset AFTER UPDATE OF closed_at ON launch_cycle
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL BEGIN
  INSERT INTO audit_log(actor,action,detail) VALUES ('admin','launch.closed',
    json_object('offer_id',OLD.id,'closure_ref',NEW.closure_ref));
END;
DROP TRIGGER cycle_close_guard;
CREATE TRIGGER cycle_close_guard BEFORE UPDATE OF closed_at ON launch_cycle
WHEN OLD.closed_at IS NULL AND NEW.closed_at IS NOT NULL BEGIN
  SELECT CASE WHEN OLD.state NOT IN ('cancelled','refund_requested','suspended')
    AND NOT (OLD.state='offered' AND OLD.activation_deadline<=unixepoch())
    THEN RAISE(ABORT,'cycle_not_terminal') END;
  SELECT CASE WHEN EXISTS (SELECT 1 FROM credit_topups p WHERE p.cycle_offer_id=OLD.id
    AND NOT (p.state='refunded' AND p.return_from_refund=p.piastres)
    AND NOT (p.state IN ('paid','partially_refunded') AND EXISTS
      (SELECT 1 FROM credit_wallets w WHERE w.tenant_id=OLD.tenant_id AND w.balance=0 AND w.reserved=0)))
    THEN RAISE(ABORT,'cycle_payment_unreconciled') END;
  SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM credit_wallets w WHERE w.tenant_id=OLD.tenant_id AND w.balance=0 AND w.reserved=0)
    OR EXISTS (SELECT 1 FROM inference_reservations i WHERE i.cycle_offer_id=OLD.id AND i.state='held')
    OR EXISTS (SELECT 1 FROM credit_refunds r WHERE r.tenant_id=OLD.tenant_id AND r.state IN ('submitting','review'))
    OR (OLD.last_probe_at IS NOT NULL AND OLD.last_probe_at>unixepoch()-120)
    OR (OLD.budget_micros>0 AND OLD.pool_id IS NULL)
    THEN RAISE(ABORT,'cycle_reconciliation_required') END;
END;

-- Preserve canonical tenant mapping across renewal; prevent two local tenants projecting as one.
CREATE TRIGGER launch_identity_guard BEFORE UPDATE OF commercial_tenant_id ON launch_cycle
WHEN NEW.commercial_tenant_id IS NOT NULL BEGIN
  SELECT CASE WHEN EXISTS (SELECT 1 FROM launch_cycle c WHERE c.id<>NEW.id AND c.commercial_tenant_id IS NOT NULL
    AND ((c.tenant_id=NEW.tenant_id AND c.commercial_tenant_id<>NEW.commercial_tenant_id)
      OR (c.tenant_id<>NEW.tenant_id AND c.commercial_tenant_id=NEW.commercial_tenant_id)))
    THEN RAISE(ABORT,'canonical_identity_conflict') END;
END;
