
-- Persist independently verified refund evidence in the same transaction as the ledger debit.
ALTER TABLE credit_topups ADD COLUMN manual_refund_reference TEXT;
ALTER TABLE credit_topups ADD COLUMN manual_refunded_at INTEGER;
CREATE UNIQUE INDEX manual_wallet_refund_reference ON credit_topups(manual_refund_reference) WHERE manual_refund_reference IS NOT NULL;
CREATE TRIGGER manual_wallet_refund_evidence BEFORE UPDATE OF return_from_refund ON credit_topups
WHEN NEW.provider='manual-wallet' AND NEW.return_from_refund>OLD.return_from_refund BEGIN
  SELECT CASE WHEN NEW.manual_refund_reference IS NULL OR NEW.manual_refunded_at IS NULL
    THEN RAISE(ABORT,'manual_refund_evidence_required') END;
END;
CREATE TRIGGER manual_wallet_refund_audit AFTER UPDATE OF return_from_refund ON credit_topups
WHEN NEW.provider='manual-wallet' AND NEW.return_from_refund>OLD.return_from_refund BEGIN
  INSERT INTO audit_log(actor,action,detail) VALUES ('admin','wallet.refund.recorded',
    json_object('offer_id',NEW.launch_offer_id,'refund_reference',NEW.manual_refund_reference));
END;
