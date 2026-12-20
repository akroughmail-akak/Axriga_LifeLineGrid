DROP INDEX IF EXISTS app_users_unique_student_account;

ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_check;

UPDATE app_users
SET role = 'donor', donor_id = student_id, student_id = NULL
WHERE role = 'student'
  AND student_id BETWEEN 'STU-0001' AND 'STU-1000';

DELETE FROM auth_sessions
WHERE user_id IN (
  SELECT id FROM app_users
  WHERE role = 'student'
);

DELETE FROM app_users
WHERE role = 'student';

DELETE FROM app_records
WHERE collection = 'donors'
  AND record->>'id' >= 'STU-1001'
  AND record->>'id' ~ '^STU-[0-9]{4}$';

ALTER TABLE app_users ADD CONSTRAINT app_users_role_check
  CHECK (role IN ('admin', 'hospital', 'donor', 'college'));

ALTER TABLE app_users ADD CONSTRAINT app_users_check CHECK (
  (role = 'admin' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'hospital' AND hospital_id IS NOT NULL AND donor_id IS NULL)
  OR (role = 'donor' AND hospital_id IS NULL AND donor_id IS NOT NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'college' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NOT NULL AND college_name IS NOT NULL AND district IS NOT NULL)
);

ALTER TABLE app_users DROP COLUMN IF EXISTS student_id;
