import type { PoolClient } from "pg";
import { pool } from "./db.js";
import { getCoimbatoreAreaCoordinates } from "./coimbatoreAreas.js";
import { HttpError } from "./errors.js";
import type { JsonRecord } from "./types.js";

export type HospitalDonorInput = {
  name: string;
  bloodGroup: string;
  sex: "male" | "female";
  lastDonationDate?: string;
  neverDonated: boolean;
  consent: boolean;
  area: string;
  mobile: string;
};

export type CommunityDonorInput = HospitalDonorInput & {
  hospitalId: string;
};

async function allocateDonorId(client: PoolClient, kind: "hospital" | "community"): Promise<string> {
  const result = await client.query<{ next_value: string }>(
    `UPDATE donor_registration_sequences
     SET next_value = next_value + 1
     WHERE kind = $1
     RETURNING next_value - 1 AS next_value`,
    [kind],
  );
  const sequence = Number(result.rows[0]?.next_value);
  if (!Number.isSafeInteger(sequence) || sequence < 1) {
    throw new HttpError(500, "Donor ID sequence is unavailable.");
  }
  return kind === "hospital"
    ? `Hos_donar_${String(sequence).padStart(4, "0")}`
    : `Comn_donar_${String(sequence).padStart(2, "0")}`;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts.slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "D";
}

async function createDonorRecord(
  client: PoolClient,
  input: CommunityDonorInput,
  kind: "hospital" | "community",
): Promise<JsonRecord> {
  const coordinates = await getCoimbatoreAreaCoordinates(input.area);
  const id = await allocateDonorId(client, kind);
  const now = new Date().toISOString();
  const record: JsonRecord = {
    id,
    name: input.name,
    college: input.area,
    area: input.area,
    blood_group: input.bloodGroup,
    sex: input.sex,
    last_donation_date: input.lastDonationDate ?? "",
    never_donated: input.neverDonated,
    consent: input.consent,
    verified: kind === "hospital",
    avatar: initials(input.name),
    lat: coordinates.lat,
    lng: coordinates.lng,
    hospital_id: input.hospitalId,
    registration_type: kind,
    mobile: input.mobile,
    verification_status: kind === "hospital" ? "verified" : "pending",
    registered_at: now,
  };
  await client.query(
    `INSERT INTO app_records (collection, id, record)
     VALUES ('donors', $1, $2::jsonb)`,
    [id, JSON.stringify(record)],
  );
  return record;
}

export async function registerHospitalDonor(
  hospitalId: string,
  input: HospitalDonorInput,
): Promise<JsonRecord> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const hospital = await client.query("SELECT 1 FROM hospitals WHERE id = $1", [hospitalId]);
    if (!hospital.rowCount) throw new HttpError(404, "Hospital account was not found.");
    const record = await createDonorRecord(client, { ...input, hospitalId }, "hospital");
    await client.query("COMMIT");
    return record;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function createCommunityDonorRecord(
  client: PoolClient,
  input: CommunityDonorInput,
): Promise<JsonRecord> {
  return createDonorRecord(client, input, "community");
}

export async function verifyHospitalDonor(hospitalId: string, donorId: string): Promise<JsonRecord> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'donors' AND id = $1 FOR UPDATE`,
      [donorId],
    );
    const current = result.rows[0]?.record;
    if (!current) throw new HttpError(404, "Donor record was not found.");
    if (current.hospital_id !== hospitalId) {
      throw new HttpError(403, "This donor belongs to a different hospital.");
    }
    if (current.verification_status !== "pending") {
      throw new HttpError(409, "This donor is already verified.");
    }
    const updated = {
      ...current,
      verified: true,
      verification_status: "verified",
      verified_at: new Date().toISOString(),
    };
    await client.query(
      `UPDATE app_records SET record = $2::jsonb, updated_at = now()
       WHERE collection = 'donors' AND id = $1`,
      [donorId, JSON.stringify(updated)],
    );
    await client.query("COMMIT");
    return updated;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
