CREATE TABLE app_users (
  id text PRIMARY KEY,
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'hospital', 'donor')),
  hospital_id text REFERENCES hospitals(id),
  donor_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (role = 'admin' AND hospital_id IS NULL AND donor_id IS NULL)
    OR (role = 'hospital' AND hospital_id IS NOT NULL AND donor_id IS NULL)
    OR (role = 'donor' AND hospital_id IS NULL AND donor_id IS NOT NULL)
  )
);

CREATE UNIQUE INDEX app_users_unique_donor_account
  ON app_users (donor_id)
  WHERE role = 'donor';

CREATE TABLE auth_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX auth_sessions_expiry ON auth_sessions (expires_at);
