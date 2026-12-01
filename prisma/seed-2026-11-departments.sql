-- G&G PayOps seed: departments + driver/truck department backfill (2026-11).
-- Source: 司机-车号.xlsx (26 drivers -> department -> truck code).
-- Departments are REGIONS only (SAV / PA / LA): the 17号 26ft van is a SAV
-- truck - vehicle size is a phase-2 wage dimension, not a department.
-- Apply with psql (DATABASE_URL); idempotent - guarded inserts + keyless
-- UPDATEs, safe to re-run.
-- NOTE: no account-department grants are seeded here: existing accounts stay
--       global until an admin ticks departments on the accounts page.
--       Editing/renaming/deleting a department is a rare SQL-side operation
--       (user_departments cascades along).

BEGIN;

INSERT INTO ops.departments(code, name, sort_order, notes)
SELECT s.code, s.name, s.sort_order, s.notes
FROM (VALUES
  ('SAV', 'SAV', 1, NULL),
  ('PA',  'PA',  2, NULL),
  ('LA',  'LA',  3, NULL)
) AS s(code, name, sort_order, notes)
WHERE NOT EXISTS (SELECT 1 FROM ops.departments d WHERE d.code = s.code);

-- Drivers -> department by exact full_name match (xlsx sheet)
UPDATE ops.drivers d
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'SAV'
  AND d.full_name IN (
    '郑文辉', '张先影', '王鹏程', '刘军', '季红庆',
    'LEON', 'PJ', 'Syde', 'Rodney',
    '孙成胜', '魏旭秋', '邱建明', '江秀鑫', '于涛',
    'Will', 'Jaudon Brown', 'Gareth', 'Demetrius Brison'
  );

UPDATE ops.drivers d
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'PA'
  AND d.full_name IN ('张辉', 'Richard Frymyer');

UPDATE ops.drivers d
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'LA'
  AND d.full_name IN ('刘弋夫', '杨谦', '李梦', '雷宇斌', 'Corina', '王崎');

-- Trucks -> department by exact truck_code match (17 = the SAV 26ft van)
UPDATE ops.trucks t
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'SAV'
  AND t.truck_code IN (
    '3027', '6525', '879', '2105', '1001', '2005', '2225', '903',
    '3055', '2103', '3167', '3025', '3603', '2001', '3607', '3625', '999', '17'
  );

UPDATE ops.trucks t
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'PA'
  AND t.truck_code IN ('3631', '873');

UPDATE ops.trucks t
SET department_id = dep.id
FROM ops.departments dep
WHERE dep.code = 'LA'
  AND t.truck_code IN ('3073', '3001', '2166', '2277', '2003', '3161');

-- Unmatched report: fix by hand or extend the lists above, then re-run.
SELECT d.full_name AS unmatched_driver, d.status
FROM ops.drivers d
WHERE d.department_id IS NULL
ORDER BY d.full_name;

SELECT t.truck_code AS unmatched_truck, t.status
FROM ops.trucks t
WHERE t.department_id IS NULL
ORDER BY t.truck_code;

COMMIT;
