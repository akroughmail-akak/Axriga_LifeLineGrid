ALTER TABLE app_users DROP CONSTRAINT app_users_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_check CHECK (
  (role = 'admin' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'hospital' AND hospital_id IS NOT NULL AND donor_id IS NULL)
  OR (role = 'donor' AND hospital_id IS NULL AND donor_id IS NOT NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'college' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NOT NULL AND college_name IS NOT NULL AND district IS NOT NULL)
);
