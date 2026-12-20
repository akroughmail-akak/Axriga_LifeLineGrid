ALTER TABLE app_users ADD COLUMN account_name text;
ALTER TABLE app_users ADD COLUMN college_name text;
ALTER TABLE app_users ADD COLUMN district text;

ALTER TABLE app_users DROP CONSTRAINT app_users_role_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_role_check
  CHECK (role IN ('admin', 'hospital', 'donor', 'college'));

ALTER TABLE app_users DROP CONSTRAINT app_users_check;
ALTER TABLE app_users ADD CONSTRAINT app_users_check CHECK (
  (role = 'admin' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'hospital' AND hospital_id IS NOT NULL AND donor_id IS NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'donor' AND hospital_id IS NULL AND donor_id IS NOT NULL
    AND account_name IS NULL AND college_name IS NULL AND district IS NULL)
  OR (role = 'college' AND hospital_id IS NULL AND donor_id IS NULL
    AND account_name IS NOT NULL AND college_name IS NOT NULL AND district IS NOT NULL)
);

CREATE UNIQUE INDEX app_users_unique_account_name
  ON app_users (account_name)
  WHERE account_name IS NOT NULL;

CREATE TABLE student_registration_sequences (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  next_value bigint NOT NULL DEFAULT 1001 CHECK (next_value > 0)
);

INSERT INTO student_registration_sequences (singleton_id, next_value)
VALUES (1, 1001);

ALTER TABLE app_records DROP CONSTRAINT app_records_collection_check;
ALTER TABLE app_records ADD CONSTRAINT app_records_collection_check
  CHECK (collection IN (
    'donors', 'auditLogs', 'responses', 'emergencies',
    'transferRequests', 'collegeRequests'
  ));
