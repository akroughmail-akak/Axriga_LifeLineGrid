import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "./db.js";
import { getDistanceKm } from "./distance.js";
import { HttpError } from "./errors.js";
import { publishChange } from "./realtime.js";
import { hospitalTransferResponseWindowMs } from "./timing.js";
import { bloodGroups, type JsonRecord } from "./types.js";

const radiusTiersKm = [5, 10, 15] as const;
const allowedHospitalIds = ["nrp", "fims", "abirami"];

type NearbyHospital = {
  id: string;
  name: string;
  distanceKm: number;
  availableUnits: number;
};

type RequestRecord = JsonRecord & {
  id: string;
  status: "active" | "accepted" | "timed_out";
  requestingHospitalId: string;
  requestingHospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  tier: number;
  radiusKm: number;
  stageStartedAt: string;
  responseDeadlineAt: string;
  notifiedHospitals: NearbyHospital[];
  stages: JsonRecord[];
  createdAt: string;
};

function parseRequest(value: JsonRecord): RequestRecord {
  if (typeof value.id !== "string"
    || typeof value.status !== "string"
    || !["active", "accepted", "timed_out"].includes(value.status)
    || typeof value.requestingHospitalId !== "string"
    || typeof value.requestingHospitalName !== "string"
    || typeof value.bloodGroup !== "string"
    || !Number.isInteger(value.unitsNeeded)
    || typeof value.tier !== "number"
    || typeof value.radiusKm !== "number"
    || typeof value.stageStartedAt !== "string"
    || typeof value.responseDeadlineAt !== "string"
    || !Array.isArray(value.notifiedHospitals)
    || !Array.isArray(value.stages)
    || typeof value.createdAt !== "string") {
    throw new HttpError(500, "Stored hospital request data is invalid.");
  }
  return value as RequestRecord;
}

async function findNearbyStock(
  client: PoolClient,
  requestingHospitalId: string,
  bloodGroup: string,
  unitsNeeded: number,
  lowerRadiusKm: number,
  upperRadiusKm: number,
): Promise<NearbyHospital[]> {
  const originResult = await client.query<{ lat: number; lng: number }>(
    "SELECT lat, lng FROM hospitals WHERE id = $1",
    [requestingHospitalId],
  );
  const origin = originResult.rows[0];
  if (!origin) throw new HttpError(404, "Requesting hospital was not found.");
  const candidates = await client.query<{
    id: string;
    name: string;
    lat: number;
    lng: number;
    available_units: number;
  }>(
    `SELECT h.id, h.name, h.lat, h.lng,
            i.units - COALESCE((
              SELECT SUM(a.offered_units)
              FROM hospital_transfer_attempts a
              JOIN hospital_transfer_requests reserved_request ON reserved_request.id = a.request_id
              WHERE a.recipient_hospital_id = h.id AND a.status = 'accepted'
                AND reserved_request.status = 'accepted' AND reserved_request.blood_group = $2
            ), 0) AS available_units
     FROM hospitals h
     JOIN inventory i ON i.hospital_id = h.id AND i.blood_group = $2
     WHERE h.id = ANY($1::text[]) AND h.id <> $3
       AND i.units - COALESCE((
         SELECT SUM(a.offered_units)
         FROM hospital_transfer_attempts a
         JOIN hospital_transfer_requests reserved_request ON reserved_request.id = a.request_id
         WHERE a.recipient_hospital_id = h.id AND a.status = 'accepted'
           AND reserved_request.status = 'accepted' AND reserved_request.blood_group = $2
       ), 0) >= $4`,
    [allowedHospitalIds, bloodGroup, requestingHospitalId, unitsNeeded],
  );

  return candidates.rows
    .map(candidate => ({
      id: candidate.id,
      name: candidate.name,
      distanceKm: getDistanceKm(origin, candidate),
      availableUnits: candidate.available_units,
    }))
    .filter(candidate =>
      candidate.distanceKm > lowerRadiusKm && candidate.distanceKm <= upperRadiusKm
    )
    .sort((first, second) => first.distanceKm - second.distanceKm || first.id.localeCompare(second.id));
}

export async function createRadiusTransferRequest(
  requestingHospitalId: string,
  bloodGroup: string,
  unitsNeeded: number,
): Promise<JsonRecord> {
  if (!bloodGroups.includes(bloodGroup as (typeof bloodGroups)[number])) {
    throw new HttpError(400, "Choose a valid blood group.");
  }
  if (!Number.isInteger(unitsNeeded) || unitsNeeded < 1) {
    throw new HttpError(400, "Request at least one whole unit.");
  }
  const client = await pool.connect();
  const id = randomUUID();
  const startedAt = new Date();
  let createdRecord: RequestRecord;
  try {
    await client.query("BEGIN");
    const hospitalResult = await client.query<{ name: string }>(
      "SELECT name FROM hospitals WHERE id = $1",
      [requestingHospitalId],
    );
    const hospital = hospitalResult.rows[0];
    if (!hospital) throw new HttpError(404, "Requesting hospital was not found.");
    const radiusKm = radiusTiersKm[0];
    const notifiedHospitals = await findNearbyStock(
      client,
      requestingHospitalId,
      bloodGroup,
      unitsNeeded,
      0,
      radiusKm,
    );
    const stage = {
      tier: 1,
      radiusKm,
      startedAt: startedAt.toISOString(),
      deadlineAt: new Date(startedAt.getTime() + hospitalTransferResponseWindowMs).toISOString(),
      notifiedHospitals,
    };
    createdRecord = {
      id,
      status: "active",
      requestingHospitalId,
      requestingHospitalName: hospital.name,
      bloodGroup,
      unitsNeeded,
      tier: 1,
      radiusKm,
      stageStartedAt: stage.startedAt,
      responseDeadlineAt: stage.deadlineAt,
      notifiedHospitals,
      stages: [stage],
      createdAt: startedAt.toISOString(),
    };
    await client.query(
      `INSERT INTO app_records (collection, id, record)
       VALUES ('transferRequests', $1, $2::jsonb)`,
      [id, JSON.stringify(createdRecord)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await publishChange("transferRequests");
  return createdRecord;
}

export async function recordRadiusHospitalResponse(
  requestId: string,
  hospitalId: string,
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'transferRequests' AND id = $1 FOR UPDATE`,
      [requestId],
    );
    const current = result.rows[0]?.record;
    if (!current) throw new HttpError(404, "Hospital request was not found.");
    const request = parseRequest(current);
    if (request.status !== "active") throw new HttpError(409, "This hospital request is no longer active.");
    if (new Date(request.responseDeadlineAt).getTime() <= Date.now()) {
      throw new HttpError(409, "This response window has expired.");
    }
    if (!request.notifiedHospitals.some(hospital => hospital.id === hospitalId)) {
      throw new HttpError(403, "This hospital is not part of the current radius group.");
    }
    const record = {
      ...request,
      status: "accepted" as const,
      respondedHospitalId: hospitalId,
      respondedAt: new Date().toISOString(),
    };
    await client.query(
      `UPDATE app_records SET record = $2::jsonb, updated_at = now()
       WHERE collection = 'transferRequests' AND id = $1`,
      [requestId, JSON.stringify(record)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await publishChange("transferRequests");
}

export async function openRadiusTier(requestId: string, tier: number): Promise<void> {
  if (!Number.isInteger(tier) || tier < 2 || tier > radiusTiersKm.length) {
    throw new HttpError(400, "Choose a valid radius tier.");
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'transferRequests' AND id = $1 FOR UPDATE`,
      [requestId],
    );
    const current = result.rows[0]?.record;
    if (!current) throw new HttpError(404, "Hospital request was not found.");
    const request = parseRequest(current);
    if (request.status !== "active" || tier <= request.tier) {
      throw new HttpError(409, "This request cannot be widened to that radius tier.");
    }

    const startedAt = new Date();
    const radiusKm = radiusTiersKm[tier - 1];
    const lowerRadiusKm = radiusTiersKm[tier - 2];
    const notifiedHospitals = await findNearbyStock(
      client,
      request.requestingHospitalId,
      request.bloodGroup,
      request.unitsNeeded,
      lowerRadiusKm,
      radiusKm,
    );
    const deadlineAt = new Date(startedAt.getTime() + hospitalTransferResponseWindowMs).toISOString();
    const stage = { tier, radiusKm, startedAt: startedAt.toISOString(), deadlineAt, notifiedHospitals };
    const record = {
      ...request,
      tier,
      radiusKm,
      stageStartedAt: startedAt.toISOString(),
      responseDeadlineAt: deadlineAt,
      notifiedHospitals,
      stages: [...request.stages, stage],
    };
    await client.query(
      `UPDATE app_records SET record = $2::jsonb, updated_at = now()
       WHERE collection = 'transferRequests' AND id = $1`,
      [requestId, JSON.stringify(record)],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await publishChange("transferRequests");
}

export async function processExpiredRadiusRequests(): Promise<number> {
  const client = await pool.connect();
  const now = new Date();
  let processed = 0;
  try {
    await client.query("BEGIN");
    const due = await client.query<{ id: string; record: JsonRecord }>(
      `SELECT id, record FROM app_records
       WHERE collection = 'transferRequests'
         AND record->>'status' = 'active'
         AND (record->>'responseDeadlineAt')::timestamptz <= $1
       ORDER BY (record->>'responseDeadlineAt')::timestamptz
       LIMIT 50 FOR UPDATE SKIP LOCKED`,
      [now],
    );

    for (const row of due.rows) {
      let request = parseRequest(row.record);
      let tier = request.tier;
      let startedAt = new Date(request.stageStartedAt);
      let deadlineAt = new Date(request.responseDeadlineAt);
      let notifiedHospitals = request.notifiedHospitals;
      const stages = [...request.stages];

      while (request.status === "active" && deadlineAt.getTime() <= now.getTime()) {
        if (tier >= radiusTiersKm.length) {
          request = { ...request, status: "timed_out" };
          break;
        }
        tier += 1;
        startedAt = deadlineAt;
        deadlineAt = new Date(deadlineAt.getTime() + hospitalTransferResponseWindowMs);
        const lowerRadiusKm = radiusTiersKm[tier - 2];
        const radiusKm = radiusTiersKm[tier - 1];
        notifiedHospitals = await findNearbyStock(
          client,
          request.requestingHospitalId,
          request.bloodGroup,
          request.unitsNeeded,
          lowerRadiusKm,
          radiusKm,
        );
        stages.push({
          tier,
          radiusKm,
          startedAt: startedAt.toISOString(),
          deadlineAt: deadlineAt.toISOString(),
          notifiedHospitals,
        });
      }

      const updated = {
        ...request,
        tier,
        radiusKm: radiusTiersKm[tier - 1],
        stageStartedAt: startedAt.toISOString(),
        responseDeadlineAt: deadlineAt.toISOString(),
        notifiedHospitals,
        stages,
      };
      await client.query(
        `UPDATE app_records SET record = $2::jsonb, updated_at = now()
         WHERE collection = 'transferRequests' AND id = $1`,
        [row.id, JSON.stringify(updated)],
      );
      processed += 1;
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (processed > 0) await publishChange("transferRequests");
  return processed;
}
