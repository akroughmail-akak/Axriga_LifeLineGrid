ALTER TABLE app_records DROP CONSTRAINT app_records_collection_check;
ALTER TABLE app_records ADD CONSTRAINT app_records_collection_check
  CHECK (collection IN (
    'donors', 'auditLogs', 'responses', 'emergencies',
    'transferRequests', 'collegeRequests'
  ));
