import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type { DriverType, PricingMode, RecordStatus } from "@/lib/labels";
import { departmentScopeClause } from "@/lib/queries/departments";

export type DriverRow = {
  id: string;
  full_name: string;
  driver_type: DriverType;
  /** Owner-type driver billed at driver prices everywhere */
  price_as_driver: boolean;
  /** Entry-sheet pricing mode the 计价 dropdown follows on driver pick */
  pricing_mode: PricingMode;
  /** The driver's department; trips/statements inherit it via join */
  department_id: string | null;
  department_code: string | null;
  phone: string | null;
  license_no: string | null;
  license_class: string | null;
  license_expires_on: string | null;
  hire_date: string | null;
  status: RecordStatus;
  notes: string | null;
};

const DRIVER_SELECT = Prisma.sql`
  SELECT d.id::text, d.full_name, d.driver_type::text AS driver_type, d.price_as_driver,
         d.pricing_mode,
         d.department_id::text AS department_id, dep.code AS department_code,
         d.phone, d.license_no, d.license_class,
         to_char(d.license_expires_on, 'YYYY-MM-DD') AS license_expires_on,
         to_char(d.hire_date, 'YYYY-MM-DD') AS hire_date,
         d.status::text AS status, d.notes
  FROM ops.drivers d
  LEFT JOIN ops.departments dep ON dep.id = d.department_id
`;

export async function listDrivers(filter: {
  type: DriverType | "all";
  q: string;
  /** NULL = global (no clause); non-empty = only those departments */
  departmentIds?: string[] | null;
}) {
  const typeClause = filter.type === "all"
    ? Prisma.sql``
    : Prisma.sql` AND d.driver_type = ${filter.type.toUpperCase()}::ops.driver_type`;
  const qPattern = `%${filter.q}%`;
  const qClause = filter.q
    ? Prisma.sql` AND (d.full_name ILIKE ${qPattern} OR d.phone ILIKE ${qPattern} OR d.license_no ILIKE ${qPattern})`
    : Prisma.sql``;
  const deptClause = departmentScopeClause(filter.departmentIds ?? null, Prisma.sql`d.department_id`);

  return prisma.$queryRaw<DriverRow[]>`
    ${DRIVER_SELECT}
    WHERE 1 = 1 ${typeClause} ${qClause} ${deptClause}
    ORDER BY d.status = 'ACTIVE' DESC, d.full_name
  `;
}

export async function getDriverById(id: string) {
  const rows = await prisma.$queryRaw<DriverRow[]>`
    ${DRIVER_SELECT} WHERE d.id = ${id}::bigint LIMIT 1
  `;
  return rows[0] ?? null;
}

export async function driverTypeCounts(departmentIds?: string[] | null) {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`department_id`);
  const rows = await prisma.$queryRaw<{ total: bigint; driver_count: bigint; owner_count: bigint }[]>`
    SELECT count(*) AS total,
           count(*) FILTER (WHERE driver_type = 'DRIVER') AS driver_count,
           count(*) FILTER (WHERE driver_type = 'OWNER') AS owner_count
    FROM ops.drivers
    WHERE 1 = 1 ${deptClause}
  `;
  return {
    total: Number(rows[0]?.total ?? 0),
    driver: Number(rows[0]?.driver_count ?? 0),
    owner: Number(rows[0]?.owner_count ?? 0)
  };
}

export async function activeDriverOptions(departmentIds?: string[] | null) {
  const deptClause = departmentScopeClause(departmentIds ?? null, Prisma.sql`department_id`);
  return prisma.$queryRaw<
    {
      id: string;
      full_name: string;
      driver_type: DriverType;
      price_as_driver: boolean;
      pricing_mode: PricingMode;
      /** The driver's department (wage-version resolution) */
      department_id: string | null;
    }[]
  >`
    SELECT id::text, full_name, driver_type::text AS driver_type, price_as_driver, pricing_mode,
           department_id::text AS department_id
    FROM ops.drivers WHERE status = 'ACTIVE' ${deptClause}
    ORDER BY driver_type, full_name
  `;
}
