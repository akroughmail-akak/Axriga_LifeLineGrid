import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool } from "./db.js";
import { getDistanceKm } from "./distance.js";
import { HttpError } from "./errors.js";
import { publishChange, queueChange } from "./realtime.js";
import { hospitalTransferResponseWindowMs } from "./timing.js";
import { bloodGroups } from "./types.js";

const radiusTiersKm = [5, 10, 15] as const;
const participatingHospitalIds = ["nrp", "fims", "abirami"];
const demoAmbulanceSpeedKmh = 30;
const minimumDeliveryEtaMinutes = 30;

type RequestRow = {
  id: string;
  requesting_hospital_id: string;
  blood_group: string;
  units_needed: number;
  units_received: number;
  status: string;
  radius_tier: number;
  created_at: Date;
  updated_at: Date;
};

async function dispatchNextWithinTransaction(
  client: PoolClient,
  request: RequestRow,
  now: Date,
): Promise<void> {
  if (request.status !== "pending_admin") return;
  const remainingUnits = request.units_needed - request.units_received;
  if (remainingUnits <= 0) {
    await client.query(
      "UPDATE hospital_transfer_requests SET status = 'fulfilled', updated_at = $2 WHERE id = $1",
      [request.id, now],
    );
    return;
  }

  const originResult = await client.query<{ lat: number; lng: number }>(
    "SELECT lat, lng FROM hospitals WHERE id = $1",
    [request.requesting_hospital_id],
  );
  const origin = originResult.rows[0];
  if (!origin) throw new HttpError(404, "Requesting hospital was not found.");

  const contactedResult = await client.query<{ recipient_hospital_id: string }>(
    "SELECT recipient_hospital_id FROM hospital_transfer_attempts WHERE request_id = $1",
    [request.id],
  );
  const contacted = new Set(contactedResult.rows.map(row => row.recipient_hospital_id));
  const candidateResult = await client.query<{
    id: string;
    name: string;
    lat: number;
    lng: number;
  }>(
    `SELECT h.id, h.name, h.lat, h.lng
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
    [participatingHospitalIds, request.blood_group, request.requesting_hospital_id, remainingUnits],
  );

  const candidates = candidateResult.rows
    .filter(hospital => !contacted.has(hospital.id))
    .map(hospital => ({ ...hospital, distanceKm: getDistanceKm(origin, hospital) }))
    .sort((first, second) => first.distanceKm - second.distanceKm || first.id.localeCompare(second.id));

  let selected: (typeof candidates)[number] | undefined;
  let selectedTier = Math.max(1, request.radius_tier);
  while (selectedTier <= radiusTiersKm.length && !selected) {
    const upperRadius = radiusTiersKm[selectedTier - 1];
    const lowerRadius = selectedTier === 1 ? 0 : radiusTiersKm[selectedTier - 2];
    selected = candidates.find(candidate =>
      candidate.distanceKm > lowerRadius && candidate.distanceKm <= upperRadius
    );
    if (!selected) selectedTier += 1;
  }

  if (!selected) {
    await client.query(
      `UPDATE hospital_transfer_requests
       SET status = 'unavailable', radius_tier = 3, updated_at = $2 WHERE id = $1`,
      [request.id, now],
    );
    return;
  }

  const attemptId = randomUUID();
  await client.query(
    `INSERT INTO hospital_transfer_attempts
      (id, request_id, recipient_hospital_id, distance_km, status, sent_at, response_deadline_at)
     VALUES ($1, $2, $3, $4, 'pending', $5, $6)`,
    [
      attemptId,
      request.id,
      selected.id,
      selected.distanceKm,
      now,
      new Date(now.getTime() + hospitalTransferResponseWindowMs),
    ],
  );
  await client.query(
    `UPDATE hospital_transfer_requests
     SET status = 'awaiting_response', radius_tier = $2, updated_at = $3 WHERE id = $1`,
    [request.id, selectedTier, now],
  );
}

async function withRequestTransaction<T>(
  requestId: string,
  action: (client: PoolClient, request: RequestRow, now: Date) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  const now = new Date();
  try {
    await client.query("BEGIN");
    const result = await client.query<RequestRow>(
      `SELECT id, requesting_hospital_id, blood_group, units_needed, units_received,
              status, radius_tier, created_at, updated_at
       FROM hospital_transfer_requests WHERE id = $1 FOR UPDATE`,
      [requestId],
    );
    const request = result.rows[0];
    if (!request) throw new HttpError(404, "Hospital transfer request was not found.");
    const value = await action(client, request, now);
    await client.query("COMMIT");
    return value;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createHospitalTransferRequest(
  requestingHospitalId: string,
  bloodGroup: string,
  unitsNeeded: number,
): Promise<{
  id: string;
  status: "awaiting_response" | "unavailable";
  radiusTier: number;
  recipientHospitalName: string | null;
}> {
  if (!bloodGroups.includes(bloodGroup as (typeof bloodGroups)[number])) {
    throw new HttpError(400, "Choose a valid blood group.");
  }
  if (!Number.isInteger(unitsNeeded) || unitsNeeded < 1) {
    throw new HttpError(400, "Request at least one whole unit.");
  }

  const client = await pool.connect();
  const now = new Date();
  const id = randomUUID();
  let createdRequest: {
    id: string;
    status: "awaiting_response" | "unavailable";
    radiusTier: number;
    recipientHospitalName: string | null;
  };
  try {
    await client.query("BEGIN");
    const hospital = await client.query("SELECT 1 FROM hospitals WHERE id = $1", [requestingHospitalId]);
    if (!hospital.rowCount) throw new HttpError(404, "Requesting hospital was not found.");
    const inserted = await client.query<RequestRow>(
      `INSERT INTO hospital_transfer_requests
        (id, requesting_hospital_id, blood_group, units_needed, status)
       VALUES ($1, $2, $3, $4, 'pending_admin')
       RETURNING id, requesting_hospital_id, blood_group, units_needed, units_received,
                 status, radius_tier, created_at, updated_at`,
      [id, requestingHospitalId, bloodGroup, unitsNeeded],
    );
    const request = inserted.rows[0];
    if (!request) throw new Error("Hospital blood request was not created.");
    await dispatchNextWithinTransaction(client, request, now);
    const dispatched = await client.query<{
      status: "awaiting_response" | "unavailable";
      radius_tier: number;
      recipient_hospital_name: string | null;
    }>(
      `SELECT r.status, r.radius_tier, h.name AS recipient_hospital_name
       FROM hospital_transfer_requests r
       LEFT JOIN hospital_transfer_attempts a
         ON a.request_id = r.id AND a.status = 'pending'
       LEFT JOIN hospitals h ON h.id = a.recipient_hospital_id
       WHERE r.id = $1`,
      [id],
    );
    const result = dispatched.rows[0];
    if (!result || (result.status !== "awaiting_response" && result.status !== "unavailable")) {
      throw new Error("Hospital blood request did not reach a dispatchable status.");
    }
    await queueChange(client, "hospitalTransferRequests");
    await client.query("COMMIT");
    createdRequest = {
      id,
      status: result.status,
      radiusTier: result.radius_tier,
      recipientHospitalName: result.recipient_hospital_name,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  return createdRequest;
}

export async function dispatchNextHospitalRecipient(requestId: string): Promise<void> {
  await withRequestTransaction(requestId, async (client, request, now) => {
    await dispatchNextWithinTransaction(client, request, now);
  });
  await publishChange("hospitalTransferRequests");
}

export async function dispatchAllHospitalRecipients(requestId: string): Promise<void> {
  await withRequestTransaction(requestId, async (client, request, now) => {
    if (request.status !== "unavailable" && request.status !== "pending_admin") {
      throw new HttpError(409, "This request is already waiting for a hospital response.");
    }
    const remainingUnits = request.units_needed - request.units_received;
    if (remainingUnits <= 0) {
      throw new HttpError(409, "This request has already been fulfilled.");
    }
    const originResult = await client.query<{ lat: number; lng: number }>(
      "SELECT lat, lng FROM hospitals WHERE id = $1",
      [request.requesting_hospital_id],
    );
    const origin = originResult.rows[0];
    if (!origin) throw new HttpError(404, "Requesting hospital was not found.");
    const candidateResult = await client.query<{
      id: string;
      name: string;
      lat: number;
      lng: number;
    }>(
      `SELECT h.id, h.name, h.lat, h.lng
       FROM hospitals h JOIN inventory i ON i.hospital_id = h.id AND i.blood_group = $2
       WHERE h.id = ANY($1::text[]) AND h.id <> $3
         AND i.units - COALESCE((
           SELECT SUM(a.offered_units)
           FROM hospital_transfer_attempts a
           JOIN hospital_transfer_requests reserved_request ON reserved_request.id = a.request_id
           WHERE a.recipient_hospital_id = h.id AND a.status = 'accepted'
             AND reserved_request.status = 'accepted' AND reserved_request.blood_group = $2
         ), 0) >= $4`,
      [participatingHospitalIds, request.blood_group, request.requesting_hospital_id, remainingUnits],
    );
    const candidates = candidateResult.rows
      .map(hospital => ({ ...hospital, distanceKm: getDistanceKm(origin, hospital) }))
      .filter(hospital => hospital.distanceKm <= radiusTiersKm[radiusTiersKm.length - 1])
      .sort((first, second) => first.distanceKm - second.distanceKm || first.id.localeCompare(second.id));
    if (candidates.length === 0) {
      throw new HttpError(409, "No participating hospital has enough stock for this request.");
    }
    const deadline = new Date(now.getTime() + hospitalTransferResponseWindowMs);
    for (const candidate of candidates) {
      await client.query(
        `INSERT INTO hospital_transfer_attempts
          (id, request_id, recipient_hospital_id, distance_km, status, sent_at, response_deadline_at)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6)
         ON CONFLICT (request_id, recipient_hospital_id) DO UPDATE
         SET status = 'pending', sent_at = EXCLUDED.sent_at,
             response_deadline_at = EXCLUDED.response_deadline_at,
             responded_at = NULL, offered_units = NULL, eta_minutes = NULL,
             eta_started_at = NULL, received_at = NULL`,
        [randomUUID(), request.id, candidate.id, candidate.distanceKm, now, deadline],
      );
    }
    await client.query(
      `UPDATE hospital_transfer_requests
       SET status = 'awaiting_response', radius_tier = 3, updated_at = $2 WHERE id = $1`,
      [request.id, now],
    );
  });
  await publishChange("hospitalTransferRequests");
}

export async function recordHospitalRecipientResponse(
  requestId: string,
  hospitalId: string,
  decision: "accepted" | "declined",
  offeredUnits?: number,
): Promise<void> {
  await withRequestTransaction(requestId, async (client, request, now) => {
    if (request.status !== "awaiting_response") {
      throw new HttpError(409, "This request is no longer waiting for a hospital response.");
    }
    const currentResult = await client.query<{
      id: string;
      recipient_hospital_id: string;
      distance_km: number;
      status: string;
      response_deadline_at: Date;
    }>(
        `SELECT id, recipient_hospital_id, distance_km, status, response_deadline_at
       FROM hospital_transfer_attempts
       WHERE request_id = $1 AND recipient_hospital_id = $2 AND status = 'pending'
       ORDER BY sent_at DESC LIMIT 1 FOR UPDATE`,
      [request.id, hospitalId],
    );
    const current = currentResult.rows[0];
    if (!current || current.recipient_hospital_id !== hospitalId || current.status !== "pending") {
      throw new HttpError(409, "This hospital is not the current recipient.");
    }
    if (current.response_deadline_at.getTime() <= now.getTime()) {
      throw new HttpError(409, "The response window expired. The next hospital will be contacted automatically.");
    }

    if (decision === "declined") {
      await client.query(
        "UPDATE hospital_transfer_attempts SET status = 'declined', responded_at = $2 WHERE id = $1",
        [current.id, now],
      );
      await client.query(
        "UPDATE hospital_transfer_requests SET status = 'pending_admin', updated_at = $2 WHERE id = $1",
        [request.id, now],
      );
      await dispatchNextWithinTransaction(client, { ...request, status: "pending_admin" }, now);
      await queueChange(client, "hospitalTransferRequests");
      return;
    }

    const stockResult = await client.query<{ units: number }>(
      "SELECT units FROM inventory WHERE hospital_id = $1 AND blood_group = $2 FOR UPDATE",
      [hospitalId, request.blood_group],
    );
    const reservedResult = await client.query<{ units: number }>(
      `SELECT COALESCE(SUM(a.offered_units), 0)::int AS units
       FROM hospital_transfer_attempts a
       JOIN hospital_transfer_requests reserved_request ON reserved_request.id = a.request_id
       WHERE a.recipient_hospital_id = $1 AND a.status = 'accepted'
         AND reserved_request.status = 'accepted' AND reserved_request.blood_group = $2`,
      [hospitalId, request.blood_group],
    );
    const availableUnits = Math.max(0, (stockResult.rows[0]?.units ?? 0) - reservedResult.rows[0].units);
    const maximumOffer = Math.min(availableUnits, request.units_needed - request.units_received);
    if (!Number.isInteger(offeredUnits) || !offeredUnits || offeredUnits < 1 || offeredUnits > maximumOffer) {
      throw new HttpError(400, `Offer a whole number of units up to the available ${maximumOffer}.`);
    }

    const distanceBasedEtaMinutes = Math.ceil(Number(current.distance_km) / demoAmbulanceSpeedKmh * 60);
    const etaMinutes = Math.max(minimumDeliveryEtaMinutes, distanceBasedEtaMinutes);
    await client.query(
      `UPDATE hospital_transfer_attempts
       SET status = 'accepted', offered_units = $2, eta_minutes = $3,
           eta_started_at = $4, responded_at = $4
       WHERE id = $1`,
      [current.id, offeredUnits, etaMinutes, now],
    );
    await client.query(
      "UPDATE hospital_transfer_requests SET status = 'accepted', updated_at = $2 WHERE id = $1",
      [request.id, now],
    );
    await client.query(
      `UPDATE hospital_transfer_attempts
       SET status = 'timed_out', responded_at = $2
       WHERE request_id = $1 AND status = 'pending'`,
      [request.id, now],
    );
    await queueChange(client, "hospitalTransferRequests");
  });
}

export async function confirmHospitalTransferReceived(
  requestId: string,
  requestingHospitalId: string,
): Promise<void> {
  await withRequestTransaction(requestId, async (client, request, now) => {
    if (request.requesting_hospital_id !== requestingHospitalId) {
      throw new HttpError(403, "Only the requesting hospital can confirm delivery.");
    }
    if (request.status !== "accepted") {
      throw new HttpError(409, "This request has no accepted delivery to receive.");
    }

    const currentResult = await client.query<{
      id: string;
      recipient_hospital_id: string;
      offered_units: number;
      status: string;
    }>(
      `SELECT id, recipient_hospital_id, offered_units, status
       FROM hospital_transfer_attempts
       WHERE request_id = $1 ORDER BY sent_at DESC LIMIT 1 FOR UPDATE`,
      [request.id],
    );
    const current = currentResult.rows[0];
    if (!current || current.status !== "accepted" || !current.offered_units) {
      throw new HttpError(409, "The accepted provider offer is no longer available.");
    }
    const decrement = await client.query(
      `UPDATE inventory SET units = units - $3, updated_at = $4
       WHERE hospital_id = $1 AND blood_group = $2 AND units >= $3`,
      [current.recipient_hospital_id, request.blood_group, current.offered_units, now],
    );
    if (!decrement.rowCount) throw new HttpError(409, "Provider inventory changed before receipt was recorded.");
    const increment = await client.query(
      `UPDATE inventory SET units = units + $3, updated_at = $4
       WHERE hospital_id = $1 AND blood_group = $2`,
      [request.requesting_hospital_id, request.blood_group, current.offered_units, now],
    );
    if (!increment.rowCount) throw new HttpError(409, "Requester inventory record is missing.");

    const unitsReceived = request.units_received + current.offered_units;
    const status = unitsReceived >= request.units_needed ? "fulfilled" : "pending_admin";
    await client.query(
      "UPDATE hospital_transfer_attempts SET status = 'received', received_at = $2 WHERE id = $1",
      [current.id, now],
    );
    await client.query(
      `UPDATE hospital_transfer_requests
       SET units_received = $2, status = $3, updated_at = $4 WHERE id = $1`,
      [request.id, unitsReceived, status, now],
    );
  });
  await Promise.all([publishChange("hospitalTransferRequests"), publishChange("inventory")]);
}

export async function processExpiredHospitalTransferRequests(): Promise<number> {
  const client = await pool.connect();
  const now = new Date();
  let processed = 0;
  try {
    await client.query("BEGIN");
    const dueRequests = await client.query<RequestRow>(
      `SELECT r.id, r.requesting_hospital_id, r.blood_group, r.units_needed, r.units_received,
              r.status, r.radius_tier, r.created_at, r.updated_at
       FROM hospital_transfer_requests r
       JOIN hospital_transfer_attempts a ON a.request_id = r.id
       WHERE r.status = 'awaiting_response' AND a.status = 'pending'
         AND a.response_deadline_at <= $1
       ORDER BY a.response_deadline_at
       LIMIT 50
       FOR UPDATE OF r SKIP LOCKED`,
      [now],
    );

    for (const request of dueRequests.rows) {
      const attemptResult = await client.query<{ id: string }>(
        `SELECT id FROM hospital_transfer_attempts
         WHERE request_id = $1 AND status = 'pending'
           AND response_deadline_at <= $2 FOR UPDATE`,
        [request.id, now],
      );
      if (attemptResult.rows.length === 0) continue;
      await client.query(
        `UPDATE hospital_transfer_attempts SET status = 'timed_out', responded_at = $2
         WHERE request_id = $1 AND status = 'pending'`,
        [request.id, now],
      );
      await dispatchNextWithinTransaction(client, { ...request, status: "pending_admin" }, now);
      processed += 1;
    }

    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  if (processed > 0) {
    await publishChange("hospitalTransferRequests");
  }
  return processed;
}
