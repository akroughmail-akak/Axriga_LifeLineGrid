import initialData from "../../project-datas/sample-data.json";
import hospitalDirectoryData from "../../project-datas/hospital-directory.json";
import demoCollegesData from "../../project-datas/students/colleges.json";
import collegeOne from "../../project-datas/students/demo-college-1/donors.json";
import collegeTwo from "../../project-datas/students/demo-college-2/donors.json";
import collegeThree from "../../project-datas/students/demo-college-3/donors.json";
import collegeFour from "../../project-datas/students/demo-college-4/donors.json";
import collegeFive from "../../project-datas/students/demo-college-5/donors.json";
import { backendRequest, subscribeToBackend } from "@/lib/backend";

export type DonorRecord = {
  id: string;
  name: string;
  college: string;
  blood_group: string;
  sex: "male" | "female" | "unknown";
  last_donation_date: string;
  never_donated?: boolean;
  consent: boolean;
  verified: boolean;
  avatar: string;
  area?: string;
  lat?: number;
  lng?: number;
  hospital_id?: string;
  registration_type?: "student" | "hospital" | "community";
  college_name?: string;
  district?: string;
  age?: number;
  department?: string;
  mobile?: string;
  proof_type?: "government" | "college" | "work";
  proof_id?: string;
  verification_status?: "pending" | "verified";
};

export type HospitalRecord = {
  id: string;
  name: string;
  zone: "Central" | "East" | "West" | "South";
  area: string;
  address: string;
  lat: number;
  lng: number;
  units: number[];
};

export type HospitalTransferAttemptStatus = "pending" | "accepted" | "declined" | "timed_out" | "received";

export type HospitalTransferAttempt = {
  id: string;
  recipientHospitalId: string;
  recipientHospitalName: string;
  distanceKm: number;
  status: HospitalTransferAttemptStatus;
  sentAt: string;
  responseDeadlineAt: string;
  offeredUnits?: number;
  etaMinutes?: number;
  etaStartedAt?: string;
  receivedAt?: string;
  respondedAt?: string;
};

export type HospitalTransferRequestStatus =
  | "pending_admin"
  | "awaiting_response"
  | "accepted"
  | "fulfilled"
  | "unavailable";

export type NearbyHospitalRequest = {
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
  notifiedHospitals: Array<{
    id: string;
    name: string;
    distanceKm: number;
    availableUnits: number;
  }>;
  respondedHospitalId?: string;
  respondedAt?: string;
  createdAt: string;
};

export type HospitalTransferRequest = {
  id: string;
  requestingHospitalId: string;
  requestingHospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  unitsReceived: number;
  status: HospitalTransferRequestStatus;
  radiusTier: 0 | 1 | 2 | 3;
  attempts: HospitalTransferAttempt[];
  createdAt: string;
  updatedAt: string;
};

export type CollegeLocation = {
  name: string;
  lat: number;
  lng: number;
};

export type InventoryRecord = {
  hospital_id: string;
  hospital_name: string;
  zone: HospitalRecord["zone"];
  area: string;
  address: string;
  blood_type: string;
  units: number;
  lat: number;
  lng: number;
  updated_at: string;
};

export type AuditRecord = {
  id: string;
  action: string;
  blood_type?: string;
  hospital?: string;
  donor_count?: number;
  alert_id?: string;
  requested_units?: number;
  radius_km?: number;
  radius_tiers_sent?: number[];
  performed_at: string;
  [key: string]: unknown;
};

export type DonorResponse = {
  id: string;
  alert_id: string;
  donor_id: string;
  status: "accepted" | "pending" | "declined" | "fulfilled";
  response_time_seconds: number;
  distance_km: number;
  responded_at?: string;
};

export type LiveDonorScanMatch = {
  donor_id: string;
  distance_km: number;
  radius_tier: 1 | 2 | 3;
  scan_order: number;
};

export type LiveDonorScan = {
  alert_id: string;
  hospital_id: string;
  hospital: string;
  blood_type: string;
  requested_units: number;
  started_at: string;
  active: boolean;
  matches: LiveDonorScanMatch[];
  updated_at: string;
  broadcast_to_all?: boolean;
  sent_radius_tiers?: number[];
  auto_send_enabled?: boolean;
  next_tier_deadline_at?: number | null;
  legacy_request_ids?: string[];
};

export const donorScanDurationPerCollegeMs = 6_000;

const donors = loadDemoDonors([
  ...collegeOne,
  ...collegeTwo,
  ...collegeThree,
  ...collegeFour,
  ...collegeFive,
]);

export const demoColleges: CollegeLocation[] = demoCollegesData;
const bloodTypes = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const demoHospitals = loadDemoHospitals(hospitalDirectoryData.hospitals);

function loadDemoDonors(data: unknown[]): DonorRecord[] {
  const parsed = data.map((value, index) => {
    if (!isDonorRecord(value)) throw new Error(`Invalid demo donor at row ${index + 1}.`);
    return value;
  });
  if (new Set(parsed.map(donor => donor.id)).size !== parsed.length) {
    throw new Error("Demo donor IDs must be unique.");
  }
  return parsed;
}

function isDonorRecord(value: unknown): value is DonorRecord {
  if (typeof value !== "object" || value === null) return false;
  const donor = value as Record<string, unknown>;
  return typeof donor.id === "string"
    && typeof donor.name === "string"
    && typeof donor.college === "string"
    && typeof donor.blood_group === "string"
    && (donor.sex === "male" || donor.sex === "female" || donor.sex === "unknown")
    && typeof donor.last_donation_date === "string"
    && typeof donor.consent === "boolean"
    && typeof donor.verified === "boolean"
    && typeof donor.avatar === "string";
}

function isHospitalZone(value: unknown): value is HospitalRecord["zone"] {
  return value === "Central" || value === "East" || value === "West" || value === "South";
}

function loadDemoHospitals(data: unknown[]): HospitalRecord[] {
  const parsed = data.map((value, index) => {
    if (typeof value !== "object" || value === null) {
      throw new Error(`Invalid demo hospital at row ${index + 1}.`);
    }
    const hospital = value as Record<string, unknown>;
    const units = hospital.units;
    if (typeof hospital.id !== "string"
      || typeof hospital.name !== "string"
      || !isHospitalZone(hospital.zone)
      || typeof hospital.area !== "string"
      || typeof hospital.address !== "string"
      || typeof hospital.lat !== "number"
      || typeof hospital.lng !== "number"
      || (units !== undefined && (!Array.isArray(units)
        || units.length !== bloodTypes.length
        || units.some((unit: unknown) => typeof unit !== "number" || !Number.isFinite(unit) || unit < 0)))) {
      throw new Error(`Invalid demo hospital at row ${index + 1}.`);
    }
    const generatedUnits = bloodTypes.map((_, bloodIndex) => ((index + bloodIndex * 2) % 8) + 1);
    return {
      id: hospital.id,
      name: hospital.name,
      zone: hospital.zone,
      area: hospital.area,
      address: hospital.address,
      lat: hospital.lat,
      lng: hospital.lng,
      units: units === undefined ? generatedUnits : units as number[],
    };
  });
  if (new Set(parsed.map(hospital => hospital.id)).size !== parsed.length) {
    throw new Error("Demo hospital IDs must be unique.");
  }
  if (new Set(parsed.map(hospital => hospital.name.trim().toLocaleLowerCase())).size !== parsed.length) {
    throw new Error("Demo hospital names must be unique.");
  }
  return parsed;
}

function getResponseStatus(value: string): DonorResponse["status"] {
  if (value === "accepted" || value === "pending" || value === "declined" || value === "fulfilled") return value;
  throw new Error(`Unsupported seeded donor response status: ${value}`);
}

const initialRecords = {
  donors,
  inventory: demoHospitals.flatMap(hospital =>
    bloodTypes.map((blood_type, index) => ({
      hospital_id: hospital.id,
      hospital_name: hospital.name,
      zone: hospital.zone,
      area: hospital.area,
      address: hospital.address,
      blood_type,
      units: hospital.units[index],
      lat: hospital.lat,
      lng: hospital.lng,
      updated_at: new Date().toISOString(),
    })),
  ),
  auditLogs: initialData.auditLogs,
  responses: initialData.responses.map(response => ({
    id: response.id,
    alert_id: response.alert_id,
    donor_id: response.donor_id,
    status: getResponseStatus(response.status),
    response_time_seconds: response.response_time_seconds,
    distance_km: response.distance_km,
  })),
  emergencies: initialData.emergencies,
  transferRequests: initialData.transferRequests,
  hospitalTransferRequests: [] as HospitalTransferRequest[],
};

type LocalData = typeof initialRecords;
type LocalCollection = keyof LocalData;
type BackendCollection = keyof BackendSnapshot["records"];
type BackendSnapshot = {
  records: Pick<LocalData, "donors" | "auditLogs" | "responses" | "emergencies" | "transferRequests">;
  inventory: InventoryRecord[];
  hospitalTransferRequests: HospitalTransferRequest[];
  liveDonorScan: LiveDonorScan | null;
  corridorStartedAt: number | null;
};

const localDataChangedEvent = "lifelink-local-data-changed";
let localData: LocalData = structuredClone(initialRecords);
let liveDonorScan: LiveDonorScan | null = null;
let corridorStartedAt: number | null = null;
let initialized = false;
let eventController: AbortController | undefined;
let refreshInProgress: Promise<void> | undefined;
let dataGeneration = 0;

function applyBackendSnapshot(snapshot: BackendSnapshot): void {
  localData = {
    ...snapshot.records,
    inventory: snapshot.inventory,
    hospitalTransferRequests: snapshot.hospitalTransferRequests,
  };
  liveDonorScan = snapshot.liveDonorScan;
  corridorStartedAt = snapshot.corridorStartedAt;
  initialized = true;
  Object.keys(localData).forEach(collectionName => notifyLocalDataChanged(collectionName as LocalCollection));
}

function replaceCollection<K extends LocalCollection>(collectionName: K, records: LocalData[K]): void {
  localData = { ...localData, [collectionName]: records };
}

export async function initializeBackendData(): Promise<void> {
  if (initialized) return;
  const generation = dataGeneration;
  await refreshBackendData();
  if (generation !== dataGeneration || !initialized) return;
  eventController?.abort();
  eventController = subscribeToBackend(
    () => void refreshBackendData().catch(error => {
      console.error("Could not refresh data from the backend:", error);
    }),
    () => window.dispatchEvent(new Event("lifelink-session-expired")),
  );
}

export async function refreshBackendData(): Promise<void> {
  if (refreshInProgress) return refreshInProgress;
  const generation = dataGeneration;
  const pending = backendRequest<BackendSnapshot>("/api/snapshot")
    .then(snapshot => {
      if (generation === dataGeneration) applyBackendSnapshot(snapshot);
    })
    .finally(() => {
      if (refreshInProgress === pending) refreshInProgress = undefined;
    });
  refreshInProgress = pending;
  return pending;
}

export function resetBackendData(): void {
  dataGeneration += 1;
  eventController?.abort();
  eventController = undefined;
  refreshInProgress = undefined;
  localData = structuredClone(initialRecords);
  liveDonorScan = null;
  corridorStartedAt = null;
  initialized = false;
}

export function getLocalRecords<K extends LocalCollection>(collectionName: K): LocalData[K] {
  if (!initialized) throw new Error("Backend data has not been initialized.");
  return structuredClone(localData[collectionName]) as LocalData[K];
}

export function saveLocalRecord(
  collectionName: BackendCollection,
  record: Record<string, unknown>,
): Promise<string> {
  const records = getLocalRecords(collectionName) as Record<string, unknown>[];
  if (collectionName === "responses") {
    if (typeof record.alert_id !== "string" || typeof record.donor_id !== "string") {
      throw new Error("Donor responses require an alert ID and donor ID.");
    }
    const existing = records.find(item => item.alert_id === record.alert_id && item.donor_id === record.donor_id);
    if (existing) {
      if (typeof existing.id !== "string") throw new Error("Existing donor response has no ID.");
      return Promise.resolve(existing.id);
    }
  }

  return backendRequest<Record<string, unknown>>(`/api/records/${collectionName}`, {
    method: "POST",
    body: JSON.stringify(record),
  }).then(saved => {
    const currentRecords = localData[collectionName] as Record<string, unknown>[];
    const existingIndex = currentRecords.findIndex(item => item.id === saved.id);
    const nextRecords = existingIndex < 0
      ? [...currentRecords, saved]
      : currentRecords.map((item, index) => index === existingIndex ? saved : item);
    replaceCollection(collectionName, nextRecords as LocalData[typeof collectionName]);
    notifyLocalDataChanged(collectionName);
    if (typeof saved.id !== "string") throw new Error(`Backend returned a ${collectionName} record without an ID.`);
    return saved.id;
  });
}

export function updateLocalRecord(
  collectionName: BackendCollection,
  id: string,
  updates: Record<string, unknown>,
): Promise<void> {
  const records = getLocalRecords(collectionName) as Record<string, unknown>[];
  const index = records.findIndex(record => record.id === id);
  if (index < 0) throw new Error(`Local record ${id} was not found in ${collectionName}.`);
  return backendRequest<Record<string, unknown>>(`/api/records/${collectionName}/${encodeURIComponent(id)}`, {
    method: "PATCH",
    body: JSON.stringify(updates),
  }).then(updated => {
    const currentRecords = localData[collectionName] as Record<string, unknown>[];
    const currentIndex = currentRecords.findIndex(record => record.id === id);
    if (currentIndex < 0) {
      return refreshBackendData();
    }
    const nextRecords = currentRecords.map((record, index) => index === currentIndex ? updated : record);
    replaceCollection(collectionName, nextRecords as LocalData[typeof collectionName]);
    notifyLocalDataChanged(collectionName);
  });
}

function notifyLocalDataChanged(collectionName: LocalCollection) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(localDataChangedEvent, { detail: { collectionName } }));
  }
}

export function getHospitalTransferRequests(): HospitalTransferRequest[] {
  const records = getLocalRecords("hospitalTransferRequests");
  if (!records.every(isHospitalTransferRequest)) {
    throw new Error("Invalid local hospital transfer request data.");
  }
  return records;
}

function isHospitalTransferRequest(value: unknown): value is HospitalTransferRequest {
  if (typeof value !== "object" || value === null) return false;
  const request = value as Record<string, unknown>;
  return typeof request.id === "string"
    && typeof request.requestingHospitalId === "string"
    && typeof request.requestingHospitalName === "string"
    && typeof request.bloodGroup === "string"
    && Number.isInteger(request.unitsNeeded)
    && Number.isInteger(request.unitsReceived)
    && (request.status === "pending_admin"
      || request.status === "awaiting_response"
      || request.status === "accepted"
      || request.status === "fulfilled"
      || request.status === "unavailable")
    && Number.isInteger(request.radiusTier)
    && Array.isArray(request.attempts)
    && request.attempts.every(isHospitalTransferAttempt)
    && typeof request.createdAt === "string"
    && typeof request.updatedAt === "string";
}

function isHospitalTransferAttempt(value: unknown): value is HospitalTransferAttempt {
  if (typeof value !== "object" || value === null) return false;
  const attempt = value as Record<string, unknown>;
  return typeof attempt.id === "string"
    && typeof attempt.recipientHospitalId === "string"
    && typeof attempt.recipientHospitalName === "string"
    && typeof attempt.distanceKm === "number"
    && Number.isFinite(attempt.distanceKm)
    && (attempt.status === "pending"
      || attempt.status === "accepted"
      || attempt.status === "declined"
      || attempt.status === "timed_out"
      || attempt.status === "received")
    && typeof attempt.sentAt === "string"
    && typeof attempt.responseDeadlineAt === "string";
}

export function getLiveDonorScan(): LiveDonorScan | null {
  return liveDonorScan ? structuredClone(liveDonorScan) : null;
}

function isLiveDonorScan(value: unknown): value is LiveDonorScan {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const scan = value as Record<string, unknown>;
  const validMatches = Array.isArray(scan.matches)
    && scan.matches.every(isLiveDonorScanMatch);
  return typeof scan.alert_id === "string"
    && typeof scan.hospital_id === "string"
    && typeof scan.hospital === "string"
    && typeof scan.blood_type === "string"
    && typeof scan.requested_units === "number"
    && Number.isInteger(scan.requested_units)
    && typeof scan.started_at === "string"
    && Number.isFinite(new Date(scan.started_at).getTime())
    && typeof scan.active === "boolean"
    && typeof scan.updated_at === "string"
    && (scan.auto_send_enabled === undefined || typeof scan.auto_send_enabled === "boolean")
    && (scan.next_tier_deadline_at === undefined
      || scan.next_tier_deadline_at === null
      || (typeof scan.next_tier_deadline_at === "number" && Number.isFinite(scan.next_tier_deadline_at)))
    && (scan.legacy_request_ids === undefined
      || (Array.isArray(scan.legacy_request_ids) && scan.legacy_request_ids.every(id => typeof id === "string")))
    && validMatches;
}

function isLiveDonorScanMatch(value: unknown): value is LiveDonorScanMatch {
  if (typeof value !== "object" || value === null) return false;
  const match = value as Record<string, unknown>;
  return typeof match.donor_id === "string"
    && typeof match.distance_km === "number"
    && Number.isFinite(match.distance_km)
    && typeof match.scan_order === "number"
    && Number.isInteger(match.scan_order)
    && (match.radius_tier === 1 || match.radius_tier === 2 || match.radius_tier === 3);
}

export async function saveLiveDonorScan(scan: Omit<LiveDonorScan, "updated_at">): Promise<void> {
  const saved = await backendRequest<LiveDonorScan>("/api/live-donor-scan", {
    method: "PUT",
    body: JSON.stringify({
      ...scan,
      updated_at: new Date().toISOString(),
    }),
  });
  if (!isLiveDonorScan(saved)) throw new Error("Backend returned invalid live donor scan data.");
  liveDonorScan = saved;
  notifyLocalDataChanged("auditLogs");
}

export async function clearLiveDonorScan(alertId?: string): Promise<void> {
  if (alertId && getLiveDonorScan()?.alert_id !== alertId) return;
  await backendRequest<void>("/api/live-donor-scan", {
    method: "DELETE",
    body: JSON.stringify({ ...(alertId ? { alertId } : {}) }),
  });
  liveDonorScan = null;
  notifyLocalDataChanged("auditLogs");
}

export function isDonorEligible(donor: Pick<DonorRecord, "consent" | "sex" | "last_donation_date">, now = new Date()): boolean {
  if (!donor.consent) return false;
  if (!donor.last_donation_date) return true;
  const lastDonation = new Date(donor.last_donation_date);
  if (Number.isNaN(lastDonation.getTime())) return false;

  const daysSinceDonation = Math.floor((now.getTime() - lastDonation.getTime()) / 86_400_000);
  const requiredDays = donor.sex === "female" ? 120 : 90;
  return daysSinceDonation >= requiredDays;
}

export function getDemoHospitals(): HospitalRecord[] {
  return structuredClone(demoHospitals);
}

function distanceBetweenCoordinates(
  first: Pick<HospitalRecord, "lat" | "lng">,
  second: Pick<HospitalRecord, "lat" | "lng">,
): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDifference = toRadians(second.lat - first.lat);
  const longitudeDifference = toRadians(second.lng - first.lng);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(toRadians(first.lat)) * Math.cos(toRadians(second.lat))
    * Math.sin(longitudeDifference / 2) ** 2;
  return Number((6_371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))).toFixed(2));
}

export function getDonorDistanceKm(donor: DonorRecord, hospital: Pick<HospitalRecord, "id" | "lat" | "lng">): number {
  if (typeof donor.lat === "number" && typeof donor.lng === "number") {
    return distanceBetweenCoordinates({ lat: donor.lat, lng: donor.lng }, hospital);
  }
  if (donor.hospital_id) {
    const donorHospital = demoHospitals.find(item => item.id === donor.hospital_id);
    if (!donorHospital) throw new Error(`No location is configured for hospital ${donor.hospital_id}.`);
    return distanceBetweenCoordinates(donorHospital, hospital);
  }
  const college = demoColleges.find(item => item.name === donor.college);
  if (!college) throw new Error(`No location is configured for ${donor.college}.`);
  return distanceBetweenCoordinates(college, hospital);
}

export const coimbatoreAreas = [...new Set(
  hospitalDirectoryData.hospitals.map(hospital => hospital.area),
)].sort((first, second) => first.localeCompare(second));

export function getHospitalDistanceKm(
  first: Pick<HospitalRecord, "lat" | "lng">,
  second: Pick<HospitalRecord, "lat" | "lng">,
): number {
  const toRadians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDifference = toRadians(second.lat - first.lat);
  const longitudeDifference = toRadians(second.lng - first.lng);
  const haversine = Math.sin(latitudeDifference / 2) ** 2
    + Math.cos(toRadians(first.lat)) * Math.cos(toRadians(second.lat))
    * Math.sin(longitudeDifference / 2) ** 2;
  return Number((6_371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine))).toFixed(2));
}

export async function startCorridorSimulation(reset = true): Promise<number> {
  const result = await backendRequest<{ startedAt: number }>("/api/corridor/start", {
    method: "POST",
    body: JSON.stringify({ reset }),
  });
  corridorStartedAt = result.startedAt;
  notifyLocalDataChanged("emergencies");
  return result.startedAt;
}

export function getCorridorSimulationStartedAt(): number | null {
  return corridorStartedAt;
}

export async function stopCorridorSimulation(): Promise<void> {
  await backendRequest<void>("/api/corridor/stop", { method: "POST", body: JSON.stringify({}) });
  corridorStartedAt = null;
  notifyLocalDataChanged("emergencies");
}

export function loadInitialInventory(): InventoryRecord[] {
  return getLocalRecords("inventory") as InventoryRecord[];
}
