-- G&G PayOps
-- 0037: department-level data isolation (部门数据隔离), phase 1 of the
--       per-department wage program. Three regional departments (SAV / PA /
--       LA): drivers and trucks each belong to one department, while ACCOUNTS
--       are granted departments many-to-many (a finance clerk may manage
--       several): no grant = global (admins), any grant = scoped to exactly
--       those departments. Scope is resolved live from the DB on every
--       request - same contract as RBAC, never trusted from the JWT.
--       Big-van vs semi-truck pay differences are a VEHICLE dimension and
--       deliberately NOT departments (phase 2 resolves wage rules by
--       department x vehicle class).
-- Idempotent: IF NOT EXISTS + guarded self-registration.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.departments (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  code       varchar(16) NOT NULL,
  name       varchar(60) NOT NULL,
  sort_order int NOT NULL DEFAULT 0,
  notes      varchar(255),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_departments_code UNIQUE (code)
);

ALTER TABLE ops.drivers
  ADD COLUMN IF NOT EXISTS department_id bigint REFERENCES ops.departments(id);
CREATE INDEX IF NOT EXISTS idx_drivers_department ON ops.drivers(department_id);

ALTER TABLE ops.trucks
  ADD COLUMN IF NOT EXISTS department_id bigint REFERENCES ops.departments(id);
CREATE INDEX IF NOT EXISTS idx_trucks_department ON ops.trucks(department_id);

-- Cross-schema FK precedent exists (ops.drivers.linked_user_id ->
-- common.users), so the grant table lives beside its RBAC siblings in common.
CREATE TABLE IF NOT EXISTS common.user_departments (
  user_id       bigint NOT NULL REFERENCES common.users(id) ON DELETE CASCADE,
  department_id bigint NOT NULL REFERENCES ops.departments(id) ON DELETE CASCADE,
  assigned_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pk_user_departments PRIMARY KEY (user_id, department_id)
);
CREATE INDEX IF NOT EXISTS idx_user_departments_department
  ON common.user_departments(department_id);

COMMENT ON TABLE common.user_departments IS
  'Account-to-department grants (many-to-many). No grant = global visibility (admins); any grant = the account sees and manages only those departments'' data. Resolved live per request, never from the JWT.';
COMMENT ON COLUMN ops.drivers.department_id IS
  'The driver''s department; trips/statements inherit it via join (no snapshot - reassigning a driver moves attribution, wages stay frozen in pay_amount).';
COMMENT ON COLUMN ops.trucks.department_id IS
  'The truck''s department; scopes the trucks page and the entry truck picker.';

INSERT INTO common._migrations (name)
SELECT '0037_departments_isolation'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0037_departments_isolation'
);

COMMIT;
