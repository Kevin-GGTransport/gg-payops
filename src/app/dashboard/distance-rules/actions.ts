"use server";

import { Prisma } from "@prisma/client";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePermission } from "@/lib/permissions";
import { withFlash } from "@/lib/search-params";
import { isDuplicateKey, makeBackWithError, setRecordStatus, str } from "@/lib/action-helpers";
import { getDistanceRuleById } from "@/lib/queries/distance-rules";

const FIELDS = ["from_location", "to_location", "miles", "note"] as const;

const backWithError = makeBackWithError({ basePath: "/dashboard/distance-rules", fields: FIELDS });

/** "loc:<id>" -> the id; the pickers never offer tags or free text here */
function parseLocationId(value: string): string | null {
  if (!value.startsWith("loc:")) return null;
  const id = value.slice(4);
  return /^\d+$/.test(id) ? id : null;
}

export async function saveDistanceRule(formData: FormData) {
  await requirePermission("distance_rule.write");

  const id = str(formData, "id");
  const existing = id ? await getDistanceRuleById(id) : null;
  if (id && !existing) backWithError("missing_rule", formData);

  const fromRaw = str(formData, "from_location");
  const toRaw = str(formData, "to_location");
  const from = parseLocationId(fromRaw);
  const to = parseLocationId(toRaw);
  if (!fromRaw) backWithError("missing_from", formData);
  if (!toRaw) backWithError("missing_to", formData);
  if (!from || !to) backWithError("bad_location", formData);
  if (from === to) backWithError("same_location", formData);

  // FK friendly guard instead of a raw 500 (both ids must exist)
  const known = await prisma.$queryRaw<{ one: number }[]>`
    SELECT count(*) AS one FROM ops.locations
    WHERE id IN (${from}::bigint, ${to}::bigint)
  `;
  if (Number(known[0]?.one ?? 0) !== 2) backWithError("bad_location", formData);

  // Miles ledger as integers, matching the measured-miles convention
  const milesNum = Number(str(formData, "miles"));
  if (!Number.isInteger(milesNum) || milesNum <= 0) backWithError("bad_miles", formData);

  const note = str(formData, "note").slice(0, 255) || null;

  // Bidirectional dup pre-check: the LEAST/GREATEST predicates mirror the
  // uq_location_distance_rules_pair expression index, so the same pair in
  // either order (and self-exclusion on edit) compares correctly
  const dup = await prisma.$queryRaw<{ one: number }[]>`
    SELECT 1 AS one FROM ops.location_distance_rules
    WHERE LEAST(from_location_id, to_location_id) = LEAST(${from}::bigint, ${to}::bigint)
      AND GREATEST(from_location_id, to_location_id) = GREATEST(${from}::bigint, ${to}::bigint)
      ${id ? Prisma.sql`AND id <> ${id}::bigint` : Prisma.empty}
    LIMIT 1
  `;
  if (dup.length > 0) backWithError("dup_pair", formData);

  try {
    if (existing) {
      await prisma.$executeRaw`
        UPDATE ops.location_distance_rules SET
          from_location_id = ${from}::bigint, to_location_id = ${to}::bigint,
          miles = ${milesNum}::numeric(10,2), note = ${note}, updated_at = now()
        WHERE id = ${id}::bigint
      `;
    } else {
      await prisma.$executeRaw`
        INSERT INTO ops.location_distance_rules (from_location_id, to_location_id, miles, note)
        VALUES (${from}::bigint, ${to}::bigint, ${milesNum}::numeric(10,2), ${note})
      `;
    }
  } catch (error) {
    // Race backstop: the pair index can fire between pre-check and write -
    // surface it as the friendly dup error, not a 500
    if (isDuplicateKey(error)) backWithError("dup_pair", formData);
    throw error;
  }

  revalidatePath("/dashboard/distance-rules");
  redirect(withFlash("/dashboard/distance-rules", "", "saved"));
}

export async function setDistanceRuleStatus(formData: FormData) {
  // No extra revalidatePaths: the entry/edit surfaces fetch /api/distance live
  // per endpoint pick, nothing rule-related is baked into their server renders
  await setRecordStatus(formData, {
    permission: "distance_rule.write",
    table: Prisma.sql`ops.location_distance_rules`,
    basePath: "/dashboard/distance-rules"
  });
}
