import { randomUUID } from "node:crypto";
import { pool } from "./db.js";
import { HttpError } from "./errors.js";
import { getCollegeAlias } from "./collegeMapping.js";
import { getDistanceKm } from "./distance.js";
import { queueChange } from "./realtime.js";
import type { JsonRecord } from "./types.js";

export type CollegeStudentInput = {
  name: string;
  age: number;
  bloodGroup: string;
  department: string;
  mobile: string;
};

export type CollegeBloodRequestInput = {
  collegeName: string;
  bloodGroup: string;
  unitsNeeded: number;
  groupId?: string;
};

function donorIsEligible(record: JsonRecord, now: Date): boolean {
  const lastDonationDate = record.last_donation_date;
  if (typeof lastDonationDate !== "string" || lastDonationDate.length === 0) return true;
  const lastDonation = new Date(lastDonationDate);
  if (Number.isNaN(lastDonation.getTime())) return false;
  const daysSinceDonation = Math.floor((now.getTime() - lastDonation.getTime()) / 86_400_000);
  return daysSinceDonation >= (record.sex === "female" ? 120 : 90);
}

function initials(name: string): string {
  return name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "S";
}

export async function registerCollegeStudent(
  collegeName: string,
  district: string,
  input: CollegeStudentInput,
): Promise<JsonRecord> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const sequence = await client.query<{ next_value: string }>(
      `UPDATE student_registration_sequences
       SET next_value = next_value + 1
       WHERE singleton_id = 1
       RETURNING next_value - 1 AS next_value`,
    );
    const sequenceNumber = Number(sequence.rows[0]?.next_value);
    if (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1001) {
      throw new HttpError(500, "Student ID sequence is unavailable.");
    }
    const id = `STU-${String(sequenceNumber).padStart(4, "0")}`;
    const record: JsonRecord = {
      id,
      name: input.name,
      age: input.age,
      college: getCollegeAlias(collegeName),
      college_name: collegeName,
      district,
      department: input.department,
      mobile: input.mobile,
      blood_group: input.bloodGroup,
      sex: "unknown",
      last_donation_date: "",
      never_donated: true,
      consent: true,
      verified: true,
      avatar: initials(input.name),
      registration_type: "student",
      registered_at: new Date().toISOString(),
    };
    await client.query(
      `INSERT INTO app_records (collection, id, record)
       VALUES ('donors', $1, $2::jsonb)`,
      [id, JSON.stringify(record)],
    );
    await client.query("COMMIT");
    return record;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createCollegeBloodRequest(
  hospitalId: string,
  collegeName: string,
  input: CollegeBloodRequestInput,
): Promise<JsonRecord> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const hospital = await client.query<{ name: string }>(
      "SELECT name FROM hospitals WHERE id = $1",
      [hospitalId],
    );
    if (!hospital.rowCount) throw new HttpError(404, "The selected hospital does not exist.");
    const collegeAlias = getCollegeAlias(collegeName);
    const collegeLocation = await client.query<{ lat: number; lng: number }>(
      "SELECT lat, lng FROM colleges WHERE name = $1",
      [collegeAlias],
    );
    if (!collegeLocation.rowCount) throw new HttpError(404, "The selected college does not exist.");
    const hospitalLocation = await client.query<{ lat: number; lng: number }>(
      "SELECT lat, lng FROM hospitals WHERE id = $1",
      [hospitalId],
    );
    const distanceKm = getDistanceKm(hospitalLocation.rows[0], collegeLocation.rows[0]);
    const id = randomUUID();
    const record: JsonRecord = {
      id,
      collegeName,
      hospitalId,
      hospitalName: hospital.rows[0].name,
      distanceKm,
      bloodGroup: input.bloodGroup,
      unitsNeeded: input.unitsNeeded,
      status: "pending",
      createdAt: new Date().toISOString(),
      ...(input.groupId ? { groupId: input.groupId } : {}),
    };
    await client.query(
      `INSERT INTO app_records (collection, id, record)
       VALUES ('collegeRequests', $1, $2::jsonb)`,
      [id, JSON.stringify(record)],
    );
    await client.query("COMMIT");
    return record;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function resetCollegeBloodRequestGroup(
  hospitalId: string,
  groupId: string,
  requestedRequestIds: string[] = [],
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [groupId]);
    const scan = await client.query(
      "SELECT 1 FROM live_donor_scan WHERE hospital_id = $1 AND alert_id = $2 FOR UPDATE",
      [hospitalId, groupId],
    );
    const requests = await client.query<{ id: string; record: JsonRecord }>(
      `SELECT id, record FROM app_records
       WHERE collection = 'collegeRequests'
         AND record->>'hospitalId' = $1
         AND (record->>'groupId' = $2 OR id = ANY($3::text[]))
       ORDER BY id
       FOR UPDATE`,
      [hospitalId, groupId, requestedRequestIds],
    );
    const matchedRequestIds = new Set(requests.rows.map(({ id }) => id));
    if (requestedRequestIds.some(id => !matchedRequestIds.has(id))) {
      throw new HttpError(404, "One or more College requests were not found for this hospital.");
    }
    if (!scan.rowCount && !requests.rowCount) {
      throw new HttpError(404, "This College request group was not found.");
    }
    if (requests.rows.some(({ record }) => record.status === "fulfilled")) {
      throw new HttpError(409, "Requests with confirmed blood receipt cannot be reset.");
    }

    const requestIds = requests.rows.map(({ id }) => id);
    if (requestIds.length) {
      const fulfilledResponse = await client.query(
        `SELECT 1 FROM app_records
         WHERE collection = 'responses'
           AND record->>'alert_id' = ANY($1::text[])
           AND record->>'status' = 'fulfilled'
         LIMIT 1`,
        [requestIds],
      );
      if (fulfilledResponse.rowCount) {
        throw new HttpError(409, "Requests with confirmed blood receipt cannot be reset.");
      }
      await client.query(
        `DELETE FROM app_records
         WHERE collection IN ('responses', 'auditLogs')
           AND record->>'alert_id' = ANY($1::text[])`,
        [requestIds],
      );
      await client.query(
        "DELETE FROM app_records WHERE collection = 'collegeRequests' AND id = ANY($1::text[])",
        [requestIds],
      );
    }
    await client.query(
      "DELETE FROM live_donor_scan WHERE hospital_id = $1 AND alert_id = $2",
      [hospitalId, groupId],
    );
    await queueChange(client, "responses");
    await queueChange(client, "auditLogs");
    await queueChange(client, "collegeRequests");
    await queueChange(client, "liveDonorScan");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function receiveCollegeBloodRequest(
  hospitalId: string,
  requestId: string,
): Promise<{ fulfilledUnits: number; requestedUnits: number; remainingUnits: number }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const requestLookup = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'collegeRequests' AND id = $1`,
      [requestId],
    );
    const requestSummary = requestLookup.rows[0]?.record;
    if (!requestSummary || requestSummary.hospitalId !== hospitalId) {
      throw new HttpError(404, "College blood request was not found.");
    }

    let groupId = typeof requestSummary.groupId === "string" ? requestSummary.groupId : null;
    if (!groupId) {
      const legacyScan = await client.query<{ alert_id: string }>(
        `SELECT alert_id FROM live_donor_scan
         WHERE hospital_id = $1 AND record->'legacy_request_ids' ? $2
         LIMIT 1`,
        [hospitalId, requestId],
      );
      groupId = legacyScan.rows[0]?.alert_id ?? null;
    }
    if (groupId) {
      await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [groupId]);
    }
    const requestResult = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'collegeRequests' AND id = $1
       FOR UPDATE`,
      [requestId],
    );
    const request = requestResult.rows[0]?.record;
    if (!request || request.hospitalId !== hospitalId) {
      throw new HttpError(404, "College blood request was not found.");
    }

    let requestIds = [requestId];
    let requestedUnits = Number(request.unitsNeeded);
    if (groupId) {
      const scanResult = await client.query<{ record: JsonRecord }>(
        `SELECT record FROM live_donor_scan
         WHERE hospital_id = $1 AND alert_id = $2
         FOR UPDATE`,
        [hospitalId, groupId],
      );
      const groupRequests = await client.query<{ id: string }>(
        `SELECT id FROM app_records
         WHERE collection = 'collegeRequests'
           AND record->>'hospitalId' = $1
           AND record->>'groupId' = $2
         ORDER BY id
         FOR UPDATE`,
        [hospitalId, groupId],
      );
      const legacyRequestIds = Array.isArray(scanResult.rows[0]?.record.legacy_request_ids)
        ? scanResult.rows[0].record.legacy_request_ids.filter((id): id is string => typeof id === "string")
        : [];
      requestIds = [...new Set([...groupRequests.rows.map(row => row.id), ...legacyRequestIds])];
      requestedUnits = Number(scanResult.rows[0]?.record.requested_units ?? request.unitsNeeded);
    }
    if (!Number.isInteger(requestedUnits) || requestedUnits < 1) {
      throw new HttpError(409, "The request has no valid unit target.");
    }

    const fulfilledResult = await client.query<{ count: string }>(
      `SELECT count(DISTINCT record->>'donor_id')::text AS count
       FROM app_records
       WHERE collection = 'responses'
         AND record->>'alert_id' = ANY($1::text[])
         AND record->>'status' = 'fulfilled'`,
      [requestIds],
    );
    const fulfilledUnits = Number(fulfilledResult.rows[0]?.count ?? 0);
    const remainingUnits = Math.max(0, requestedUnits - fulfilledUnits);
    if (remainingUnits === 0) {
      throw new HttpError(409, "All requested units have already been received.");
    }

    const accepted = await client.query<{ id: string; donor_id: string }>(
      `SELECT id, record->>'donor_id' AS donor_id
       FROM app_records
       WHERE collection = 'responses'
         AND record->>'alert_id' = $1
         AND record->>'status' = 'accepted'
       ORDER BY created_at, id
       LIMIT $2
       FOR UPDATE`,
      [requestId, remainingUnits],
    );
    if (!accepted.rowCount) throw new HttpError(409, "No student response has been accepted.");

    const receivedAt = new Date().toISOString();
    const receivedDate = receivedAt.slice(0, 10);
    for (const row of accepted.rows) {
      await client.query(
        `UPDATE app_records
         SET record = record || $2::jsonb, updated_at = now()
         WHERE collection = 'responses' AND id = $1`,
        [row.id, JSON.stringify({ status: "fulfilled", received_at: receivedAt })],
      );
      await client.query(
        `UPDATE app_records
         SET record = record || $2::jsonb, updated_at = now()
         WHERE collection = 'donors' AND id = $1`,
        [row.donor_id, JSON.stringify({ last_donation_date: receivedDate, never_donated: false })],
      );
    }
    const inventoryResult = await client.query(
      `UPDATE inventory SET units = units + $3, updated_at = now()
       WHERE hospital_id = $1 AND blood_group = $2`,
      [hospitalId, request.bloodGroup, accepted.rowCount],
    );
    if (!inventoryResult.rowCount) throw new HttpError(409, "Hospital inventory record is missing.");

    const totalFulfilledUnits = fulfilledUnits + accepted.rowCount;
    if (totalFulfilledUnits >= requestedUnits) {
      await client.query(
        `UPDATE app_records
         SET record = record || $2::jsonb, updated_at = now()
         WHERE collection = 'collegeRequests' AND id = ANY($1::text[])`,
        [requestIds, JSON.stringify({
          status: "fulfilled",
          receivedByHospitalId: hospitalId,
          receivedAt,
        })],
      );
    }
    await queueChange(client, "responses");
    await queueChange(client, "donors");
    await queueChange(client, "inventory");
    await queueChange(client, "collegeRequests");
    await client.query("COMMIT");
    return {
      fulfilledUnits: totalFulfilledUnits,
      requestedUnits,
      remainingUnits: Math.max(0, requestedUnits - totalFulfilledUnits),
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function listCollegeBloodRequests(collegeName: string): Promise<JsonRecord[]> {
  const aliases = [collegeName, getCollegeAlias(collegeName)].filter((value, index, values) => values.indexOf(value) === index);
  const result = await pool.query<{ record: JsonRecord }>(
    `SELECT record FROM app_records
     WHERE collection = 'collegeRequests'
       AND record->>'collegeName' = ANY($1::text[])
     ORDER BY created_at DESC`,
    [aliases],
  );
  const requests = result.rows.map(row => row.record);
  for (const request of requests) {
    if (typeof request.id !== "string" || typeof request.unitsNeeded !== "number") continue;
    const fulfillment = await pool.query<{
      count: string;
      fulfilled_students: Array<{ id: string; name: string | null }> | null;
    }>(
      `SELECT
         (count(DISTINCT response.record->>'donor_id')
           FILTER (WHERE response.record->>'status' = 'fulfilled'))::text AS count,
         COALESCE(
           jsonb_agg(DISTINCT jsonb_build_object(
             'id', donor.id,
             'name', donor.record->>'name'
           )) FILTER (
             WHERE response.record->>'status' = 'fulfilled'
               AND donor.id IS NOT NULL
           ),
           '[]'::jsonb
         ) AS fulfilled_students
       FROM app_records response
       LEFT JOIN app_records donor
         ON donor.collection = 'donors'
        AND donor.id = response.record->>'donor_id'
       WHERE response.collection = 'responses'
         AND response.record->>'alert_id' = $1`,
      [request.id],
    );
    const row = fulfillment.rows[0];
    request.fulfilledStudents = Array.isArray(row?.fulfilled_students)
      ? row.fulfilled_students
          .filter(student => typeof student.id === "string")
          .map(student => ({
            id: student.id,
            name: typeof student.name === "string" && student.name.trim() ? student.name : student.id,
          }))
      : [];
    if (Number(row?.count ?? 0) >= request.unitsNeeded) {
      request.status = "fulfilled";
    }
  }
  return requests;
}

export async function listHospitalCollegeRequests(hospitalId: string): Promise<JsonRecord[]> {
  const result = await pool.query<{
    record: JsonRecord;
    fulfilled_students: Array<{ id: string; name: string }> | null;
  }>(
    `SELECT
       request.record,
       COALESCE((
         SELECT jsonb_agg(DISTINCT jsonb_build_object(
           'id', response.record->>'donor_id',
           'name', COALESCE(donor.record->>'name', response.record->>'donor_id')
         ))
         FROM app_records response
         LEFT JOIN app_records donor
           ON donor.collection = 'donors'
          AND donor.id = response.record->>'donor_id'
         WHERE response.collection = 'responses'
           AND response.record->>'alert_id' = request.id
           AND response.record->>'status' = 'fulfilled'
           AND response.record->>'donor_id' IS NOT NULL
       ), '[]'::jsonb) AS fulfilled_students
     FROM app_records request
     WHERE request.collection = 'collegeRequests'
       AND request.record->>'hospitalId' = $1
     ORDER BY request.created_at DESC`,
    [hospitalId],
  );
  return result.rows.map(({ record, fulfilled_students }) => ({
    ...record,
    fulfilledStudents: Array.isArray(fulfilled_students)
      ? fulfilled_students.filter(student =>
          typeof student.id === "string" && typeof student.name === "string"
        )
      : [],
  }));
}

export async function sendCollegeBloodRequest(
  collegeName: string,
  requestId: string,
  donorIds: string[],
): Promise<{ notifiedDonors: number }> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const requestResult = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'collegeRequests' AND id = $1 FOR UPDATE`,
      [requestId],
    );
    const request = requestResult.rows[0]?.record;
    if (!request
      || (request.collegeName !== collegeName && request.collegeName !== getCollegeAlias(collegeName))) {
      throw new HttpError(404, "College blood request was not found.");
    }
    const donors = await client.query<{ id: string; record: JsonRecord }>(
      `SELECT id, record FROM app_records
       WHERE collection = 'donors'
         AND id = ANY($3::text[])
         AND record->>'college' = $1
         AND record->>'blood_group' = $2
         AND record->>'consent' = 'true'
         AND record->>'verified' = 'true'`,
      [getCollegeAlias(collegeName), request.bloodGroup, donorIds],
    );
    const now = new Date();
    const eligibleDonors = donors.rows.filter(donor => donorIsEligible(donor.record, now));
    for (const donor of eligibleDonors) {
      const responseId = randomUUID();
      await client.query(
        `INSERT INTO app_records (collection, id, record)
         VALUES ('responses', $1, $2::jsonb)
         ON CONFLICT DO NOTHING`,
        [responseId, JSON.stringify({
          id: responseId,
          alert_id: requestId,
          donor_id: donor.id,
          status: "pending",
          response_time_seconds: 0,
          distance_km: 0,
          notified_at: now.toISOString(),
        })],
      );
    }
    const auditId = randomUUID();
    await client.query(
      `INSERT INTO app_records (collection, id, record)
       VALUES ('auditLogs', $1, $2::jsonb)`,
      [auditId, JSON.stringify({
        id: auditId,
        action: "college_blood_request_recorded",
        blood_type: request.bloodGroup,
        hospital: request.hospitalName,
        donor_count: eligibleDonors.length,
        performed_at: now.toISOString(),
        alert_id: requestId,
        requested_units: request.unitsNeeded,
      })],
    );
    await client.query(
      `UPDATE app_records SET record = jsonb_set(record, '{status}', '"sent"'::jsonb),
       updated_at = now()
       WHERE collection = 'collegeRequests' AND id = $1`,
      [requestId],
    );
    await client.query("COMMIT");
    return { notifiedDonors: eligibleDonors.length };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
