import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CheckCircle2, ChevronDown, Send, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useNavigate } from "react-router-dom";
import DonorScanner from "@/components/DonorScanner";
import { backendRequest } from "@/lib/backend";
import {
  clearLiveDonorScan,
  getDemoHospitals,
  getLiveDonorScan,
  getLocalRecords,
  refreshBackendData,
  saveLiveDonorScan,
  type AuditRecord,
  type DonorRecord,
  type DonorResponse,
  type LiveDonorScan,
} from "@/lib/localData";
import {
  buildDonorScanRecords,
  expandedDonorRadiusKm,
  getAlertCandidates,
  initialDonorRadiusKm,
  type DonorScanRecord,
} from "@/lib/donorMatching";
import { toast } from "sonner";
import { formatCountdown } from "@/lib/hospitalTransfers";

const demoHospitals = getDemoHospitals();
const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const collegeRequestTiers = [
  { id: 1, range: "0–5 km", colleges: ["Rathinam", "Karpagam"] },
  { id: 2, range: "5–10 km", colleges: ["Christ King", "Hindusthan"] },
  { id: 3, range: "10–20 km", colleges: ["SNS"] },
] as const;
const collegeDisplayNames: Record<string, string> = {
  "Demo College 1": "Rathinam",
  "Demo College 2": "Karpagam",
  "Demo College 3": "Hindusthan",
  "Demo College 4": "SNS",
  "Demo College 5": "Christ King",
};
const radiusTiers = [
  { id: 1, radiusKm: initialDonorRadiusKm, label: "Nearest", range: `0–${initialDonorRadiusKm} km` },
  { id: 2, radiusKm: 10, label: "Middle range", range: `${initialDonorRadiusKm}–10 km` },
  { id: 3, radiusKm: expandedDonorRadiusKm, label: "Wider range", range: `10–${expandedDonorRadiusKm} km` },
] as const;
const initialVisibleDonorsPerCollege = 20;

type Props = {
  defaultHospitalId?: string;
  emergencyBloodGroup?: string;
  emergencyControl?: ReactNode;
  emergencyStatus?: ReactNode;
  emergencyTrigger?: number;
};

type ScanJob = {
  alertId: string;
  hospitalName: string;
  hospitalId: string;
  bloodGroup: string;
  requestedUnits: number;
  performedAt: string;
  records: DonorScanRecord[];
  candidates: DonorScanRecord[];
  expandedCandidates: DonorScanRecord[];
};

type ScanResults = {
  alertId: string;
  requestIds?: string[];
  hospitalId: string;
  hospitalName: string;
  bloodGroup: string;
  requestedUnits: number;
  scannedAt: string;
  records: DonorScanRecord[];
};

type HospitalCollegeRequest = {
  id: string;
  groupId?: string;
  collegeName: string;
  hospitalId: string;
  hospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  status: "pending" | "sent" | "fulfilled";
  createdAt: string;
  fulfilledStudents?: Array<{ id: string; name: string }>;
};

function getTierRecords(records: DonorScanRecord[], tierId: number) {
  const tier = radiusTiers.find(item => item.id === tierId);
  if (!tier) return [];
  const lowerRadiusKm = tierId === 1 ? 0 : radiusTiers[tierId - 2].radiusKm;
  return records.filter(record =>
    record.bloodGroupMatches
    && record.eligible
    && record.distanceKm <= tier.radiusKm
    && (tierId === 1 || record.distanceKm > lowerRadiusKm)
  );
}

function groupByCollege(records: DonorScanRecord[]) {
  return Array.from(
    records.reduce((groups, record) => {
      const collegeName = record.donor.college_name ?? record.donor.college;
      const groupName = collegeDisplayNames[collegeName] ?? record.donor.area ?? collegeName;
      const current = groups.get(groupName) ?? [];
      current.push(record);
      groups.set(groupName, current);
      return groups;
    }, new Map<string, DonorScanRecord[]>()),
  ).sort(([first], [second]) => first.localeCompare(second));
}

function getReceivedUnitCount(responses: DonorResponse[], alertId: string) {
  return new Set(
    responses
      .filter(response => response.alert_id === alertId && response.status === "fulfilled")
      .map(response => response.donor_id),
  ).size;
}

function getLiveRadiusTier(distanceKm: number): 1 | 2 | 3 {
  if (distanceKm <= initialDonorRadiusKm) return 1;
  return distanceKm <= 10 ? 2 : 3;
}

function buildLiveScanMatches(records: DonorScanRecord[], candidates: DonorScanRecord[]): LiveDonorScan["matches"] {
  const scanOrderByDonorId = new Map<string, number>();
  let scanOrder = 0;
  const getGroupName = (record: DonorScanRecord) => {
    const collegeName = record.donor.college_name ?? record.donor.college;
    return collegeDisplayNames[collegeName] ?? record.donor.area ?? collegeName;
  };
  [...new Set(records.map(getGroupName))].sort().forEach(group => {
    records
      .filter(record => getGroupName(record) === group)
      .forEach(record => {
        scanOrderByDonorId.set(record.donor.id, scanOrder);
        scanOrder += 1;
      });
  });
  return candidates.flatMap(candidate => {
    const candidateOrder = scanOrderByDonorId.get(candidate.donor.id);
    return candidateOrder === undefined ? [] : [{
      donor_id: candidate.donor.id,
      distance_km: candidate.distanceKm,
      radius_tier: getLiveRadiusTier(candidate.distanceKm),
      scan_order: candidateOrder,
    }];
  });
}

function RadiusRadar({ active, hasResponse }: { active: boolean; hasResponse: boolean }) {
  return (
    <div className={`radius-radar ${active ? "radius-radar-running" : ""}`} aria-hidden="true">
      <span className="radius-radar-ring radius-radar-ring-outer" />
      <span className="radius-radar-ring radius-radar-ring-middle" />
      <span className="radius-radar-ring radius-radar-ring-inner" />
      <span className="radius-radar-cross radius-radar-cross-horizontal" />
      <span className="radius-radar-cross radius-radar-cross-vertical" />
      <span className="radius-radar-sweep" />
      <span className="radius-radar-contact radius-radar-contact-one" />
      <span className="radius-radar-contact radius-radar-contact-two" />
      {hasResponse && <span className="radius-radar-response" />}
      <span className="radius-radar-center" />
    </div>
  );
}

export default function DonorRequestFlow({
  defaultHospitalId,
  emergencyBloodGroup = "B-",
  emergencyControl,
  emergencyStatus,
  emergencyTrigger = 0,
}: Props) {
  const navigate = useNavigate();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [startingScan, setStartingScan] = useState(false);
  const [hospitalId, setHospitalId] = useState(defaultHospitalId ?? "");
  const [bloodGroup, setBloodGroup] = useState("");
  const [unitsNeeded, setUnitsNeeded] = useState("1");
  const [donorResponses, setDonorResponses] = useState<DonorResponse[]>([]);
  const [hospitalCollegeRequests, setHospitalCollegeRequests] = useState<HospitalCollegeRequest[]>([]);
  const [scanJob, setScanJob] = useState<ScanJob | null>(null);
  const [scanResults, setScanResults] = useState<ScanResults | null>(null);
  const [expandedTier, setExpandedTier] = useState<number | null>(null);
  const [resettingRadius, setResettingRadius] = useState(false);
  const [receivingCollegeRequestId, setReceivingCollegeRequestId] = useState<string | null>(null);
  const [collegeRequestsExpanded, setCollegeRequestsExpanded] = useState(true);
  const [activeRadiusTiers, setActiveRadiusTiers] = useState<number[]>([1]);
  const [expandedCollegeLists, setExpandedCollegeLists] = useState<Record<string, boolean>>({});
  const [sentTiers, setSentTiers] = useState<Record<number, boolean>>({});
  const [scanMode, setScanMode] = useState<"radius" | "college">("radius");
  const [autoSendEnabled, setAutoSendEnabled] = useState(false);
  const [nextTierDeadlineAt, setNextTierDeadlineAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const completedAlertIds = useRef(new Set<string>());
  const autoSendInProgress = useRef(false);

  const loadHospitalCollegeRequests = useCallback(async () => {
    if (!defaultHospitalId) return;
    try {
      setHospitalCollegeRequests(
        await backendRequest<HospitalCollegeRequest[]>("/api/hospital-college-requests"),
      );
    } catch (error) {
      console.error("Could not load hospital College requests:", error);
      toast.error(error instanceof Error ? error.message : "Could not load College request status.");
    }
  }, [defaultHospitalId]);

  useEffect(() => {
    if (!defaultHospitalId) return;
    void loadHospitalCollegeRequests();
    const refreshRequests = (event: Event) => {
      const collectionName = (event as CustomEvent<{ collectionName?: unknown }>).detail?.collectionName;
      if (collectionName === "collegeRequests" || collectionName === "responses") {
        void loadHospitalCollegeRequests();
      }
    };
    window.addEventListener("lifelink-local-data-changed", refreshRequests);
    window.addEventListener("focus", loadHospitalCollegeRequests);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refreshRequests);
      window.removeEventListener("focus", loadHospitalCollegeRequests);
    };
  }, [defaultHospitalId, loadHospitalCollegeRequests]);

  const donors = useMemo(
    () => (getLocalRecords("donors") as DonorRecord[])
      .filter(donor => !defaultHospitalId || donor.hospital_id === defaultHospitalId),
    [defaultHospitalId],
  );
  const patientAndCommonDonors = useMemo(
    () => donors.filter(donor => donor.registration_type !== "student"),
    [donors],
  );
  const patDonors = useMemo(
    () => patientAndCommonDonors.filter(donor => donor.registration_type === "hospital"),
    [patientAndCommonDonors],
  );
  const activeEmergencyDonors = useMemo(
    () => emergencyTrigger > 0
      ? patDonors
      : defaultHospitalId
        ? []
        : patientAndCommonDonors,
    [defaultHospitalId, emergencyTrigger, patDonors, patientAndCommonDonors],
  );
  const consentedDonorCount = patientAndCommonDonors.filter(donor => donor.verified && donor.consent).length;
  const hospital = demoHospitals.find(item => item.id === hospitalId);
  const currentCollegeRequests = useMemo(
    () => {
      if (!scanResults || scanMode !== "college") return [];
      const groupedRequests = hospitalCollegeRequests.filter(request => request.groupId === scanResults.alertId);
      const linkedRequests = hospitalCollegeRequests.filter(request => scanResults.requestIds?.includes(request.id));
      if (groupedRequests.length > 0 || linkedRequests.length > 0) {
        return [...new Map([...groupedRequests, ...linkedRequests].map(request => [request.id, request])).values()];
      }
      const startedAt = new Date(scanResults.scannedAt).getTime();
      return hospitalCollegeRequests.filter(request => {
        const requestCreatedAt = new Date(request.createdAt).getTime();
        return !request.groupId
          && request.hospitalId === scanResults.hospitalId
          && request.bloodGroup === scanResults.bloodGroup
          && request.unitsNeeded === scanResults.requestedUnits
          && Number.isFinite(requestCreatedAt)
          && Math.abs(requestCreatedAt - startedAt) <= 90_000;
      });
    },
    [hospitalCollegeRequests, scanMode, scanResults],
  );
  const fulfilledCollegeHistory = useMemo(
    () => hospitalCollegeRequests.filter(request =>
      (request.fulfilledStudents?.length ?? 0) >= request.unitsNeeded
    ),
    [hospitalCollegeRequests],
  );
  const fulfilledCurrentCollegeRequests = useMemo(
    () => currentCollegeRequests.filter(request =>
      (request.fulfilledStudents?.length ?? 0) >= request.unitsNeeded
    ),
    [currentCollegeRequests],
  );
  const fulfilledUnits = useMemo(() => {
    if (!scanResults) return 0;
    if (scanMode !== "college") return getReceivedUnitCount(donorResponses, scanResults.alertId);
    const requestIds = new Set(currentCollegeRequests.map(request => request.id));
    const receivedDonors = new Set(
      donorResponses
        .filter(response => requestIds.has(response.alert_id) && response.status === "fulfilled")
        .map(response => response.donor_id),
    );
    return Math.min(scanResults.requestedUnits, receivedDonors.size);
  }, [currentCollegeRequests, donorResponses, scanMode, scanResults]);
  const remainingUnits = scanResults ? Math.max(0, scanResults.requestedUnits - fulfilledUnits) : 0;
  const hasSentTier = Object.values(sentTiers).some(Boolean);
  const records = useMemo(
    () => hospital && bloodGroup ? buildDonorScanRecords(activeEmergencyDonors, hospital, bloodGroup) : [],
    [bloodGroup, activeEmergencyDonors, hospital],
  );
  const candidates = useMemo(() => getAlertCandidates(records, initialDonorRadiusKm), [records]);
  const expandedCandidates = useMemo(() => getAlertCandidates(records, expandedDonorRadiusKm), [records]);
  const tierRecords = useMemo(
    () => {
      if (!scanResults) return [];
      if (scanMode === "college") {
        return collegeRequestTiers.map(tier => ({
          ...tier,
          label: tier.colleges.join(" + "),
          collegeNames: tier.colleges,
          collegeCount: tier.colleges.length,
          records: [] as DonorScanRecord[],
        }));
      }
      return radiusTiers.map(tier => ({
        ...tier,
        collegeNames: [] as string[],
        collegeCount: 0,
        records: getTierRecords(scanResults.records, tier.id),
      }));
    },
    [scanMode, scanResults],
  );
  const responseDonorIds = useMemo(
    () => new Set(
      donorResponses
        .filter(response => response.alert_id === scanResults?.alertId && response.status !== "pending")
        .map(response => response.donor_id),
    ),
    [donorResponses, scanResults?.alertId],
  );
  const acceptedResponseExists = useMemo(
    () => {
      if (!scanResults) return false;
      const requestIds = scanMode === "college"
        ? new Set(currentCollegeRequests.map(request => request.id))
        : new Set([scanResults.alertId]);
      return donorResponses.some(response =>
        requestIds.has(response.alert_id) && response.status === "accepted"
      );
    },
    [currentCollegeRequests, donorResponses, scanMode, scanResults],
  );

  useEffect(() => {
    if (!autoSendEnabled || !nextTierDeadlineAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, [autoSendEnabled, nextTierDeadlineAt]);

  useEffect(() => {
    if (!scanResults || (!acceptedResponseExists && remainingUnits > 0)) return;
    setAutoSendEnabled(false);
    setNextTierDeadlineAt(null);
    const savedScan = getLiveDonorScan();
    if (savedScan?.alert_id === scanResults.alertId
      && (savedScan.auto_send_enabled || savedScan.next_tier_deadline_at)) {
      void saveLiveDonorScan({
        ...savedScan,
        auto_send_enabled: false,
        next_tier_deadline_at: null,
      }).catch(error => {
        console.error("Could not stop persisted radius escalation:", error);
        toast.error("The request is complete, but its saved escalation timer could not be cleared.");
      });
    }
  }, [acceptedResponseExists, remainingUnits, scanResults]);

  useEffect(() => {
    if (defaultHospitalId) setHospitalId(defaultHospitalId);
  }, [defaultHospitalId]);

  useEffect(() => {
    const refreshResponses = () => {
      try {
        setDonorResponses(getLocalRecords("responses") as DonorResponse[]);
      } catch (error) {
        console.error("Could not refresh local donor responses:", error);
        toast.error("Could not refresh donor responses.");
      }
    };
    refreshResponses();
    window.addEventListener("storage", refreshResponses);
    window.addEventListener("lifelink-local-data-changed", refreshResponses);
    window.addEventListener("focus", refreshResponses);
    return () => {
      window.removeEventListener("storage", refreshResponses);
      window.removeEventListener("lifelink-local-data-changed", refreshResponses);
      window.removeEventListener("focus", refreshResponses);
    };
  }, []);

  useEffect(() => {
    try {
      const savedScan = getLiveDonorScan();
      if (savedScan) {
        const savedHospital = demoHospitals.find(item => item.id === savedScan.hospital_id);
        if (!savedHospital) throw new Error(`Saved donor scan references unknown hospital ${savedScan.hospital_id}.`);
        const restoredScanMode = defaultHospitalId && !savedScan.broadcast_to_all ? "college" : "radius";
        const scanRecords = buildDonorScanRecords(
          restoredScanMode === "college" ? [] : savedScan.broadcast_to_all ? patDonors : patientAndCommonDonors,
          savedHospital,
          savedScan.blood_type,
        );
        const scanCandidates = getAlertCandidates(scanRecords, initialDonorRadiusKm);
        const expandedScanCandidates = getAlertCandidates(scanRecords, expandedDonorRadiusKm);
        const existingAudit = (getLocalRecords("auditLogs") as AuditRecord[]).find(record =>
          record.alert_id === savedScan.alert_id && record.action === "donor_request_recorded"
        );
        const sentRadiusTiers = Array.isArray(savedScan.sent_radius_tiers)
          ? savedScan.sent_radius_tiers.filter((tierId): tierId is number =>
              Number.isInteger(tierId) && radiusTiers.some(tier => tier.id === tierId)
            )
          : existingAudit?.radius_tiers_sent ?? [];
        const scanResult = {
          alertId: savedScan.alert_id,
          ...(savedScan.legacy_request_ids?.length ? { requestIds: savedScan.legacy_request_ids } : {}),
          hospitalId: savedHospital.id,
          hospitalName: savedHospital.name,
          bloodGroup: savedScan.blood_type,
          requestedUnits: savedScan.requested_units,
          scannedAt: savedScan.updated_at,
          records: scanRecords,
        };
        if (savedScan.active && restoredScanMode !== "college") {
          setScanJob({
            alertId: savedScan.alert_id,
            hospitalName: savedHospital.name,
            hospitalId: savedHospital.id,
            bloodGroup: savedScan.blood_type,
            requestedUnits: savedScan.requested_units,
            performedAt: savedScan.started_at,
            records: scanRecords,
            candidates: scanCandidates,
            expandedCandidates: expandedScanCandidates,
          });
          setScanResults(null);
          setDialogOpen(false);
        } else {
          setScanJob(null);
          setScanResults(scanResult);
          setDialogOpen(false);
        }
        setSentTiers(Object.fromEntries(
          sentRadiusTiers.filter(tierId => radiusTiers.some(tier => tier.id === tierId)).map(tierId => [tierId, true]),
        ));
        setScanMode(restoredScanMode);
        setActiveRadiusTiers(sentRadiusTiers.length ? sentRadiusTiers : [1]);
        setAutoSendEnabled(savedScan.auto_send_enabled ?? false);
        setNextTierDeadlineAt(savedScan.next_tier_deadline_at ?? null);
        setHospitalId(savedHospital.id);
        setBloodGroup(savedScan.blood_type);
        setUnitsNeeded(String(savedScan.requested_units));
        return;
      }

      const responses = getLocalRecords("responses") as DonorResponse[];
      const openRequest = (getLocalRecords("auditLogs") as AuditRecord[])
        .filter(record =>
          record.action === "donor_request_recorded"
          && record.alert_id
          && record.blood_type
          && record.hospital
          && Number.isInteger(record.requested_units)
          && (record.requested_units ?? 0) > 0
        )
        .sort((first, second) => second.performed_at.localeCompare(first.performed_at))
        .find(record =>
          getReceivedUnitCount(responses, record.alert_id ?? "") < (record.requested_units ?? 0)
        );
      if (!openRequest?.alert_id || !openRequest.blood_type || !openRequest.hospital || !openRequest.requested_units) {
        if (defaultHospitalId) {
          void backendRequest<HospitalCollegeRequest[]>("/api/hospital-college-requests")
            .then(async requests => {
              if (getLiveDonorScan()) return;
              const latestRequest = requests
                .filter(request => request.status !== "fulfilled")
                .sort((first, second) => second.createdAt.localeCompare(first.createdAt))[0];
              if (!latestRequest) return;
              const groupId = latestRequest.groupId ?? latestRequest.id;
              const sameGroup = latestRequest.groupId
                ? requests.filter(request => request.groupId === latestRequest.groupId)
                : requests.filter(request => {
                    const createdAt = new Date(request.createdAt).getTime();
                    const latestCreatedAt = new Date(latestRequest.createdAt).getTime();
                    return !request.groupId
                      && request.hospitalId === latestRequest.hospitalId
                      && request.bloodGroup === latestRequest.bloodGroup
                      && request.unitsNeeded === latestRequest.unitsNeeded
                      && Number.isFinite(createdAt)
                      && Math.abs(createdAt - latestCreatedAt) <= 90_000;
                  });
              const savedHospital = demoHospitals.find(item => item.id === latestRequest.hospitalId);
              if (!savedHospital || sameGroup.length === 0) return;
              const sentTierIds = collegeRequestTiers
                .filter(tier => sameGroup.some(request => tier.colleges.includes(request.collegeName)))
                .map(tier => tier.id);
              const legacyRequestIds = sameGroup
                .filter(request => !request.groupId)
                .map(request => request.id);
              await saveLiveDonorScan({
                alert_id: groupId,
                hospital_id: savedHospital.id,
                hospital: savedHospital.name,
                blood_type: latestRequest.bloodGroup,
                requested_units: latestRequest.unitsNeeded,
                started_at: latestRequest.createdAt,
                active: false,
                matches: [],
                sent_radius_tiers: sentTierIds,
                auto_send_enabled: false,
                next_tier_deadline_at: null,
                ...(legacyRequestIds.length ? { legacy_request_ids: legacyRequestIds } : {}),
              });
              const requestIds = legacyRequestIds;
              setHospitalCollegeRequests(requests);
              setScanResults({
                alertId: groupId,
                ...(requestIds.length ? { requestIds } : {}),
                hospitalId: savedHospital.id,
                hospitalName: savedHospital.name,
                bloodGroup: latestRequest.bloodGroup,
                requestedUnits: latestRequest.unitsNeeded,
                scannedAt: latestRequest.createdAt,
                records: [],
              });
              setScanMode("college");
              setSentTiers(Object.fromEntries(sentTierIds.map(tierId => [tierId, true])));
              setActiveRadiusTiers(sentTierIds.length ? sentTierIds : [1]);
              setHospitalId(savedHospital.id);
              setBloodGroup(latestRequest.bloodGroup);
              setUnitsNeeded(String(latestRequest.unitsNeeded));
            })
            .catch(error => {
              console.error("Could not restore the outstanding College request:", error);
              toast.error("Could not restore the outstanding College request.");
            });
        }
        return;
      }

      const savedHospital = demoHospitals.find(item => item.name === openRequest.hospital);
      if (!savedHospital) return;

      const sentRadiusTiers = openRequest.radius_tiers_sent ?? [];
      setScanResults({
        alertId: openRequest.alert_id,
        hospitalId: savedHospital.id,
        hospitalName: savedHospital.name,
        bloodGroup: openRequest.blood_type,
        requestedUnits: openRequest.requested_units,
        scannedAt: openRequest.performed_at,
        records: buildDonorScanRecords(
          defaultHospitalId && !openRequest.broadcast_to_all ? [] : openRequest.broadcast_to_all ? patDonors : patientAndCommonDonors,
          savedHospital,
          openRequest.blood_type,
        ),
      });
      setSentTiers(Object.fromEntries(
        sentRadiusTiers.filter(tierId => radiusTiers.some(tier => tier.id === tierId)).map(tierId => [tierId, true]),
      ));
      setActiveRadiusTiers(sentRadiusTiers.length ? sentRadiusTiers : [1]);
      setScanMode(defaultHospitalId && !openRequest.broadcast_to_all ? "college" : "radius");
      setHospitalId(savedHospital.id);
      setBloodGroup(openRequest.blood_type);
      setUnitsNeeded(String(openRequest.requested_units));
    } catch (error) {
      console.error("Could not restore the open local donor request:", error);
      toast.error("Could not restore the open donor request.");
    }
  }, [defaultHospitalId, patDonors, patientAndCommonDonors]);

  const startScanForValues = useCallback(async (
    selectedHospitalId: string,
    selectedBloodGroup: string,
    selectedUnits: number,
    broadcastToAll = false,
  ) => {
    const selectedHospital = demoHospitals.find(item => item.id === selectedHospitalId);
    if (!selectedHospital || !selectedBloodGroup || !Number.isInteger(selectedUnits) || selectedUnits < 1) {
      toast.error("Choose a hospital and blood group, and enter a whole number of units.");
      return;
    }
    setStartingScan(true);
    try {
      if (defaultHospitalId && !broadcastToAll) {
        const previousLiveScan = getLiveDonorScan();
        if (previousLiveScan) await clearLiveDonorScan(previousLiveScan.alert_id);
        const alertId = crypto.randomUUID();
        const startedAt = new Date().toISOString();
        await saveLiveDonorScan({
          alert_id: alertId,
          hospital_id: selectedHospital.id,
          hospital: selectedHospital.name,
          blood_type: selectedBloodGroup,
          requested_units: selectedUnits,
          started_at: startedAt,
          active: false,
          matches: [],
          auto_send_enabled: true,
          next_tier_deadline_at: null,
        });
        setScanMode("college");
        setScanResults({
          alertId,
          hospitalId: selectedHospital.id,
          hospitalName: selectedHospital.name,
          bloodGroup: selectedBloodGroup,
          requestedUnits: selectedUnits,
          scannedAt: startedAt,
          records: [],
        });
        setExpandedTier(null);
        setActiveRadiusTiers([1]);
        setExpandedCollegeLists({});
        setSentTiers({});
        setAutoSendEnabled(true);
        setNextTierDeadlineAt(null);
        setDialogOpen(false);
        return;
      }

      const previousLiveScan = getLiveDonorScan();
      setScanMode("radius");
      setScanJob(null);
      setScanResults(null);
      setAutoSendEnabled(false);
      setNextTierDeadlineAt(null);
      setExpandedTier(null);
      setActiveRadiusTiers([1]);
      setExpandedCollegeLists({});
      setSentTiers({});
      if (previousLiveScan) await clearLiveDonorScan(previousLiveScan.alert_id);
      const alertId = crypto.randomUUID();
      const startedAt = new Date().toISOString();
      const selectedRecords = buildDonorScanRecords(
        broadcastToAll ? patDonors : patientAndCommonDonors,
        selectedHospital,
        selectedBloodGroup,
      );
      const selectedCandidates = getAlertCandidates(selectedRecords, initialDonorRadiusKm);
      const selectedExpandedCandidates = getAlertCandidates(selectedRecords, expandedDonorRadiusKm);
      if (selectedRecords.length === 0) {
        toast.info("No verified donor records are available for this scanner.");
        setDialogOpen(false);
        return;
      }
      const nextScanJob: ScanJob = {
        alertId,
        hospitalName: selectedHospital.name,
        hospitalId: selectedHospital.id,
        bloodGroup: selectedBloodGroup,
        requestedUnits: selectedUnits,
        performedAt: startedAt,
        records: selectedRecords,
        candidates: selectedCandidates,
        expandedCandidates: selectedExpandedCandidates,
      };
      await saveLiveDonorScan({
        alert_id: alertId,
        hospital_id: selectedHospital.id,
        hospital: selectedHospital.name,
        blood_type: selectedBloodGroup,
        requested_units: selectedUnits,
        started_at: startedAt,
        active: true,
        matches: buildLiveScanMatches(selectedRecords, selectedExpandedCandidates),
        ...(broadcastToAll ? { broadcast_to_all: true } : {}),
      });
      setScanJob(nextScanJob);
      setDialogOpen(false);
    } catch (error) {
      console.error("Could not start the donor request:", error);
      toast.error(
        error instanceof Error
          ? `Could not start the donor scanner: ${error.message}`
          : "Could not start the donor scanner because of an unexpected error.",
      );
    } finally {
      setStartingScan(false);
    }
  }, [defaultHospitalId, patDonors, patientAndCommonDonors]);

  const beginScan = async () => {
    const parsedUnits = Number(unitsNeeded);
    await startScanForValues(hospitalId, bloodGroup, parsedUnits);
  };

  useEffect(() => {
    if (emergencyTrigger <= 0 || !defaultHospitalId) return;
    void startScanForValues(defaultHospitalId, emergencyBloodGroup, 1, true);
  }, [defaultHospitalId, emergencyBloodGroup, emergencyTrigger, startScanForValues]);

  const handleScanComplete = useCallback(() => {
    if (!scanJob || completedAlertIds.current.has(scanJob.alertId)) return false;
    completedAlertIds.current.add(scanJob.alertId);
    const escalationDeadline = Date.now() + 5 * 60_000;
    try {
      const liveScan = getLiveDonorScan();
      if (liveScan?.alert_id === scanJob.alertId && liveScan.active) {
        void saveLiveDonorScan({
          ...liveScan,
          active: false,
          auto_send_enabled: true,
          next_tier_deadline_at: escalationDeadline,
        }).catch(error => {
          console.error("Could not save the completed donor scan:", error);
          toast.error("The scan completed, but its saved progress could not be updated.");
        });
      }
    } catch (error) {
      console.error("Could not save the completed donor scan:", error);
      toast.error("The scan completed, but its saved progress could not be updated.");
    }
    const totalMatchingDonors = scanJob.records.filter(record =>
      record.bloodGroupMatches
      && record.eligible
      && record.distanceKm <= expandedDonorRadiusKm
    ).length;
    setScanResults({
      alertId: scanJob.alertId,
      hospitalId: scanJob.hospitalId,
      hospitalName: scanJob.hospitalName,
      bloodGroup: scanJob.bloodGroup,
      requestedUnits: scanJob.requestedUnits,
      scannedAt: new Date().toISOString(),
      records: scanJob.records,
    });
    setExpandedTier(null);
    setScanJob(null);
    setAutoSendEnabled(true);
    setNextTierDeadlineAt(escalationDeadline);
    toast.success(`${totalMatchingDonors} eligible donor(s) found within the selected search radii.`);
    return true;
  }, [scanJob]);

  const sendTierRequest = useCallback(async (tierId: number) => {
    if (!scanResults) return;
    if (remainingUnits === 0) {
      toast.info("This donor request is complete; all requested units have been received.");
      return;
    }
    if (acceptedResponseExists) {
      toast.info("A donor accepted this request. Automatic radius escalation has stopped.");
      return;
    }
    if (sentTiers[tierId]) {
      toast.info("A request for this radius group has already been recorded.");
      return;
    }
    const tier = tierRecords.find(item => item.id === tierId);
    if (!tier) return;

    try {
      if (scanMode === "college") {
        const collegeNames = collegeRequestTiers.find(item => item.id === tierId)?.colleges ?? [];
        for (const collegeName of collegeNames) {
          await backendRequest("/api/college-blood-requests", {
            method: "POST",
            body: JSON.stringify({
              collegeName,
              bloodGroup: scanResults.bloodGroup,
              unitsNeeded: scanResults.requestedUnits,
              groupId: scanResults.alertId,
            }),
          });
        }
        await refreshBackendData();
        const savedScan = getLiveDonorScan();
        const currentScan: LiveDonorScan = savedScan?.alert_id === scanResults.alertId
          ? savedScan
          : {
              alert_id: scanResults.alertId,
              hospital_id: scanResults.hospitalId,
              hospital: scanResults.hospitalName,
              blood_type: scanResults.bloodGroup,
              requested_units: scanResults.requestedUnits,
              started_at: scanResults.scannedAt,
              active: false,
              matches: [],
              updated_at: new Date().toISOString(),
            };
        await saveLiveDonorScan({
          ...currentScan,
          sent_radius_tiers: [...new Set([...(currentScan.sent_radius_tiers ?? []), tierId])].sort(),
        });
        await loadHospitalCollegeRequests();
        setActiveRadiusTiers(previous => previous.includes(tierId) ? previous : [...previous, tierId].sort());
        setSentTiers(previous => ({ ...previous, [tierId]: true }));
        toast.success(`Tier ${tierId} request sent to ${collegeNames.join(" and ")}.`);
        return;
      }
      const result = await backendRequest<{ notifiedDonors: number }>(
        `/api/donor-alerts/${encodeURIComponent(scanResults.alertId)}/radius`,
        { method: "POST", body: JSON.stringify({ tierId }) },
      );
      await refreshBackendData();
      setActiveRadiusTiers(previous => previous.includes(tierId) ? previous : [...previous, tierId].sort());
      setSentTiers(previous => ({ ...previous, [tierId]: true }));
      toast.success(`Request sent to ${result.notifiedDonors} eligible donor(s) in the ${tier.range} group.`);
    } catch (error) {
      console.error("Could not save this radius-group donor request:", error);
      toast.error(error instanceof Error ? error.message : "Could not save this donor request.");
    }
  }, [acceptedResponseExists, loadHospitalCollegeRequests, remainingUnits, scanMode, scanResults, sentTiers, tierRecords]);

  const receiveCollegeRequest = async (request: HospitalCollegeRequest) => {
    setReceivingCollegeRequestId(request.id);
    try {
      await backendRequest(`/api/college-blood-requests/${encodeURIComponent(request.id)}/received`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await refreshBackendData();
      await loadHospitalCollegeRequests();
      toast.success(`Blood received from ${request.collegeName}; request fulfilled.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not confirm blood receipt.");
    } finally {
      setReceivingCollegeRequestId(null);
    }
  };

  const resetCollegeRequestGroup = async () => {
    if (!scanResults || scanMode !== "college") return;
    if (fulfilledUnits > 0 || currentCollegeRequests.some(request => request.status === "fulfilled")) {
      toast.error("A request with confirmed blood receipt cannot be erased.");
      return;
    }
    if (!window.confirm("Stop this College request and erase its requests, responses, and history?")) return;

    setResettingRadius(true);
    setAutoSendEnabled(false);
    setNextTierDeadlineAt(null);
    try {
      await backendRequest(`/api/college-blood-requests/${encodeURIComponent(scanResults.alertId)}/reset`, {
        method: "POST",
        body: JSON.stringify({ requestIds: currentCollegeRequests.map(request => request.id) }),
      });
      await refreshBackendData();
      await loadHospitalCollegeRequests();
      setScanJob(null);
      setScanResults(null);
      setSentTiers({});
      setActiveRadiusTiers([1]);
      setExpandedTier(null);
      setExpandedCollegeLists({});
      setCollegeRequestsExpanded(true);
      toast.success("College requests and student responses erased.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not reset the College requests.");
    } finally {
      setResettingRadius(false);
    }
  };

  useEffect(() => {
    if (!autoSendEnabled || acceptedResponseExists || !scanResults || remainingUnits === 0) return;
    const nextTier = [1, 2, 3].find(tierId => !sentTiers[tierId]);
    if (!nextTier || autoSendInProgress.current) return;
    const deadlineReached = nextTierDeadlineAt !== null && now >= nextTierDeadlineAt;
    if (nextTier > 1 && !deadlineReached) return;
    autoSendInProgress.current = true;
    void sendTierRequest(nextTier)
      .finally(() => {
        autoSendInProgress.current = false;
        const deadline = Date.now() + 5 * 60_000;
        setNextTierDeadlineAt(deadline);
        const savedScan = scanResults && getLiveDonorScan();
        if (savedScan?.alert_id === scanResults?.alertId) {
          void saveLiveDonorScan({
            ...savedScan,
            auto_send_enabled: true,
            next_tier_deadline_at: deadline,
          }).catch(error => {
            console.error("Could not save the next radius escalation time:", error);
            toast.error("The next radius tier timer could not be saved.");
          });
        }
      });
  }, [acceptedResponseExists, autoSendEnabled, nextTierDeadlineAt, now, remainingUnits, scanResults, sentTiers, sendTierRequest]);

  return (
    <>
      <section className="relative min-h-48 space-y-5 overflow-hidden rounded-2xl border border-red-200 bg-white px-7 py-5 text-foreground shadow-[0_12px_36px_rgba(127,29,29,0.12)] md:px-10 md:py-6">
        <div className="relative flex flex-wrap items-center justify-between gap-6 md:flex-nowrap">
          <div className="min-w-0 flex-1">
            <h2 className="flex items-center gap-2 text-3xl font-bold leading-8 text-red-700 md:text-4xl md:leading-9">
              <UsersRound className="h-6 w-6 text-red-700" />
              Clg_donar_request
            </h2>
            <p className="mt-2 max-w-2xl text-xl leading-6 text-foreground">
              Route a blood request to nearby Colleges by distance tier. Colleges scan their own student roster.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-8">
            <Button
              size="lg"
              className="h-12 bg-blue-600 px-6 text-lg font-semibold text-white hover:bg-blue-700"
              onClick={() => setDialogOpen(true)}
            >
              <Send className="mr-2 h-5 w-5 text-white" />
              Clg_donar_request
            </Button>
            {emergencyControl}
          </div>
        </div>
        {emergencyStatus}
      </section>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-[500px]">
          <DialogHeader>
            <DialogTitle>{defaultHospitalId ? "Clg_donar_request" : "Request Nearby Donors"}</DialogTitle>
            <DialogDescription>
              {defaultHospitalId
                ? "Choose the blood group and units. Requests go to colleges by tier; each college scans its own student roster."
                : "Filter first, then run the college-by-college profile scanner."}
            </DialogDescription>
          </DialogHeader>
          <>
          <div className="space-y-4 py-3">
            <div className="grid gap-4 sm:grid-cols-2">
              {!defaultHospitalId && (
                <div className="space-y-2">
                  <Label htmlFor="donor-request-hospital">Coimbatore hospital</Label>
                  <Select value={hospitalId} onValueChange={setHospitalId}>
                    <SelectTrigger id="donor-request-hospital"><SelectValue placeholder="Select hospital" /></SelectTrigger>
                    <SelectContent>
                      {demoHospitals.map(item => (
                        <SelectItem key={item.id} value={item.id}>{item.name} — {item.area}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="space-y-2">
                <Label htmlFor="donor-request-group">Blood group</Label>
                <Select value={bloodGroup} onValueChange={setBloodGroup}>
                  <SelectTrigger id="donor-request-group"><SelectValue placeholder="Select blood group" /></SelectTrigger>
                  <SelectContent>
                    {bloodGroups.map(group => <SelectItem key={group} value={group}>{group}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="donor-request-units">Units needed</Label>
                <Input
                  id="donor-request-units"
                  type="number"
                  min={1}
                  step={1}
                  value={unitsNeeded}
                  onChange={event => setUnitsNeeded(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">Each donor counts as one unit. Only received donations reduce the outstanding need.</p>
              </div>
            </div>
            <div className="rounded-lg border border-info/30 bg-info/10 p-4 text-sm">
              {defaultHospitalId ? (
                <>
                  <p className="font-medium">Colleges check their own verified, consenting, eligible students before sending donor alerts.</p>
                  <p className="mt-1 text-xs text-muted-foreground">Tier 1: Rathinam + Karpagam · Tier 2: Christ King + Hindusthan · Tier 3: SNS.</p>
                </>
              ) : (
                <>
                  <p className="font-medium">
                    Alerting only donors with stored consent ({consentedDonorCount}); verified and eligibility filters are applied too.
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">Radius groups: {initialDonorRadiusKm} km · 10 km · {expandedDonorRadiusKm} km.</p>
                </>
              )}
              <p className="mt-2 text-xs font-semibold text-primary">Demo: no SMS or WhatsApp message is sent.</p>
            </div>
          </div>
          <div className="flex gap-3">
            <Button className="flex-1" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
            <Button
              className="flex-1 bg-emergency hover:bg-emergency/90"
              onClick={beginScan}
              disabled={startingScan || !hospitalId || !bloodGroup || !Number.isInteger(Number(unitsNeeded)) || Number(unitsNeeded) < 1}
            >
              <Send className="mr-2 h-4 w-4" />
              {startingScan
                ? defaultHospitalId ? "Sending college request…" : "Starting scanner…"
                : defaultHospitalId ? "Send College Requests" : "Run Donor Scanner"}
            </Button>
          </div>
          </>
        </DialogContent>
      </Dialog>

      {(scanResults || defaultHospitalId) && (
      <div className={`grid items-start gap-4 ${scanResults ? "xl:grid-cols-[minmax(0,2fr)_minmax(21rem,1fr)]" : "grid-cols-1"}`}>
      {defaultHospitalId && (
        <section className={`glass space-y-3 rounded-xl border border-primary/20 p-4 ${scanResults ? "order-2 xl:order-2" : ""}`}>
          {scanResults && scanMode === "college" && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                  aria-expanded={collegeRequestsExpanded}
                  onClick={() => setCollegeRequestsExpanded(value => !value)}
                >
                  <span>
                    <span className="block font-bold">Student request status</span>
                    <span className="block text-xs text-muted-foreground">
                      {currentCollegeRequests.length} college request(s) · sent, waiting, accepted, and received
                    </span>
                  </span>
                  <ChevronDown className={`h-5 w-5 shrink-0 transition-transform ${collegeRequestsExpanded ? "rotate-180" : ""}`} />
                </button>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  disabled={resettingRadius || fulfilledUnits > 0 || currentCollegeRequests.some(request => request.status === "fulfilled")}
                  title={fulfilledUnits > 0 || currentCollegeRequests.some(request => request.status === "fulfilled")
                    ? "Requests with confirmed receipt cannot be erased."
                    : undefined}
                  onClick={() => void resetCollegeRequestGroup()}
                >
                  {resettingRadius ? "Stopping…" : "Stop & reset requests"}
                </Button>
              </div>
              {collegeRequestsExpanded && (
                <div className="space-y-2 border-t border-border pt-3">
                  {currentCollegeRequests.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
                      No college tier has been sent yet.
                    </p>
                  ) : currentCollegeRequests.map(request => {
                const responses = donorResponses.filter(response => response.alert_id === request.id);
                const accepted = responses.filter(response => response.status === "accepted");
                const received = request.fulfilledStudents ?? responses
                  .filter(response => response.status === "fulfilled")
                  .map(response => ({ id: response.donor_id, name: response.donor_id }));
                const remainingForCollege = Math.max(0, request.unitsNeeded - received.length);
                const isFulfilled = received.length >= request.unitsNeeded;
                const statusLabel = isFulfilled
                  ? "Fulfilled"
                  : accepted.length > 0
                    ? "Student accepted · waiting for receipt"
                    : received.length > 0
                      ? `${received.length} received · ${remainingForCollege} still needed`
                    : request.status === "sent"
                      ? "Waiting for student"
                      : "Request sent";
                const statusClass = isFulfilled
                  ? "bg-success/15 text-success"
                  : accepted.length > 0 || request.status === "sent" || received.length > 0
                    ? "bg-warning/20 text-amber-800"
                    : "bg-emergency/10 text-emergency";
                return (
                  <div key={request.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-3">
                    <div className="min-w-0">
                      <p className="font-semibold">{request.collegeName} · {request.bloodGroup} · {request.unitsNeeded} unit(s)</p>
                      <p className="text-xs text-muted-foreground">{request.hospitalName} · {request.id.slice(0, 8)}</p>
                      {accepted.length > 0 && !isFulfilled && remainingUnits > 0 && (
                        <p className="mt-1 text-xs font-medium text-success">
                          {accepted.length} student response(s) accepted
                        </p>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusClass}`}>{statusLabel}</span>
                      {accepted.length > 0 && !isFulfilled && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={receivingCollegeRequestId === request.id}
                          onClick={() => void receiveCollegeRequest(request)}
                        >
                          {receivingCollegeRequestId === request.id ? "Saving…" : "Received blood"}
                        </Button>
                      )}
                    </div>
                  </div>
                );
                  })}
                  <div className="space-y-2 border-t border-border pt-3">
                    <h3 className="font-bold">Fulfilled by colleges</h3>
                    {fulfilledCurrentCollegeRequests.length === 0 ? (
                      <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                        Not fulfilled by anyone.
                      </p>
                    ) : fulfilledCurrentCollegeRequests.map(request => (
                      <div key={request.id} className="rounded-lg border border-success/30 bg-success/5 p-3 text-sm">
                        <p className="font-semibold">{request.collegeName} · {request.bloodGroup} · {request.unitsNeeded} unit(s)</p>
                        <ul className="mt-1 list-inside list-disc text-muted-foreground">
                          {request.fulfilledStudents?.map(student => (
                            <li key={student.id}>{student.name} <span className="font-mono">({student.id})</span></li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="font-bold">History</h3>
            {fulfilledCollegeHistory.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-3 text-sm text-muted-foreground">
                Not fulfilled by anyone.
              </p>
            ) : (
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {fulfilledCollegeHistory.map(request => (
                  <article key={request.id} className="rounded-lg border border-border bg-card p-3 text-sm">
                    <p className="font-semibold">{request.bloodGroup} · {request.unitsNeeded} unit(s) requested</p>
                    <p className="text-muted-foreground">{request.collegeName} · {request.hospitalName}</p>
                    <p className="text-xs text-muted-foreground">{new Date(request.createdAt).toLocaleString()}</p>
                    <ul className="mt-1 list-inside list-disc">
                      {request.fulfilledStudents?.map(student => (
                        <li key={student.id}>{student.name} <span className="font-mono text-muted-foreground">({student.id})</span></li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {scanResults && (
        <section className={`glass order-1 space-y-4 rounded-xl border border-primary/20 p-5 ${defaultHospitalId ? "xl:order-1" : ""}`} aria-live="polite">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-lg font-bold">
                {scanMode === "college" ? "College request tiers" : "Scan results"} · {scanResults.bloodGroup} · {scanResults.hospitalName}
              </h3>
              <p className="text-sm text-muted-foreground">
                {scanMode === "college"
                  ? "Requests are sent by tier. Each college checks its own student roster; students are not alerted until the college sends the request."
                  : "Select a radius group to expand it. Only fulfilled donations reduce the units still needed; accepting does not complete the request."}
              </p>
            </div>
            <div className="flex flex-col items-end gap-2">
              <span className="rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
                {scanResults.requestedUnits} unit(s) needed · {fulfilledUnits} received · {remainingUnits} remaining
              </span>
              {hasSentTier && scanMode !== "college" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/vehicle-status?alertId=${encodeURIComponent(scanResults.alertId)}`)}
                >
                  Track donor responses
                </Button>
              )}
              {scanMode !== "college" && <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={resettingRadius}
                onClick={async () => {
                  if (resettingRadius) return;
                  setResettingRadius(true);
                  setAutoSendEnabled(false);
                  setNextTierDeadlineAt(null);
                  try {
                    await backendRequest(`/api/donor-alerts/${encodeURIComponent(scanResults.alertId)}/reset`, {
                      method: "POST",
                      body: JSON.stringify({}),
                    });
                    await refreshBackendData();
                    setScanJob(null);
                    setScanResults(null);
                    setAutoSendEnabled(false);
                    setNextTierDeadlineAt(null);
                    setSentTiers({});
                    setActiveRadiusTiers([1]);
                    setExpandedTier(null);
                    setDonorResponses([]);
                    toast.success("Radius request and alerts reset.");
                  } catch (error) {
                    toast.error(error instanceof Error ? error.message : "Could not reset this radius request.");
                  } finally {
                    setResettingRadius(false);
                  }
                }}
              >
                {resettingRadius ? "Stopping…" : "Stop & reset radius"}
              </Button>}
            </div>
          </div>

          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {tierRecords.map(tier => {
                const isActive = remainingUnits > 0
                  && !acceptedResponseExists
                  && activeRadiusTiers.includes(tier.id);
                const responseCount = tier.records.filter(candidate => responseDonorIds.has(candidate.donor.id)).length;
                const tierCount = scanMode === "college" ? tier.collegeCount : tier.records.length;
                return (
                  <button
                    key={tier.id}
                    type="button"
                    aria-pressed={isActive}
                    disabled={remainingUnits === 0 || acceptedResponseExists}
                    onClick={() => setActiveRadiusTiers(previous =>
                      previous.includes(tier.id)
                        ? previous.filter(id => id !== tier.id)
                        : [...previous, tier.id].sort((first, second) => first - second)
                    )}
                    className={`flex min-w-0 flex-col items-center rounded-xl border p-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                      isActive ? "border-success/50 bg-success/5" : "border-border bg-card/60 hover:bg-muted/40"
                    }`}
                  >
                    <RadiusRadar active={isActive} hasResponse={responseCount > 0 && remainingUnits > 0} />
                    <span className="mt-3 font-bold">
                      {scanMode === "college" ? "College Tier" : "Radius"} {tier.id} · {tier.range}
                    </span>
                    <span className={`mt-1 text-xs font-semibold ${
                      remainingUnits === 0 ? "text-success" : isActive ? "text-success" : "text-muted-foreground"
                    }`}>
                      {acceptedResponseExists
                        ? "Donor accepted · waiting for receipt"
                        : remainingUnits === 0
                        ? "Request fulfilled"
                        : isActive
                          ? scanMode === "college" ? "College request active" : "Radius search active"
                          : scanMode === "college" ? "Tap to send this tier" : "Tap to activate this radius"} · {tierCount} {scanMode === "college" ? "college(s)" : "donors"}
                    </span>
                    {responseCount > 0 && remainingUnits > 0 && (
                      <span className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-success">
                        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-success shadow-[0_0_8px_hsl(var(--success)/0.8)]" />
                        {responseCount} donor response(s)
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-3">
            {tierRecords.map(tier => {
              const isOpen = expandedTier === tier.id;
              const collegeGroups = groupByCollege(tier.records);
              return (
                <section key={tier.id} className="min-w-0 overflow-hidden rounded-lg border border-border bg-card/60">
                  <div className="flex items-stretch">
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => setExpandedTier(isOpen ? null : tier.id)}
                      className="flex min-w-0 flex-1 items-center justify-between gap-2 px-3 py-3 text-left hover:bg-muted/50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                    >
                      <span>
                        <span className="block text-sm font-bold">Container {tier.id} · {tier.label}</span>
                        <span className="block text-[11px] text-muted-foreground">
                          {tier.range} radius · {scanMode === "college"
                            ? `${tier.collegeCount} college(s)`
                            : `${tier.records.length} eligible donor(s)`}
                        </span>
                      </span>
                      <ChevronDown className={`h-4 w-4 shrink-0 transition-transform ${isOpen ? "rotate-180" : ""}`} />
                    </button>
                    <Button
                      type="button"
                      disabled={sentTiers[tier.id] || remainingUnits === 0 || acceptedResponseExists}
                      onClick={() => sendTierRequest(tier.id)}
                      className="m-2 shrink-0 bg-success px-2 text-xs text-success-foreground hover:bg-success/90"
                    >
                      {sentTiers[tier.id] ? <CheckCircle2 className="mr-1 h-3.5 w-3.5" /> : <Send className="mr-1 h-3.5 w-3.5" />}
                      {sentTiers[tier.id] ? "Request recorded" : "Send request"}
                    </Button>
                    {autoSendEnabled && sentTiers[tier.id] && !sentTiers[tier.id + 1] && nextTierDeadlineAt && (
                      <p className="m-2 text-[11px] font-semibold text-primary">
                        Next radius in {formatCountdown(Math.max(0, Math.floor((nextTierDeadlineAt - now) / 1_000)))}
                      </p>
                    )}
                  </div>
                  {isOpen && (
                    <div className="max-h-[28rem] space-y-4 overflow-y-auto border-t border-border p-4">
                      {scanMode === "college" ? (
                        <div className="space-y-2">
                          {tier.collegeNames.map(collegeName => (
                            <p key={collegeName} className="rounded-md border border-border bg-background/70 p-3 font-semibold">
                              {collegeName}
                            </p>
                          ))}
                          <p className="text-xs text-muted-foreground">
                            The college will scan its own roster and decide which eligible students to alert.
                          </p>
                        </div>
                      ) : collegeGroups.length === 0 ? (
                        <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted-foreground">
                          No consenting, eligible donors in this radius group.
                        </p>
                      ) : collegeGroups.map(([college, collegeDonors]) => {
                        const listKey = `${tier.id}:${college}`;
                        const showAll = expandedCollegeLists[listKey] ?? false;
                        const visibleDonors = showAll
                          ? collegeDonors
                          : collegeDonors.slice(0, initialVisibleDonorsPerCollege);
                        return (
                          <div key={college} className="space-y-2">
                            <h4 className="font-semibold text-emergency">{college}</h4>
                            <div className="grid gap-2 sm:grid-cols-2">
                              {visibleDonors.map(candidate => (
                                <div key={candidate.donor.id} className="flex items-center justify-between gap-2 rounded-md border border-border bg-background/70 px-3 py-2 text-sm">
                                  <span className="min-w-0">
                                    <span className="block truncate font-medium">{candidate.donor.name}</span>
                                    <span className="text-xs text-muted-foreground">
                                      {candidate.donor.blood_group} · {candidate.distanceKm.toFixed(2)} km · {candidate.donor.id}
                                    </span>
                                  </span>
                                  <span className="shrink-0 rounded bg-primary/10 px-2 py-1 text-xs font-bold text-primary">
                                    {candidate.donor.avatar}
                                  </span>
                                </div>
                              ))}
                            </div>
                            {collegeDonors.length > initialVisibleDonorsPerCollege && (
                              <Button
                                type="button"
                                variant="link"
                                size="sm"
                                className="px-0"
                                onClick={() => setExpandedCollegeLists(previous => ({ ...previous, [listKey]: !showAll }))}
                              >
                                {showAll ? "Show fewer" : `Show all ${collegeDonors.length} donors`}
                              </Button>
                            )}
                          </div>
                        );
                      })}
                      {scanMode !== "college" && (
                        <p className="text-xs text-muted-foreground">
                          Sending this container records requests only for its listed donors. SMS/WhatsApp is not configured.
                        </p>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
            </div>
          </div>
          {scanMode !== "college" && (
            <p className="text-xs text-muted-foreground">Scan completed {new Date(scanResults.scannedAt).toLocaleTimeString("en-IN")}.</p>
          )}
        </section>
      )}
      </div>
      )}

      {scanJob && (
        <DonorScanner
          key={scanJob.alertId}
          startedAt={new Date(scanJob.performedAt).getTime()}
          open={Boolean(scanJob)}
          hospitalName={scanJob.hospitalName}
          bloodGroup={scanJob.bloodGroup}
          records={scanJob.records}
          candidates={scanJob.candidates}
          expandedCandidates={scanJob.expandedCandidates}
          onOpenChange={open => {
            if (!open) {
              if (!completedAlertIds.current.has(scanJob.alertId)) {
                try {
                  void clearLiveDonorScan(scanJob.alertId)
                    .then(() => toast.success("Radius scan stopped. Use Pat_donor_request to start it again."))
                    .catch(error => {
                      console.error("Could not clear the live donor scan:", error);
                      toast.error("Could not stop sharing the live donor scan.");
                    });
                } catch (error) {
                  console.error("Could not clear the live donor scan:", error);
                  toast.error("Could not stop sharing the live donor scan.");
                }
              }
              setAutoSendEnabled(false);
              setNextTierDeadlineAt(null);
              setSentTiers({});
              setActiveRadiusTiers([1]);
              setExpandedTier(null);
              setScanJob(null);
            }
          }}
          onComplete={handleScanComplete}
          onViewResponses={() => setScanJob(null)}
        />
      )}
    </>
  );
}
