-- G&G PayOps seed: import the SAV / PA / LA roster from 司机-车号.xlsx
-- (26 drivers + 26 trucks) into their departments. The production DB only
-- runs the legacy CA fleet today - these names do not exist there yet, so
-- this INSERTs (unlike seed-2026-11-departments.sql which only re-tags
-- existing rows). Truck classes ride the vehicle_class dimension (17 = the
-- 26ft van, SMALL) - departments are regional only, size is not a department.
-- 季红庆 is flagged 车主 in the sheet (OWNER type); everyone else DRIVER.
-- Apply with psql (DATABASE_URL); idempotent - NOT EXISTS on full_name /
-- truck_code, safe to re-run after the roster grows.

BEGIN;

-- ---- Drivers: 26 names, department + type straight off the sheet
INSERT INTO ops.drivers(full_name, driver_type, department_id)
SELECT s.full_name, s.driver_type::ops.driver_type, dep.id
FROM (VALUES
  -- SAV (17 big-truck drivers + the 26ft van driver - one department)
  ('郑文辉',         'DRIVER', 'SAV'),
  ('张先影',         'DRIVER', 'SAV'),
  ('王鹏程',         'DRIVER', 'SAV'),
  ('刘军',           'DRIVER', 'SAV'),
  ('季红庆',         'OWNER',  'SAV'),
  ('LEON',           'DRIVER', 'SAV'),
  ('PJ',             'DRIVER', 'SAV'),
  ('Syde',           'DRIVER', 'SAV'),
  ('Rodney',         'DRIVER', 'SAV'),
  ('孙成胜',         'DRIVER', 'SAV'),
  ('魏旭秋',         'DRIVER', 'SAV'),
  ('邱建明',         'DRIVER', 'SAV'),
  ('江秀鑫',         'DRIVER', 'SAV'),
  ('于涛',           'DRIVER', 'SAV'),
  ('Will',           'DRIVER', 'SAV'),
  ('Jaudon Brown',   'DRIVER', 'SAV'),
  ('Gareth',         'DRIVER', 'SAV'),
  ('Demetrius Brison','DRIVER','SAV'),
  -- PA
  ('张辉',           'DRIVER', 'PA'),
  ('Richard Frymyer','DRIVER', 'PA'),
  -- LA
  ('刘弋夫',         'DRIVER', 'LA'),
  ('杨谦',           'DRIVER', 'LA'),
  ('李梦',           'DRIVER', 'LA'),
  ('雷宇斌',         'DRIVER', 'LA'),
  ('Corina',         'DRIVER', 'LA'),
  ('王崎',           'DRIVER', 'LA')
) AS s(full_name, driver_type, dept_code)
JOIN ops.departments dep ON dep.code = s.dept_code
WHERE NOT EXISTS (SELECT 1 FROM ops.drivers d WHERE d.full_name = s.full_name);

-- ---- Trucks: 26 codes, department + vehicle class off the sheet
--      (17 = the SAV 26ft van; everything else big trucks)
INSERT INTO ops.trucks(truck_code, department_id, vehicle_class)
SELECT s.truck_code, dep.id, s.vc
FROM (VALUES
  -- SAV (17 trucks + the van)
  ('3027', 'SAV', 'STANDARD'),
  ('6525', 'SAV', 'STANDARD'),
  ('879',  'SAV', 'STANDARD'),
  ('2105', 'SAV', 'STANDARD'),
  ('1001', 'SAV', 'STANDARD'),
  ('2005', 'SAV', 'STANDARD'),
  ('2225', 'SAV', 'STANDARD'),
  ('903',  'SAV', 'STANDARD'),
  ('3055', 'SAV', 'STANDARD'),
  ('2103', 'SAV', 'STANDARD'),
  ('3167', 'SAV', 'STANDARD'),
  ('3025', 'SAV', 'STANDARD'),
  ('3603', 'SAV', 'STANDARD'),
  ('2001', 'SAV', 'STANDARD'),
  ('3607', 'SAV', 'STANDARD'),
  ('3625', 'SAV', 'STANDARD'),
  ('999',  'SAV', 'STANDARD'),
  ('17',   'SAV', 'SMALL'),
  -- PA
  ('3631', 'PA',  'STANDARD'),
  ('873',  'PA',  'STANDARD'),
  -- LA
  ('3073', 'LA',  'STANDARD'),
  ('3001', 'LA',  'STANDARD'),
  ('2166', 'LA',  'STANDARD'),
  ('2277', 'LA',  'STANDARD'),
  ('2003', 'LA',  'STANDARD'),
  ('3161', 'LA',  'STANDARD')
) AS s(truck_code, dept_code, vc)
JOIN ops.departments dep ON dep.code = s.dept_code
WHERE NOT EXISTS (SELECT 1 FROM ops.trucks t WHERE t.truck_code = s.truck_code);

-- ---- Echo: the imported roster as it now sits (human check against the sheet)
SELECT dep.code AS dept, d.full_name AS driver,
       (SELECT string_agg(t.truck_code, ', ' ORDER BY t.truck_code)
        FROM ops.trucks t WHERE t.department_id = dep.id) AS dept_trucks
FROM ops.drivers d
JOIN ops.departments dep ON dep.id = d.department_id
WHERE d.full_name IN (
  '郑文辉','张先影','王鹏程','刘军','季红庆','LEON','PJ','Syde','Rodney',
  '孙成胜','魏旭秋','邱建明','江秀鑫','于涛','Will','Jaudon Brown','Gareth',
  'Demetrius Brison','张辉','Richard Frymyer',
  '刘弋夫','杨谦','李梦','雷宇斌','Corina','王崎'
)
ORDER BY dep.sort_order, d.full_name;

COMMIT;