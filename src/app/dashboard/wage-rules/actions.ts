"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { assertDepartmentScope, requirePermission } from "@/lib/permissions";
import { str } from "@/lib/action-helpers";

/** Version params the editor submits (TIER vs MILEAGE mode branches below) */
type VersionInput = {
  name: string;
  ownerMultiplier: number;
  bobtailMultiplier: number;
  overageIncrement: number;
  overageBandMiles: number;
  fuelSubsidyRate: number;
  pricingMode: "TIER" | "MILEAGE";
  perMileRate: number;
  perStopAmount: number;
  weekendSubsidy: number;
  unloadSubsidy: number;
  attendanceSubsidy: number;
  dailyMilesSubsidy: number;
  dailyMilesThreshold: number;
  tiers: TierInput[];
  prices: PriceRuleInput[];
};

type TierInput = { miles_from: number; amount: number };
type PriceRuleInput = {
  driver_id: string | null;
  unit: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_tag: string | null;
  to_tag: string | null;
  operation: string | null;
  label: string | null;
  driver_amount: number;
  owner_amount: number | null;
};

const PRICE_UNITS = new Set(["LEG", "ROUND_TRIP", "DAY"]);

/**
 * One endpoint side as submitted by the rule editor: "loc:<id>" pins a
 * dictionary location, "tag:<name>" matches every location carrying the tag,
 * "" = any side.
 */
function parseSide(value: string): { locationId: string | null; tag: string | null } | "bad" {
  if (value === "") return { locationId: null, tag: null };
  if (value.startsWith("loc:")) {
    const id = value.slice(4);
    return /^\d+$/.test(id) ? { locationId: id, tag: null } : "bad";
  }
  if (value.startsWith("tag:")) {
    const tag = value.slice(4).trim().slice(0, 40);
    return tag ? { locationId: null, tag } : "bad";
  }
  return "bad";
}

/** Positional tier rows; fully blank rows are skipped (mirrors entry sheet) */
function parseTiers(formData: FormData): TierInput[] {
  const count = Number(str(formData, "tier_count") || "0");
  const tiers: TierInput[] = [];
  for (let i = 0; i < count; i++) {
    const milesRaw = str(formData, `tier_${i}_miles_from`);
    const amountRaw = str(formData, `tier_${i}_amount`);
    if (!milesRaw && !amountRaw) continue;
    tiers.push({ miles_from: Number(milesRaw), amount: Number(amountRaw) });
  }
  return tiers;
}

/** Price-rule rows; fully blank rows are skipped */
function parsePriceRules(formData: FormData): PriceRuleInput[] | "bad_side" {
  const count = Number(str(formData, "price_count") || "0");
  const rules: PriceRuleInput[] = [];
  for (let i = 0; i < count; i++) {
    const p = `price_${i}_`;
    const unit = str(formData, `${p}unit`);
    const driverId = str(formData, `${p}driver_id`);
    const amountRaw = str(formData, `${p}driver_amount`);
    if (!unit && !driverId && !amountRaw) continue;
    const from = parseSide(str(formData, `${p}from`));
    const to = parseSide(str(formData, `${p}to`));
    if (from === "bad" || to === "bad") return "bad_side";
    const ownerRaw = str(formData, `${p}owner_amount`);
    rules.push({
      driver_id: driverId || null,
      unit,
      from_location_id: from.locationId,
      to_location_id: to.locationId,
      from_tag: from.tag,
      to_tag: to.tag,
      operation: str(formData, `${p}operation`) || null,
      label: str(formData, `${p}label`) || null,
      driver_amount: Number(amountRaw),
      owner_amount: ownerRaw === "" ? null : Number(ownerRaw)
    });
  }
  return rules;
}

/** Shared validation for a full version payload; returns an error code or null */
function validateVersion(input: VersionInput): string | null {
  if (!input.name) return "missing_name";
  if (!(input.ownerMultiplier > 0) || !(input.bobtailMultiplier > 0)) return "bad_multiplier";
  if (!(input.overageIncrement >= 0)) return "bad_overage";
  if (!Number.isInteger(input.overageBandMiles) || input.overageBandMiles < 1) return "bad_band";
  if (!Number.isFinite(input.fuelSubsidyRate) || input.fuelSubsidyRate < 0) return "bad_subsidy_rate";
  for (const amount of [
    input.weekendSubsidy,
    input.unloadSubsidy,
    input.attendanceSubsidy,
    input.dailyMilesSubsidy
  ]) {
    if (!(amount >= 0)) return "bad_subsidy_amount";
  }
  if (!(input.dailyMilesThreshold >= 0)) return "bad_threshold";
  if (input.pricingMode === "MILEAGE") {
    // The 小车 mode has no tiers: rate must price something
    if (!(input.perMileRate > 0)) return "bad_mileage_rate";
    if (!(input.perStopAmount >= 0)) return "bad_subsidy_amount";
  } else {
    if (input.tiers.length === 0) return "no_tiers";
    for (const tier of input.tiers) {
      if (!Number.isInteger(tier.miles_from) || tier.miles_from < 1) return "bad_tier_miles";
      if (!(tier.amount >= 0)) return "bad_tier_amount";
    }
    const sorted = [...input.tiers].sort((a, b) => a.miles_from - b.miles_from);
    if (sorted[0].miles_from !== 1) return "tiers_not_from_1";
    // Strictly increasing boundaries; the overage math keys off the band
    // width, not the tier spacing (PA mixes 50/100mi-wide doc bands)
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].miles_from <= sorted[i - 1].miles_from) return "tiers_not_increasing";
    }
  }
  for (const rule of input.prices) {
    if (!PRICE_UNITS.has(rule.unit)) return "bad_price_unit";
    if (rule.driver_id !== null && !/^\d+$/.test(rule.driver_id)) return "bad_price_driver";
    if (!(rule.driver_amount >= 0)) return "bad_price_amount";
    if (rule.owner_amount !== null && !(rule.owner_amount >= 0)) return "bad_price_amount";
  }
  return null;
}

/** Replace a version's whole child payload (params + tiers + price rules) */
async function writeVersionChildren(id: string, input: VersionInput) {
  await prisma.$transaction([
    prisma.$executeRaw`
      UPDATE pay.wage_rule_versions SET
        name = ${input.name},
        owner_multiplier = ${input.ownerMultiplier}, bobtail_multiplier = ${input.bobtailMultiplier},
        overage_increment = ${input.overageIncrement},
        overage_band_miles = ${input.overageBandMiles},
        per_mile_rate = ${input.pricingMode === "MILEAGE" ? input.perMileRate : null},
        per_stop_amount = ${input.pricingMode === "MILEAGE" ? input.perStopAmount : null},
        weekend_subsidy = ${input.weekendSubsidy},
        unload_subsidy = ${input.unloadSubsidy},
        attendance_subsidy = ${input.attendanceSubsidy},
        daily_miles_subsidy = ${input.dailyMilesSubsidy},
        daily_miles_threshold = ${input.dailyMilesThreshold},
        fuel_subsidy_rate = ${input.fuelSubsidyRate}, updated_at = now()
      WHERE id = ${id}::bigint
    `,
    prisma.$executeRaw`DELETE FROM pay.wage_rule_tiers WHERE version_id = ${id}::bigint`,
    ...input.tiers.map(tier =>
      prisma.$executeRaw`
        INSERT INTO pay.wage_rule_tiers(version_id, miles_from, amount)
        VALUES (${id}::bigint, ${tier.miles_from}, ${tier.amount})
      `
    ),
    prisma.$executeRaw`DELETE FROM pay.wage_rule_prices WHERE version_id = ${id}::bigint`,
    ...input.prices.map(rule =>
      prisma.$executeRaw`
        INSERT INTO pay.wage_rule_prices(version_id, driver_id, unit, from_location_id, to_location_id,
                                         from_tag, to_tag, operation, label, driver_amount, owner_amount)
        VALUES (${id}::bigint, ${rule.driver_id}::bigint, ${rule.unit}, ${rule.from_location_id}::bigint,
                ${rule.to_location_id}::bigint, ${rule.from_tag}, ${rule.to_tag}, ${rule.operation},
                ${rule.label}, ${rule.driver_amount}, ${rule.owner_amount})
      `
    )
  ]);
}

/**
 * Save the rules of the version the form shows, in place. The ACTIVE version
 * saves live (new trips price by the new rules immediately); INACTIVE
 * versions are freely editable presets that only take effect once activated.
 * Department-scoped accounts may only save their granted departments' versions.
 */
export async function saveVersion(formData: FormData) {
  await requirePermission("wage_rule.write");

  const id = str(formData, "id");
  const back = (error: string) => `/dashboard/wage-rules?v=${id}&error=${error}`;

  const existing = await prisma.$queryRaw<Array<{ department_id: string | null }>>`
    SELECT department_id::text AS department_id
    FROM pay.wage_rule_versions WHERE id = ${id}::bigint LIMIT 1
  `;
  if (existing.length === 0) redirect("/dashboard/wage-rules");
  await assertDepartmentScope(existing[0].department_id);

  const name = str(formData, "name");
  const ownerMultiplier = Number(str(formData, "owner_multiplier"));
  const bobtailMultiplier = Number(str(formData, "bobtail_multiplier"));
  const overageIncrement = Number(str(formData, "overage_increment"));
  const overageBandMiles = Number.parseInt(str(formData, "overage_band_miles") || "50", 10);
  const fuelSubsidyRate = Number(str(formData, "fuel_subsidy_rate"));
  const pricingModeRaw = str(formData, "pricing_mode");
  const pricingMode = pricingModeRaw === "MILEAGE" ? "MILEAGE" : "TIER";
  const perMileRate = Number(str(formData, "per_mile_rate") || "0");
  const perStopAmount = Number(str(formData, "per_stop_amount") || "0");
  const weekendSubsidy = Number(str(formData, "weekend_subsidy") || "0");
  const unloadSubsidy = Number(str(formData, "unload_subsidy") || "0");
  const attendanceSubsidy = Number(str(formData, "attendance_subsidy") || "0");
  const dailyMilesSubsidy = Number(str(formData, "daily_miles_subsidy") || "0");
  const dailyMilesThreshold = Number(str(formData, "daily_miles_threshold") || "50");
  const tiers = pricingMode === "MILEAGE" ? [] : parseTiers(formData);
  const prices = parsePriceRules(formData);
  if (prices === "bad_side") redirect(back("bad_price_side"));

  const input: VersionInput = {
    name, ownerMultiplier, bobtailMultiplier, overageIncrement, overageBandMiles,
    fuelSubsidyRate, pricingMode, perMileRate, perStopAmount,
    weekendSubsidy, unloadSubsidy, attendanceSubsidy, dailyMilesSubsidy, dailyMilesThreshold,
    tiers, prices
  };
  const error = validateVersion(input);
  if (error) redirect(back(error));

  await writeVersionChildren(id, input);

  revalidatePath("/dashboard/wage-rules");
  revalidatePath("/dashboard");
  redirect(`/dashboard/wage-rules?v=${id}&saved=1`);
}

/** Copy an existing version (params + children + department/class slot) as an
 *  INACTIVE preset in the SAME department x class bucket */
export async function createVersion(formData: FormData) {
  await requirePermission("wage_rule.write");

  const sourceId = str(formData, "source_id");
  const name = str(formData, "name");
  const back = (error: string) => {
    const params = new URLSearchParams({ new: "1", from: sourceId, error });
    if (name) params.set("f_name", name);
    return `/dashboard/wage-rules?${params.toString()}`;
  };

  if (!sourceId) redirect(back("bad_source"));
  if (!name) redirect(back("missing_name"));

  // Department scope: the copy stays in the source's bucket, so the source
  // must be inside the account's grants
  const sourceDept = await prisma.$queryRaw<Array<{ department_id: string | null }>>`
    SELECT department_id::text AS department_id
    FROM pay.wage_rule_versions WHERE id = ${sourceId}::bigint LIMIT 1
  `;
  await assertDepartmentScope(sourceDept[0]?.department_id ?? null);

  // Version row + both child copies land atomically (a half-copied version
  // would price trips against a partial ruleset)
  const newId = await prisma.$transaction(async tx => {
    const inserted = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO pay.wage_rule_versions(name, status, department_id, vehicle_class,
        owner_multiplier, bobtail_multiplier, overage_increment, overage_band_miles,
        pricing_mode, per_mile_rate, per_stop_amount,
        weekend_subsidy, unload_subsidy, attendance_subsidy,
        daily_miles_subsidy, daily_miles_threshold, fuel_subsidy_rate, notes)
      SELECT ${name}, 'INACTIVE', v.department_id, v.vehicle_class,
             v.owner_multiplier, v.bobtail_multiplier, v.overage_increment, v.overage_band_miles,
             v.pricing_mode, v.per_mile_rate, v.per_stop_amount,
             v.weekend_subsidy, v.unload_subsidy, v.attendance_subsidy,
             v.daily_miles_subsidy, v.daily_miles_threshold, v.fuel_subsidy_rate,
             concat('基于版本 #', v.id::text, ' 复制')
      FROM pay.wage_rule_versions v WHERE v.id = ${sourceId}::bigint
      RETURNING id::text
    `;
    const id = inserted[0]?.id;
    if (!id) return null;

    await tx.$executeRaw`
      INSERT INTO pay.wage_rule_tiers(version_id, miles_from, amount)
      SELECT ${id}::bigint, miles_from, amount FROM pay.wage_rule_tiers
      WHERE version_id = ${sourceId}::bigint
    `;
    await tx.$executeRaw`
      INSERT INTO pay.wage_rule_prices(version_id, driver_id, unit, from_location_id, to_location_id,
                                       from_tag, to_tag, operation, label, driver_amount, owner_amount)
      SELECT ${id}::bigint, driver_id, unit, from_location_id, to_location_id, from_tag, to_tag, operation, label,
             driver_amount, owner_amount
      FROM pay.wage_rule_prices WHERE version_id = ${sourceId}::bigint
    `;
    return id;
  });
  if (!newId) redirect(back("bad_source"));

  revalidatePath("/dashboard/wage-rules");
  revalidatePath("/dashboard");
  redirect(`/dashboard/wage-rules?v=${newId}&saved=1`);
}

/**
 * Activate one version and deactivate the others IN ITS OWN department x
 * vehicle-class bucket: exactly one ACTIVE version per bucket (the expression
 * unique index enforces it). New trips pricing that bucket by it instantly;
 * other departments and the small-truck bucket keep their own ACTIVE versions.
 */
export async function activateVersion(formData: FormData) {
  await requirePermission("wage_rule.write");

  const id = str(formData, "id");
  const existing = await prisma.$queryRaw<
    Array<{ department_id: string | null; vehicle_class: string | null }>
  >`
    SELECT department_id::text AS department_id, vehicle_class
    FROM pay.wage_rule_versions WHERE id = ${id}::bigint LIMIT 1
  `;
  if (existing.length === 0) redirect("/dashboard/wage-rules");
  await assertDepartmentScope(existing[0].department_id);
  const { department_id: dept, vehicle_class: cls } = existing[0];

  await prisma.$transaction([
    prisma.$executeRaw`
      UPDATE pay.wage_rule_versions SET status = 'INACTIVE', updated_at = now()
      WHERE status = 'ACTIVE'
        AND COALESCE(department_id, 0) = COALESCE(${dept}::bigint, 0)
        AND COALESCE(vehicle_class, '') = COALESCE(${cls}, '')
    `,
    prisma.$executeRaw`
      UPDATE pay.wage_rule_versions SET status = 'ACTIVE', updated_at = now()
      WHERE id = ${id}::bigint
    `
  ]);

  revalidatePath("/dashboard/wage-rules");
  revalidatePath("/dashboard");
  revalidatePath("/dashboard/trips");
  redirect(`/dashboard/wage-rules?v=${id}&saved=activated`);
}

/** INACTIVE versions only; the ACTIVE version cannot be deleted */
export async function deleteVersion(formData: FormData) {
  await requirePermission("wage_rule.write");

  const id = str(formData, "id");
  const existing = await prisma.$queryRaw<
    Array<{ status: string; department_id: string | null }>
  >`
    SELECT status, department_id::text AS department_id
    FROM pay.wage_rule_versions WHERE id = ${id}::bigint LIMIT 1
  `;
  if (existing.length === 0) redirect("/dashboard/wage-rules");
  await assertDepartmentScope(existing[0].department_id);
  if (existing[0].status === "ACTIVE") {
    redirect(`/dashboard/wage-rules?v=${id}&error=locked`);
  }

  await prisma.$executeRaw`DELETE FROM pay.wage_rule_versions WHERE id = ${id}::bigint`;

  revalidatePath("/dashboard/wage-rules");
  revalidatePath("/dashboard");
  redirect("/dashboard/wage-rules?saved=deleted");
}
