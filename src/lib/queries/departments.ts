import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Period } from "@/lib/period";
import type { RecordStatus } from "@/lib/labels";

/** One ops.departments row as picker/filter options cross the RSC boundary */
export type DepartmentOption = {
  id: string;
  code: string;
  name: string;
};

/** All ACTIVE departments for pickers/filters (sort_order first, then code).
 *  INACTIVE departments drop out of every surface - an off filter condition */
export async function listDepartmentOptions(): Promise<DepartmentOption[]> {
  return prisma.$queryRaw<DepartmentOption[]>`
    SELECT id::text, code, name
    FROM ops.departments
    WHERE status = 'ACTIVE'
    ORDER BY sort_order, code
  `;
}

/** Full roster for the admin page (INACTIVE rows included - that's the point) */
export type DepartmentRow = {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  notes: string | null;
  status: RecordStatus;
  /** Assigned ACTIVE drivers / trucks (the dimension's current footprint) */
  driver_count: number;
  truck_count: number;
  /** Accounts granted this department (isolation admins care about this) */
  account_count: number;
};

export async function listDepartments(): Promise<DepartmentRow[]> {
  return prisma.$queryRaw<DepartmentRow[]>`
    SELECT d.id::text, d.code, d.name, d.sort_order, d.notes, d.status::text AS status,
           (SELECT count(*) FROM ops.drivers x
            WHERE x.department_id = d.id AND x.status = 'ACTIVE')::int AS driver_count,
           (SELECT count(*) FROM ops.trucks x
            WHERE x.department_id = d.id AND x.status = 'ACTIVE')::int AS truck_count,
           (SELECT count(*) FROM common.user_departments g
            WHERE g.department_id = d.id)::int AS account_count
    FROM ops.departments d
    ORDER BY d.status = 'ACTIVE' DESC, d.sort_order, d.code
  `;
}

export async function getDepartmentById(id: string): Promise<DepartmentRow | null> {
  const rows = await prisma.$queryRaw<DepartmentRow[]>`
    SELECT d.id::text, d.code, d.name, d.sort_order, d.notes, d.status::text AS status,
           (SELECT count(*) FROM ops.drivers x
            WHERE x.department_id = d.id AND x.status = 'ACTIVE')::int AS driver_count,
           (SELECT count(*) FROM ops.trucks x
            WHERE x.department_id = d.id AND x.status = 'ACTIVE')::int AS truck_count,
           (SELECT count(*) FROM common.user_departments g
            WHERE g.department_id = d.id)::int AS account_count
    FROM ops.departments d
    WHERE d.id = ${id}::bigint
    LIMIT 1
  `;
  return rows[0] ?? null;
}

/**
 * WHERE fragment scoping a query to the account's department grants.
 * `departmentIds` is the live scope from getUserDepartmentIds(): NULL = no
 * grant = global (no clause); a non-empty list keeps only rows inside those
 * departments - unassigned rows (NULL department) are global-only, mirroring
 * assertDepartmentScope on the write side. `column` must reference the
 * drivers/trucks department_id column of the enclosing query.
 */
export function departmentScopeClause(
  departmentIds: string[] | null,
  column: Prisma.Sql
): Prisma.Sql {
  if (departmentIds === null || departmentIds.length === 0) return Prisma.empty;
  return Prisma.sql` AND ${column} IN (${Prisma.join(
    departmentIds.map(id => Prisma.sql`${id}::bigint`)
  )})`;
}

/** Per-department period rollup for the admin stats strip (数据统计页) */
export type DepartmentPeriodSummary = {
  id: string;
  code: string;
  name: string;
  /** ACTIVE drivers assigned to the department (roster context) */
  driver_count: number;
  /** Drivers with at least one leg in the period */
  trip_drivers: number;
  legs: number;
  miles: string;
  /** Trips-based pay (pay_amount + owner fuel subsidy; statement fees excluded) */
  pay: string;
};

export async function departmentPeriodSummaries(
  period: Period,
  departmentIds?: string[] | null
): Promise<DepartmentPeriodSummary[]> {
  const clause = departmentScopeClause(departmentIds ?? null, Prisma.sql`dep.id`);
  return prisma.$queryRaw<DepartmentPeriodSummary[]>`
    SELECT dep.id::text, dep.code, dep.name,
           (SELECT count(*) FROM ops.drivers dd
            WHERE dd.department_id = dep.id AND dd.status = 'ACTIVE')::int AS driver_count,
           count(DISTINCT t.driver_id)::int AS trip_drivers,
           count(t.id)::int AS legs,
           COALESCE(SUM(t.miles), 0)::text AS miles,
           COALESCE(SUM(t.pay_amount + t.fuel_subsidy), 0)::text AS pay
    FROM ops.departments dep
    JOIN ops.drivers d ON d.department_id = dep.id
    LEFT JOIN pay.trips t ON t.driver_id = d.id
      AND COALESCE(t.settle_date, t.trip_date) >= ${period.start}::date
      AND COALESCE(t.settle_date, t.trip_date) <= ${period.end}::date
    WHERE 1 = 1 ${clause}
    GROUP BY dep.id, dep.code, dep.name, dep.sort_order
    ORDER BY dep.sort_order, dep.code
  `;
}