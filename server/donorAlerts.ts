import { randomUUID } from "node:crypto";
import { pool } from "./db.js";
import { getDistanceKm } from "./distance.js";
import { HttpError } from "./errors.js";
import { publishChange } from "./realtime.js";
import type { JsonRecord } from "./types.js";

const radiusTiers = [
  { id: 1, lowerKm: 0, upperKm: 5 },
  { id: 2, lowerKm: 5, upperKm: 10 },
  { id: 3, lowerKm: 10, upperKm: 20 },
] as const;

function assertScanRecord(value: JsonRecord): asserts value is JsonRecord & {
  alert_id: string;
  hospital_id: string;
  blood_type: string;
  requested_units: number;
  active: boolean;
} {
  if (typeof value.alert_id !== "string" || !value.alert_id
    || typeof value.hospital_id !== "string" || !value.hospital_id
    || typeof value.blood_type !== "string"
    || !Number.isInteger(value.requested_units) || Number(value.requested_units) < 1
    || typeof value.active !== "boolean"
    || !Array.isArray(value.matches)) {
    throw new HttpError(400, "Live donor scan data is invalid.");
  }
}

export async function saveLiveDonorScan(record: JsonRecord): Promise<JsonRecord> {
  assertScanRecord(record);
  const hospital = await pool.query("SELECT 1 FROM hospitals WHERE id = $1", [record.hospital_id]);
  if (!hospital.rowCount) throw new HttpError(404, "The selected hospital does not exist.");
  await pool.query(
    `INSERT INTO live_donor_scan (hospital_id, alert_id, record)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT (hospital_id) DO UPDATE
       SET alert_id = EXCLUDED.alert_id,
           record = EXCLUDED.record,
           updated_at = now()`,
    [record.hospital_id, record.alert_id, JSON.stringify(record)],
  );
  await publishChange("liveDonorScan");
  return record;
}

export async function clearLiveDonorScan(alertId?: string, hospitalId?: string): Promise<void> {
  if (alertId) {
    await pool.query(
      "DELETE FROM live_donor_scan WHERE alert_id = $1 AND ($2::text IS NULL OR hospital_id = $2)",
      [alertId, hospitalId ?? null],
    );
  } else {
    await pool.query(
      "DELETE FROM live_donor_scan WHERE $1::text IS NULL OR hospital_id = $1",
      [hospitalId ?? null],
    );
  }
  await publishChange("liveDonorScan");
}

export async function alertDonorsForRadius(alertId: string, tierId: number): Promise<JsonRecord> {
  const tier = radiusTiers.find(item => item.id === tierId);
  if (!tier) throw new HttpError(400, "Choose a valid donor radius tier.");
  const client = await pool.connect();
  let responseData: JsonRecord;
  try {
    await client.query("BEGIN");
    const scanResult = await client.query<{ record: JsonRecord }>(
      "SELECT record FROM live_donor_scan WHERE alert_id = $1 FOR UPDATE",
      [alertId],
    );
    const scan = scanResult.rows[0]?.record;
    if (!scan || typeof scan.hospital_id !== "string" || typeof scan.blood_type !== "string") {
      throw new HttpError(404, "The active donor scan was not found.");
    }

    const alreadySent = Array.isArray(scan.sent_radius_tiers)
      ? scan.sent_radius_tiers.filter((value): value is number => Number.isInteger(value))
      : [];
    const hospitalResult = await client.query<{ lat: number; lng: number; name: string }>(
      "SELECT lat, lng, name FROM hospitals WHERE id = $1",
      [scan.hospital_id],
    );
    const broadcastToAll = scan.broadcast_to_all === true;
    const donorResult = await client.query<{
      id: string;
      record: JsonRecord;
      lat: number;
      lng: number;
    }>(
      `SELECT donor.id, donor.record,
              COALESCE((donor.record->>'lat')::double precision, college.lat) AS lat,
              COALESCE((donor.record->>'lng')::double precision, college.lng) AS lng
       FROM app_records donor
       LEFT JOIN colleges college ON college.name = donor.record->>'college'
       WHERE donor.collection = 'donors'
         AND donor.record->>'blood_group' = $1
         AND donor.record->>'consent' = 'true'
         AND donor.record->>'verified' = 'true'
         AND COALESCE(donor.record->>'registration_type', '') <> 'student'
         AND ($3::boolean OR donor.record->>'hospital_id' = $2)`,
      [scan.blood_type, scan.hospital_id, broadcastToAll],
    );
    const hospital = hospitalResult.rows[0];
    if (!hospital) throw new HttpError(404, "The scan hospital was not found.");
    const now = new Date();
    const eligibleDonors = donorResult.rows.flatMap(({ id, record, lat, lng }) => {
      const sex = record.sex;
      if (record.never_donated !== true && record.last_donation_date !== "") {
        const lastDonationAt = new Date(String(record.last_donation_date));
        const waitDays = sex === "female" ? 120 : sex === "male" ? 90 : Number.POSITIVE_INFINITY;
        const daysSinceDonation = Math.floor((now.getTime() - lastDonationAt.getTime()) / 86_400_000);
        if (Number.isNaN(lastDonationAt.getTime()) || daysSinceDonation < waitDays) return [];
      }
      const distanceKm = getDistanceKm({ lat, lng }, hospital);
      if ((tier.lowerKm > 0 && distanceKm <= tier.lowerKm) || distanceKm > tier.upperKm) return [];
      return [{ id, record, distanceKm }];
    }).sort((first, second) =>
      first.distanceKm - second.distanceKm || first.id.localeCompare(second.id)
    );

    const auditResult = await client.query<{ id: string; record: JsonRecord }>(
      `SELECT id, record FROM app_records
       WHERE collection = 'auditLogs'
         AND record->>'alert_id' = $1
         AND record->>'action' = 'donor_request_recorded'
       FOR UPDATE`,
      [alertId],
    );
    const priorAudit = auditResult.rows[0];
    const requestId = priorAudit?.id ?? randomUUID();
    const existing = await client.query<{ donor_id: string }>(
      `SELECT record->>'donor_id' AS donor_id
       FROM app_records WHERE collection = 'responses' AND record->>'alert_id' = $1`,
      [alertId],
    );
    const existingIds = new Set(existing.rows.map(row => row.donor_id));
    const newResponses = eligibleDonors.filter(donor => !existingIds.has(donor.id));
    for (const donor of newResponses) {
      const responseId = randomUUID();
      await client.query(
        `INSERT INTO app_records (collection, id, record)
         VALUES ('responses', $1, $2::jsonb) ON CONFLICT DO NOTHING`,
        [responseId, JSON.stringify({
          id: responseId,
          alert_id: alertId,
          donor_id: donor.id,
          status: "pending",
          response_time_seconds: 0,
          distance_km: donor.distanceKm,
          notified_at: now.toISOString(),
        })],
      );
    }
    const totalResponses = existingIds.size + newResponses.length;
    const previousAudit = priorAudit?.record ?? {};
    const radiusTiersSent = [...new Set([...alreadySent, tierId])].sort((a, b) => a - b);
    const audit: JsonRecord = {
      ...previousAudit,
      id: requestId,
      action: "donor_request_recorded",
      blood_type: scan.blood_type,
      hospital: hospital.name,
      donor_count: totalResponses,
      radius_km: Math.max(Number(previousAudit.radius_km ?? 0), tier.upperKm),
      radius_tiers_sent: radiusTiersSent,
      performed_at: typeof previousAudit.performed_at === "string" ? previousAudit.performed_at : now.toISOString(),
      alert_id: alertId,
      requested_units: Number(scan.requested_units),
    };
    if (priorAudit) {
      await client.query(
        `UPDATE app_records SET record = $2::jsonb, updated_at = now()
         WHERE collection = 'auditLogs' AND id = $1`,
        [requestId, JSON.stringify(audit)],
      );
    } else {
      await client.query(
        "INSERT INTO app_records (collection, id, record) VALUES ('auditLogs', $1, $2::jsonb)",
        [requestId, JSON.stringify(audit)],
      );
    }

    await client.query(
      `UPDATE live_donor_scan
       SET record = jsonb_set(record, '{sent_radius_tiers}', $2::jsonb), updated_at = now()
       WHERE alert_id = $1`,
      [alertId, JSON.stringify(radiusTiersSent)],
    );
    await client.query("COMMIT");
    responseData = {
      alertId,
      tierId,
      radiusKm: tier.upperKm,
      notifiedDonors: newResponses.length,
      totalResponses,
      audit,
    };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
  await Promise.all([
    publishChange("responses"),
    publishChange("auditLogs"),
    publishChange("liveDonorScan"),
  ]);
  return responseData;
}
