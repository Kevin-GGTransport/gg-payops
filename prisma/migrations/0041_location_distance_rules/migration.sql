-- G&G PayOps
-- 0041: fixed-mileage rules between dictionary locations (地点对固定里程).
--       One row per UNORDERED pair: A<->B reads the same miles both ways
--       (matching the wage price-rule pair semantics). /api/distance checks
--       ACTIVE rules before calling Google - entry sheets and leg editors
--       auto-fill the rule miles and skip measurement; hand edits keep winning
--       until the endpoints are re-picked. Rules only fill the miles input:
--       submitted miles stay trusted client input (same model as pay_amount),
--       so stored trips never get retroactively rewritten. Managed on
--       /dashboard/distance-rules.
-- Idempotent: IF NOT EXISTS + guarded inserts.

BEGIN;

CREATE TABLE IF NOT EXISTS ops.location_distance_rules (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_location_id bigint NOT NULL REFERENCES ops.locations(id) ON DELETE CASCADE,
  to_location_id   bigint NOT NULL REFERENCES ops.locations(id) ON DELETE CASCADE,
  miles            numeric(10,2) NOT NULL,
  note             varchar(255),
  status           common.record_status NOT NULL DEFAULT 'ACTIVE',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ck_location_distance_rules_miles CHECK (miles > 0),
  CONSTRAINT ck_location_distance_rules_distinct CHECK (from_location_id <> to_location_id)
);

-- Unordered-pair uniqueness: (A,B) and (B,A) are the same rule. Covers INACTIVE
-- rows too - a deactivated pair must be reactivated, not duplicated. The
-- expression index doubles as the lookup index for /api/distance (the
-- LEAST/GREATEST predicates there match it exactly), so no second index.
CREATE UNIQUE INDEX IF NOT EXISTS uq_location_distance_rules_pair
  ON ops.location_distance_rules (LEAST(from_location_id, to_location_id),
                                  GREATEST(from_location_id, to_location_id));

COMMENT ON TABLE ops.location_distance_rules IS
  'Fixed mileage for an unordered dictionary-location pair. /api/distance returns ACTIVE rows instead of measuring when both endpoints are loc: picks; hand-edited miles keep winning until endpoints are re-picked. No server-side enforcement on submit - miles stays trusted client input.';
COMMENT ON COLUMN ops.location_distance_rules.miles IS
  'Ledgered as integers (trips.miles rounds on save); the CHECK keeps it positive.';
COMMENT ON COLUMN ops.location_distance_rules.status IS
  'INACTIVE = the pair falls back to Google measurement; stored trips keep their miles.';
COMMENT ON COLUMN ops.location_distance_rules.note IS
  'Free-form remark, e.g. the negotiated basis for the fixed figure.';

-- Permission dictionary: the new master-data pair (same shape as 0039)
INSERT INTO common.permissions (module, resource, action, code, name, is_system) VALUES
  ('distance_rule', 'distance_rule', 'read',  'distance_rule.read',  '固定里程查看', true),
  ('distance_rule', 'distance_rule', 'write', 'distance_rule.write', '固定里程编辑', true)
ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name;

-- Preset-role grants (additive only, guarded): SUPER_ADMIN both, read-only
-- for finance / reviewer / viewer, nothing for DRIVER
INSERT INTO common.role_permissions (role_id, permission_id)
SELECT r.id, p.id
FROM common.roles r
JOIN common.permissions p ON p.code IN ('distance_rule.read', 'distance_rule.write')
WHERE (r.code, p.code) IN (
  ('SUPER_ADMIN',      'distance_rule.read'),
  ('SUPER_ADMIN',      'distance_rule.write'),
  ('FINANCE_CLERK',    'distance_rule.read'),
  ('PAYROLL_REVIEWER', 'distance_rule.read'),
  ('VIEWER',           'distance_rule.read')
)
  AND NOT EXISTS (
    SELECT 1 FROM common.role_permissions rp
    WHERE rp.role_id = r.id AND rp.permission_id = p.id
  );

INSERT INTO common._migrations (name)
SELECT '0041_location_distance_rules'
WHERE NOT EXISTS (
  SELECT 1 FROM common._migrations WHERE name = '0041_location_distance_rules'
);

COMMIT;
