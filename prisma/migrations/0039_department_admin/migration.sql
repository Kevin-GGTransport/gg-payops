-- G&G PayOps
-- 0039: departments become a first-class master-data resource with its own
--       admin page (moved off the drivers-page header form): the permission
--       dictionary gains department.read / department.write (granted to the
--       preset roles per the master-data pattern - finance/reviewer/viewer
--       read-only, SUPER_ADMIN both), and ops.departments gains the usual
--       record status. Deactivation takes a department out of the whole
--       system - every picker/filter reads status='ACTIVE', and loadRbac's
--       grant resolution skips inactive grants too (an inactive department
--       stops scoping its accounts immediately).
--       Renames/edits happen on the new page; deleting stays SQL-side (the
--       drivers/trucks FKs refuse, and user_departments CASCADEs along).
-- Idempotent: guarded inserts + ADD COLUMN IF NOT EXISTS.

BEGIN;

-- 1) Permission dictionary: the new master-data pair
INSERT INTO common.permissions (module, resource, action, code, name, is_system) VALUES
  ('department', 'department', 'read',  'department.read',  '部门查看', true),
  ('department', 'department', 'write', 'department.write', '部门编辑', true)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- 2) Preset-role grants (additive only - no reconcile, custom roles and the
--    other 20 grants stay as they are): SUPER_ADMIN both, master-data
--    read-only for finance / reviewer / viewer, nothing for DRIVER
INSERT INTO common.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM common.roles r
JOIN common.permissions p ON p.code IN ('department.read', 'department.write')
WHERE (r.code, p.code) IN (
  ('SUPER_ADMIN',     'department.read'),
  ('SUPER_ADMIN',     'department.write'),
  ('FINANCE_CLERK',   'department.read'),
  ('PAYROLL_REVIEWER','department.read'),
  ('VIEWER',          'department.read')
)
  AND NOT EXISTS (
    SELECT 1 FROM common.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

-- 3) Department status: same master-data lifecycle as drivers/trucks.
--    ACTIVE = the managed filter dimension everywhere; INACTIVE = out of
--    every picker/filter (data and assignments stay untouched).
--    (the enum lives in common - ops tables reference it schema-qualified
--    because psql's default search_path does not include it)
ALTER TABLE ops.departments
  ADD COLUMN IF NOT EXISTS status common.record_status NOT NULL DEFAULT 'ACTIVE',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

COMMENT ON COLUMN ops.departments.status IS
  'INACTIVE = off every picker/filter and out of grant resolution (loadRbac skips inactive); existing assignments/history stay untouched.';

INSERT INTO common._migrations (name)
SELECT '0039_department_admin'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0039_department_admin'
);

COMMIT;