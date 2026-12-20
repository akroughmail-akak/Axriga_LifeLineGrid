import "dotenv/config";
import { randomUUID } from "node:crypto";
import express, { type ErrorRequestHandler, type Request } from "express";
import path from "node:path";
import { z } from "zod";
import { runMigrations, pool } from "./db.js";
import {
  accountInput,
  authSetupState,
  authenticatedUser,
  communityAccountInput,
  collegeAccountInput,
  studentAccountInput,
  requireAuth,
  requireRoles,
  registerCommunityAccount,
  signUpCollegeAccount,
  signUpStudentAccount,
  signInAccount,
  signOutAccount,
  signUpAccount,
  ensureRestoredStudentAccount,
} from "./auth.js";
import {
  registerHospitalDonor,
  verifyHospitalDonor,
  type HospitalDonorInput,
} from "./donorRegistrations.js";
import {
  createCollegeBloodRequest,
  listCollegeBloodRequests,
  listHospitalCollegeRequests,
  receiveCollegeBloodRequest,
  registerCollegeStudent,
  resetCollegeBloodRequestGroup,
  sendCollegeBloodRequest,
  type CollegeBloodRequestInput,
  type CollegeStudentInput,
} from "./college.js";
import { alertDonorsForRadius, clearLiveDonorScan, saveLiveDonorScan } from "./donorAlerts.js";
import { HttpError } from "./errors.js";
import {
  createRadiusTransferRequest,
  openRadiusTier,
  processExpiredRadiusRequests,
  recordRadiusHospitalResponse,
} from "./hospitalRequests.js";
import {
  confirmHospitalTransferReceived,
  createHospitalTransferRequest,
  dispatchAllHospitalRecipients,
  dispatchNextHospitalRecipient,
  processExpiredHospitalTransferRequests,
  recordHospitalRecipientResponse,
} from "./hospitalTransfers.js";
import { attachRealtimeClient, publishChange, startRealtimeListener } from "./realtime.js";
import { readBackendSnapshot } from "./snapshot.js";
import { startCorridorSimulation, stopCorridorSimulation } from "./simulations.js";
import { seedDatabase } from "./seed.js";
import type { JsonRecord } from "./types.js";
import { createAppRecord, isAppCollection, updateAppRecord } from "./records.js";

const app = express();
const port = Number(process.env.PORT ?? 3000);
const allowedBloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"] as const;
const hospitalRequestSchema = z.object({
  hospitalId: z.string().min(1),
  bloodGroup: z.enum(allowedBloodGroups),
  unitsNeeded: z.number().int().positive(),
});
const recordSchema = z.record(z.string(), z.unknown());
const inventorySchema = z.object({ units: z.number().int().nonnegative() });
const hospitalDonorSchema = z.object({
  name: z.string().trim().min(2).max(120),
  bloodGroup: z.enum(allowedBloodGroups),
  sex: z.enum(["male", "female"]),
  lastDonationDate: z.string().date().optional(),
  neverDonated: z.boolean(),
  consent: z.boolean(),
  area: z.string().trim().min(2).max(120),
  mobile: z.string().trim().min(10).max(15),
});
const collegeStudentSchema = z.object({
  name: z.string().trim().min(2).max(120),
  age: z.number().int().min(17).max(90),
  bloodGroup: z.enum(allowedBloodGroups),
  department: z.string().trim().min(2).max(120),
  mobile: z.string().trim().min(10).max(15),
});
const collegeBloodRequestSchema = z.object({
  collegeName: z.string().min(1),
  bloodGroup: z.enum(allowedBloodGroups),
  unitsNeeded: z.number().int().positive(),
  groupId: z.string().uuid().optional(),
});
const collegeDonorAlertSchema = z.object({
  donorIds: z.array(z.string().trim().min(1).max(64)).min(1).max(1_000),
}).strict();

function requiredPathParam(request: Request, name: string): string {
  const value = request.params[name];
  if (typeof value !== "string" || value.length === 0) throw new HttpError(400, "Invalid request path.");
  return value;
}

app.disable("x-powered-by");
app.use(express.json({ limit: "1mb" }));
app.use((request, response, next) => {
  const isHospitalRequest = request.method === "POST"
    && request.path === "/api/hospital-transfer-requests";
  const isHospitalResponse = request.method === "POST"
    && /^\/api\/hospital-transfer-requests\/[^/]+\/response$/.test(request.path);
  const isDonorResponseUpdate = request.method === "PATCH"
    && /^\/api\/records\/responses\/[^/]+$/.test(request.path);
  if (!isHospitalRequest && !isHospitalResponse && !isDonorResponseUpdate) {
    next();
    return;
  }

  const operation = isHospitalRequest
    ? "create hospital request"
    : isHospitalResponse
      ? "respond to hospital request"
      : "save donor response";
  const startedAt = Date.now();
  const slowRequestTimer = setTimeout(() => {
    console.warn(`[API] ${operation} is still running after ${Date.now() - startedAt}ms.`);
  }, 5_000);
  response.on("finish", () => {
    clearTimeout(slowRequestTimer);
    console.info(`[API] ${operation} completed with status ${response.statusCode} in ${Date.now() - startedAt}ms.`);
  });
  response.on("close", () => {
    clearTimeout(slowRequestTimer);
    if (!response.writableEnded) {
      console.warn(`[API] Client disconnected while ${operation} was running after ${Date.now() - startedAt}ms.`);
    }
  });
  next();
});

app.get("/api/health", async (_request, response) => {
  await pool.query("SELECT 1");
  response.json({ status: "ok" });
});

app.get("/api/auth/setup", async (_request, response) => {
  response.json(await authSetupState());
});

app.post("/api/auth/signup", async (request, response) => {
  response.status(201).json(await signUpAccount(accountInput(request.body)));
});

app.post("/api/auth/login", async (request, response) => {
  const parsed = z.object({
    email: z.string().trim().min(2).max(254),
    password: z.string().min(1).max(128),
  }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Enter a valid account name or email and password.");
  response.json(await signInAccount(parsed.data.email, parsed.data.password));
});

app.post("/api/auth/register-community", async (request, response) => {
  response.status(201).json(await registerCommunityAccount(communityAccountInput(request.body)));
});

app.post("/api/auth/signup-college", async (request, response) => {
  response.status(201).json(await signUpCollegeAccount(collegeAccountInput(request.body)));
});

app.post("/api/auth/signup-student", async (request, response) => {
  response.status(201).json(await signUpStudentAccount(studentAccountInput(request.body)));
});

app.use("/api", requireAuth);

app.get("/api/trips/own", requireRoles("ambulance_driver"), async (request, response) => {
  const user = authenticatedUser(request);
  const result = await pool.query(
    `SELECT id, destination_hospital_id, status, started_at, eta_minutes
     FROM ambulance_trips WHERE driver_id = $1 AND status = 'live'
     ORDER BY started_at DESC LIMIT 1`,
    [user.id],
  );
  response.json(result.rows[0] ?? null);
});

app.get("/api/trips", requireRoles("traffic_officer", "admin"), async (_request, response) => {
  const result = await pool.query(
    `SELECT t.id, t.driver_id, t.destination_hospital_id, t.status, t.started_at, t.eta_minutes
     FROM ambulance_trips t
     WHERE t.status = 'live'
     ORDER BY t.started_at DESC`,
  );
  response.json(result.rows);
});

app.post("/api/trips", requireRoles("ambulance_driver"), async (request, response) => {
  const user = authenticatedUser(request);
  const parsed = z.object({
    hospitalId: z.enum(["nrp", "fims", "abirami"]),
    etaMinutes: z.number().int().positive().max(240),
  }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Choose a valid destination hospital.");
  await pool.query(
    `UPDATE ambulance_trips SET status = 'arrived', arrived_at = now()
     WHERE driver_id = $1 AND status = 'live'`,
    [user.id],
  );
  const id = randomUUID();
  await pool.query(
    `INSERT INTO ambulance_trips
     (id, driver_id, destination_hospital_id, status, eta_minutes, last_position_at)
     VALUES ($1, $2, $3, 'live', $4, now())`,
    [id, user.id, parsed.data.hospitalId, parsed.data.etaMinutes],
  );
  response.status(201).json({ id });
});

app.post("/api/trips/:id/arrived", requireRoles("ambulance_driver"), async (request, response) => {
  const user = authenticatedUser(request);
  const id = requiredPathParam(request, "id");
  const result = await pool.query(
    `UPDATE ambulance_trips SET status = 'arrived', arrived_at = now()
     WHERE id = $1 AND driver_id = $2 AND status = 'live'
     RETURNING id, status, arrived_at`,
    [id, user.id],
  );
  if (!result.rowCount) throw new HttpError(404, "Active trip was not found.");
  response.json(result.rows[0]);
});

app.get("/api/auth/me", async (request, response) => {
  response.json(authenticatedUser(request));
});

app.post("/api/auth/logout", async (request, response) => {
  if (!request.authTokenHash) throw new HttpError(401, "Sign in to continue.");
  await signOutAccount(request.authTokenHash);
  response.status(204).end();
});

app.post("/api/reset-role-data", async (request, response) => {
  authenticatedUser(request);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `DELETE FROM app_records
       WHERE collection IN ('auditLogs', 'responses', 'emergencies', 'transferRequests', 'collegeRequests')`,
    );
    await client.query("DELETE FROM hospital_transfer_attempts");
    await client.query("DELETE FROM hospital_transfer_requests");
    await client.query("DELETE FROM live_donor_scan");
    await client.query("UPDATE corridor_simulation SET started_at = NULL");
    await client.query("DELETE FROM ambulance_trips");

    await client.query("COMMIT");
    await publishChange("responses");
    await publishChange("auditLogs");
    await publishChange("collegeRequests");
    await publishChange("emergencies");
    await publishChange("transferRequests");
    await publishChange("hospitalTransferRequests");
    response.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.post("/api/donor-alerts/:id/reset", async (request, response) => {
  const user = authenticatedUser(request);
  if (user.role !== "hospital" && user.role !== "admin") {
    throw new HttpError(403, "Only hospital or admin accounts may reset a donor radius request.");
  }
  const id = requiredPathParam(request, "id");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      `DELETE FROM app_records
       WHERE collection = 'responses' AND record->>'alert_id' = $1`,
      [id],
    );
    await client.query(
      `DELETE FROM app_records
       WHERE collection = 'auditLogs' AND record->>'alert_id' = $1`,
      [id],
    );
    await client.query("DELETE FROM live_donor_scan WHERE alert_id = $1", [id]);
    await client.query("COMMIT");
    await publishChange("responses");
    await publishChange("auditLogs");
    response.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.post("/api/donor-responses/:id/received", requireRoles("hospital", "admin"), async (request, response) => {
  const id = requiredPathParam(request, "id");
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const responseResult = await client.query<{ record: JsonRecord }>(
      "SELECT record FROM app_records WHERE collection = 'responses' AND id = $1 FOR UPDATE",
      [id],
    );
    const donorResponse = responseResult.rows[0]?.record;
    if (!donorResponse) throw new HttpError(404, "Donor response was not found.");
    const alertResult = await client.query<{ record: JsonRecord }>(
      `SELECT record FROM app_records
       WHERE collection = 'auditLogs' AND record->>'alert_id' = $1
       LIMIT 1`,
      [donorResponse.alert_id],
    );
    const alert = alertResult.rows[0]?.record;
    if (!alert) throw new HttpError(404, "The donor request was not found.");
    const hospital = await client.query<{ id: string }>(
      "SELECT h.id FROM hospitals h WHERE h.name = $1",
      [alert.hospital],
    );
    if (!hospital.rowCount) throw new HttpError(404, "The request hospital was not found.");
    const hospitalId = hospital.rows[0].id;
    await client.query(
      `UPDATE app_records SET record = record || $2::jsonb, updated_at = now()
       WHERE collection = 'responses' AND id = $1`,
      [id, JSON.stringify({ status: "fulfilled", received_at: new Date().toISOString() })],
    );
    await client.query(
      `UPDATE app_records SET record = record || $2::jsonb, updated_at = now()
       WHERE collection = 'donors' AND id = $1`,
      [donorResponse.donor_id, JSON.stringify({ last_donation_date: new Date().toISOString().slice(0, 10), never_donated: false })],
    );
    await client.query(
      `UPDATE inventory SET units = units + 1, updated_at = now()
       WHERE hospital_id = $1 AND blood_group = $2`,
      [hospitalId, alert.blood_type],
    );
    await client.query("COMMIT");
    await publishChange("responses");
    await publishChange("donors");
    await publishChange("inventory");
    response.status(204).end();
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
});

app.get("/api/snapshot", async (_request, response) => {
  response.json(await readBackendSnapshot(authenticatedUser(_request)));
});

app.get("/api/events", (_request, response) => {
  attachRealtimeClient(response);
});

app.get("/api/records/:collection", requireRoles("admin"), async (request, response) => {
  const collection = requiredPathParam(request, "collection");
  if (!isAppCollection(collection)) throw new HttpError(404, "Unknown data collection.");
  const result = await pool.query<{ record: JsonRecord }>(
    "SELECT record FROM app_records WHERE collection = $1 ORDER BY created_at, id",
    [collection],
  );
  response.json(result.rows.map(row => row.record));
});

app.post("/api/records/:collection", requireRoles("admin", "hospital"), async (request, response) => {
  const collection = requiredPathParam(request, "collection");
  if (!isAppCollection(collection)) throw new HttpError(404, "Unknown data collection.");
  const user = authenticatedUser(request);
  if (collection === "emergencies") {
    if (user.role !== "hospital" || request.body?.hospital_id !== user.hospitalId) {
      throw new HttpError(403, "Only the matching hospital account may create emergency records.");
    }
  } else if (user.role === "hospital") {
    throw new HttpError(403, "Hospital accounts may create only their own emergency records.");
  }
  const result = await createAppRecord(collection, request.body);
  await publishChange(collection);
  response.status(201).json(result);
});

app.patch("/api/records/:collection/:id", async (request, response) => {
  const collection = requiredPathParam(request, "collection");
  const id = requiredPathParam(request, "id");
  if (!isAppCollection(collection)) throw new HttpError(404, "Unknown data collection.");
  const isDonorResponseUpdate = collection === "responses";
  const startedAt = Date.now();
  const reportStage = (stage: string) => {
    if (isDonorResponseUpdate) {
      console.info(`[API] donor response ${stage} at ${Date.now() - startedAt}ms.`);
    }
  };
  reportStage("handler entered");
  const user = authenticatedUser(request);
  reportStage("account authenticated");
  if (user.role !== "admin") {
    if ((user.role === "donor" || user.role === "student") && collection === "responses") {
      const expectedDonorId = user.role === "student" ? user.studentId : user.donorId;
      const current = await pool.query<{ donor_id: string }>(
        `SELECT record->>'donor_id' AS donor_id FROM app_records
         WHERE collection = 'responses' AND id = $1`,
        [id],
      );
      reportStage("ownership lookup finished");
      if (current.rows[0]?.donor_id !== expectedDonorId) {
        throw new HttpError(403, "Donor accounts can only update their own response.");
      }
      const patch = z.object({ status: z.enum(["accepted", "declined"]) }).strict().safeParse(request.body);
      if (!patch.success) throw new HttpError(403, "Donors and students may only accept or decline their own requests.");
    } else if (user.role === "hospital" && collection === "emergencies") {
      const current = await pool.query<{ hospital_id: string }>(
        `SELECT record->>'hospital_id' AS hospital_id FROM app_records
         WHERE collection = 'emergencies' AND id = $1`,
        [id],
      );
      if (current.rows[0]?.hospital_id !== user.hospitalId) {
        throw new HttpError(403, "Hospital accounts may update only their own emergency records.");
      }
      const patch = z.object({
        status: z.literal("resolved"),
        resolved_at: z.string().datetime({ offset: true }),
      }).strict().safeParse(request.body);
      if (!patch.success) throw new HttpError(403, "Hospitals may only resolve their own emergency records.");
    } else {
      throw new HttpError(403, "Your account role cannot update this record.");
    }
  }
  const result = await updateAppRecord(collection, id, request.body);
  reportStage("record update committed");
  response.json(result);
});

app.put("/api/inventory/:hospitalId/:bloodGroup", async (request, response) => {
  const hospitalId = requiredPathParam(request, "hospitalId");
  const bloodGroup = requiredPathParam(request, "bloodGroup");
  const user = authenticatedUser(request);
  if (user.role !== "admin"
    && (user.role !== "hospital" || user.hospitalId !== hospitalId)) {
    throw new HttpError(403, "You may only update your own hospital inventory.");
  }
  const parsed = inventorySchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Inventory units must be a non-negative whole number.");
  const result = await pool.query(
    `UPDATE inventory SET units = $3, updated_at = now()
     WHERE hospital_id = $1 AND blood_group = $2`,
    [hospitalId, bloodGroup, parsed.data.units],
  );
  if (!result.rowCount) throw new HttpError(404, "Hospital inventory row was not found.");
  const snapshot = await readBackendSnapshot(user);
  const inventory = snapshot.inventory.find(item =>
    item.hospital_id === hospitalId && item.blood_type === bloodGroup
  );
  await publishChange("inventory");
  response.json(inventory);
});

app.post("/api/hospital-donors", requireRoles("hospital"), async (request, response) => {
  const parsed = hospitalDonorSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Enter complete donor registration details.");
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  const record = await registerHospitalDonor(user.hospitalId, parsed.data as HospitalDonorInput);
  await publishChange("donors");
  response.status(201).json(record);
});

app.post("/api/hospital-donors/:id/verify", requireRoles("hospital"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  const record = await verifyHospitalDonor(user.hospitalId, requiredPathParam(request, "id"));
  await publishChange("donors");
  response.json(record);
});

app.post("/api/college-students", requireRoles("college"), async (request, response) => {
  const parsed = collegeStudentSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Enter complete student registration details.");
  const user = authenticatedUser(request);
  if (!user.collegeName || !user.district) throw new HttpError(403, "College account identity is missing.");
  const record = await registerCollegeStudent(user.collegeName, user.district, parsed.data as CollegeStudentInput);
  await publishChange("donors");
  response.status(201).json(record);
});

app.post("/api/college-blood-requests", requireRoles("hospital"), async (request, response) => {
  const parsed = collegeBloodRequestSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Enter college, blood group, and units.");
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  const record = await createCollegeBloodRequest(
    user.hospitalId,
    parsed.data.collegeName,
    parsed.data as CollegeBloodRequestInput,
  );
  await publishChange("collegeRequests");
  response.status(201).json(record);
});

app.get("/api/college-blood-requests", requireRoles("college"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.collegeName) throw new HttpError(403, "College account identity is missing.");
  response.json(await listCollegeBloodRequests(user.collegeName));
});

app.get("/api/hospital-college-requests", requireRoles("hospital"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  response.json(await listHospitalCollegeRequests(user.hospitalId));
});

app.post("/api/college-blood-requests/:groupId/reset", requireRoles("hospital"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  const groupId = requiredPathParam(request, "groupId");
  if (!z.string().uuid().safeParse(groupId).success) {
    throw new HttpError(400, "Invalid College request group.");
  }
  const parsed = z.object({
    requestIds: z.array(z.string().uuid()).max(100).optional(),
  }).strict().safeParse(request.body ?? {});
  if (!parsed.success) throw new HttpError(400, "Invalid College request reset data.");
  await resetCollegeBloodRequestGroup(user.hospitalId, groupId, parsed.data.requestIds);
  response.status(204).end();
});

app.post("/api/college-blood-requests/:id/received", requireRoles("hospital"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.hospitalId) throw new HttpError(403, "Hospital account identity is missing.");
  const id = requiredPathParam(request, "id");
  response.json(await receiveCollegeBloodRequest(user.hospitalId, id));
});

app.post("/api/college-blood-requests/:id/send", requireRoles("college"), async (request, response) => {
  const user = authenticatedUser(request);
  if (!user.collegeName) throw new HttpError(403, "College account identity is missing.");
  const parsed = collegeDonorAlertSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Select at least one eligible student donor to alert.");
  const result = await sendCollegeBloodRequest(
    user.collegeName,
    requiredPathParam(request, "id"),
    parsed.data.donorIds,
  );
  await publishChange("responses");
  await publishChange("auditLogs");
  await publishChange("collegeRequests");
  response.json(result);
});

app.post("/api/hospital-transfer-requests", async (request, response) => {
  const parsed = hospitalRequestSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Hospital, blood group, and requested units are required.");
  const user = authenticatedUser(request);
  if (user.role !== "admin"
    && (user.role !== "hospital" || user.hospitalId !== parsed.data.hospitalId)) {
    throw new HttpError(403, "Hospital accounts may request stock only for their own hospital.");
  }
  const result = await createHospitalTransferRequest(
    parsed.data.hospitalId,
    parsed.data.bloodGroup,
    parsed.data.unitsNeeded,
  );
  response.status(201).json(result);
});

app.post("/api/hospital-transfer-requests/:id/dispatch", requireRoles("admin"), async (request, response) => {
  await dispatchNextHospitalRecipient(requiredPathParam(request, "id"));
  response.status(204).end();
});

app.post("/api/hospital-transfer-requests/:id/dispatch-all", requireRoles("admin"), async (request, response) => {
  await dispatchAllHospitalRecipients(requiredPathParam(request, "id"));
  response.status(204).end();
});

app.post("/api/hospital-transfer-requests/:id/response", async (request, response) => {
  const parsed = z.object({
    hospitalId: z.string().min(1),
    decision: z.enum(["accepted", "declined"]),
    offeredUnits: z.number().int().positive().optional(),
  }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Hospital response data is invalid.");
  const id = requiredPathParam(request, "id");
  const user = authenticatedUser(request);
  if (user.role !== "admin"
    && (user.role !== "hospital" || user.hospitalId !== parsed.data.hospitalId)) {
    throw new HttpError(403, "Hospital accounts may respond only as their own hospital.");
  }
  await recordHospitalRecipientResponse(
    id,
    parsed.data.hospitalId,
    parsed.data.decision,
    parsed.data.offeredUnits,
  );
  response.status(204).end();
});

app.post("/api/hospital-transfer-requests/:id/received", async (request, response) => {
  const parsed = z.object({ hospitalId: z.string().min(1) }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Received-unit data is invalid.");
  const id = requiredPathParam(request, "id");
  const user = authenticatedUser(request);
  if (user.role !== "admin"
    && (user.role !== "hospital" || user.hospitalId !== parsed.data.hospitalId)) {
    throw new HttpError(403, "Hospital accounts may confirm receipt only for their own hospital.");
  }
  await confirmHospitalTransferReceived(id, parsed.data.hospitalId);
  response.status(204).end();
});

app.post("/api/transfer-requests", async (request, response) => {
  const parsed = hospitalRequestSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Hospital, blood group, and requested units are required.");
  const user = authenticatedUser(request);
  if (user.role !== "admin"
    && (user.role !== "hospital" || user.hospitalId !== parsed.data.hospitalId)) {
    throw new HttpError(403, "Hospital accounts may request stock only for their own hospital.");
  }
  const record = await createRadiusTransferRequest(
    parsed.data.hospitalId,
    parsed.data.bloodGroup,
    parsed.data.unitsNeeded,
  );
  response.status(201).json(record);
});

app.post("/api/transfer-requests/:id/radius", async (request, response) => {
  const parsed = z.object({ tier: z.number().int() }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Choose a valid radius tier.");
  const id = requiredPathParam(request, "id");
  const user = authenticatedUser(request);
  if (user.role !== "admin") {
    const owner = await pool.query<{ hospital_id: string | null }>(
      `SELECT record->>'requestingHospitalId' AS hospital_id FROM app_records
       WHERE collection = 'transferRequests' AND id = $1`,
      [id],
    );
    if (user.role !== "hospital" || owner.rows[0]?.hospital_id !== user.hospitalId) {
      throw new HttpError(403, "Only the requesting hospital or an administrator can widen this request.");
    }
  }
  await openRadiusTier(id, parsed.data.tier);
  response.status(204).end();
});

app.post("/api/transfer-requests/:id/response", async (request, response) => {
  const parsed = z.object({ hospitalId: z.string().min(1) }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Choose the responding hospital.");
  const id = requiredPathParam(request, "id");
  const user = authenticatedUser(request);
  if (user.role !== "admin") {
    const requestRecord = await pool.query<{ record: JsonRecord }>(
      "SELECT record FROM app_records WHERE collection = 'transferRequests' AND id = $1",
      [id],
    );
    const notifiedHospitals = requestRecord.rows[0]?.record.notifiedHospitals;
    const isRecipient = Array.isArray(notifiedHospitals)
      && notifiedHospitals.some(hospital =>
        typeof hospital === "object" && hospital !== null
        && "id" in hospital && hospital.id === user.hospitalId
      );
    if (user.role !== "hospital" || parsed.data.hospitalId !== user.hospitalId || !isRecipient) {
      throw new HttpError(403, "Only a notified hospital can respond to this request.");
    }
  }
  await recordRadiusHospitalResponse(id, parsed.data.hospitalId);
  response.status(204).end();
});

app.put("/api/live-donor-scan", requireRoles("admin", "hospital"), async (request, response) => {
  const parsed = recordSchema.safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Live donor scan data must be an object.");
  const user = authenticatedUser(request);
  if (user.role === "hospital" && parsed.data.hospital_id !== user.hospitalId) {
    throw new HttpError(403, "Hospital accounts may scan donors only for their own hospital.");
  }
  response.json(await saveLiveDonorScan(parsed.data));
});

app.delete("/api/live-donor-scan", requireRoles("admin", "hospital"), async (request, response) => {
  const parsed = z.object({ alertId: z.string().min(1).optional() }).safeParse(request.body ?? {});
  if (!parsed.success) throw new HttpError(400, "Invalid live donor scan identifier.");
  const user = authenticatedUser(request);
  await clearLiveDonorScan(parsed.data.alertId, user.role === "hospital" ? user.hospitalId ?? undefined : undefined);
  response.status(204).end();
});

app.post("/api/donor-alerts/:alertId/radius", requireRoles("admin", "hospital"), async (request, response) => {
  const parsed = z.object({ tierId: z.number().int() }).safeParse(request.body);
  if (!parsed.success) throw new HttpError(400, "Choose a valid donor radius tier.");
  const user = authenticatedUser(request);
  if (user.role === "hospital") {
    const scan = await pool.query<{ hospital_id: string }>(
      "SELECT hospital_id FROM live_donor_scan WHERE alert_id = $1",
      [requiredPathParam(request, "alertId")],
    );
    if (scan.rows[0]?.hospital_id !== user.hospitalId) {
      throw new HttpError(403, "Hospital accounts may alert donors only from their own scan.");
    }
  }
  response.json(await alertDonorsForRadius(requiredPathParam(request, "alertId"), parsed.data.tierId));
});

app.post("/api/corridor/start", requireRoles("admin", "hospital"), async (request, response) => {
  const parsed = z.object({ reset: z.boolean().optional() }).safeParse(request.body ?? {});
  if (!parsed.success) throw new HttpError(400, "Invalid corridor simulation request.");
  response.json({ startedAt: await startCorridorSimulation(parsed.data.reset ?? false) });
});

app.post("/api/corridor/stop", requireRoles("admin", "hospital"), async (_request, response) => {
  await stopCorridorSimulation();
  response.status(204).end();
});

app.use("/api", (_request, response) => {
  response.status(404).json({ error: "API endpoint not found." });
});

const clientBuildDirectory = path.resolve(process.cwd(), "dist");
if (process.env.NODE_ENV === "production") {
  app.use(express.static(clientBuildDirectory));
  app.get("*path", (_request, response) => response.sendFile(path.join(clientBuildDirectory, "index.html")));
}

const errorHandler: ErrorRequestHandler = (error: unknown, _request, response, _next) => {
  if (error instanceof HttpError) {
    response.status(error.status).json({ error: error.message });
    return;
  }
  if (error instanceof z.ZodError) {
    response.status(400).json({ error: error.issues[0]?.message ?? "Invalid request." });
    return;
  }
  if (error instanceof SyntaxError && "status" in error && error.status === 400) {
    response.status(400).json({ error: "Request body must contain valid JSON." });
    return;
  }
  console.error("API request failed:", error);
  response.status(500).json({ error: "The server could not complete the request." });
};
app.use(errorHandler);

let timersRunning = false;

async function runTimers(): Promise<void> {
  if (timersRunning) return;
  timersRunning = true;
  try {
    await Promise.all([
      processExpiredHospitalTransferRequests(),
      processExpiredRadiusRequests(),
    ]);
  } catch (error) {
    console.error("Background request timer failed:", error);
  } finally {
    timersRunning = false;
  }
}

async function start(): Promise<void> {
  await runMigrations();
  await seedDatabase();
  await ensureRestoredStudentAccount();
  await startRealtimeListener();
  app.listen(port, "127.0.0.1", () => {
    console.info(`LifeLink API listening at http://127.0.0.1:${port}`);
  });
  const timer = setInterval(() => void runTimers(), 1_000);
  timer.unref();
}

start().catch(async error => {
  console.error("LifeLink API could not start:", error);
  await pool.end();
  process.exitCode = 1;
});
