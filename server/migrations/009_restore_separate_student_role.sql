ALTER TABLE app_users ADD COLUMN IF NOT EXISTS student_id text;

ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_role_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_role_check
  CHECK (role IN ('admin', 'hospital', 'donor', 'college', 'student'));

ALTER TABLE app_users DROP CONSTRAINT IF EXISTS app_users_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_check CHECK (
  (role = 'admin' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL AND student_id IS NULL)
  OR (role = 'hospital' AND hospital_id IS NOT NULL AND donor_id IS NULL
    AND student_id IS NULL)
  OR (role = 'donor' AND hospital_id IS NULL AND donor_id IS NOT NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL AND student_id IS NULL)
  OR (role = 'college' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NOT NULL AND college_name IS NOT NULL AND district IS NOT NULL
    AND student_id IS NULL)
  OR (role = 'student' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL
    AND student_id IS NOT NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS app_users_unique_student_account
  ON app_users (student_id)
  WHERE role = 'student';
