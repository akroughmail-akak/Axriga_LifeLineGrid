import { pool } from "./db.js";
import type { AuthUser } from "./auth.js";
import type {
  AppCollection,
  BackendSnapshot,
  HospitalTransferAttempt,
  JsonRecord,
} from "./types.js";
import { appCollections } from "./types.js";
import { getCollegeAlias } from "./collegeMapping.js";

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

export async function readBackendSnapshot(user: AuthUser): Promise<BackendSnapshot> {
  const recordQuery = getScopedRecordQuery(user);
  const requestScope = user.role === "admin"
    ? ""
    : user.role === "hospital"
      ? `WHERE r.requesting_hospital_id = $1
         OR EXISTS (
           SELECT 1 FROM hospital_transfer_attempts a
           WHERE a.request_id = r.id AND a.recipient_hospital_id = $1
         )`
      : "WHERE false";
  const requestParameters = user.role === "hospital" ? [user.hospitalId ?? ""] : [];
  const attemptScope = user.role === "admin"
    ? ""
    : user.role === "hospital"
      ? `WHERE a.recipient_hospital_id = $1
         OR a.request_id IN (
           SELECT r.id FROM hospital_transfer_requests r
           WHERE r.requesting_hospital_id = $1
         )`
      : "WHERE false";

  const [recordRows, inventoryRows, requestRows, attemptRows, scanResult, corridorResult] = await Promise.all([
    pool.query<{ collection: AppCollection; record: JsonRecord }>(recordQuery.text, recordQuery.values),
    pool.query(
      `SELECT i.hospital_id, h.name AS hospital_name, h.zone, h.area, h.address,
              i.blood_group AS blood_type, i.units, h.lat, h.lng, i.updated_at
       FROM inventory i JOIN hospitals h ON h.id = i.hospital_id
       ORDER BY h.id, i.blood_group`,
    ),
    pool.query(
      `SELECT r.id, r.requesting_hospital_id, h.name AS requesting_hospital_name,
              r.blood_group, r.units_needed, r.units_received, r.status, r.radius_tier,
              r.created_at, r.updated_at
       FROM hospital_transfer_requests r
       JOIN hospitals h ON h.id = r.requesting_hospital_id
       ${requestScope}
       ORDER BY r.created_at DESC, r.id`,
      requestParameters,
    ),
    pool.query(
      `SELECT a.id, a.request_id, a.recipient_hospital_id, h.name AS recipient_hospital_name,
              a.distance_km, a.status, a.sent_at, a.response_deadline_at, a.offered_units,
              a.eta_minutes, a.eta_started_at, a.received_at, a.responded_at
       FROM hospital_transfer_attempts a
       JOIN hospitals h ON h.id = a.recipient_hospital_id
       ${attemptScope}
       ORDER BY a.sent_at, a.id`,
      requestParameters,
    ),
    pool.query<{ record: JsonRecord }>(
      "SELECT record FROM live_donor_scan WHERE hospital_id = $1",
      [user.hospitalId ?? ""],
    ),
    pool.query<{ started_at: Date | null }>("SELECT started_at FROM corridor_simulation WHERE singleton_id = 1"),
  ]);

  const records: Record<AppCollection, JsonRecord[]> = {
    donors: [],
    auditLogs: [],
    responses: [],
    emergencies: [],
    transferRequests: [],
    collegeRequests: [],
  };
  for (const row of recordRows.rows) records[row.collection].push(row.record);

  const attemptsByRequest = new Map<string, HospitalTransferAttempt[]>();
  for (const row of attemptRows.rows) {
    const attempt: HospitalTransferAttempt = {
      id: row.id,
      recipientHospitalId: row.recipient_hospital_id,
      recipientHospitalName: row.recipient_hospital_name,
      distanceKm: Number(row.distance_km),
      status: row.status,
      sentAt: toIso(row.sent_at),
      responseDeadlineAt: toIso(row.response_deadline_at),
      ...(row.offered_units === null ? {} : { offeredUnits: row.offered_units }),
      ...(row.eta_minutes === null ? {} : { etaMinutes: row.eta_minutes }),
      ...(row.eta_started_at === null ? {} : { etaStartedAt: toIso(row.eta_started_at) }),
      ...(row.received_at === null ? {} : { receivedAt: toIso(row.received_at) }),
      ...(row.responded_at === null ? {} : { respondedAt: toIso(row.responded_at) }),
    };
    const attempts = attemptsByRequest.get(row.request_id) ?? [];
    attempts.push(attempt);
    attemptsByRequest.set(row.request_id, attempts);
  }

  const hospitalTransferRequests = requestRows.rows.map(row => ({
    id: row.id,
    requestingHospitalId: row.requesting_hospital_id,
    requestingHospitalName: row.requesting_hospital_name,
    bloodGroup: row.blood_group,
    unitsNeeded: row.units_needed,
    unitsReceived: row.units_received,
    status: row.status,
    radiusTier: row.radius_tier,
    attempts: attemptsByRequest.get(row.id) ?? [],
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  }));
  const inventory = inventoryRows.rows.map(row => ({ ...row, updated_at: toIso(row.updated_at) }));

  const snapshot: BackendSnapshot = {
    records,
    inventory,
    hospitalTransferRequests,
    liveDonorScan: scanResult.rows[0]?.record ?? null,
    corridorStartedAt: corridorResult.rows[0]?.started_at?.getTime() ?? null,
  };

  if (user.role === "admin") return snapshot;
  if (user.role === "college") {
    const alias = getCollegeAlias(user.collegeName ?? "");
    const collegeRequests = records.collegeRequests.filter(record =>
      record.collegeName === user.collegeName || record.collegeName === alias
    );
    const collegeRequestIds = new Set(collegeRequests.map(record => record.id));
    const collegeResponses = records.responses.filter(record => collegeRequestIds.has(record.alert_id));
    const collegeAlertIds = new Set(collegeResponses.map(record => record.alert_id));
    return {
      records: {
        donors: records.donors.filter(record =>
          record.college === alias || record.college_name === user.collegeName
        ),
        auditLogs: records.auditLogs.filter(record =>
          typeof record.alert_id === "string" && collegeAlertIds.has(record.alert_id)
        ),
        responses: collegeResponses,
        emergencies: [],
        transferRequests: [],
        collegeRequests,
      },
      inventory: [],
      hospitalTransferRequests: [],
      liveDonorScan: null,
      corridorStartedAt: null,
    };
  }
  if (user.role === "hospital") {
    const hospitalId = user.hospitalId;
    const hospitalName = inventory.find(record => record.hospital_id === hospitalId)?.hospital_name;
    const hospitalAuditLogs = records.auditLogs.filter(record =>
      record.hospital === hospitalName
        && (record.action === "donor_request_recorded" || record.action === "college_blood_request_recorded")
    );
    const hospitalAlertIds = new Set<string>();
    for (const record of hospitalAuditLogs) {
      if (typeof record.alert_id === "string") hospitalAlertIds.add(record.alert_id);
    }
    const hospitalResponses = records.responses.filter(record =>
      typeof record.alert_id === "string" && hospitalAlertIds.has(record.alert_id)
    );
    const visibleRequests = hospitalTransferRequests
      .filter(request => {
        if (request.requestingHospitalId === hospitalId) return true;
        return request.attempts.some(attempt =>
          attempt.recipientHospitalId === hospitalId
          && (attempt.status === "pending" || attempt.status === "accepted")
        );
      })
      .map(request => request.requestingHospitalId === hospitalId
        ? request
        : {
            ...request,
            attempts: request.attempts.filter(attempt => attempt.recipientHospitalId === hospitalId),
          });
    const visibleLegacyRequests = records.transferRequests.filter(record => {
      if (record.requestingHospitalId === hospitalId) return true;
      const wasNotified = Array.isArray(record.notifiedHospitals)
        && record.notifiedHospitals.some(hospital =>
          typeof hospital === "object" && hospital !== null
          && "id" in hospital && hospital.id === hospitalId
        );
      return (record.status === "active" && wasNotified)
        || (record.status === "accepted" && record.respondedHospitalId === hospitalId);
    });
    return {
      records: {
        donors: records.donors.filter(record => record.hospital_id === hospitalId),
        auditLogs: hospitalAuditLogs,
        responses: hospitalResponses,
        emergencies: records.emergencies.filter(record => record.hospital_id === hospitalId),
        transferRequests: visibleLegacyRequests,
        collegeRequests: [],
      },
      inventory: inventory.filter(record => record.hospital_id === hospitalId),
      hospitalTransferRequests: visibleRequests,
      liveDonorScan: scanResult.rows[0]?.record ?? null,
      corridorStartedAt: null,
    };
  }

  if (user.role === "student") {
    const studentId = user.studentId;
    const responses = records.responses.filter(record => record.donor_id === studentId);
    const alertIds = new Set(responses.map(record => record.alert_id));
    return {
      records: {
        donors: records.donors.filter(record => record.id === studentId),
        auditLogs: records.auditLogs.filter(record => alertIds.has(record.alert_id)),
        responses,
        emergencies: [],
        transferRequests: [],
        collegeRequests: [],
      },
      inventory: [],
      hospitalTransferRequests: [],
      liveDonorScan: null,
      corridorStartedAt: null,
    };
  }

  if (user.role === "ambulance_driver" || user.role === "traffic_officer") {
    return {
      records: { donors: [], auditLogs: [], responses: [], emergencies: [], transferRequests: [], collegeRequests: [] },
      inventory: [],
      hospitalTransferRequests: [],
      liveDonorScan: null,
      corridorStartedAt: null,
    };
  }

  const responses = records.responses.filter(record => record.donor_id === user.donorId);
  const alertIds = new Set(responses.map(record => record.alert_id));
  return {
    records: {
      donors: records.donors.filter(record => record.id === user.donorId),
      auditLogs: records.auditLogs.filter(record => alertIds.has(record.alert_id)),
      responses,
      emergencies: [],
      transferRequests: [],
      collegeRequests: [],
    },
    inventory: [],
    hospitalTransferRequests: [],
    liveDonorScan: null,
    corridorStartedAt: null,
  };
}

function getScopedRecordQuery(user: AuthUser): { text: string; values: unknown[] } {
  if (user.role === "admin") {
    return {
      text: "SELECT collection, record FROM app_records ORDER BY created_at, id",
      values: [],
    };
  }

  if (user.role === "hospital") {
    const hospitalId = user.hospitalId ?? "";
    return {
      text: `SELECT collection, record FROM app_records
             WHERE (collection = 'donors' AND record->>'hospital_id' = $1)
                OR (collection = 'emergencies' AND record->>'hospital_id' = $1)
                OR (
                  collection = 'auditLogs'
                  AND record->>'hospital' = (SELECT name FROM hospitals WHERE id = $1)
                  AND record->>'action' IN ('donor_request_recorded', 'college_blood_request_recorded')
                )
                OR (
                  collection = 'responses'
                  AND record->>'alert_id' = ANY (
                    SELECT record->>'alert_id' FROM app_records
                    WHERE collection = 'auditLogs'
                      AND record->>'hospital' = (SELECT name FROM hospitals WHERE id = $1)
                      AND record->>'action' IN ('donor_request_recorded', 'college_blood_request_recorded')
                  )
                )
                OR collection = 'transferRequests'
             ORDER BY created_at, id`,
      values: [hospitalId],
    };
  }

  if (user.role === "college") {
    const collegeName = user.collegeName ?? "";
    const aliases = [collegeName, getCollegeAlias(collegeName)]
      .filter((value, index, values) => values.indexOf(value) === index);
    return {
      text: `SELECT collection, record FROM app_records
             WHERE (collection = 'donors'
                    AND (record->>'college' = ANY($1::text[]) OR record->>'college_name' = ANY($1::text[])))
                OR (collection = 'collegeRequests' AND record->>'collegeName' = ANY($1::text[]))
                OR (collection = 'responses' AND record->>'alert_id' = ANY (
                  SELECT id FROM app_records
                  WHERE collection = 'collegeRequests' AND record->>'collegeName' = ANY($1::text[])
                ))
                OR (collection = 'auditLogs' AND record->>'alert_id' = ANY (
                  SELECT id FROM app_records
                  WHERE collection = 'collegeRequests' AND record->>'collegeName' = ANY($1::text[])
                ))
             ORDER BY created_at, id`,
      values: [aliases],
    };
  }

  if (user.role === "student" || user.role === "donor") {
    const donorId = user.role === "student" ? user.studentId ?? "" : user.donorId ?? "";
    return {
      text: `SELECT collection, record FROM app_records
             WHERE (collection = 'donors' AND id = $1)
                OR (collection = 'responses' AND record->>'donor_id' = $1)
                OR (collection = 'auditLogs' AND record->>'alert_id' = ANY (
                  SELECT record->>'alert_id' FROM app_records
                  WHERE collection = 'responses' AND record->>'donor_id' = $1
                ))
             ORDER BY created_at, id`,
      values: [donorId],
    };
  }

  return {
    text: "SELECT collection, record FROM app_records WHERE false",
    values: [],
  };
}
