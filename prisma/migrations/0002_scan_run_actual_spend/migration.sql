-- Migration 0002: add nullable actualMonthlySpend to scan_runs
--
-- Records the real AWS billed total (USD, 30-day rolling window) returned by
-- ce:GetCostAndUsage at the end of each scan.  NULL means the Cost Explorer
-- call was skipped or failed (e.g. the target account has not opted in, or
-- the assumed role lacks ce:GetCostAndUsage).
--
-- Nullable by design: existing scan_run rows stay valid with no backfill
-- needed, and future scans that cannot reach CE degrade gracefully.

ALTER TABLE "scan_runs"
  ADD COLUMN "actualMonthlySpend" DECIMAL(14,2) DEFAULT NULL;
