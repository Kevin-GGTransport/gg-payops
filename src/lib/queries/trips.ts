import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { DriverType, OperationType } from "@/lib/labels";
import { defaultPeriod, shiftPeriod, type Period } from "@/lib/period";
import { departmentScopeClause } from "@/lib/queries/departments";

export type TripRow = {
  id: string;
  driver_id: string;
  /** Submit-time driver name snapshot (never follows later driver edits) */
  driver_name: string | null;
  /** Truck code from the submit-time truck_snapshot */
  truck_code: string | null;
  driver_type: DriverType;
  /** Owner flagged to bill at driver prices (pricing identity override) */
  price_as_driver: boolean;
  /** The driver's current department (attribution, not a pay snapshot) */
  department_id: string | null;
  department_code: string | null;
  /** Trip truck's size class off the snapshot (SMALL trips price differently) */
  vehicle_class: string | null;
  trip_date: string;
  operation: OperationType;
  load_no: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_code: string | null;
  to_code: string | null;
  /** Manually entered stop count (SMALL trucks) */
  stop_count: number;
  helped_unload: boolean;
  miles: string;
  fuel_gallons: string;
  pay_amount: string;
  /** Owner fuel subsidy snapshot (0 for plain drivers) */
  fuel_subsidy: string;
  notes: string | null;
  /** Shared marker when this leg belongs to a priced package */
  package_id: string | null;
  /** Carrier-side label, e.g. 往返打包 $200.00 (null on $0 member legs) */
  package_note: string | null;
  /** Pay-settlement period override (a period start); null = follow trip_date */
  settle_date: string | null;
  /** True while the leg sits inside a DONE statement's confirmation
   *  snapshot - the read-only archive guard keys off this */
  locked: boolean;
};

const TRIP_SELECT = Prisma.sql`
  SELECT t.id::text, t.driver_id::text, t.driver_name,
         t.truck_snapshot->>'truck_code' AS truck_code,
         d.driver_type::text AS driver_type, d.price_as_driver,
         d.department_id::text AS department_id, dep.code AS department_code,
         t.truck_snapshot->>'vehicle_class' AS vehicle_class,
         to_char(t.trip_date, 'YYYY-MM-DD') AS trip_date,
         t.operation::text AS operation, t.load_no,
         t.from_location_id::text AS from_location_id,
         t.to_location_id::text AS to_location_id,
         t.stop_count, t.helped_unload,
         f.code AS from_code, o.code AS to_code,
         t.miles::text, t.fuel_gallons::text, t.pay_amount::text, t.fuel_subsidy::text,
         t.notes, t.created_at,
         t.package_id, t.package_note,
         to_char(t.settle_date, 'YYYY-MM-DD') AS settle_date,
         EXISTS (
           SELECT 1 FROM pay.payroll_statements s
           WHERE s.driver_id = t.driver_id
             AND s.period_start = (COALESCE(t.settle_date, t.trip_date)
                 - ((extract(dow from COALESCE(t.settle_date, t.trip_date)) + 1) % 7)
                   * interval '1 day')::date
             AND s.status = 'DONE'
             AND (s.verify_snapshot->'legs')
                 @> jsonb_build_array(jsonb_build_object('id', t.id::text))
         ) AS locked
  FROM pay.trips t
  JOIN ops.drivers d ON d.id = t.driver_id
  LEFT JOIN ops.departments dep ON dep.id = d.department_id
  LEFT JOIN ops.locations f ON f.id = t.from_location_id
  LEFT JOIN ops.locations o ON o.id = t.to_location_id
`;

/** Paginated ledger page: rows plus the filter's total row count (drives
 *  the pager). Split from the old single window-function query - computing
 *  total via count(*) OVER () forced the locked EXISTS probe onto EVERY
 *  filtered row before LIMIT could trim; now the probe runs on the page's
 *  ≤pageSize rows only, and the count query drops the whole target list. */
export type TripListPage = { rows: TripRow[]; total: number };

/** Editable projection of one trip (powers the edit dialog) */
export type TripEditRow = {
  id: string;
  driver_id: string;
  driver_name: string | null;
  /** Driver type at edit time; wages reprice against it like entry rows */
  driver_type: DriverType | null;
  /** Owner flagged to bill at driver prices (pricing identity override) */
  price_as_driver: boolean;
  /** The driver's current department (write-side scope assertions) */
  department_id: string | null;
  /** Trip truck's size class off the snapshot (SMALL trips price differently) */
  vehicle_class: string | null;
  trip_date: string;
  operation: string;
  load_no: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_code: string | null;
  to_code: string | null;
  /** Manually entered stop count (SMALL trucks) */
  stop_count: number;
  helped_unload: boolean;
  miles: string;
  fuel_gallons: string;
  pay_amount: string;
  /** Owner fuel subsidy snapshot (0 for plain drivers) */
  fuel_subsidy: string;
  notes: string | null;
  package_id: string | null;
  package_note: string | null;
  /** Pay-settlement period override (a period start); null = follow trip_date */
  settle_date: string | null;
  /** True while the leg sits inside a DONE statement's confirmation
   *  snapshot - the read-only archive guard keys off this */
  locked: boolean;
};

export async function getTripById(id: string): Promise<TripEditRow | null> {
  const rows = await getTripsByIds([id]);
  return rows[0] ?? null;
}

/** Batch projection of getTripById (one IN query instead of N point reads) */
export async function getTripsByIds(ids: string[]): Promise<TripEditRow[]> {
  const valid = [...new Set(ids.filter(id => /^\d+$/.test(id)))];
  if (valid.length === 0) return [];
  return prisma.$queryRaw<TripEditRow[]>`
    SELECT t.id::text, t.driver_id::text, t.driver_name,
           d.driver_type::text AS driver_type, d.price_as_driver,
           d.department_id::text AS department_id,
           t.truck_snapshot->>'vehicle_class' AS vehicle_class,
           to_char(t.trip_date, 'YYYY-MM-DD') AS trip_date,
           t.operation::text AS operation, t.load_no,
           t.from_location_id::text AS from_location_id,
           t.to_location_id::text AS to_location_id,
           t.stop_count, t.helped_unload,
           f.code AS from_code, o.code AS to_code,
           t.miles::text, t.fuel_gallons::text, t.pay_amount::text, t.fuel_subsidy::text,
           t.notes,
           t.package_id, t.package_note,
           to_char(t.settle_date, 'YYYY-MM-DD') AS settle_date,
           EXISTS (
             SELECT 1 FROM pay.payroll_statements s
             WHERE s.driver_id = t.driver_id
               AND s.period_start = (COALESCE(t.settle_date, t.trip_date)
                   - ((extract(dow from COALESCE(t.settle_date, t.trip_date)) + 1) % 7)
                     * interval '1 day')::date
               AND s.status = 'DONE'
               AND (s.verify_snapshot->'legs')
                   @> jsonb_build_array(jsonb_build_object('id', t.id::text))
           ) AS locked
    FROM pay.trips t
    LEFT JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    LEFT JOIN ops.locations o ON o.id = t.to_location_id
    WHERE t.id IN (${Prisma.join(valid.map(id => Prisma.sql`${id}::bigint`))})
  `;
}

/** Trip ledger: filter by date range, drivers, operation, keyword; paginated */
export async function listTrips(filter: {
  driverIds?: string[];
  operation?: OperationType;
  q?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
  /** NULL = global (no clause); non-empty = only those departments */
  departmentIds?: string[] | null;
}): Promise<TripListPage> {
  const clauses: Prisma.Sql[] = [];
  if (filter.dateFrom) clauses.push(Prisma.sql`t.trip_date >= ${filter.dateFrom}::date`);
  if (filter.dateTo) clauses.push(Prisma.sql`t.trip_date <= ${filter.dateTo}::date`);
  if (filter.driverIds && filter.driverIds.length > 0) {
    clauses.push(Prisma.sql`t.driver_id IN (${Prisma.join(filter.driverIds.map(id => Prisma.sql`${id}::bigint`))})`);
  }
  // Join-style builder: the clause must NOT carry departmentScopeClause's
  // leading AND (that one is for WHERE 1 = 1 direct-append call sites)
  if (filter.departmentIds && filter.departmentIds.length > 0) {
    clauses.push(
      Prisma.sql`d.department_id IN (${Prisma.join(
        filter.departmentIds.map(id => Prisma.sql`${id}::bigint`)
      )})`
    );
  }
  if (filter.operation) {
    clauses.push(Prisma.sql`t.operation = ${filter.operation}`);
  }
  if (filter.q) {
    const like = `%${filter.q}%`;
    clauses.push(
      Prisma.sql`(t.driver_name ILIKE ${like} OR t.truck_snapshot->>'truck_code' ILIKE ${like} OR t.load_no ILIKE ${like} OR f.code ILIKE ${like} OR o.code ILIKE ${like})`
    );
  }
  const where = clauses.length > 0
    ? Prisma.sql` WHERE ${Prisma.join(clauses, " AND ")}`
    : Prisma.empty;
  const limit = filter.pageSize
    ? Prisma.sql` LIMIT ${filter.pageSize} OFFSET ${(Math.max(filter.page ?? 1, 1) - 1) * filter.pageSize}`
    : Prisma.empty;
  // The keyword clause reads f./o. codes, so the count query only pays for
  // the location joins when a keyword is set
  const countJoins = filter.q
    ? Prisma.sql`
      LEFT JOIN ops.locations f ON f.id = t.from_location_id
      LEFT JOIN ops.locations o ON o.id = t.to_location_id`
    : Prisma.empty;
  const [rows, totals] = await Promise.all([
    prisma.$queryRaw<TripRow[]>`
      ${TRIP_SELECT}${where}
      ORDER BY t.trip_date DESC, t.driver_name, t.created_at
      ${limit}
    `,
    prisma.$queryRaw<Array<{ total: number }>>`
      SELECT count(*)::int AS total
      FROM pay.trips t
      JOIN ops.drivers d ON d.id = t.driver_id
      ${countJoins}${where}
    `
  ]);
  return { rows, total: totals[0]?.total ?? 0 };
}

export type DriverPeriodTripRow = {
  id: string;
  driver_id: string;
  driver_name: string | null;
  driver_type: DriverType;
  price_as_driver: boolean;
  /** Trip truck's size class off the snapshot (SMALL trips price differently) */
  vehicle_class: string | null;
  trip_date: string;
  operation: OperationType;
  load_no: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_code: string | null;
  to_code: string | null;
  /** Manually entered stop count (SMALL trucks) */
  stop_count: number;
  helped_unload: boolean;
  miles: string;
  fuel_gallons: string;
  pay_amount: string;
  /** Owner fuel subsidy snapshot (0 for plain drivers) */
  fuel_subsidy: string;
  notes: string | null;
  package_id: string | null;
  package_note: string | null;
  /** Manual intra-day order (payroll sheet drag); NULL = auto chain order */
  sort_order: number | null;
  /** Pay-settlement period override (a period start); non-NULL = deferred
   *  into this period (real trip_date sits in another, frozen period) */
  settle_date: string | null;
};

/** Minimal leg shape the day-chainer keys off (ids are stable slot keys) */
export type ChainableLeg = {
  id: string;
  from_location_id: string | null;
  to_location_id: string | null;
};

/**
 * Try to walk the whole day as ONE route: an Eulerian trail over the leg
 * multigraph (each leg is an edge, its destination feeds the next origin).
 * Choices and the start anchor follow entry order (id); the step budget
 * guards pathological days. Returns null when no full trail exists.
 */
function oneDayTrail<T extends ChainableLeg>(chainable: T[]): T[] | null {
  const outgoing = new Map<string, T[]>();
  for (const leg of chainable) {
    // Chaining keys by origin; a null-from leg can only ever start a trail,
    // so it never needs an outgoing bucket
    if (leg.from_location_id === null) continue;
    const bucket = outgoing.get(leg.from_location_id);
    if (bucket) bucket.push(leg);
    else outgoing.set(leg.from_location_id, [leg]);
  }
  const trail: T[] = [];
  const used = new Set<string>();
  let budget = 5000;

  const walk = (origin: string | null): boolean => {
    if (used.size === chainable.length) return true;
    for (const cand of origin === null ? [] : outgoing.get(origin) ?? []) {
      if (used.has(cand.id) || budget-- <= 0) continue;
      used.add(cand.id);
      trail.push(cand);
      if (walk(cand.to_location_id)) return true;
      used.delete(cand.id);
      trail.pop();
    }
    return false;
  };

  // Start candidates in entry order; null destinations cannot continue
  for (const start of chainable) {
    used.add(start.id);
    trail.push(start);
    if (walk(start.to_location_id)) return trail;
    used.delete(start.id);
    trail.pop();
    if (budget <= 0) return null;
  }
  return null;
}

/**
 * Greedy fallback for days that cannot fully chain (missed legs, disjoint
 * tours): follow origin -> destination while possible, restart from the
 * earliest entered leftover when the chain breaks.
 */
function greedyChain<T extends ChainableLeg>(chainable: T[]): T[] {
  const chained: T[] = [];
  const remaining = [...chainable];
  while (remaining.length > 0) {
    const last = chained[chained.length - 1];
    const found = last?.to_location_id
      ? remaining.findIndex(l => l.from_location_id === last.to_location_id)
      : -1;
    chained.push(...remaining.splice(found === -1 ? 0 : found, 1));
  }
  return chained;
}

/**
 * Order one day's legs head-to-tail: each leg's destination feeds the next
 * leg's origin, round trips stay together. Days whose legs form one route
 * come out as a single unbroken chain; otherwise entry order (id) decides
 * ties and restarts. NULL-origin legs never chain and go last.
 */
export function chainDayLegs<T extends ChainableLeg>(legs: T[]): T[] {
  const chainable = legs.filter(l => l.from_location_id !== null);
  const orphans = legs.filter(l => l.from_location_id === null);
  return [...(oneDayTrail(chainable) ?? greedyChain(chainable)), ...orphans];
}

/**
 * Payroll drill-down: every leg of one driver inside the period, plain SQL
 * order - days by trip_date, then sort_order (the intra-day ordinal written
 * at entry/append, rewritten dense by the sheet drag; NULLS LAST + id only
 * tiebreak the rare stale number a claim release can leave behind).
 */
export async function driverPeriodTrips(period: Period, driverId: string) {
  return prisma.$queryRaw<DriverPeriodTripRow[]>`
    SELECT t.id::text, t.driver_id::text, t.driver_name,
           d.driver_type::text AS driver_type, d.price_as_driver,
           t.truck_snapshot->>'vehicle_class' AS vehicle_class,
           to_char(t.trip_date, 'YYYY-MM-DD') AS trip_date,
           t.operation::text AS operation, t.load_no,
           t.from_location_id::text AS from_location_id,
           t.to_location_id::text AS to_location_id,
           t.stop_count, t.helped_unload,
           f.code AS from_code, o.code AS to_code,
           t.miles::text, t.fuel_gallons::text, t.pay_amount::text, t.fuel_subsidy::text,
           t.notes,
           t.package_id, t.package_note,
           t.sort_order,
           to_char(t.settle_date, 'YYYY-MM-DD') AS settle_date
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    LEFT JOIN ops.locations o ON o.id = t.to_location_id
    WHERE t.driver_id = ${driverId}::bigint
      AND t.settle_effective_date >= ${period.start}::date
      AND t.settle_effective_date <= ${period.end}::date
    ORDER BY t.trip_date, t.sort_order NULLS LAST, t.id
  `;
}

/**
 * Wage totals keyed by period start (Sat~Fri), bounded to the recent window
 * (default period and 7 back) — powers the period picker's per-period wage
 * column; older picker months degrade to no hint instead of an unbounded
 * all-history scan on every detail-page view. Keys off the settlement
 * override so claimed legs count in their paying period.
 */
export async function periodPayTotals(departmentIds?: string[] | null) {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  const since = shiftPeriod(defaultPeriod(), -7).start;
  const rows = await prisma.$queryRaw<Array<{ period_start: string; legs: number; pay: string }>>`
    SELECT (t.settle_effective_date
            - ((extract(dow from t.settle_effective_date) + 1) % 7) * interval '1 day')::date::text
             AS period_start,
           count(*)::int AS legs,
           COALESCE(SUM(t.pay_amount), 0)::text AS pay
    FROM pay.trips t
    JOIN ops.drivers d ON d.id = t.driver_id
    WHERE t.settle_effective_date >= ${since}::date ${deptClause}
    GROUP BY 1
  `;
  return Object.fromEntries(
    rows.map(r => [r.period_start, { legs: r.legs, pay: Number(r.pay) }] as const)
  );
}

/** One unsettled leg as listed on the claim panel of the open period sheet */
export type UnsettledTripRow = {
  id: string;
  trip_date: string;
  operation: string;
  load_no: string;
  from_code: string | null;
  to_code: string | null;
  miles: string;
  fuel_gallons: string;
  pay_amount: string;
  /** The already-confirmed (frozen) period the leg's own date falls into */
  frozen_period_start: string;
  frozen_period_end: string;
};

/**
 * Unsettled legs of one driver: entered after their own period's statement
 * was driver-confirmed (DONE) and absent from its confirmation snapshot, so
 * their wage counts in no sheet - and never claimed into another period
 * (settle_date NULL). Legacy DONE rows without a snapshot are treated as
 * fully settled to avoid false positives. These are the legs the open
 * period's claim panel offers to fold into the current settlement.
 */
export async function unsettledTripsForDriver(driverId: string): Promise<UnsettledTripRow[]> {
  return prisma.$queryRaw<UnsettledTripRow[]>`
    SELECT t.id::text,
           to_char(t.trip_date, 'YYYY-MM-DD') AS trip_date,
           t.operation::text AS operation, t.load_no,
           f.code AS from_code, o.code AS to_code,
           t.miles::text, t.fuel_gallons::text, t.pay_amount::text,
           to_char(s.period_start, 'YYYY-MM-DD') AS frozen_period_start,
           to_char(s.period_end, 'YYYY-MM-DD') AS frozen_period_end
    FROM pay.trips t
    LEFT JOIN ops.locations f ON f.id = t.from_location_id
    LEFT JOIN ops.locations o ON o.id = t.to_location_id
    JOIN pay.payroll_statements s
      ON s.driver_id = t.driver_id
     AND s.period_start = (t.trip_date - ((extract(dow from t.trip_date) + 1) % 7) * interval '1 day')::date
    WHERE t.driver_id = ${driverId}::bigint
      AND t.settle_date IS NULL
      AND s.status = 'DONE'
      AND s.verify_snapshot IS NOT NULL
      AND NOT ((s.verify_snapshot->'legs') @> jsonb_build_array(jsonb_build_object('id', t.id::text)))
    ORDER BY t.trip_date, t.id
  `;
}
