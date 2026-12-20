export const appCollections = [
  "donors",
  "auditLogs",
  "responses",
  "emergencies",
  "transferRequests",
  "collegeRequests",
] as const;

export type AppCollection = (typeof appCollections)[number];
export type JsonRecord = Record<string, unknown>;

export const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"] as const;

export type HospitalTransferAttempt = {
  id: string;
  recipientHospitalId: string;
  recipientHospitalName: string;
  distanceKm: number;
  status: "pending" | "accepted" | "declined" | "timed_out" | "received";
  sentAt: string;
  responseDeadlineAt: string;
  offeredUnits?: number;
  etaMinutes?: number;
  etaStartedAt?: string;
  receivedAt?: string;
  respondedAt?: string;
};

export type HospitalTransferRequest = {
  id: string;
  requestingHospitalId: string;
  requestingHospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  unitsReceived: number;
  status: "pending_admin" | "awaiting_response" | "accepted" | "fulfilled" | "unavailable";
  radiusTier: 0 | 1 | 2 | 3;
  attempts: HospitalTransferAttempt[];
  createdAt: string;
  updatedAt: string;
};

export type BackendSnapshot = {
  records: Record<AppCollection, JsonRecord[]>;
  inventory: JsonRecord[];
  hospitalTransferRequests: HospitalTransferRequest[];
  liveDonorScan: JsonRecord | null;
  corridorStartedAt: number | null;
};
