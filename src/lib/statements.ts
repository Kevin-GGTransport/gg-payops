import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { periodOf } from "@/lib/period";

export type StatementRef = { driverId: string; periodStart: string };

/**
 * Keep statements in step with trips after every mutation (entry / edit /
 * delete / batch delete). Per (driver, period):
 *
 * A leg's money follows COALESCE(settle_date, trip_date): a claimed
 * unsettled leg (own period already driver-confirmed) pays in the open
 * settlement period while keeping its real trip_date.
 *
 * - missing statement is created as DRAFT with the live aggregates
 *   (entry = generation - no separate "generate" step exists)
 * - DRAFT and VERIFIED numbers are recomputed in place (核对 is a checked
 *   mark, NOT an archive: the sheet keeps tracking the trips live)
 * - DONE (driver-confirmed) numbers stay frozen on the confirmation-time
 *   snapshot; the mutation only sets edited_after_verify - a permanent audit
 *   flag that is never cleared anywhere
 * - a DRAFT/VERIFIED sheet whose trips are all gone is dropped (no legs, no
 *   statement)
 *
 * Set-based: one INSERT/UPDATE/DELETE roundtrip set covers ALL pairs (the
 * old per-pair loop cost 3 sequential Neon roundtrips per pair - 20 entry
 * groups = 60). Pairs are provably independent - every statement above is
 * keyed by the unique (driver_id, period_start) and every subquery stays
 * inside its own pair - so batching the three statements across pairs keeps
 * each pair's INSERT -> flag -> delete order intact.
 */
export async function syncStatementsInTx(tx: Prisma.TransactionClient, refs: StatementRef[]) {
  // Dedup on the NORMALIZED period key: two refs from the same week (a
  // trip_date and a settle_date mid-week) map to the same pair, and the
  // set-based upsert below must see each (driver, period) exactly once
  // (ON CONFLICT DO UPDATE cannot affect the same row twice).
  const pairs = [
    ...new Map(
      refs.map(r => {
        const period = periodOf(r.periodStart);
        return [`${r.driverId}|${period.start}`, { driverId: r.driverId, period }];
      })
    ).values()
  ];
  if (pairs.length === 0) return;

  const windows = Prisma.join(
    pairs.map(
      p => Prisma.sql`(${p.driverId}::bigint, ${p.period.start}::date, ${p.period.end}::date)`
    )
  );

  // Upsert the live aggregates; the DO UPDATE arm is guarded so DONE rows
  // keep their frozen numbers. LEFT JOIN keeps zero-trip drivers at one
  // all-zero row, which the empty-sheet cleanup below then removes.
  await tx.$executeRaw`
    INSERT INTO pay.payroll_statements(
      driver_id, period_start, period_end,
      trip_days, leg_count, total_miles, total_fuel, total_pay, total_fuel_subsidy,
      total_weekend_subsidy, total_unload_subsidy, total_attendance_subsidy,
      op_counts, trucks
    )
    SELECT
      w.driver_id,
      w.period_start,
      w.period_end,
      -- Deferred legs keep a real trip_date OUTSIDE this period (their
      -- attendance day already counted in their real period's sheet)
      count(DISTINCT CASE WHEN t.trip_date >= w.period_start
                           AND t.trip_date <= w.period_end
                          THEN t.trip_date END)::int,
      count(t.id)::int,
      COALESCE(SUM(t.miles), 0),
      COALESCE(SUM(t.fuel_gallons), 0),
      COALESCE(SUM(t.pay_amount), 0),
      COALESCE(SUM(t.fuel_subsidy), 0),
      -- Subsidies come from the department's default-class ACTIVE version
      -- (day/leg-based config, vehicle-class plays no role here).
      -- Weekend: attendance semantics - distinct REAL trip_dates inside the
      -- period (Sat/Sun ISODOW 6/7), deferred legs excluded.
      COALESCE(count(DISTINCT CASE WHEN EXTRACT(ISODOW FROM t.trip_date) IN (6, 7)
                                    AND t.trip_date >= w.period_start
                                    AND t.trip_date <= w.period_end
                                   THEN t.trip_date END), 0)
        * v.weekend_subsidy,
      -- Unload: money semantics - the settlement window like total_pay,
      -- so a claimed deferred leg's flag pays in its settling sheet
      count(t.id) FILTER (WHERE t.helped_unload) * v.unload_subsidy,
      -- Attendance: the sheet's full-attendance day marks (manual, LA) plus
      -- the per-day-miles bonus over the version's threshold
      COALESCE((SELECT count(*) FROM pay.statement_day_marks m
                JOIN pay.payroll_statements s2 ON s2.id = m.statement_id
                WHERE s2.driver_id = w.driver_id
                  AND s2.period_start = w.period_start
                  AND m.full_attendance), 0)
        * v.attendance_subsidy
      + COALESCE((SELECT count(*) FROM (
           SELECT t2.trip_date FROM pay.trips t2
           WHERE t2.driver_id = w.driver_id
             AND t2.trip_date >= w.period_start
             AND t2.trip_date <= w.period_end
           GROUP BY t2.trip_date
           HAVING SUM(t2.miles) > v.daily_miles_threshold
         ) dm), 0) * v.daily_miles_subsidy,
      COALESCE(
        (SELECT jsonb_object_agg(x.operation, x.cnt) FROM (
           SELECT t2.operation, count(*)::int AS cnt
           FROM pay.trips t2
           WHERE t2.driver_id = w.driver_id
             AND t2.settle_effective_date >= w.period_start
             AND t2.settle_effective_date <= w.period_end
           GROUP BY t2.operation
         ) x),
        '{}'::jsonb
      ),
      COALESCE(string_agg(DISTINCT t.truck_snapshot->>'truck_code', ', ' ORDER BY t.truck_snapshot->>'truck_code'), '')
    FROM (VALUES ${windows}) AS w(driver_id, period_start, period_end)
    JOIN ops.drivers d ON d.id = w.driver_id
    LEFT JOIN pay.trips t
      ON t.driver_id = w.driver_id
      AND t.settle_effective_date >= w.period_start
      AND t.settle_effective_date <= w.period_end
    LEFT JOIN pay.wage_rule_versions v
      ON v.status = 'ACTIVE'
     AND COALESCE(v.department_id, 0) = COALESCE(d.department_id, 0)
     AND COALESCE(v.vehicle_class, '') = ''
    GROUP BY w.driver_id, w.period_start, w.period_end,
             v.weekend_subsidy, v.unload_subsidy, v.attendance_subsidy,
             v.daily_miles_subsidy, v.daily_miles_threshold
    ON CONFLICT (driver_id, period_start) DO UPDATE SET
      trip_days = EXCLUDED.trip_days,
      leg_count = EXCLUDED.leg_count,
      total_miles = EXCLUDED.total_miles,
      total_fuel = EXCLUDED.total_fuel,
      total_pay = EXCLUDED.total_pay,
      total_fuel_subsidy = EXCLUDED.total_fuel_subsidy,
      total_weekend_subsidy = EXCLUDED.total_weekend_subsidy,
      total_unload_subsidy = EXCLUDED.total_unload_subsidy,
      total_attendance_subsidy = EXCLUDED.total_attendance_subsidy,
      op_counts = EXCLUDED.op_counts,
      trucks = EXCLUDED.trucks,
      updated_at = now()
    WHERE pay.payroll_statements.status IN ('DRAFT', 'VERIFIED')
  `;
  // DONE: numbers frozen on the confirmation snapshot forever; the change
  // is only flagged (detail-sheet red - the list no longer surfaces this
  // flag)
  await tx.$executeRaw`
    UPDATE pay.payroll_statements s
    SET edited_after_verify = true, updated_at = now()
    FROM (VALUES ${windows}) AS w(driver_id, period_start, period_end)
    WHERE s.driver_id = w.driver_id
      AND s.period_start = w.period_start
      AND s.status = 'DONE'
  `;
  // Live sheet with every leg deleted: remove the empty statement.
  // Custom fees are deliberately entered money (a fees-only sheet can
  // exist), so a statement carrying them survives; fuel_detail is
  // intentionally NOT part of this guard (scoped decision kept from the
  // fuel feature)
  await tx.$executeRaw`
    DELETE FROM pay.payroll_statements s
    USING (VALUES ${windows}) AS w(driver_id, period_start, period_end)
    WHERE s.driver_id = w.driver_id
      AND s.period_start = w.period_start
      AND s.status IN ('DRAFT', 'VERIFIED')
      AND s.leg_count = 0
      AND s.custom_fees = '[]'::jsonb
  `;
}

/**
 * Standalone sync: ONE transaction wraps every (driver, period) pair - an
 * entry batch with many groups used to run one serial transaction per pair.
 * The timeout matters as a cold-Neon safety net; the set-based rewrite
 * above keeps the roundtrip count constant regardless of pair count.
 */
export async function syncStatements(refs: StatementRef[]) {
  await prisma.$transaction(tx => syncStatementsInTx(tx, refs), { timeout: 30_000 });
}
