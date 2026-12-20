CREATE TABLE IF NOT EXISTS ambulance_trips (
  id text PRIMARY KEY,
  driver_id text NOT NULL REFERENCES app_users(id),
  destination_hospital_id text NOT NULL REFERENCES hospitals(id),
  status text NOT NULL CHECK (status IN ('live', 'arrived', 'signal_lost')),
  started_at timestamptz NOT NULL DEFAULT now(),
  eta_minutes integer NOT NULL DEFAULT 20,
  arrived_at timestamptz,
  last_position_at timestamptz
);

CREATE INDEX IF NOT EXISTS ambulance_trips_live_idx
  ON ambulance_trips(status, started_at DESC);
