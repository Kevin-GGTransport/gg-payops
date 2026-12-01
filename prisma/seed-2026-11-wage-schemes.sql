-- G&G PayOps seed: per-department wage algorithm versions (2026-11, phase 2).
-- Source: 工资算法.doc (SAV 提卸货 / PA / LA / 17号小车) - one ACTIVE version
-- per (department, vehicle-class) bucket. Each copies owner/bobtail
-- multipliers, the fuel-subsidy rate and the global version's price rules,
-- then overrides the doc's own tiers/params. The legacy NULL-department
-- version stays untouched: it keeps pricing unassigned drivers.
-- Apply with psql (DATABASE_URL); idempotent - guarded inserts, safe to rerun.
-- The GA-base department mapping at the bottom needs a human check on
-- production: it matches BASE locations by code/name ~ 'GA'.

BEGIN;

-- ---- CA: the legacy fleet (加州本部). The pre-department rule version IS
-- CA's algorithm: move it out of the anonymous 默认 slot into the CA bucket,
-- and the roster/trucks not matched to SAV/PA/LA belong to the legacy fleet
-- too (they keep pricing by the same rules, nothing breaks).
INSERT INTO ops.departments(code, name, sort_order, notes)
SELECT s.code, s.name, s.sort_order, s.notes
FROM (VALUES
  ('CA', 'CA', 0, '加州本部车队（原线上默认规则）')
) AS s(code, name, sort_order, notes)
WHERE NOT EXISTS (SELECT 1 FROM ops.departments d WHERE d.code = s.code);

UPDATE pay.wage_rule_versions v
SET department_id = dep.id, updated_at = now()
FROM ops.departments dep
WHERE dep.code = 'CA'
  AND v.department_id IS NULL;

UPDATE ops.drivers d
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'CA'
  AND d.department_id IS NULL;

UPDATE ops.trucks t
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'CA'
  AND t.department_id IS NULL;

-- ---- SAV (提卸货): tiers per doc, +$35 per 50mi past the top, weekend+unload subsidies
INSERT INTO pay.wage_rule_versions(
  name, status, department_id, vehicle_class,
  owner_multiplier, bobtail_multiplier, overage_increment, overage_band_miles,
  fuel_subsidy_rate, weekend_subsidy, unload_subsidy, notes
)
SELECT 'SAV 工资规则', 'ACTIVE', dep.id, NULL,
       g.owner_multiplier, g.bobtail_multiplier, 35, 50,
       g.fuel_subsidy_rate, 50, 50, '工资算法.doc · SAV 提卸货里程档'
FROM ops.departments dep
CROSS JOIN pay.wage_rule_versions g
WHERE dep.code = 'SAV'
  AND g.status = 'ACTIVE' AND g.department_id = (SELECT id FROM ops.departments WHERE code = 'CA')
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_versions v
    WHERE v.department_id = dep.id AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  );

-- Price rules: SAV 提还柜 fixed prices ride the existing 码头-tag vocabulary
INSERT INTO pay.wage_rule_prices(version_id, driver_id, unit, from_location_id, to_location_id,
                                 from_tag, to_tag, operation, label, driver_amount, owner_amount)
SELECT v.id, p.driver_id, p.unit, p.from_location_id, p.to_location_id,
       p.from_tag, p.to_tag, p.operation, p.label, p.driver_amount, p.owner_amount
FROM pay.wage_rule_versions v
JOIN pay.wage_rule_prices p ON p.version_id = (
  -- The param source is CA's ACTIVE version (the legacy fleet's baseline):
  -- the NULL slot is empty by the time this runs (the CA move above took it)
  SELECT id FROM pay.wage_rule_versions
  WHERE status = 'ACTIVE'
    AND department_id = (SELECT id FROM ops.departments WHERE code = 'CA')
  LIMIT 1
)
WHERE v.department_id = (SELECT id FROM ops.departments WHERE code = 'SAV')
  AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  AND NOT EXISTS (SELECT 1 FROM pay.wage_rule_prices x WHERE x.version_id = v.id);

INSERT INTO pay.wage_rule_tiers(version_id, miles_from, amount)
SELECT v.id, t.miles_from, t.amount
FROM pay.wage_rule_versions v
JOIN (VALUES (1, 50), (50, 100), (100, 130), (150, 165), (200, 200), (250, 235))
     AS t(miles_from, amount) ON true
WHERE v.department_id = (SELECT id FROM ops.departments WHERE code = 'SAV')
  AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_tiers x
    WHERE x.version_id = v.id AND x.miles_from = t.miles_from
  );

-- ---- PA: 100mi-wide doc table, +$80 per 100mi past the top
INSERT INTO pay.wage_rule_versions(
  name, status, department_id, vehicle_class,
  owner_multiplier, bobtail_multiplier, overage_increment, overage_band_miles,
  fuel_subsidy_rate, weekend_subsidy, unload_subsidy, notes
)
SELECT 'PA 工资规则', 'ACTIVE', dep.id, NULL,
       g.owner_multiplier, g.bobtail_multiplier, 80, 100,
       g.fuel_subsidy_rate, 50, 50, '工资算法.doc · PA 里程档（超档带 100mi）'
FROM ops.departments dep
CROSS JOIN pay.wage_rule_versions g
WHERE dep.code = 'PA'
  AND g.status = 'ACTIVE' AND g.department_id = (SELECT id FROM ops.departments WHERE code = 'CA')
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_versions v
    WHERE v.department_id = dep.id AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  );

INSERT INTO pay.wage_rule_tiers(version_id, miles_from, amount)
SELECT v.id, t.miles_from, t.amount
FROM pay.wage_rule_versions v
JOIN (VALUES (1, 50), (50, 100), (100, 180), (200, 260), (300, 340), (400, 420))
     AS t(miles_from, amount) ON true
WHERE v.department_id = (SELECT id FROM ops.departments WHERE code = 'PA')
  AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_tiers x
    WHERE x.version_id = v.id AND x.miles_from = t.miles_from
  );

-- ---- LA: +$30 per 50mi past the top, 卸货 $50 + 全勤补助 $50 + 日里程 >50mi 再 $50
INSERT INTO pay.wage_rule_versions(
  name, status, department_id, vehicle_class,
  owner_multiplier, bobtail_multiplier, overage_increment, overage_band_miles,
  fuel_subsidy_rate, unload_subsidy, attendance_subsidy,
  daily_miles_subsidy, daily_miles_threshold, notes
)
SELECT 'LA 工资规则', 'ACTIVE', dep.id, NULL,
       g.owner_multiplier, g.bobtail_multiplier, 30, 50,
       g.fuel_subsidy_rate, 50, 50,
       50, 50, '工资算法.doc · LA 里程档 + 出勤/日里程补助（全勤需每日勾选）'
FROM ops.departments dep
CROSS JOIN pay.wage_rule_versions g
WHERE dep.code = 'LA'
  AND g.status = 'ACTIVE' AND g.department_id = (SELECT id FROM ops.departments WHERE code = 'CA')
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_versions v
    WHERE v.department_id = dep.id AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  );

INSERT INTO pay.wage_rule_tiers(version_id, miles_from, amount)
SELECT v.id, t.miles_from, t.amount
FROM pay.wage_rule_versions v
JOIN (VALUES (1, 50), (50, 80), (100, 120), (150, 150), (200, 180), (250, 210))
     AS t(miles_from, amount) ON true
WHERE v.department_id = (SELECT id FROM ops.departments WHERE code = 'LA')
  AND COALESCE(v.vehicle_class, '') = '' AND v.status = 'ACTIVE'
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_tiers x
    WHERE x.version_id = v.id AND x.miles_from = t.miles_from
  );

-- ---- SAV x SMALL (17号26尺小车): per-mile + per-stop, no tiers
INSERT INTO pay.wage_rule_versions(
  name, status, department_id, vehicle_class, pricing_mode,
  owner_multiplier, bobtail_multiplier, per_mile_rate, per_stop_amount,
  fuel_subsidy_rate, notes
)
SELECT 'SAV 小车规则', 'ACTIVE', dep.id, 'SMALL', 'MILEAGE',
       g.owner_multiplier, g.bobtail_multiplier, 0.400, 50,
       g.fuel_subsidy_rate, '工资算法.doc · 17号26尺小车 $0.4/迈 + 每 stop $50（停靠点手动填）'
FROM ops.departments dep
CROSS JOIN pay.wage_rule_versions g
WHERE dep.code = 'SAV'
  AND g.status = 'ACTIVE' AND g.department_id = (SELECT id FROM ops.departments WHERE code = 'CA')
  AND NOT EXISTS (
    SELECT 1 FROM pay.wage_rule_versions v
    WHERE v.department_id = dep.id AND COALESCE(v.vehicle_class, '') = 'SMALL' AND v.status = 'ACTIVE'
  );

-- ---- Truck class backfill: truck 17 is the SAV 26ft van
UPDATE ops.trucks SET vehicle_class = 'SMALL' WHERE truck_code = '17' AND vehicle_class <> 'SMALL';

-- ---- GA base -> SAV department (PA 回 GA 的最后一点按 GA 价).
-- Manual check on production: confirm the GA base's code/name matches before
-- trusting this; the echo below lists every BASE location for review.
UPDATE ops.locations loc
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'SAV'
  AND (loc.is_base OR loc.location_type = 'BASE')
  AND (loc.code ~* 'GA' OR loc.name ~* 'GA')
  AND loc.department_id IS DISTINCT FROM dep.id;

SELECT loc.id, loc.code, loc.name,
       dep.code AS pricing_department
FROM ops.locations loc
LEFT JOIN ops.departments dep ON dep.id = loc.department_id
WHERE loc.is_base OR loc.location_type = 'BASE';

-- Per-department roster check (drivers/trucks all belong to a department)
SELECT dep.code AS dept,
       (SELECT count(*) FROM ops.drivers d WHERE d.department_id = dep.id) AS drivers,
       (SELECT count(*) FROM ops.trucks t WHERE t.department_id = dep.id) AS trucks,
       (SELECT count(*) FROM ops.drivers d WHERE d.department_id IS NULL) AS unmatched_drivers
FROM ops.departments dep
ORDER BY dep.sort_order, dep.code;

COMMIT;
