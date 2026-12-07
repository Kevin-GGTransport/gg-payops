import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import type {
  WageCalcMode,
  WagePriceRule,
  WageRuleData,
  WageRulesIndex
} from "@/lib/wage";

/** Timeline row for the management page (summary aggregates included) */
export type WageRuleVersionSummary = {
  id: string;
  name: string;
  status: string;
  /** Display date (versions no longer carry an effective date) */
  created_on: string;
  /** Department slot; NULL = the legacy 默认 slot */
  department_id: string | null;
  department_code: string | null;
  /** NULL = default/big-truck bucket; "SMALL" = the van */
  vehicle_class: string | null;
  pricing_mode: string;
  per_mile_rate: string | null;
  per_stop_amount: string | null;
  owner_multiplier: string;
  bobtail_multiplier: string;
  overage_increment: string;
  overage_band_miles: number;
  fuel_subsidy_rate: string;
  weekend_subsidy: string;
  unload_subsidy: string;
  attendance_subsidy: string;
  daily_miles_subsidy: string;
  daily_miles_threshold: string;
  tier_count: number;
  min_amount: string;
  max_amount: string;
  price_rule_count: number;
  notes: string | null;
};

export async function wageRuleVersionsList() {
  return prisma.$queryRaw<WageRuleVersionSummary[]>`
    SELECT v.id::text, v.name, v.status,
           to_char(v.created_at, 'YYYY-MM-DD') AS created_on,
           v.department_id::text AS department_id, dep.code AS department_code,
           v.vehicle_class, v.pricing_mode,
           v.per_mile_rate::text AS per_mile_rate, v.per_stop_amount::text AS per_stop_amount,
           v.owner_multiplier::text, v.bobtail_multiplier::text, v.overage_increment::text,
           v.overage_band_miles, v.fuel_subsidy_rate::text,
           v.weekend_subsidy::text AS weekend_subsidy, v.unload_subsidy::text AS unload_subsidy,
           v.attendance_subsidy::text AS attendance_subsidy,
           v.daily_miles_subsidy::text AS daily_miles_subsidy,
           v.daily_miles_threshold::text AS daily_miles_threshold,
           count(t.id)::int AS tier_count,
           coalesce(min(t.amount), 0)::text AS min_amount,
           coalesce(max(t.amount), 0)::text AS max_amount,
           (SELECT count(*)::int FROM pay.wage_rule_prices p
             WHERE p.version_id = v.id) AS price_rule_count,
           v.notes
    FROM pay.wage_rule_versions v
    LEFT JOIN ops.departments dep ON dep.id = v.department_id
    LEFT JOIN pay.wage_rule_tiers t ON t.version_id = v.id
    GROUP BY v.id, dep.code, dep.sort_order
    ORDER BY v.status = 'ACTIVE' DESC, COALESCE(dep.sort_order, 0), COALESCE(v.vehicle_class, ''), v.id DESC
  `;
}

/** Shape of one price rule row with endpoint codes for display */
export type WagePriceRuleRow = WagePriceRule & {
  from_code: string | null;
  to_code: string | null;
};

type PriceRuleRaw = {
  version_id: string;
  id: string;
  driver_id: string | null;
  unit: string;
  from_location_id: string | null;
  to_location_id: string | null;
  from_tag: string | null;
  to_tag: string | null;
  from_code: string | null;
  to_code: string | null;
  operation: string | null;
  label: string | null;
  driver_amount: string;
  owner_amount: string | null;
};

function mapPriceRule(row: PriceRuleRaw): WagePriceRuleRow {
  return {
    id: row.id,
    driver_id: row.driver_id,
    unit: row.unit as WagePriceRule["unit"],
    from_location_id: row.from_location_id,
    to_location_id: row.to_location_id,
    from_tag: row.from_tag,
    to_tag: row.to_tag,
    from_code: row.from_code,
    to_code: row.to_code,
    operation: row.operation,
    label: row.label,
    driver_amount: Number(row.driver_amount),
    owner_amount: row.owner_amount === null ? null : Number(row.owner_amount)
  };
}

/** Flexible price rules of one version, insertion order */
export async function wageVersionPriceRules(versionId: string): Promise<WagePriceRuleRow[]> {
  const rows = await prisma.$queryRaw<PriceRuleRaw[]>`
    SELECT p.id::text, p.driver_id::text AS driver_id, p.unit,
           p.from_location_id::text AS from_location_id,
           p.to_location_id::text AS to_location_id,
           p.from_tag, p.to_tag,
           f.code AS from_code, t.code AS to_code,
           p.operation, p.label, p.driver_amount::text, p.owner_amount::text
    FROM pay.wage_rule_prices p
    LEFT JOIN ops.locations f ON f.id = p.from_location_id
    LEFT JOIN ops.locations t ON t.id = p.to_location_id
    WHERE p.version_id = ${versionId}::bigint ORDER BY p.id
  `;
  return rows.map(mapPriceRule);
}

/** One version's full data (params + tiers + price rules), for detail/edit views */
export async function wageRuleVersionDetail(id: string) {
  const versions = await prisma.$queryRaw<
    Array<{
      id: string;
      name: string;
      status: string;
      created_on: string;
      department_id: string | null;
      department_code: string | null;
      vehicle_class: string | null;
      pricing_mode: string;
      owner_multiplier: string;
      bobtail_multiplier: string;
      overage_increment: string;
      overage_band_miles: number;
      fuel_subsidy_rate: string;
      weekend_subsidy: string;
      unload_subsidy: string;
      attendance_subsidy: string;
      daily_miles_subsidy: string;
      daily_miles_threshold: string;
      per_mile_rate: string | null;
      per_stop_amount: string | null;
      notes: string | null;
    }>
  >`
    SELECT v.id::text, v.name, v.status, to_char(v.created_at, 'YYYY-MM-DD') AS created_on,
           v.department_id::text AS department_id, dep.code AS department_code,
           v.vehicle_class, v.pricing_mode,
           v.owner_multiplier::text, v.bobtail_multiplier::text, v.overage_increment::text,
           v.overage_band_miles, v.fuel_subsidy_rate::text,
           v.weekend_subsidy::text AS weekend_subsidy, v.unload_subsidy::text AS unload_subsidy,
           v.attendance_subsidy::text AS attendance_subsidy,
           v.daily_miles_subsidy::text AS daily_miles_subsidy,
           v.daily_miles_threshold::text AS daily_miles_threshold,
           v.per_mile_rate::text AS per_mile_rate, v.per_stop_amount::text AS per_stop_amount,
           v.notes
    FROM pay.wage_rule_versions v
    LEFT JOIN ops.departments dep ON dep.id = v.department_id
    WHERE v.id = ${id}::bigint LIMIT 1
  `;
  const version = versions[0];
  if (!version) return null;
  const [tiers, price_rules] = await Promise.all([
    prisma.$queryRaw<Array<{ miles_from: number; amount: string }>>`
      SELECT miles_from, amount::text FROM pay.wage_rule_tiers
      WHERE version_id = ${id}::bigint ORDER BY miles_from
    `,
    wageVersionPriceRules(id)
  ]);
  return { ...version, tiers, price_rules };
}

export type WageRuleVersionDetail = NonNullable<Awaited<ReturnType<typeof wageRuleVersionDetail>>>;

type ActiveVersionRaw = {
  id: string;
  name: string;
  department_id: string | null;
  vehicle_class: string | null;
  owner_multiplier: string;
  bobtail_multiplier: string;
  overage_increment: string;
  overage_band_miles: number;
  pricing_mode: string;
  per_mile_rate: string | null;
  per_stop_amount: string | null;
  weekend_subsidy: string;
  unload_subsidy: string;
  attendance_subsidy: string;
  daily_miles_subsidy: string;
  daily_miles_threshold: string;
  fuel_subsidy_rate: string;
};

/**
 * Every ACTIVE wage version (one per department x vehicle-class bucket),
 * batch-loaded with its tiers and price rules, indexed for the client-side
 * per-leg resolution (`resolveWageRule`). Replaces the old single-version
 * `currentWageRule`: with departments in play there is no single ACTIVE
 * version anymore.
 */
export async function loadWageRules(): Promise<WageRulesIndex> {
  const versions = await prisma.$queryRaw<ActiveVersionRaw[]>`
    SELECT id::text, name, department_id::text AS department_id, vehicle_class,
           owner_multiplier::text, bobtail_multiplier::text, overage_increment::text,
           overage_band_miles, pricing_mode, per_mile_rate::text, per_stop_amount::text,
           weekend_subsidy::text AS weekend_subsidy, unload_subsidy::text AS unload_subsidy,
           attendance_subsidy::text AS attendance_subsidy,
           daily_miles_subsidy::text AS daily_miles_subsidy,
           daily_miles_threshold::text AS daily_miles_threshold,
           fuel_subsidy_rate::text
    FROM pay.wage_rule_versions WHERE status = 'ACTIVE'
  `;
  if (versions.length === 0) return { byKey: {}, default: null };
  const ids = versions.map(v => v.id);
  const [tierRows, priceRows] = await Promise.all([
    prisma.$queryRaw<Array<{ version_id: string; miles_from: number; amount: string }>>`
      SELECT version_id::text AS version_id, miles_from, amount::text
      FROM pay.wage_rule_tiers
      WHERE version_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::bigint`))})
      ORDER BY version_id, miles_from
    `,
    prisma.$queryRaw<PriceRuleRaw[]>`
      SELECT p.version_id::text, p.id::text, p.driver_id::text AS driver_id, p.unit,
             p.from_location_id::text AS from_location_id,
             p.to_location_id::text AS to_location_id,
             p.from_tag, p.to_tag,
             f.code AS from_code, t.code AS to_code,
             p.operation, p.label, p.driver_amount::text, p.owner_amount::text
      FROM pay.wage_rule_prices p
      LEFT JOIN ops.locations f ON f.id = p.from_location_id
      LEFT JOIN ops.locations t ON t.id = p.to_location_id
      WHERE p.version_id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::bigint`))})
      ORDER BY p.version_id, p.id
    `
  ]);
  const tiersByVersion = new Map<string, WageRuleData["tiers"]>();
  for (const row of tierRows) {
    const list = tiersByVersion.get(row.version_id) ?? [];
    list.push({ miles_from: row.miles_from, amount: Number(row.amount) });
    tiersByVersion.set(row.version_id, list);
  }
  const pricesByVersion = new Map<string, WageRuleData["price_rules"]>();
  for (const row of priceRows) {
    const list = pricesByVersion.get(row.version_id) ?? [];
    list.push({
      id: row.id,
      driver_id: row.driver_id,
      unit: row.unit as WagePriceRule["unit"],
      from_location_id: row.from_location_id,
      to_location_id: row.to_location_id,
      from_tag: row.from_tag,
      to_tag: row.to_tag,
      operation: row.operation,
      label: row.label,
      driver_amount: Number(row.driver_amount),
      owner_amount: row.owner_amount === null ? null : Number(row.owner_amount)
    });
    pricesByVersion.set(row.version_id, list);
  }
  const byKey: Record<string, WageRuleData> = {};
  let fallback: WageRuleData | null = null;
  for (const v of versions) {
    const data: WageRuleData = {
      id: v.id,
      name: v.name,
      department_id: v.department_id,
      vehicle_class: v.vehicle_class,
      owner_multiplier: Number(v.owner_multiplier),
      bobtail_multiplier: Number(v.bobtail_multiplier),
      overage_increment: Number(v.overage_increment),
      overage_band_miles: v.overage_band_miles,
      pricing_mode: v.pricing_mode as WageCalcMode,
      per_mile_rate: v.per_mile_rate === null ? 0 : Number(v.per_mile_rate),
      per_stop_amount: v.per_stop_amount === null ? 0 : Number(v.per_stop_amount),
      weekend_subsidy: Number(v.weekend_subsidy),
      unload_subsidy: Number(v.unload_subsidy),
      attendance_subsidy: Number(v.attendance_subsidy),
      daily_miles_subsidy: Number(v.daily_miles_subsidy),
      daily_miles_threshold: Number(v.daily_miles_threshold),
      fuel_subsidy_rate: Number(v.fuel_subsidy_rate),
      tiers: tiersByVersion.get(v.id) ?? [],
      price_rules: pricesByVersion.get(v.id) ?? []
    };
    byKey[`${v.department_id ?? ""}|${v.vehicle_class ?? ""}`] = data;
    if (v.department_id === null) fallback = data;
  }
  return { byKey, default: fallback };
}

/**
 * The owner fuel-subsidy rate pricing one driver: the department's
 * default-class ACTIVE version, else the 默认 slot. The three legacy
 * `WHERE status='ACTIVE' ORDER BY id DESC LIMIT 1` rate queries were
 * wrong under multiple ACTIVE versions (an arbitrary department would win).
 */
export async function fuelSubsidyRateForDriver(driverId: string): Promise<number> {
  const rows = await prisma.$queryRaw<Array<{ rate: string | null }>>`
    SELECT COALESCE(dept_v.fuel_subsidy_rate, global_v.fuel_subsidy_rate)::text AS rate
    FROM ops.drivers d
    LEFT JOIN pay.wage_rule_versions dept_v
      ON dept_v.status = 'ACTIVE' AND dept_v.department_id = d.department_id
     AND COALESCE(dept_v.vehicle_class, '') = ''
    LEFT JOIN pay.wage_rule_versions global_v
      ON global_v.status = 'ACTIVE' AND global_v.department_id IS NULL
    WHERE d.id = ${driverId}::bigint
    LIMIT 1
  `;
  return rows[0]?.rate ? Number(rows[0].rate) : 0;
}

/**
 * Batch twin of fuelSubsidyRateForDriver: one roundtrip resolves every
 * submitted driver (entry batches and dirty-leg loops used to pay one
 * sequential query per driver). Same resolution SQL, keyed by driver id
 * as text; drivers absent from ops.drivers simply have no map entry.
 */
export async function fuelSubsidyRatesForDrivers(
  driverIds: string[]
): Promise<Map<string, number>> {
  const ids = [...new Set(driverIds)];
  if (ids.length === 0) return new Map();
  const rows = await prisma.$queryRaw<Array<{ id: string; rate: string | null }>>`
    SELECT d.id::text AS id,
           COALESCE(dept_v.fuel_subsidy_rate, global_v.fuel_subsidy_rate)::text AS rate
    FROM ops.drivers d
    LEFT JOIN pay.wage_rule_versions dept_v
      ON dept_v.status = 'ACTIVE' AND dept_v.department_id = d.department_id
     AND COALESCE(dept_v.vehicle_class, '') = ''
    LEFT JOIN pay.wage_rule_versions global_v
      ON global_v.status = 'ACTIVE' AND global_v.department_id IS NULL
    WHERE d.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::bigint`))})
  `;
  return new Map(rows.map(r => [r.id, r.rate ? Number(r.rate) : 0]));
}
