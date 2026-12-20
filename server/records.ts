import { randomUUID } from "node:crypto";
import type { PoolClient, QueryResultRow } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import { HttpError } from "./errors.js";
import { queueChange } from "./realtime.js";
import type { AppCollection, JsonRecord } from "./types.js";
import { appCollections } from "./types.js";

const responseSchema = z.object({
  alert_id: z.string().min(1),
  donor_id: z.string().min(1),
  status: z.enum(["accepted", "pending", "declined", "fulfilled"]),
  response_time_seconds: z.number().nonnegative(),
  distance_km: z.number().nonnegative(),
}).passthrough();

const auditSchema = z.object({
  action: z.string().min(1),
  performed_at: z.string().datetime({ offset: true }),
}).passthrough();

const donorSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  blood_group: z.string().min(1),
  sex: z.enum(["male", "female", "unknown"]),
  last_donation_date: z.string(),
  consent: z.boolean(),
  verified: z.boolean(),
  avatar: z.string(),
  college: z.string().min(1).optional(),
  area: z.string().min(1).optional(),
  lat: z.number().optional(),
  lng: z.number().optional(),
  hospital_id: z.string().optional(),
  registration_type: z.enum(["student", "hospital", "community"]).optional(),
  proof_type: z.enum(["government", "college", "work"]).optional(),
  proof_id: z.string().optional(),
  verification_status: z.enum(["pending", "verified"]).optional(),
}).passthrough();

const emergencySchema = z.object({
  blood_type: z.string().min(1),
  hospital: z.string().min(1),
  activated_at: z.string().datetime({ offset: true }),
}).passthrough();

export function isAppCollection(value: string): value is AppCollection {
  return appCollections.includes(value as AppCollection);
}

function parseRecord(collection: AppCollection, value: unknown): JsonRecord {
  const parsed = collection === "donors"
    ? donorSchema.safeParse(value)
    : collection === "auditLogs"
      ? auditSchema.safeParse(value)
      : collection === "responses"
        ? responseSchema.safeParse(value)
        : collection === "emergencies"
          ? emergencySchema.safeParse(value)
          : z.record(z.string(), z.unknown()).safeParse(value);
  if (!parsed.success) {
    throw new HttpError(400, `Invalid ${collection} record: ${parsed.error.issues[0]?.message ?? "invalid shape"}.`);
  }
  return parsed.data as JsonRecord;
}

async function validateResponseReferences(record: JsonRecord, queryClient?: PoolClient): Promise<void> {
  const query = <T extends QueryResultRow>(text: string, values: unknown[]) =>
    queryClient
      ? queryClient.query<T>(text, values)
      : pool.query<T>(text, values);
  const [donor, alert] = await Promise.all([
    query("SELECT 1 FROM app_records WHERE collection = 'donors' AND id = $1", [record.donor_id]),
    query(
      `SELECT 1 FROM app_records WHERE collection = 'auditLogs'
       AND record->>'alert_id' = $1
       AND record->>'action' IN ('donor_request_recorded', 'college_blood_request_recorded')`,
      [record.alert_id],
    ),
  ]);
  if (!donor.rowCount) throw new HttpError(404, "The donor record does not exist.");
  if (!alert.rowCount) throw new HttpError(404, "The donor request does not exist.");
}

export async function createAppRecord(collection: AppCollection, value: unknown): Promise<JsonRecord> {
  const parsed = parseRecord(collection, value);
  if (collection === "responses") await validateResponseReferences(parsed);

  const id = typeof parsed.id === "string" && collection === "donors" ? parsed.id : randomUUID();
  const record = { ...parsed, id };
  const inserted = await pool.query<{ record: JsonRecord }>(
    `INSERT INTO app_records (collection, id, record)
     VALUES ($1, $2, $3::jsonb)
     ON CONFLICT DO NOTHING
     RETURNING record`,
    [collection, id, JSON.stringify(record)],
  );
  if (inserted.rows[0]) return inserted.rows[0].record;

  if (collection === "responses") {
    const existing = await pool.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'responses' AND record->>'alert_id' = $1 AND record->>'donor_id' = $2`,
      [parsed.alert_id, parsed.donor_id],
    );
    if (existing.rows[0]) return existing.rows[0].record;
  }
  throw new HttpError(409, `A ${collection} record with that ID already exists.`);
}

export async function updateAppRecord(
  collection: AppCollection,
  id: string,
  updates: unknown,
): Promise<JsonRecord> {
  const patch = z.record(z.string(), z.unknown()).safeParse(updates);
  if (!patch.success || "id" in patch.data) {
    throw new HttpError(400, "The update must be an object and cannot change the record ID.");
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const existingResult = await client.query<{ record: JsonRecord }>(
      "SELECT record FROM app_records WHERE collection = $1 AND id = $2 FOR UPDATE",
      [collection, id],
    );
    const existing = existingResult.rows[0]?.record;
    if (!existing) throw new HttpError(404, `${collection} record was not found.`);
    const next = parseRecord(collection, { ...existing, ...patch.data, id });

    if (collection === "responses") {
      const currentStatus = existing.status;
      const nextStatus = next.status;
      const allowedTransitions: Record<string, string[]> = {
        pending: ["pending", "accepted", "declined"],
        accepted: ["accepted", "declined", "fulfilled"],
        declined: ["declined"],
        fulfilled: ["fulfilled"],
      };
      if (typeof currentStatus !== "string"
        || typeof nextStatus !== "string"
        || !allowedTransitions[currentStatus]?.includes(nextStatus)) {
        throw new HttpError(409, "This donor response cannot make that status transition.");
      }
      await validateResponseReferences(next, client);
      if (nextStatus === "fulfilled" && currentStatus !== "fulfilled") {
        const alertResult = await client.query<{ id: string; requested_units: string | null }>(
          `SELECT id, record->>'requested_units' AS requested_units
           FROM app_records
           WHERE collection = 'auditLogs'
             AND record->>'alert_id' = $1
             AND record->>'action' IN ('donor_request_recorded', 'college_blood_request_recorded')
           FOR UPDATE`,
          [next.alert_id],
        );
        const alert = alertResult.rows[0];
        const requestedUnits = Number(alert?.requested_units);
        if (!alert || !Number.isInteger(requestedUnits) || requestedUnits < 1) {
          throw new HttpError(409, "The donor request has no valid unit target.");
        }
        const fulfilledResult = await client.query<{ count: string }>(
          `SELECT count(*)::text AS count FROM app_records
           WHERE collection = 'responses' AND record->>'alert_id' = $1
             AND record->>'status' = 'fulfilled'`,
          [next.alert_id],
        );
        if (Number(fulfilledResult.rows[0]?.count ?? 0) >= requestedUnits) {
          throw new HttpError(409, "All requested donor units have already been received.");
        }
      }
    }

    const result = await client.query<{ record: JsonRecord }>(
      `UPDATE app_records SET record = $3::jsonb, updated_at = now()
       WHERE collection = $1 AND id = $2 RETURNING record`,
      [collection, id, JSON.stringify(next)],
    );
    await queueChange(client, collection);
    await client.query("COMMIT");
    return result.rows[0].record;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
