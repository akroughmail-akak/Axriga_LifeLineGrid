CREATE TABLE IF NOT EXISTS schema_migrations (
  name text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE hospitals (
  id text PRIMARY KEY,
  name text NOT NULL,
  zone text NOT NULL CHECK (zone IN ('Central', 'East', 'West', 'South')),
  area text NOT NULL,
  address text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE colleges (
  name text PRIMARY KEY,
  lat double precision NOT NULL,
  lng double precision NOT NULL
);

CREATE TABLE inventory (
  hospital_id text NOT NULL REFERENCES hospitals(id) ON DELETE CASCADE,
  blood_group text NOT NULL,
  units integer NOT NULL CHECK (units >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (hospital_id, blood_group)
);

CREATE TABLE app_records (
  collection text NOT NULL CHECK (collection IN ('donors', 'auditLogs', 'responses', 'emergencies', 'transferRequests')),
  id text NOT NULL,
  record jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection, id)
);

CREATE UNIQUE INDEX app_records_unique_donor_response
  ON app_records ((record->>'alert_id'), (record->>'donor_id'))
  WHERE collection = 'responses';

CREATE INDEX app_records_collection_created
  ON app_records (collection, created_at DESC);

CREATE TABLE hospital_transfer_requests (
  id text PRIMARY KEY,
  requesting_hospital_id text NOT NULL REFERENCES hospitals(id),
  blood_group text NOT NULL,
  units_needed integer NOT NULL CHECK (units_needed > 0),
  units_received integer NOT NULL DEFAULT 0 CHECK (units_received >= 0),
  status text NOT NULL CHECK (status IN ('pending_admin', 'awaiting_response', 'accepted', 'fulfilled', 'unavailable')),
  radius_tier smallint NOT NULL DEFAULT 0 CHECK (radius_tier BETWEEN 0 AND 3),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (units_received <= units_needed)
);

CREATE INDEX hospital_transfer_requests_queue
  ON hospital_transfer_requests (status, created_at DESC);

CREATE TABLE hospital_transfer_attempts (
  id text PRIMARY KEY,
  request_id text NOT NULL REFERENCES hospital_transfer_requests(id) ON DELETE CASCADE,
  recipient_hospital_id text NOT NULL REFERENCES hospitals(id),
  distance_km double precision NOT NULL CHECK (distance_km >= 0),
  status text NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'timed_out', 'received')),
  sent_at timestamptz NOT NULL,
  response_deadline_at timestamptz NOT NULL,
  offered_units integer CHECK (offered_units IS NULL OR offered_units > 0),
  eta_minutes integer CHECK (eta_minutes IS NULL OR eta_minutes > 0),
  eta_started_at timestamptz,
  received_at timestamptz,
  responded_at timestamptz,
  UNIQUE (request_id, recipient_hospital_id)
);

CREATE INDEX hospital_transfer_attempts_pending_deadline
  ON hospital_transfer_attempts (response_deadline_at)
  WHERE status = 'pending';

CREATE TABLE live_donor_scan (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  alert_id text NOT NULL UNIQUE,
  record jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE corridor_simulation (
  singleton_id smallint PRIMARY KEY DEFAULT 1 CHECK (singleton_id = 1),
  started_at timestamptz
);
