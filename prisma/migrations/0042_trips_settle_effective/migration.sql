-- G&G PayOps
-- 0042: sargable settlement-date twin for pay.trips (结算有效日期生成列).
--       21 raw-SQL call sites filter on COALESCE(settle_date, trip_date);
--       Postgres cannot use an index through the COALESCE, so period scans
--       (statement sync, period pay totals, live_pay) degrade to seq scans
--       that grow linearly with history. The STORED generated column carries
--       the same value and gets real indexes; hot call sites switch to it in
--       app code, cold ones keep the COALESCE (identical semantics).
-- Additive only: no column drops, no rewrites of existing data beyond the
-- backfill of the generated column itself (table is small; the whole
-- migration runs inside one BEGIN, consistent with every prior migration -
-- no CONCURRENTLY precedent to follow).
-- Idempotent: IF NOT EXISTS + guarded self-registration.

BEGIN;

ALTER TABLE pay.trips
  ADD COLUMN IF NOT EXISTS settle_effective_date date
  GENERATED ALWAYS AS (COALESCE(settle_date, trip_date)) STORED;

-- Period-range scans without a driver bound (periodPayTotals and friends)
CREATE INDEX IF NOT EXISTS idx_trips_settle_effective
  ON pay.trips (settle_effective_date);

-- Driver-scoped windows (statement sync join, driverPeriodTrips, live_pay);
-- the leading driver_id makes it complementary to idx_trips_driver_date
CREATE INDEX IF NOT EXISTS idx_trips_driver_settle
  ON pay.trips (driver_id, settle_effective_date);

-- The trips-list operation filter had no index at all
CREATE INDEX IF NOT EXISTS idx_trips_operation
  ON pay.trips (operation);

COMMENT ON COLUMN pay.trips.settle_effective_date IS
  'Sargable twin of the COALESCE(settle_date, trip_date) call-sites: the date a leg''s money settles in. Kept OUT of schema.prisma (Prisma 6 cannot model generated columns; all access is raw SQL).';

INSERT INTO common._migrations (name)
SELECT '0042_trips_settle_effective'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0042_trips_settle_effective'
);

COMMIT;
