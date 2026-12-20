import { backendRequest } from "@/lib/backend";
import {
  getHospitalTransferRequests,
  type HospitalRecord,
  type HospitalTransferAttempt,
  type HospitalTransferRequest,
} from "@/lib/localData";

export const hospitalRequestResponseWindowMs = 5 * 60 * 1000;
export const hospitalRequestRadiusTiersKm = [5, 10, 15] as const;
export const demoAmbulanceSpeedKmh = 30;
const minimumHospitalDeliveryEtaMinutes = 30;

export async function createHospitalTransferRequest(
  requestingHospital: HospitalRecord,
  bloodGroup: string,
  unitsNeeded: number,
): Promise<{
  id: string;
  status: "awaiting_response" | "unavailable";
  radiusTier: number;
  recipientHospitalName: string | null;
}> {
  return backendRequest<{
    id: string;
    status: "awaiting_response" | "unavailable";
    radiusTier: number;
    recipientHospitalName: string | null;
  }>("/api/hospital-transfer-requests", {
    method: "POST",
    body: JSON.stringify({
      hospitalId: requestingHospital.id,
      bloodGroup,
      unitsNeeded,
    }),
  });
}

export async function dispatchNextHospitalRecipient(requestId: string): Promise<void> {
  await backendRequest<void>(`/api/hospital-transfer-requests/${encodeURIComponent(requestId)}/dispatch`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function dispatchAllHospitalRecipients(requestId: string): Promise<void> {
  await backendRequest<void>(`/api/hospital-transfer-requests/${encodeURIComponent(requestId)}/dispatch-all`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function recordHospitalRecipientResponse(
  requestId: string,
  recipientHospitalId: string,
  decision: "accepted" | "declined",
  offeredUnits?: number,
): Promise<void> {
  await backendRequest<void>(`/api/hospital-transfer-requests/${encodeURIComponent(requestId)}/response`, {
    method: "POST",
    body: JSON.stringify({
      hospitalId: recipientHospitalId,
      decision,
      ...(offeredUnits === undefined ? {} : { offeredUnits }),
    }),
  });
}

export async function confirmHospitalTransferReceived(
  requestId: string,
  requestingHospitalId: string,
): Promise<void> {
  const request = getHospitalTransferRequests().find(item => item.id === requestId);
  const currentAttempt = request ? getCurrentHospitalTransferAttempt(request) : undefined;
  if (!currentAttempt?.offeredUnits) {
    throw new Error("There is no accepted hospital delivery to confirm for this request.");
  }
  await backendRequest<void>(`/api/hospital-transfer-requests/${encodeURIComponent(requestId)}/received`, {
    method: "POST",
    body: JSON.stringify({
      hospitalId: requestingHospitalId,
    }),
  });
}

export function getCurrentHospitalTransferAttempt(
  request: HospitalTransferRequest,
): HospitalTransferAttempt | undefined {
  if (request.status === "accepted") {
    return request.attempts.find(attempt => attempt.status === "accepted")
      ?? request.attempts[request.attempts.length - 1];
  }
  if (request.status === "fulfilled") {
    return request.attempts.find(attempt => attempt.status === "received")
      ?? request.attempts[request.attempts.length - 1];
  }
  return request.attempts[request.attempts.length - 1];
}

export function getHospitalTransferAttemptForHospital(
  request: HospitalTransferRequest,
  hospitalId: string,
): HospitalTransferAttempt | undefined {
  return request.attempts.find(attempt =>
    attempt.recipientHospitalId === hospitalId
    && (attempt.status === "pending" || attempt.status === "accepted")
  );
}

export function getHospitalEtaMinutes(attempt: HospitalTransferAttempt): number | null {
  if (attempt.status !== "accepted" || !attempt.etaMinutes) return null;
  return Math.max(minimumHospitalDeliveryEtaMinutes, attempt.etaMinutes);
}

export function getHospitalEtaRemainingSeconds(attempt: HospitalTransferAttempt, now = Date.now()): number | null {
  const etaMinutes = getHospitalEtaMinutes(attempt);
  if (!attempt.etaStartedAt || etaMinutes === null) return null;
  const etaEndsAt = new Date(attempt.etaStartedAt).getTime() + etaMinutes * 60_000;
  return Math.max(0, Math.floor((etaEndsAt - now) / 1_000));
}

export function formatCountdown(totalSeconds: number): string {
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
