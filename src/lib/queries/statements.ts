import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Period } from "@/lib/period";
import type { DriverType, StatementStatus } from "@/lib/labels";
import { departmentScopeClause } from "@/lib/queries/departments";

/**
 * One driver's period rollup as shown on the payroll page. `status === null`
 * means no statement exists - only ACTIVE drivers without trips (no entry,
 * nothing to pay); every driver with trips gets a statement at entry time.
 */
export type StatementRow = {
  id: string | null;
  driver_id: string;
  full_name: string;
  driver_type: DriverType;
  /** The driver's current department (attribution, not a pay snapshot) */
  department_id: string | null;
  department_code: string | null;
  period_start: string;
  period_end: string;
  status: StatementStatus | null;
  /** Permanent flag: trips changed under a checked statement (detail red) */
  edited_after_verify: boolean;
  trip_days: number;
  leg_count: number;
  total_miles: string;
  total_fuel: string;
  total_pay: string;
  /** Owner fuel subsidy of the period (live in DRAFT, frozen once checked) */
  total_fuel_subsidy: string;
  /** Version-config subsidies (live in DRAFT, frozen once checked) */
  total_weekend_subsidy: string;
  total_unload_subsidy: string;
  total_attendance_subsidy: string;
  /** Signed net of custom fees (ADD minus SUB); stays editable after verify */
  total_custom_fees: string;
  /** Custom fee rows as stored (jsonb array; parse via parseCustomFees) */
  custom_fees: unknown;
  /** Leg counts per operation code (live in DRAFT, frozen once checked) */
  op_counts: Record<string, number>;
  trucks: string;
  note: string | null;
  /** Gallons summed off fuel_detail (the by-state rollup, not total_fuel) */
  fuel_gal: string;
  /** Live trip sum for the period (the list's "differs from frozen" hint) */
  live_pay: string;
  /** Verification-time snapshot (jsonb as stored; null before 0031 / drafts) */
  verify_snapshot: unknown;
  /** By-state fuel rows (jsonb as stored; detail-shape only, parse via
   *  parseFuelDetail - absent on the list shape's rows) */
  fuel_detail?: unknown;
};

/** A stored statement: id/status always present (merged rows may lack them) */
export type GeneratedStatementRow = Omit<StatementRow, "id" | "status"> & {
  id: string;
  status: StatementStatus;
};

/** One leg's editable fields as frozen at verification (raw strings off jsonb) */
export type SnapshotLeg = {
  id: string;
  trip_date: string;
  operation: string;
  load_no: string | null;
  from_code: string | null;
  to_code: string | null;
  miles: string;
  fuel_gallons: string;
  pay_amount: string;
  notes: string | null;
};

/** One fuel-by-state row as frozen at verification */
export type SnapshotFuelRow = {
  stateCode: string;
  gallons: number;
  miles: number;
  amount: number;
};

/** The subsidy totals as frozen at verification (0038+ snapshots only) */
export type SnapshotSubsidies = {
  weekend: number;
  unload: number;
  attendance: number;
};

/** One attendance day mark as frozen at verification (0038+ snapshots only) */
export type SnapshotDayMark = {
  date: string;
  fullAttendance: boolean;
};

/** The whole verification-time snapshot stored on the statement row */
export type VerifySnapshot = {
  legs: SnapshotLeg[];
  fuel: SnapshotFuelRow[];
  /** Optional: legacy DONE snapshots (pre-0038) carry no subsidy block */
  subsidies?: SnapshotSubsidies;
  dayMarks?: SnapshotDayMark[];
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const str = (v: unknown): string | null => (typeof v === "string" ? v : null);

/**
 * Narrow the jsonb payload into a VerifySnapshot. jsonb is trusted-by-us
 * storage but still external input to the type system: anything malformed
 * (legacy shapes, truncation, manual edits) falls back to null, which the
 * detail sheet renders as the statement-level red only.
 */
export function parseVerifySnapshot(value: unknown): VerifySnapshot | null {
  if (!isRecord(value)) return null;
  const legs = value.legs;
  const fuel = value.fuel;
  if (!Array.isArray(legs) || !Array.isArray(fuel)) return null;
  const parsedLegs: SnapshotLeg[] = [];
  for (const leg of legs) {
    if (!isRecord(leg)) return null;
    const id = str(leg.id);
    const date = str(leg.trip_date);
    const operation = str(leg.operation);
    if (id === null || date === null || operation === null) return null;
    parsedLegs.push({
      id,
      trip_date: date,
      operation,
      load_no: str(leg.load_no),
      from_code: str(leg.from_code),
      to_code: str(leg.to_code),
      miles: str(leg.miles) ?? "0",
      fuel_gallons: str(leg.fuel_gallons) ?? "0",
      pay_amount: str(leg.pay_amount) ?? "0",
      notes: str(leg.notes)
    });
  }
  const parsedFuel: SnapshotFuelRow[] = [];
  for (const row of fuel) {
    if (!isRecord(row)) return null;
    const stateCode = str(row.stateCode);
    const gallons = row.gallons;
    const miles = row.miles;
    const amount = row.amount;
    if (
      stateCode === null ||
      typeof gallons !== "number" ||
      typeof miles !== "number" ||
      typeof amount !== "number"
    ) {
      return null;
    }
    parsedFuel.push({ stateCode, gallons, miles, amount });
  }
  // Optional blocks: legacy snapshots (pre-0038) carry neither - their absence
  // is meaningful (no retroactive money), never an error
  let subsidies: SnapshotSubsidies | undefined;
  const rawSubsidies = value.subsidies;
  if (rawSubsidies !== undefined) {
    if (!isRecord(rawSubsidies)) return null;
    const weekend = rawSubsidies.weekend;
    const unload = rawSubsidies.unload;
    const attendance = rawSubsidies.attendance;
    if (
      typeof weekend !== "number" ||
      typeof unload !== "number" ||
      typeof attendance !== "number"
    ) {
      return null;
    }
    subsidies = { weekend, unload, attendance };
  }
  let dayMarks: SnapshotDayMark[] | undefined;
  const rawMarks = value.dayMarks;
  if (rawMarks !== undefined) {
    if (!Array.isArray(rawMarks)) return null;
    dayMarks = [];
    for (const mark of rawMarks) {
      if (!isRecord(mark)) return null;
      const date = str(mark.date);
      if (date === null || typeof mark.fullAttendance !== "boolean") return null;
      dayMarks.push({ date, fullAttendance: mark.fullAttendance });
    }
  }
  return { legs: parsedLegs, fuel: parsedFuel, subsidies, dayMarks };
}

export type StatementStatusCounts = {
  total: number;
  draft: number;
  verified: number;
};

/**
 * List/dashboard shape: drops the payloads the lists never read. The heavy
 * jsonb columns (verify_snapshot ≈ every leg + fuel of the period,
 * custom_fees) come off every row, and the live_pay trips scan only runs for
 * DONE rows - the "differs from frozen" hint is only consumed for those.
 */
export type StatementListRow = Omit<
  StatementRow,
  "verify_snapshot" | "custom_fees" | "live_pay"
> & {
  /** NULL unless status = DONE (see above; readers gate on DONE) */
  live_pay: string | null;
};

/** A stored statement: id/status always present (merged rows may lack them) */
export type GeneratedStatementListRow = Omit<StatementListRow, "id" | "status"> & {
  id: string;
  status: StatementStatus;
};

const STATEMENT_LIST_SELECT = Prisma.sql`
  SELECT s.id::text, s.driver_id::text, d.full_name, d.driver_type::text AS driver_type,
         d.department_id::text AS department_id, dep.code AS department_code,
         to_char(s.period_start, 'YYYY-MM-DD') AS period_start,
         to_char(s.period_end, 'YYYY-MM-DD') AS period_end,
         s.status::text AS status, s.edited_after_verify,
         s.trip_days, s.leg_count,
         s.total_miles::text AS total_miles, s.total_fuel::text AS total_fuel,
         s.total_pay::text AS total_pay, s.total_fuel_subsidy::text AS total_fuel_subsidy,
         s.total_weekend_subsidy::text AS total_weekend_subsidy,
         s.total_unload_subsidy::text AS total_unload_subsidy,
         s.total_attendance_subsidy::text AS total_attendance_subsidy,
         s.total_custom_fees::text AS total_custom_fees,
         s.op_counts, s.trucks, s.note,
         (SELECT COALESCE(sum((e->>'gallons')::numeric), 0)
          FROM jsonb_array_elements(s.fuel_detail) e)::text AS fuel_gal,
         (CASE WHEN s.status = 'DONE' THEN
           (SELECT COALESCE(sum(t.pay_amount), 0)
            FROM pay.trips t
            WHERE t.driver_id = s.driver_id
              AND t.settle_effective_date >= s.period_start
              AND t.settle_effective_date <= s.period_end)
         END)::text AS live_pay
  FROM pay.payroll_statements s
  JOIN ops.drivers d ON d.id = s.driver_id
  LEFT JOIN ops.departments dep ON dep.id = d.department_id
`;

/** Detail shape: adds the jsonb payloads the detail sheet parses
 *  (verify_snapshot diff marks, custom-fee editing). */
const STATEMENT_DETAIL_SELECT = Prisma.sql`
  SELECT s.id::text, s.driver_id::text, d.full_name, d.driver_type::text AS driver_type,
         d.department_id::text AS department_id, dep.code AS department_code,
         to_char(s.period_start, 'YYYY-MM-DD') AS period_start,
         to_char(s.period_end, 'YYYY-MM-DD') AS period_end,
         s.status::text AS status, s.edited_after_verify,
         s.trip_days, s.leg_count,
         s.total_miles::text AS total_miles, s.total_fuel::text AS total_fuel,
         s.total_pay::text AS total_pay, s.total_fuel_subsidy::text AS total_fuel_subsidy,
         s.total_weekend_subsidy::text AS total_weekend_subsidy,
         s.total_unload_subsidy::text AS total_unload_subsidy,
         s.total_attendance_subsidy::text AS total_attendance_subsidy,
         s.total_custom_fees::text AS total_custom_fees, s.custom_fees,
         s.op_counts, s.trucks, s.note,
         (SELECT COALESCE(sum((e->>'gallons')::numeric), 0)
          FROM jsonb_array_elements(s.fuel_detail) e)::text AS fuel_gal,
         (SELECT COALESCE(sum(t.pay_amount), 0)
          FROM pay.trips t
          WHERE t.driver_id = s.driver_id
            AND t.settle_effective_date >= s.period_start
            AND t.settle_effective_date <= s.period_end)::text AS live_pay,
         s.verify_snapshot, s.fuel_detail
  FROM pay.payroll_statements s
  JOIN ops.drivers d ON d.id = s.driver_id
  LEFT JOIN ops.departments dep ON dep.id = d.department_id
`;

/**
 * Statement list: every period by default, one period when `period` is set.
 * Status tabs and the name search share the period/q scoping so the counts
 * always match what the tabs will show. `driverId` scopes to one driver
 * (driver-linked accounts only ever see their own sheets);
 * `departmentIds` scopes to the account's grants (NULL = global).
 */
export async function listStatements(filter: {
  period: string | null;
  status: StatementStatus | "all";
  q: string;
  driverId?: string | null;
  /** NULL = global (no clause); non-empty = only those departments */
  departmentIds?: string[] | null;
  /** Optional pagination (the global archive tab); the period rollup and the
   *  single-driver card feed stay unpaginated - counts always cover the full
   *  filter so the status tabs keep their numbers */
  page?: number;
  pageSize?: number;
}) {
  const scope = [
    filter.period ? Prisma.sql` AND s.period_start = ${filter.period}::date` : Prisma.sql``,
    filter.q ? Prisma.sql` AND d.full_name ILIKE ${`%${filter.q}%`}` : Prisma.sql``,
    filter.driverId ? Prisma.sql` AND s.driver_id = ${filter.driverId}::bigint` : Prisma.sql``,
    departmentScopeClause(filter.departmentIds ?? null, Prisma.sql`d.department_id`)
  ];
  // The 核对 tab covers both checked states (VERIFIED + DONE driver
  // confirmed) so confirmed sheets never fall out of the tab
  const statusClause =
    filter.status === "all"
      ? Prisma.sql``
      : filter.status === "VERIFIED"
        ? Prisma.sql` AND s.status IN ('VERIFIED', 'DONE')`
        : Prisma.sql` AND s.status = ${filter.status}::pay.statement_status`;

  const limit = filter.pageSize
    ? Prisma.sql` LIMIT ${filter.pageSize} OFFSET ${(Math.max(filter.page ?? 1, 1) - 1) * filter.pageSize}`
    : Prisma.empty;
  const [rows, counts] = await Promise.all([
    prisma.$queryRaw<GeneratedStatementListRow[]>`
      ${STATEMENT_LIST_SELECT}
      WHERE 1 = 1 ${scope[0]} ${scope[1]} ${scope[2]} ${scope[3]} ${statusClause}
      ORDER BY s.period_start DESC, d.full_name
      ${limit}
    `,
    prisma.$queryRaw<StatementStatusCounts[]>`
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE s.status = 'DRAFT')::int AS draft,
             count(*) FILTER (WHERE s.status IN ('VERIFIED', 'DONE'))::int AS verified
      FROM pay.payroll_statements s
      JOIN ops.drivers d ON d.id = s.driver_id
      WHERE 1 = 1 ${scope[0]} ${scope[1]} ${scope[2]} ${scope[3]}
    `
  ]);
  return { rows, counts: counts[0] ?? { total: 0, draft: 0, verified: 0 } };
}

export async function getStatementById(id: string) {
  const rows = await prisma.$queryRaw<GeneratedStatementRow[]>`
    ${STATEMENT_DETAIL_SELECT} WHERE s.id = ${id}::bigint LIMIT 1
  `;
  return rows[0] ?? null;
}

/** The driver's statement for one period, shown on the period detail sheet */
export async function getStatementByDriverPeriod(driverId: string, periodStart: string) {
  const rows = await prisma.$queryRaw<GeneratedStatementRow[]>`
    ${STATEMENT_DETAIL_SELECT}
    WHERE s.driver_id = ${driverId}::bigint AND s.period_start = ${periodStart}::date
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/** Full-attendance day marks of one (driver, period), feeding the day ledger's
 *  checkboxes (written with the sheet save, frozen with the DONE snapshot) */
export async function statementDayMarks(
  driverId: string,
  periodStart: string
): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ day_date: string }>>`
    SELECT to_char(m.day_date, 'YYYY-MM-DD') AS day_date
    FROM pay.statement_day_marks m
    JOIN pay.payroll_statements s ON s.id = m.statement_id
    WHERE s.driver_id = ${driverId}::bigint AND s.period_start = ${periodStart}::date
      AND m.full_attendance
    ORDER BY m.day_date
  `;
  return rows.map(r => r.day_date);
}

/** Per-period statement totals, feeding the period picker's wage column */
export async function statementPeriodTotals(
  driverId?: string | null,
  departmentIds?: string[] | null
) {
  // pay.payroll_statements has no department column - scope via the drivers
  // join instead of departmentScopeClause's flat-column contract
  const where =
    driverId && departmentIds && departmentIds.length > 0
      ? Prisma.sql`WHERE driver_id = ${driverId}::bigint
           AND driver_id IN (SELECT id FROM ops.drivers WHERE department_id IN (${Prisma.join(
             departmentIds.map(id => Prisma.sql`${id}::bigint`)
           )}))`
      : driverId
        ? Prisma.sql`WHERE driver_id = ${driverId}::bigint`
        : departmentIds && departmentIds.length > 0
          ? Prisma.sql`WHERE driver_id IN (SELECT id FROM ops.drivers WHERE department_id IN (${Prisma.join(
              departmentIds.map(id => Prisma.sql`${id}::bigint`)
            )}))`
          : Prisma.empty;
  const rows = await prisma.$queryRaw<{ start: string; legs: number; pay: string }[]>`
    SELECT to_char(period_start, 'YYYY-MM-DD') AS start,
           sum(leg_count)::int AS legs,
           sum(total_pay + total_fuel_subsidy + total_weekend_subsidy
               + total_unload_subsidy + total_attendance_subsidy
               + total_custom_fees)::text AS pay
    FROM pay.payroll_statements
    ${where}
    GROUP BY period_start
  `;
  return Object.fromEntries(
    rows.map(r => [r.start, { legs: r.legs, pay: Number(r.pay) }])
  ) satisfies Record<string, { legs: number; pay: number }>;
}

/**
 * One period's full rollup: every stored statement, plus ACTIVE drivers
 * without one (no trips - dimmed zero rows for roster context). Drivers who
 * were deactivated after their statement was created still show their row
 * (the pay is owed). Statement numbers are live in DRAFT, frozen once checked
 * (VERIFIED and DONE alike). `driverId` scopes the whole rollup to one driver
 * (the driver-linked account view: no roster context, no other sheets).
 */
export async function mergedPeriodStatements(
  period: Period,
  driverId?: string | null,
  departmentIds?: string[] | null
): Promise<StatementListRow[]> {
  // Roster-context arm below (ACTIVE drivers with no statement yet) scopes by
  // the drivers table's own department column
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`d.department_id`);
  const [generated, actives] = await Promise.all([
    listStatements({ period: period.start, status: "all", q: "", driverId, departmentIds }),
    driverId
      ? prisma.$queryRaw<
          Array<{
            driver_id: string;
            full_name: string;
            driver_type: DriverType;
            department_id: string | null;
            department_code: string | null;
          }>
        >`
          SELECT d.id::text AS driver_id, d.full_name, d.driver_type::text AS driver_type,
                 d.department_id::text AS department_id, dep.code AS department_code
          FROM ops.drivers d
          LEFT JOIN ops.departments dep ON dep.id = d.department_id
          WHERE d.status = 'ACTIVE' AND d.id = ${driverId}::bigint
        `
      : prisma.$queryRaw<
          Array<{
            driver_id: string;
            full_name: string;
            driver_type: DriverType;
            department_id: string | null;
            department_code: string | null;
          }>
        >`
          SELECT d.id::text AS driver_id, d.full_name, d.driver_type::text AS driver_type,
                 d.department_id::text AS department_id, dep.code AS department_code
          FROM ops.drivers d
          LEFT JOIN ops.departments dep ON dep.id = d.department_id
          WHERE d.status = 'ACTIVE' ${deptClause}
        `
  ]);
  const byDriver = new Map(generated.rows.map(s => [s.driver_id, s]));

  const rows: StatementListRow[] = [...generated.rows];
  for (const d of actives) {
    if (byDriver.has(d.driver_id)) continue;
    rows.push({
      id: null,
      driver_id: d.driver_id,
      full_name: d.full_name,
      driver_type: d.driver_type,
      department_id: d.department_id,
      department_code: d.department_code,
      period_start: period.start,
      period_end: period.end,
      status: null,
      edited_after_verify: false,
      trip_days: 0,
      leg_count: 0,
      total_miles: "0",
      total_fuel: "0",
      total_pay: "0",
      total_fuel_subsidy: "0",
      total_weekend_subsidy: "0",
      total_unload_subsidy: "0",
      total_attendance_subsidy: "0",
      total_custom_fees: "0",
      op_counts: {},
      trucks: "",
      note: null,
      fuel_gal: "0",
      live_pay: "0"
    });
  }
  rows.sort((a, b) => a.full_name.localeCompare(b.full_name, "zh-Hans-CN"));
  return rows;
}
