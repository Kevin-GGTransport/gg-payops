-- G&G PayOps
-- 0038: per-department x vehicle-class wage algorithms (分部门工资算法, phase
--       2 of the department program). Rule versions gain a department slot
--       (NULL = the legacy global "默认" slot) and a vehicle_class slot
--       (NULL = the default/big-truck bucket, 'SMALL' = the 26ft van bucket);
--       exactly ONE ACTIVE version per (department, class) via an expression
--       unique index. Pricing params: the overage band width stops being a
--       hardcoded 50mi (PA's doc table steps at 100mi), MILEAGE pricing mode
--       (per-mile + per-stop, the 小车) replaces the tier table, and the
--       doc's subsidies become version config instead of code.
--       Trips carry the small-van inputs (manual stop count, unload-help
--       flag); statements gain the three computed subsidy totals and the
--       LA attendance day marks; locations gain a department for
--       cross-department leg pricing ("PA 回到 GA 按 GA 价": a leg's
--       TO-endpoint location pins the pricing department).
--       RBAC: FINANCE_CLERK may now edit wage rules (write-side scope
--       assertions limit edits to the account's granted departments).
-- Idempotent: IF NOT EXISTS + guarded grant + guarded self-registration.

BEGIN;

ALTER TABLE pay.wage_rule_versions
  ADD COLUMN IF NOT EXISTS department_id bigint REFERENCES ops.departments(id),
  ADD COLUMN IF NOT EXISTS vehicle_class varchar(16),
  ADD COLUMN IF NOT EXISTS overage_band_miles int NOT NULL DEFAULT 50
    CONSTRAINT ck_wage_version_band CHECK (overage_band_miles >= 1),
  ADD COLUMN IF NOT EXISTS pricing_mode varchar(16) NOT NULL DEFAULT 'TIER'
    CONSTRAINT ck_wage_version_calc_mode CHECK (pricing_mode IN ('TIER', 'MILEAGE')),
  ADD COLUMN IF NOT EXISTS per_mile_rate numeric(8, 3),
  ADD COLUMN IF NOT EXISTS per_stop_amount numeric(12, 2),
  ADD COLUMN IF NOT EXISTS weekend_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS unload_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS attendance_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_miles_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS daily_miles_threshold numeric(10, 2) NOT NULL DEFAULT 50;

-- Exactly one ACTIVE version per (department, vehicle-class) bucket; the
-- COALESCE folds the NULL 默认 slot into one bucket (NULLs are distinct and
-- would defeat a plain partial unique index)
CREATE UNIQUE INDEX IF NOT EXISTS uq_wage_active_per_dept_class
  ON pay.wage_rule_versions (COALESCE(department_id, 0), COALESCE(vehicle_class, ''))
  WHERE status = 'ACTIVE';

COMMENT ON COLUMN pay.wage_rule_versions.vehicle_class IS
  'NULL = default/big-truck bucket; ''SMALL'' = the 26ft van bucket. Pricing resolves by the trip''s truck class (falls back to the department''s default class, then the NULL department slot).';
COMMENT ON COLUMN pay.wage_rule_versions.overage_band_miles IS
  'Width of the beyond-top-tier increment band in miles (doc: SAV/LA 50, PA 100).';
COMMENT ON COLUMN pay.wage_rule_versions.pricing_mode IS
  'TIER = mileage-band fallback table; MILEAGE = miles x per_mile_rate + stop_count x per_stop_amount (the 17号小车).';

ALTER TABLE ops.trucks
  ADD COLUMN IF NOT EXISTS vehicle_class varchar(16) NOT NULL DEFAULT 'STANDARD'
    CONSTRAINT ck_trucks_vehicle_class CHECK (vehicle_class IN ('STANDARD', 'SMALL'));
COMMENT ON COLUMN ops.trucks.vehicle_class IS
  'Vehicle size class; SMALL trips price by the department''s SMALL wage version (per-mile + per-stop).';

ALTER TABLE ops.locations
  ADD COLUMN IF NOT EXISTS department_id bigint REFERENCES ops.departments(id);
COMMENT ON COLUMN ops.locations.department_id IS
  'Cross-department leg pricing: a leg whose TO endpoint is this location prices under this department''s ACTIVE wage version (set only on bases of another department''s home region, e.g. the GA base -> SAV).';

ALTER TABLE pay.trips
  ADD COLUMN IF NOT EXISTS stop_count smallint NOT NULL DEFAULT 0
    CONSTRAINT ck_trips_stop_count CHECK (stop_count >= 0),
  ADD COLUMN IF NOT EXISTS helped_unload boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN pay.trips.stop_count IS
  'Manually entered stop count (SMALL trucks); pay_amount snapshots miles x rate + stops x per-stop.';
COMMENT ON COLUMN pay.trips.helped_unload IS
  '卸货协助 flag; the statement sums x the version''s unload_subsidy (settlement-window semantics).';

ALTER TABLE pay.payroll_statements
  ADD COLUMN IF NOT EXISTS total_weekend_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_unload_subsidy numeric(12, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS total_attendance_subsidy numeric(12, 2) NOT NULL DEFAULT 0;
COMMENT ON COLUMN pay.payroll_statements.total_weekend_subsidy IS
  'Distinct weekend (Sat/Sun) trip_dates inside the period x weekend_subsidy (attendance semantics: real trip_date, deferred legs excluded).';
COMMENT ON COLUMN pay.payroll_statements.total_unload_subsidy IS
  'helped_unload leg count x unload_subsidy (money semantics: settlement window).';
COMMENT ON COLUMN pay.payroll_statements.total_attendance_subsidy IS
  'Full-attendance day marks x attendance_subsidy + per-day miles over threshold x daily_miles_subsidy (the LA 全勤补助).';

CREATE TABLE IF NOT EXISTS pay.statement_day_marks (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  statement_id    bigint NOT NULL REFERENCES pay.payroll_statements(id) ON DELETE CASCADE,
  day_date        date NOT NULL,
  full_attendance boolean NOT NULL DEFAULT false,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_day_marks_statement_day UNIQUE (statement_id, day_date)
);
CREATE INDEX IF NOT EXISTS idx_day_marks_statement ON pay.statement_day_marks(statement_id);
COMMENT ON TABLE pay.statement_day_marks IS
  'Per-day marks on a payroll sheet (LA 全勤勾选); written with the sheet save, frozen with the DONE snapshot.';

-- Finance clerks edit their departments' wage rules (matrix change rides a
-- migration per convention; the write actions assert department scope)
INSERT INTO common.role_permissions(role_id, permission_id)
SELECT r.id, p.id
FROM common.roles r
JOIN common.permissions p ON p.code = 'wage_rule.write'
WHERE r.code = 'FINANCE_CLERK'
  AND NOT EXISTS (
    SELECT 1 FROM common.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

INSERT INTO common._migrations (name)
SELECT '0038_department_wage_algorithms'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0038_department_wage_algorithms'
);

COMMIT;
