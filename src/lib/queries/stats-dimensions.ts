import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Period } from "@/lib/period";
import { shiftPeriod } from "@/lib/period";
import { departmentScopeClause } from "@/lib/queries/departments";

/**
 * Dimension rollups for the 数据统计 page: by driver / operation / truck /
 * lane, the top gauge totals, and the 8-period trend. Raw-SQL access only -
 * values cross the RSC boundary as plain strings (bigint ids, decimals);
 * ::int counts come back as numbers. `departmentIds` scopes every query to
 * the account's grants (NULL = global). Pay caliber throughout this file is
 * `pay_amount + fuel_subsidy` (owner fuel subsidy counts, matching the
 * department strip and the payroll gauge); the 02 load allocation keeps its
 * own pay_amount-only contract.
 */

/**
 * SQL twin of parseLoads() in queries/stats.ts: a leg carries a load when
 * its load_no holds any fragment other than "" / "—" once 、，;； and line
 * breaks are taken as separators and spaces stripped. Empty-mileage rates,
 * the operation dimension's loaded column, and the trend's empty column all
 * key off this one fragment - keep it in sync with parseLoads.
 */
const legHasLoad = Prisma.sql`EXISTS (
  SELECT 1 FROM unnest(string_to_array(
    regexp_replace(COALESCE(t.load_no, ''), '[、，;；\r\n]+', ',', 'g'), ',')) AS frag
  WHERE replace(frag, ' ', '') NOT IN ('', '—'))`;

/** One driver's period line of the 03 按司机 table */
export type DriverDimRow = {
  driverId: string;
  driverName: string;
  /** Base departures - same trip caliber as the allocation walker */
  trips: number;
  legs: number;
  miles: string;
  emptyMiles: string;
  pay: string;
};

export async function driverDimensionRows(
  period: Period,
  departmentIds?: string[] | null
): Promise<DriverDimRow[]> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  return prisma.$queryRaw<DriverDimRow[]>`
    SELECT d.id::text AS "driverId",
           d.full_name AS "driverName",
           count(*) FILTER (WHERE f.location_type = 'BASE')::int AS trips,
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.miles) FILTER (WHERE NOT ${legHasLoad}), 0)::text AS "emptyMiles",
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
    GROUP BY 1, 2
    -- order by the numeric aggregate, not the ::text output alias (text
    -- DESC would sort "80" above "282")
    ORDER BY sum(t.pay_amount + t.fuel_subsidy) DESC, d.full_name
  `;
}

/** One operation code's period line of the 04 按操作类型 table */
export type OperationDimRow = {
  code: string;
  label: string | null;
  requiresLoad: boolean;
  legs: number;
  miles: string;
  /** Miles on legs whose load_no actually parses to a load (parseLoads caliber) */
  loadedMiles: string;
  pay: string;
};

export async function operationDimensionRows(
  period: Period,
  departmentIds?: string[] | null
): Promise<OperationDimRow[]> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  return prisma.$queryRaw<OperationDimRow[]>`
    SELECT t.operation AS code,
           ot.label,
           COALESCE(ot.requires_load, false) AS "requiresLoad",
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.miles) FILTER (WHERE ${legHasLoad}), 0)::text AS "loadedMiles",
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.operation_types ot ON ot.code = t.operation
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
    GROUP BY 1, 2, 3, ot.sort_order
    ORDER BY ot.sort_order NULLS LAST, t.operation
  `;
}

/** One truck's period line of the 05 按车辆 table (off the leg's snapshot) */
export type TruckDimRow = {
  truckCode: string;
  drivers: number;
  trips: number;
  legs: number;
  miles: string;
  emptyMiles: string;
  pay: string;
};

export async function truckDimensionRows(
  period: Period,
  departmentIds?: string[] | null
): Promise<TruckDimRow[]> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  return prisma.$queryRaw<TruckDimRow[]>`
    SELECT COALESCE(t.truck_snapshot->>'truck_code', '') AS "truckCode",
           count(DISTINCT t.driver_id)::int AS drivers,
           count(*) FILTER (WHERE f.location_type = 'BASE')::int AS trips,
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.miles) FILTER (WHERE NOT ${legHasLoad}), 0)::text AS "emptyMiles",
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
    GROUP BY 1
    -- numeric aggregate again, not the ::text alias
    ORDER BY sum(t.miles) DESC, 1
  `;
}

/** One from→to lane's period line of the 06 按路线 table (top 30 by miles) */
export type LaneDimRow = {
  fromCode: string;
  toCode: string;
  legs: number;
  miles: string;
  pay: string;
};

export const LANE_LIMIT = 30;

export async function laneDimensionRows(
  period: Period,
  departmentIds?: string[] | null
): Promise<LaneDimRow[]> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  return prisma.$queryRaw<LaneDimRow[]>`
    SELECT COALESCE(f.code, '·') AS "fromCode",
           COALESCE(o.code, '·') AS "toCode",
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    LEFT JOIN ops.locations o ON o.id = t.to_location_id
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
    GROUP BY 1, 2
    ORDER BY sum(t.miles) DESC, 1, 2
    LIMIT ${LANE_LIMIT}
  `;
}

/** Top gauge figures for the selected period (pay = pay_amount + fuel_subsidy) */
export type PeriodTotals = {
  drivers: number;
  trips: number;
  legs: number;
  miles: string;
  emptyMiles: string;
  pay: string;
};

export async function periodDimensionTotals(
  period: Period,
  departmentIds?: string[] | null
): Promise<PeriodTotals> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  const [row] = await prisma.$queryRaw<PeriodTotals[]>`
    SELECT count(DISTINCT t.driver_id)::int AS drivers,
           count(*) FILTER (WHERE f.location_type = 'BASE')::int AS trips,
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.miles) FILTER (WHERE NOT ${legHasLoad}), 0)::text AS "emptyMiles",
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
  `;
  return row;
}

/**
 * Per-state mileage off the TRIPS themselves (驾驶舱地图口径): each leg's
 * miles attribute to its endpoint states - both ends in the same state
 * counts once in full, different states split 50/50, a known endpoint on
 * one side only takes the whole leg. Legs with no state on either end
 * (free-text endpoints or untagged locations) drop out of the map. This is
 * an endpoint-attribution estimate, NOT the fuel section's hand-entered
 * by-state rows (01 台账 keeps that caliber for cross-checking).
 */
export async function tripStateMiles(
  period: Period,
  departmentIds?: string[] | null
): Promise<Array<{ state: string; miles: string }>> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  return prisma.$queryRaw<Array<{ state: string; miles: string }>>`
    SELECT e.st::text AS state,
           COALESCE(sum(e.m), 0)::text AS miles
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    LEFT JOIN ops.locations o ON o.id = t.to_location_id
    CROSS JOIN LATERAL (VALUES
      (f.state_code,
       CASE WHEN f.state_code IS NULL THEN NULL
            WHEN o.state_code IS NULL OR o.state_code = f.state_code THEN t.miles
            ELSE t.miles / 2.0 END),
      (o.state_code,
       CASE WHEN o.state_code IS NULL THEN NULL
            WHEN f.state_code IS NULL THEN t.miles
            WHEN o.state_code <> f.state_code THEN t.miles / 2.0
            ELSE NULL END)
    ) AS e(st, m)
    WHERE t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
      ${deptClause}
      AND e.st IS NOT NULL
    GROUP BY 1
    HAVING sum(e.m) > 0
    ORDER BY sum(e.m) DESC
  `;
}

/** One week of the 8-period trend (numbers - feeds the charts directly) */
export type TrendPoint = {
  start: string;
  drivers: number;
  trips: number;
  legs: number;
  miles: number;
  pay: number;
  emptyMiles: number;
};

/**
 * The 8 periods ending at the selected one (not "today") - browsing history
 * drags the trend window along. One range scan grouped by the Saturday
 * period start (same alignment as periodPayTotals), merged against the
 * eight period templates in Node so empty weeks still render as zero rows.
 */
export async function periodTrend(
  period: Period,
  departmentIds?: string[] | null
): Promise<TrendPoint[]> {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  const periods = Array.from({ length: 8 }, (_, i) => shiftPeriod(period, i - 7));
  const rows = await prisma.$queryRaw<
    Array<Omit<TrendPoint, "miles" | "pay" | "emptyMiles"> & { miles: string; pay: string; emptyMiles: string }>
  >`
    SELECT (t.settle_effective_date
            - ((extract(dow from t.settle_effective_date) + 1) % 7) * interval '1 day')::date::text
             AS start,
           count(DISTINCT t.driver_id)::int AS drivers,
           count(*) FILTER (WHERE f.location_type = 'BASE')::int AS trips,
           count(*)::int AS legs,
           COALESCE(sum(t.miles), 0)::text AS miles,
           COALESCE(sum(t.pay_amount + t.fuel_subsidy), 0)::text AS pay,
           COALESCE(sum(t.miles) FILTER (WHERE NOT ${legHasLoad}), 0)::text AS "emptyMiles"
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    WHERE t.settle_effective_date >= ${periods[0].start}::date
      AND t.settle_effective_date <= ${periods[7].end}::date
      ${deptClause}
    GROUP BY 1
  `;
  const byStart = new Map(rows.map(r => [r.start, r]));
  return periods.map(p => {
    const r = byStart.get(p.start);
    return {
      start: p.start,
      drivers: r?.drivers ?? 0,
      trips: r?.trips ?? 0,
      legs: r?.legs ?? 0,
      miles: Number(r?.miles ?? 0),
      pay: Number(r?.pay ?? 0),
      emptyMiles: Number(r?.emptyMiles ?? 0)
    };
  });
}
