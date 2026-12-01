"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/permissions";
import { withFlash } from "@/lib/search-params";
import { Prisma } from "@prisma/client";
import { makeBackWithError, setRecordStatus, str } from "@/lib/action-helpers";

const FIELDS = [
  "full_name",
  "driver_type",
  "price_as_driver",
  "pricing_mode",
  "department_id",
  "phone",
  "license_no",
  "license_class",
  "license_expires_on",
  "hire_date",
  "notes"
] as const;

/** pricing_mode whitelist - anything else falls back to per-leg pricing */
const PRICING_MODES = new Set(["LEG", "DAY", "ROUND_TRIP"]);

const backWithError = makeBackWithError({ basePath: "/dashboard/drivers", fields: FIELDS });

export async function saveDriver(formData: FormData) {
  await requirePermission("driver.write");

  const id = str(formData, "id");
  const fullName = str(formData, "full_name");
  const driverType = str(formData, "driver_type");
  const priceAsDriver = str(formData, "price_as_driver") === "1";
  const pricingModeRaw = str(formData, "pricing_mode");
  const pricingMode = PRICING_MODES.has(pricingModeRaw) ? pricingModeRaw : "LEG";
  // Whitelisted against the departments table: digits-only id must exist,
  // anything else (incl. "") falls back to unassigned
  const departmentRaw = str(formData, "department_id");
  const departmentId = /^\d+$/.test(departmentRaw)
    ? (
        await prisma.$queryRaw<Array<{ exists: boolean }>>`
          SELECT EXISTS (SELECT 1 FROM ops.departments WHERE id = ${departmentRaw}::bigint) AS exists
        `
      )[0]?.exists
      ? departmentRaw
      : null
    : null;
  const phone = str(formData, "phone") || null;
  const licenseNo = str(formData, "license_no") || null;
  const licenseClass = str(formData, "license_class") || null;
  const licenseExpiresOn = str(formData, "license_expires_on") || null;
  const hireDate = str(formData, "hire_date") || null;
  const notes = str(formData, "notes") || null;
  const returnTo = str(formData, "return_to");

  if (!fullName) backWithError("missing_name", formData);
  if (driverType !== "DRIVER" && driverType !== "OWNER") {
    backWithError("missing_type", formData);
  }

  if (id) {
    await prisma.$executeRaw`
      UPDATE ops.drivers SET
        full_name = ${fullName},
        driver_type = ${driverType}::ops.driver_type,
        price_as_driver = ${priceAsDriver},
        pricing_mode = ${pricingMode},
        department_id = ${departmentId}::bigint,
        phone = ${phone},
        license_no = ${licenseNo},
        license_class = ${licenseClass},
        license_expires_on = ${licenseExpiresOn}::date,
        hire_date = ${hireDate}::date,
        notes = ${notes},
        updated_at = now()
      WHERE id = ${id}::bigint
    `;
  } else {
    await prisma.$executeRaw`
      INSERT INTO ops.drivers(
        full_name, driver_type, price_as_driver, pricing_mode, department_id,
        phone, license_no, license_class, license_expires_on, hire_date, notes
      )
      VALUES (
        ${fullName}, ${driverType}::ops.driver_type, ${priceAsDriver}, ${pricingMode}, ${departmentId}::bigint,
        ${phone}, ${licenseNo}, ${licenseClass}, ${licenseExpiresOn}::date, ${hireDate}::date, ${notes}
      )
    `;
  }

  revalidatePath("/dashboard/drivers");
  revalidatePath("/dashboard");
  redirect(withFlash("/dashboard/drivers", returnTo, "saved"));
}

export async function setDriverStatus(formData: FormData) {
  await setRecordStatus(formData, {
    permission: "driver.write",
    table: Prisma.sql`ops.drivers`,
    basePath: "/dashboard/drivers",
    revalidatePaths: ["/dashboard"]
  });
}

/**
 * Delete one driver profile. The guard set is strict by design: only an
 * INACTIVE row with zero business references (trips, statements, truck
 * ownerships, linked account) may go - wage history is anchored on
 * driver_id and must never lose its owner. Referencing rows refuse with a
 * friendly error instead of the FK's raw 500.
 */
export async function deleteDriver(formData: FormData) {
  await requirePermission("driver.write");

  const id = str(formData, "id");
  const returnTo = str(formData, "return_to");
  const back = `/dashboard/drivers${returnTo ? `?${returnTo}` : ""}`;
  const backWithError = (error: string) => {
    const params = new URLSearchParams(returnTo);
    params.set("error", error);
    params.set("edit", id);
    redirect(`/dashboard/drivers?${params.toString()}`);
  };
  if (!id) redirect(back);

  // One read gathers status + every reference count that matters
  const rows = await prisma.$queryRaw<
    Array<{
      status: string;
      trips: number;
      statements: number;
      ownerships: number;
      linked: number;
    }>
  >`
    SELECT d.status::text AS status,
           (SELECT count(*) FROM pay.trips t WHERE t.driver_id = d.id)::int AS trips,
           (SELECT count(*) FROM pay.payroll_statements s WHERE s.driver_id = d.id)::int AS statements,
           (SELECT count(*) FROM ops.truck_ownerships o WHERE o.owner_driver_id = d.id)::int AS ownerships,
           (SELECT count(*) FROM common.users u WHERE u.id = d.linked_user_id)::int AS linked
    FROM ops.drivers d
    WHERE d.id = ${id}::bigint
    LIMIT 1
  `;
  const target = rows[0];
  if (!target) redirect(back);

  if (target.status !== "INACTIVE") backWithError("delete_only_inactive");
  if (target.trips > 0) backWithError("delete_has_trips");
  if (target.statements > 0) backWithError("delete_has_statements");
  if (target.ownerships > 0) backWithError("delete_has_ownerships");
  if (target.linked > 0) backWithError("delete_has_account");

  await prisma.$executeRaw`DELETE FROM ops.drivers WHERE id = ${id}::bigint`;

  revalidatePath("/dashboard/drivers");
  revalidatePath("/dashboard");
  redirect(withFlash("/dashboard/drivers", returnTo, "deleted"));
}
