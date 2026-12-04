-- Integrity rules (PRD p.28): positive quantities, valid ranges, immutable ledgers.
ALTER TABLE "PoLine" ADD CONSTRAINT po_line_qty_positive CHECK (quantity > 0 AND "receivedQty" >= 0 AND "rejectedQty" >= 0 AND "cancelledQty" >= 0 AND "receivedQty" + "rejectedQty" + "cancelledQty" <= quantity);
ALTER TABLE "PoLine" ADD CONSTRAINT po_line_price_nonneg CHECK ("unitPrice" >= 0);
ALTER TABLE "OrderLine" ADD CONSTRAINT order_line_qty_positive CHECK (quantity > 0 AND "returnedQty" >= 0 AND "returnedQty" <= quantity);
ALTER TABLE "ReturnLine" ADD CONSTRAINT return_qty_positive CHECK (quantity > 0);
ALTER TABLE "Reservation" ADD CONSTRAINT reservation_qty_positive CHECK (quantity > 0);
ALTER TABLE "Transfer" ADD CONSTRAINT transfer_qty_positive CHECK (quantity > 0 AND "fromLocationId" <> "toLocationId");
ALTER TABLE "InventoryMovement" ADD CONSTRAINT movement_qty_nonzero CHECK (quantity <> 0);
ALTER TABLE "ReceiptLine" ADD CONSTRAINT receipt_line_nonneg CHECK ("acceptedQty" >= 0 AND "rejectedQty" >= 0 AND "acceptedQty" + "rejectedQty" > 0);
ALTER TABLE "Season" ADD CONSTRAINT season_dates CHECK ("endDate" >= "startDate");
ALTER TABLE "Task" ADD CONSTRAINT task_dates CHECK ("forecastEnd" >= "forecastStart");
ALTER TABLE "BomLine" ADD CONSTRAINT bom_qty_positive CHECK (quantity > 0);

-- Append-only tables: posted events are immutable, corrections use reversals.
CREATE OR REPLACE FUNCTION demia_forbid_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER inventory_movement_immutable BEFORE UPDATE OR DELETE ON "InventoryMovement"
  FOR EACH ROW EXECUTE FUNCTION demia_forbid_mutation();
CREATE TRIGGER audit_event_immutable BEFORE UPDATE OR DELETE ON "AuditEvent"
  FOR EACH ROW EXECUTE FUNCTION demia_forbid_mutation();
CREATE TRIGGER approval_event_immutable BEFORE UPDATE OR DELETE ON "ApprovalEvent"
  FOR EACH ROW EXECUTE FUNCTION demia_forbid_mutation();
CREATE TRIGGER cash_tx_immutable BEFORE UPDATE OR DELETE ON "CashTransaction"
  FOR EACH ROW EXECUTE FUNCTION demia_forbid_mutation();

-- Stock balance view derived from the ledger (never stored directly).
CREATE VIEW stock_balance AS
SELECT "organizationId", "skuId", "locationId", condition, SUM(quantity)::int AS on_hand
FROM "InventoryMovement"
GROUP BY "organizationId", "skuId", "locationId", condition;
