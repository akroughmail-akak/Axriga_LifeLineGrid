CREATE TABLE donor_registration_sequences (
  kind text PRIMARY KEY CHECK (kind IN ('hospital', 'community')),
  next_value bigint NOT NULL CHECK (next_value > 0)
);

INSERT INTO donor_registration_sequences (kind, next_value)
VALUES ('hospital', 1), ('community', 1);

ALTER TABLE live_donor_scan ADD COLUMN hospital_id text;

UPDATE live_donor_scan
SET hospital_id = record->>'hospital_id'
WHERE record->>'hospital_id' IS NOT NULL;

DELETE FROM live_donor_scan WHERE hospital_id IS NULL;

ALTER TABLE live_donor_scan ALTER COLUMN hospital_id SET NOT NULL;
ALTER TABLE live_donor_scan DROP CONSTRAINT live_donor_scan_pkey;
ALTER TABLE live_donor_scan DROP CONSTRAINT live_donor_scan_singleton_id_check;
ALTER TABLE live_donor_scan DROP COLUMN singleton_id;
ALTER TABLE live_donor_scan ADD PRIMARY KEY (hospital_id);

CREATE UNIQUE INDEX app_records_unique_donor_proof
  ON app_records ((record->>'proof_type'), (record->>'proof_id'))
  WHERE collection = 'donors'
    AND record->>'proof_type' IS NOT NULL
    AND record->>'proof_id' IS NOT NULL;
