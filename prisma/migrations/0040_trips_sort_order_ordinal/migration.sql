-- G&G PayOps
-- 0040: sort_order graduates from "drag marker (NULL = auto chain)" to the
--       single intra-day ordinal. Written at entry/append time (server
--       continues from the day's current max, so later batches always sit
--       after existing legs), rewritten dense 1..n by the sheet drag, and
--       re-assigned max+1 when a leg moves to another trip_date. Display
--       (driverPeriodTrips / export) drops chainDayLegs and reads plain
--       (trip_date, sort_order NULLS LAST, id); NULLS LAST + id stay only as
--       a collision-proof tiebreak (claim release can leave a stale number).
--       stats.ts keeps its own chainDayLegs walk - that is load allocation
--       analysis, not display order.
-- Backfill: days never dragged had all-NULL; number those rows by id
--       (= entry order, INSERT follows form row order) AFTER the day's
--       existing max, so dragged days keep their hand order and any
--       date-edited stragglers append instead of colliding.
-- Idempotent: guarded UPDATE + guarded self-registration.

BEGIN;

WITH ranked AS (
  SELECT id,
         coalesce(max(sort_order) OVER (PARTITION BY driver_id, trip_date), 0)
           + row_number() OVER (
               PARTITION BY driver_id, trip_date
               ORDER BY id
             ) AS next_no
  FROM pay.trips
  WHERE sort_order IS NULL
)
UPDATE pay.trips t
SET sort_order = ranked.next_no
FROM ranked
WHERE t.id = ranked.id;

COMMENT ON COLUMN pay.trips.sort_order IS
  'Intra-day ordinal within (driver_id, trip_date): written at entry/append (continues from the day max), rewritten 1..n by sheet drag, max+1 on trip_date change. Pure ordering key - no relation to id.';

INSERT INTO common._migrations (name)
SELECT '0040_trips_sort_order_ordinal'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0040_trips_sort_order_ordinal'
);

COMMIT;
