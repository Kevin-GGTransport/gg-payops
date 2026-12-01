"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/permissions";
import { withFlash } from "@/lib/search-params";
import { codeTaken, makeBackWithError, setRecordStatus, str } from "@/lib/action-helpers";

const backWithError = makeBackWithError({
  basePath: "/dashboard/departments",
  fields: ["code", "name", "sort_order", "notes"]
});

/**
 * Create or edit one department (the master-data page's save). Code stays
 * editable here - unlike operations, nothing keys off it in SQL; renames on
 * the page instead of SQL-side.
 */
export async function saveDepartment(formData: FormData) {
  await requirePermission("department.write");

  const id = str(formData, "id");
  const code = str(formData, "code").trim().toUpperCase();
  const name = str(formData, "name").trim() || code;
  const sortRaw = Number.parseInt(str(formData, "sort_order") || "0", 10);
  const sortOrder = Number.isFinite(sortRaw) && sortRaw >= 0 ? sortRaw : 0;
  const notes = str(formData, "notes") || null;

  if (!code) backWithError("missing_code", formData);
  if (code.length > 16) backWithError("bad_code", formData);

  if (
    await codeTaken({
      table: Prisma.sql`ops.departments`,
      column: Prisma.sql`code`,
      value: code,
      excludeId: id || undefined
    })
  ) {
    backWithError("dup_code", formData);
  }

  if (id) {
    const updated = await prisma.$executeRaw`
      UPDATE ops.departments SET
        code = ${code}, name = ${name}, sort_order = ${sortOrder}, notes = ${notes},
        updated_at = now()
      WHERE id = ${id}::bigint
    `;
    if (updated === 0) backWithError("missing_department", formData);
  } else {
    await prisma.$executeRaw`
      INSERT INTO ops.departments(code, name, sort_order, notes)
      VALUES (${code}, ${name}, ${sortOrder}, ${notes})
    `;
  }

  revalidateDepartmentSurfaces();
  redirect(withFlash("/dashboard/departments", "", "saved"));
}

/**
 * Deactivation is a system-wide off-switch for the filter dimension: the
 * department drops out of every picker/filter and out of grant resolution
 * (loadRbac), while data, assignments and history stay untouched.
 */
export async function setDepartmentStatus(formData: FormData) {
  await setRecordStatus(formData, {
    permission: "department.write",
    table: Prisma.sql`ops.departments`,
    basePath: "/dashboard/departments",
    revalidatePaths: ["/dashboard"],
  });
}

/** Every surface that lists departments or resolves their grants */
function revalidateDepartmentSurfaces() {
  revalidatePath("/dashboard/departments");
  revalidatePath("/dashboard/drivers");
  revalidatePath("/dashboard/trucks");
  revalidatePath("/dashboard/locations");
  revalidatePath("/dashboard/accounts");
  revalidatePath("/dashboard/stats");
}