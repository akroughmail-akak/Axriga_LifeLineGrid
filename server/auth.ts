import { randomBytes, randomUUID, scrypt, timingSafeEqual, createHash } from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import type { PoolClient } from "pg";
import { z } from "zod";
import { pool } from "./db.js";
import { createCommunityDonorRecord, type CommunityDonorInput } from "./donorRegistrations.js";
import { getCollegeAlias } from "./collegeMapping.js";
import { HttpError } from "./errors.js";

export type AuthRole =
  | "admin"
  | "hospital"
  | "donor"
  | "college"
  | "student"
  | "ambulance_driver"
  | "traffic_officer";
export type AuthUser = {
  id: string;
  email: string;
  displayName: string;
  role: AuthRole;
  hospitalId: string | null;
  donorId: string | null;
  accountName: string | null;
  collegeName: string | null;
  district: string | null;
  studentId: string | null;
};

declare module "express-serve-static-core" {
  interface Request {
    authUser?: AuthUser;
    authTokenHash?: string;
  }
}

type AccountInput = {
  email: string;
  password: string;
  role: AuthRole;
  hospitalId?: string;
  donorId?: string;
  district?: "Coimbatore" | "Chennai";
  accountName?: string;
};
type AccountResult = { token: string; user: AuthUser };

export type CollegeAccountInput = {
  accountName: string;
  password: string;
  collegeName: string;
  district: "Coimbatore" | "Chennai";
};

export type StudentAccountInput = {
  name: string;
  password: string;
  collegeName: string;
  bloodGroup: "A+" | "A-" | "B+" | "B-" | "O+" | "O-" | "AB+" | "AB-";
  department: string;
  mobile: string;
};

export type CommunityAccountInput = CommunityDonorInput & { password: string };

type UserRow = {
  id: string;
  email: string;
  display_name: string;
  role: AuthRole;
  hospital_id: string | null;
  donor_id: string | null;
  account_name: string | null;
  college_name: string | null;
  district: string | null;
  student_id: string | null;
};

const sessionLifetimeMs = 12 * 60 * 60 * 1000;
const hospitalAccountIds = ["nrp", "fims", "abirami"];

function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    scrypt(password, salt, 64, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(`scrypt$${salt}$${derivedKey.toString("hex")}`);
    });
  });
}

function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const [algorithm, salt, keyHex] = storedHash.split("$");
  if (algorithm !== "scrypt" || !salt || !keyHex || !/^[a-f\d]+$/i.test(keyHex)) {
    throw new Error("Unsupported stored password hash.");
  }
  const expected = Buffer.from(keyHex, "hex");
  return new Promise((resolve, reject) => {
    scrypt(password, salt, expected.length, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey.length === expected.length && timingSafeEqual(derivedKey, expected));
    });
  });
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    hospitalId: row.hospital_id,
    donorId: row.donor_id,
    accountName: row.account_name,
    collegeName: row.college_name,
    district: row.district,
    studentId: row.student_id,
  };
}

async function createSession(userId: string, client?: PoolClient): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const executor: Pick<PoolClient, "query"> = client ?? pool;
  await executor.query(
    `INSERT INTO auth_sessions (id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, $4)`,
    [randomUUID(), userId, hashSessionToken(token), new Date(Date.now() + sessionLifetimeMs)],
  );
  return token;
}

export async function authSetupState(): Promise<{ firstAdminRequired: boolean }> {
  const result = await pool.query<{ exists: boolean }>(
    "SELECT EXISTS (SELECT 1 FROM app_users WHERE role = 'admin') AS exists",
  );
  return { firstAdminRequired: !result.rows[0].exists };
}

export async function ensureRestoredStudentAccount(): Promise<void> {
  const passwordHash = await hashPassword("Student@2026");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const record = {
      id: "STU-1001",
      name: "Akshay Student",
      college: "Demo College 1",
      college_name: "Rathinam",
      blood_group: "A+",
      department: "CSE",
      mobile: "9876543210",
      sex: "unknown",
      consent: true,
      verified: true,
      never_donated: true,
      last_donation_date: "",
      avatar: "AS",
      registration_type: "student",
      registered_at: new Date().toISOString(),
    };
    await client.query(
      `INSERT INTO app_records (collection, id, record)
       VALUES ('donors', 'STU-1001', $1::jsonb)
       ON CONFLICT (collection, id) DO NOTHING`,
      [JSON.stringify(record)],
    );
    await client.query(
      `INSERT INTO app_users (id, email, password_hash, role, student_id)
       SELECT $1, 'student-stu-1001@lifelink.local', $2, 'student', 'STU-1001'
       WHERE NOT EXISTS (SELECT 1 FROM app_users WHERE student_id = 'STU-1001')
       ON CONFLICT DO NOTHING`,
      [randomUUID(), passwordHash],
    );
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function signUpAccount(input: AccountInput): Promise<AccountResult> {
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(186412913)");
    const adminCheck = await client.query<{ exists: boolean }>(
      "SELECT EXISTS (SELECT 1 FROM app_users WHERE role = 'admin') AS exists",
    );
    const firstAdminRequired = !adminCheck.rows[0].exists;
    if (firstAdminRequired && input.role !== "admin") throw new HttpError(409, "Create the initial administrator account first.");
    if (!firstAdminRequired && input.role === "admin") throw new HttpError(403, "Public administrator signup is closed.");

    let hospitalId: string | null = null;
    let district: string | null = null;
    let accountName: string | null = null;
    let donorId: string | null = null;
    if (input.role === "hospital") {
      if (!input.hospitalId || !hospitalAccountIds.includes(input.hospitalId)) throw new HttpError(400, "Choose a valid hospital.");
      const hospital = await client.query<{ name: string }>("SELECT name FROM hospitals WHERE id = $1", [input.hospitalId]);
      if (!hospital.rowCount) throw new HttpError(404, "The selected hospital does not exist.");
      hospitalId = input.hospitalId;
      district = input.district ?? null;
      accountName = input.accountName?.trim() || hospital.rows[0].name;
    } else if (input.role === "donor") {
      if (!input.donorId) throw new HttpError(400, "Enter your registered demo donor ID.");
      const donor = await client.query("SELECT 1 FROM app_records WHERE collection = 'donors' AND id = $1", [input.donorId]);
      if (!donor.rowCount) throw new HttpError(404, "That donor ID was not found.");
      donorId = input.donorId;
    }

    const userId = randomUUID();
    await client.query(
      `INSERT INTO app_users
       (id, email, password_hash, role, hospital_id, donor_id, account_name, district)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [userId, email, passwordHash, input.role, hospitalId, donorId, accountName, district],
    );
    const userResult = await client.query<UserRow>(
      `SELECT u.id, u.email, COALESCE(h.name, donor.record->>'name', u.account_name, u.email) AS display_name,
              u.role, u.hospital_id, u.donor_id, u.account_name, u.college_name, u.district, u.student_id
       FROM app_users u
       LEFT JOIN hospitals h ON h.id = u.hospital_id
       LEFT JOIN app_records donor ON donor.collection = 'donors' AND donor.id = u.donor_id
       WHERE u.id = $1`,
      [userId],
    );
    const token = await createSession(userId, client);
    await client.query("COMMIT");
    return { token, user: toAuthUser(userResult.rows[0]) };
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      throw new HttpError(409, "That email or account is already registered.");
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function signUpCollegeAccount(input: CollegeAccountInput): Promise<AccountResult> {
  const passwordHash = await hashPassword(input.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const userId = randomUUID();
    await client.query(
      `INSERT INTO app_users
       (id, email, password_hash, role, account_name, college_name, district)
       VALUES ($1, $2, $3, 'college', $4, $5, $6)`,
      [userId, `college-${userId}@lifelink.local`, passwordHash, input.accountName.trim(), input.collegeName.trim(), input.district],
    );
    const userResult = await client.query<UserRow>(
      `SELECT id, email, account_name AS display_name, role, hospital_id, donor_id,
              account_name, college_name, district, student_id
       FROM app_users WHERE id = $1`,
      [userId],
    );
    const token = await createSession(userId, client);
    await client.query("COMMIT");
    return { token, user: toAuthUser(userResult.rows[0]) };
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23505") {
      throw new HttpError(409, "That College account name is already registered.");
    }
    throw error;
  } finally {
    client.release();
  }
}

export async function signUpStudentAccount(input: StudentAccountInput): Promise<AccountResult> {
  const passwordHash = await hashPassword(input.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const sequence = await client.query<{ next_value: string }>(
      `UPDATE student_registration_sequences SET next_value = next_value + 1
       WHERE singleton_id = 1 RETURNING next_value - 1 AS next_value`,
    );
    const sequenceNumber = Number(sequence.rows[0]?.next_value);
    if (!Number.isSafeInteger(sequenceNumber) || sequenceNumber < 1001) throw new HttpError(500, "Student ID sequence unavailable.");
    const studentId = `STU-${String(sequenceNumber).padStart(4, "0")}`;
    const record = {
      id: studentId,
      name: input.name,
      college: getCollegeAlias(input.collegeName),
      college_name: input.collegeName,
      blood_group: input.bloodGroup,
      department: input.department,
      mobile: input.mobile,
      sex: "unknown",
      consent: true,
      verified: true,
      never_donated: true,
      last_donation_date: "",
      avatar: input.name.trim().split(/\s+/).slice(0, 2).map(part => part.charAt(0).toUpperCase()).join("") || "S",
      registration_type: "student",
      registered_at: new Date().toISOString(),
    };
    await client.query(
      `INSERT INTO app_records (collection, id, record) VALUES ('donors', $1, $2::jsonb)`,
      [studentId, JSON.stringify(record)],
    );
    const userId = randomUUID();
    await client.query(
      `INSERT INTO app_users (id, email, password_hash, role, student_id)
       VALUES ($1, $2, $3, 'student', $4)`,
      [userId, `student-${userId}@lifelink.local`, passwordHash, studentId],
    );
    const userResult = await client.query<UserRow>(
      `SELECT u.id, u.email, student.record->>'name' AS display_name,
              u.role, u.hospital_id, u.donor_id, u.account_name, u.college_name, u.district, u.student_id
       FROM app_users u
       JOIN app_records student ON student.collection = 'donors' AND student.id = u.student_id
       WHERE u.id = $1`,
      [userId],
    );
    const token = await createSession(userId, client);
    await client.query("COMMIT");
    return { token, user: toAuthUser(userResult.rows[0]) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function registerCommunityAccount(input: CommunityAccountInput): Promise<AccountResult> {
  const passwordHash = await hashPassword(input.password);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const hospital = await client.query("SELECT 1 FROM hospitals WHERE id = $1", [input.hospitalId]);
    if (!hospital.rowCount) throw new HttpError(404, "Choose a valid hospital.");
    const donor = await createCommunityDonorRecord(client, input);
    const userId = randomUUID();
    await client.query(
      `INSERT INTO app_users (id, email, password_hash, role, donor_id)
       VALUES ($1, $2, $3, 'donor', $4)`,
      [userId, `community-${randomUUID()}@lifelink.local`, passwordHash, donor.id],
    );
    const userResult = await client.query<UserRow>(
      `SELECT u.id, u.email, donor.record->>'name' AS display_name,
              u.role, u.hospital_id, u.donor_id,
              u.account_name, u.college_name, u.district, u.student_id
       FROM app_users u
       JOIN app_records donor ON donor.collection = 'donors' AND donor.id = u.donor_id
       WHERE u.id = $1`,
      [userId],
    );
    const token = await createSession(userId, client);
    await client.query("COMMIT");
    return { token, user: toAuthUser(userResult.rows[0]) };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function signInAccount(emailInput: string, password: string): Promise<AccountResult> {
  const identifier = emailInput.trim().toLowerCase();
  const result = await pool.query<UserRow & { password_hash: string }>(
    `SELECT u.id, u.email, u.password_hash,
            COALESCE(h.name, donor.record->>'name', student.record->>'name', u.account_name, u.email) AS display_name,
            u.role, u.hospital_id, u.donor_id,
            u.account_name, u.college_name, u.district, u.student_id
     FROM app_users u
     LEFT JOIN hospitals h ON h.id = u.hospital_id
     LEFT JOIN app_records donor ON donor.collection = 'donors' AND donor.id = u.donor_id
     LEFT JOIN app_records student ON student.collection = 'donors' AND student.id = u.student_id
     WHERE u.email = $1 OR lower(u.donor_id) = $1 OR lower(u.account_name) = $1 OR lower(u.student_id) = $1`,
    [identifier],
  );
  const row = result.rows[0];
  if (!row || !(await verifyPassword(password, row.password_hash))) throw new HttpError(401, "Email or password is incorrect.");
  const token = await createSession(row.id);
  return { token, user: toAuthUser(row) };
}

export async function findSessionUser(token: string): Promise<AuthUser | null> {
  const tokenHash = hashSessionToken(token);
  const result = await pool.query<UserRow>(
    `SELECT u.id, u.email, COALESCE(h.name, donor.record->>'name', student.record->>'name', u.account_name, u.email) AS display_name,
            u.role, u.hospital_id, u.donor_id,
            u.account_name, u.college_name, u.district, u.student_id
     FROM auth_sessions s
     JOIN app_users u ON u.id = s.user_id
     LEFT JOIN hospitals h ON h.id = u.hospital_id
     LEFT JOIN app_records donor ON donor.collection = 'donors' AND donor.id = u.donor_id
     LEFT JOIN app_records student ON student.collection = 'donors' AND student.id = u.student_id
     WHERE s.token_hash = $1 AND s.expires_at > now()`,
    [tokenHash],
  );
  return result.rows[0] ? toAuthUser(result.rows[0]) : null;
}

export async function signOutAccount(tokenHash: string): Promise<void> {
  await pool.query("DELETE FROM auth_sessions WHERE token_hash = $1", [tokenHash]);
}

export function requireRoles(...roles: AuthRole[]) {
  return (request: Request, _response: Response, next: NextFunction): void => {
    if (!request.authUser) return next(new HttpError(401, "Sign in to continue."));
    if (!roles.includes(request.authUser.role)) return next(new HttpError(403, "Account role cannot access this operation."));
    next();
  };
}

export async function requireAuth(request: Request, _response: Response, next: NextFunction): Promise<void> {
  const isDonorResponseUpdate = request.method === "PATCH"
    && /^\/api\/records\/responses\/[^/]+$/.test(request.path);
  const startedAt = Date.now();
  if (isDonorResponseUpdate) {
    console.info("[API] donor response authentication started.");
  }
  try {
    const authorization = request.get("authorization");
    const token = authorization?.startsWith("Bearer ") ? authorization.slice("Bearer ".length).trim() : null;
    if (!token) throw new HttpError(401, "Sign in to continue.");
    const user = await findSessionUser(token);
    if (isDonorResponseUpdate) {
      console.info(`[API] donor response authentication lookup finished in ${Date.now() - startedAt}ms.`);
    }
    if (!user) throw new HttpError(401, "Your session has expired.");
    request.authUser = user;
    request.authTokenHash = hashSessionToken(token);
    next();
  } catch (error) {
    if (isDonorResponseUpdate) {
      console.warn(`[API] donor response authentication failed after ${Date.now() - startedAt}ms.`);
    }
    next(error);
  }
}

export function authenticatedUser(request: Request): AuthUser {
  if (!request.authUser) throw new HttpError(401, "Sign in to continue.");
  return request.authUser;
}

export function accountInput(value: unknown): AccountInput {
  const parsed = z.object({
    email: z.string().trim().email().max(254),
    password: z.string().min(12).max(128),
    role: z.enum([
      "admin",
      "hospital",
      "donor",
      "college",
      "ambulance_driver",
      "traffic_officer",
    ]),
    hospitalId: z.string().optional(),
    donorId: z.string().optional(),
    district: z.enum(["Coimbatore", "Chennai"]).optional(),
    accountName: z.string().trim().min(2).max(120).optional(),
  }).safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid account details.");
  return parsed.data;
}

export function collegeAccountInput(value: unknown): CollegeAccountInput {
  const parsed = z.object({
    accountName: z.string().trim().min(2).max(120),
    password: z.string().min(12).max(128),
    collegeName: z.string().trim().min(2).max(160),
    district: z.enum(["Coimbatore", "Chennai"]),
  }).safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid College account details.");
  return parsed.data;
}

export function studentAccountInput(value: unknown): StudentAccountInput {
  const parsed = z.object({
    name: z.string().trim().min(2).max(120),
    password: z.string().min(12).max(128),
    collegeName: z.string().trim().min(2).max(160),
    bloodGroup: z.enum(["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]),
    department: z.string().trim().min(2).max(120),
    mobile: z.string().trim().min(10).max(15),
  }).safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid Student details.");
  return parsed.data;
}

export function communityAccountInput(value: unknown): CommunityAccountInput {
  const parsed = z.object({
    password: z.string().min(12).max(128),
    name: z.string().trim().min(2).max(120),
    bloodGroup: z.enum(["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"]),
    sex: z.enum(["male", "female"]),
    lastDonationDate: z.string().date().optional(),
    neverDonated: z.boolean(),
    consent: z.boolean(),
    area: z.string().trim().min(2).max(120),
    hospitalId: z.enum(["nrp", "fims", "abirami"]),
    mobile: z.string().trim().min(10).max(15),
  }).safeParse(value);
  if (!parsed.success) throw new HttpError(400, parsed.error.issues[0]?.message ?? "Invalid Community Donar details.");
  return parsed.data;
}
