import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { Period } from "@/lib/period";

/** One ops.departments row as picker/filter options cross the RSC boundary */
export type DepartmentOption = {
  id: string;
  code: string;
  name: string;
};

/** All departments for pickers/filters (sort_order first, then code) */
export async function listDepartmentOptions(): Promise<DepartmentOption[]> {
  return prisma.$queryRaw<DepartmentOption[]>`
    SELECT id::text, code, name
    FROM ops.departments
    ORDER BY sort_order, code
  `;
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
