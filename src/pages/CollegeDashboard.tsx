import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, MapPin, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backendRequest } from "@/lib/backend";
import { useAuth } from "@/lib/authContext";
import {
  getDemoHospitals,
  getLocalRecords,
  refreshBackendData,
  type DonorRecord,
} from "@/lib/localData";
import DonorScanner from "@/components/DonorScanner";
import {
  buildDonorScanRecords,
  type DonorScanRecord,
} from "@/lib/donorMatching";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";

const collegeAliases: Record<string, string> = {
  Rathinam: "Demo College 1",
  Karpagam: "Demo College 2",
  Hindusthan: "Demo College 3",
  SNS: "Demo College 4",
  "Christ King": "Demo College 5",
};

type CollegeBloodRequest = {
  id: string;
  collegeName: string;
  hospitalId: string;
  hospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  status: "pending" | "sent" | "fulfilled";
  createdAt: string;
  distanceKm?: number;
};

type CollegeScanJob = {
  request: CollegeBloodRequest;
  startedAt: number;
  records: DonorScanRecord[];
  candidates: DonorScanRecord[];
  expandedCandidates: DonorScanRecord[];
};

function isToday(value: string): boolean {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return false;
  const now = new Date();
  return date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate();
}

export default function CollegeDashboard() {
  const { user } = useAuth();
  const collegeName = user?.collegeName ?? "";
  const alias = collegeAliases[collegeName] ?? collegeName;
  const [requests, setRequests] = useState<CollegeBloodRequest[]>([]);
  const [matchingStudents, setMatchingStudents] = useState<Record<string, DonorScanRecord[]>>({});
  const [searchingId, setSearchingId] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [scanJob, setScanJob] = useState<CollegeScanJob | null>(null);
  const [scanDialogOpen, setScanDialogOpen] = useState(false);
  const [completedScanRequest, setCompletedScanRequest] = useState<CollegeBloodRequest | null>(null);

  const students = useMemo(
    () => (getLocalRecords("donors") as DonorRecord[])
      .filter(donor => donor.college === alias || donor.college_name === collegeName),
    [alias, collegeName],
  );

  const loadRequests = useCallback(async () => {
    try {
      setRequests(await backendRequest<CollegeBloodRequest[]>("/api/college-blood-requests"));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not load hospital blood requests.");
    }
  }, []);

  useEffect(() => {
    void loadRequests();
    const refreshRequestsForLocalChange = (event: Event) => {
      const collectionName = (event as CustomEvent<{ collectionName?: unknown }>).detail?.collectionName;
      if (collectionName === "collegeRequests" || collectionName === "responses") {
        void loadRequests();
      }
    };
    const refreshRequestsOnFocus = () => void loadRequests();
    window.addEventListener("lifelink-local-data-changed", refreshRequestsForLocalChange);
    window.addEventListener("focus", refreshRequestsOnFocus);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refreshRequestsForLocalChange);
      window.removeEventListener("focus", refreshRequestsOnFocus);
    };
  }, [loadRequests]);

  const responses = getLocalRecords("responses") as Array<{ id: string; alert_id: string; donor_id: string; status: string }>;
  const acceptedByRequest = (requestId: string) =>
    responses.filter(response => response.alert_id === requestId && response.status === "accepted");

  const liveRequests = requests.filter(request =>
    (isToday(request.createdAt) || request.status !== "fulfilled") && request.status !== "fulfilled"
  );
  const resultsRequest = completedScanRequest
    ? requests.find(request => request.id === completedScanRequest.id) ?? completedScanRequest
    : null;
  const results = resultsRequest ? matchingStudents[resultsRequest.id] ?? [] : [];

  const checkAvailableStudents = (request: CollegeBloodRequest) => {
    const hospital = getDemoHospitals().find(item => item.id === request.hospitalId);
    if (!hospital) {
      toast.error("The requesting hospital has no configured location for donor matching.");
      return;
    }

    setSearchingId(request.id);
    const records = buildDonorScanRecords(
      students.filter(donor => donor.verified && donor.consent),
      hospital,
      request.bloodGroup,
    );
    const matches = records.filter(record => record.bloodGroupMatches && record.eligible);
    setScanJob({
      request,
      startedAt: Date.now(),
      records,
      candidates: matches,
      expandedCandidates: matches,
    });
    setCompletedScanRequest(null);
    setScanDialogOpen(true);
  };

  const sendToAll = async (request: CollegeBloodRequest, eligibleDonors: DonorScanRecord[]) => {
    setSendingId(request.id);
    try {
      const result = await backendRequest<{ notifiedDonors: number }>(
        `/api/college-blood-requests/${encodeURIComponent(request.id)}/send`,
        {
          method: "POST",
          body: JSON.stringify({ donorIds: eligibleDonors.map(({ donor }) => donor.id) }),
        },
      );
      await refreshBackendData();
      await loadRequests();
      toast.success(`Request sent to ${result.notifiedDonors} donor(s).`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the request.");
    } finally {
      setSendingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{collegeName} · Blood Requests</h1>
        <p className="text-muted-foreground">Live requests received from hospitals.</p>
      </header>

      {liveRequests.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-10 text-center text-muted-foreground">
          No live hospital blood requests.
        </p>
      ) : liveRequests.map(request => {
        const accepted = acceptedByRequest(request.id);
        const open = openId === request.id;
        return (
          <article key={request.id} className="overflow-hidden rounded-xl border border-border bg-card">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-4 p-5 text-left"
              onClick={() => setOpenId(open ? null : request.id)}
              aria-expanded={open}
            >
              <div>
                <p className="font-bold">{request.hospitalName}</p>
                <p className="mt-1 text-sm text-emergency">{request.bloodGroup} · {request.unitsNeeded} unit(s)</p>
              </div>
              <ChevronDown className={`h-5 w-5 transition ${open ? "rotate-180" : ""}`} />
            </button>

            {open && (
              <div className="space-y-4 border-t border-border p-5">
                <div className="grid gap-3 rounded-lg bg-muted/40 p-4 sm:grid-cols-3">
                  <p className="text-sm"><span className="font-semibold">Hospital:</span> {request.hospitalName}</p>
                  <p className="text-sm"><span className="font-semibold">Blood:</span> {request.bloodGroup}</p>
                  <p className="text-sm flex items-center gap-1"><MapPin className="h-4 w-4" />{request.distanceKm?.toFixed(2) ?? "—"} km</p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => checkAvailableStudents(request)} disabled={searchingId === request.id}>
                    <Search className="mr-2 h-4 w-4" />{searchingId === request.id ? "Scanning this college roster…" : "Check available donors"}
                  </Button>
                </div>

                {accepted.length > 0 && (
                  <div className="space-y-2 rounded-lg border border-success/30 bg-success/5 p-4">
                    <p className="font-bold text-success">Accepted for this request</p>
                    {accepted.map(response => {
                      const donor = students.find(item => item.id === response.donor_id);
                      return (
                        <div key={response.id} className="flex items-center justify-between rounded-md bg-card p-3">
                          <p className="font-semibold">{donor?.name ?? response.donor_id}</p>
                          <span className="text-xs font-bold text-success">Accepted · {response.donor_id}</span>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </article>
        );
      })}

      {scanJob && (
        <DonorScanner
          key={`${scanJob.request.id}:${scanJob.startedAt}`}
          startedAt={scanJob.startedAt}
          open={scanDialogOpen}
          hospitalName={scanJob.request.hospitalName}
          bloodGroup={scanJob.request.bloodGroup}
          description={`${scanJob.request.bloodGroup} student donors for the ${scanJob.request.hospitalName} request · Demo scan only`}
          distanceFiltered={false}
          records={scanJob.records}
          candidates={scanJob.candidates}
          expandedCandidates={scanJob.expandedCandidates}
          onOpenChange={open => {
            setScanDialogOpen(open);
            if (!open) {
              setScanJob(null);
              setSearchingId(null);
            }
          }}
          onComplete={candidates => {
            setMatchingStudents(previous => ({
              ...previous,
              [scanJob.request.id]: candidates,
            }));
            setCompletedScanRequest(scanJob.request);
            setScanDialogOpen(false);
            setSearchingId(null);
            return true;
          }}
          onViewResponses={() => {
            setOpenId(scanJob.request.id);
            setScanDialogOpen(false);
            setScanJob(null);
          }}
        />
      )}

      <Dialog
        open={Boolean(resultsRequest)}
        onOpenChange={open => {
          if (!open) {
            setCompletedScanRequest(null);
            setScanJob(null);
          }
        }}
      >
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Available student donors · {collegeName}</DialogTitle>
            <DialogDescription>
              {resultsRequest
                ? `${resultsRequest.bloodGroup} request from ${resultsRequest.hospitalName} · ${results.length} eligible student(s) found`
                : ""}
            </DialogDescription>
          </DialogHeader>
          {results.length > 0 ? (
            <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
              {results.map(({ donor, distanceKm }) => (
                <div key={donor.id} className="flex items-center justify-between gap-3 rounded-lg border border-border p-3">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{donor.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {donor.id} · {donor.blood_group} · {distanceKm.toFixed(2)} km
                    </p>
                  </div>
                  <span className="shrink-0 rounded bg-success/10 px-2 py-1 text-xs font-semibold text-success">
                    Eligible
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <p className="rounded-lg border border-dashed border-border p-4 text-sm text-muted-foreground">
              No eligible, consenting donors were found in this college roster for this request.
            </p>
          )}
          <DialogFooter className="gap-2 sm:justify-between">
            <Button type="button" variant="outline" onClick={() => setCompletedScanRequest(null)}>
              Close
            </Button>
            <Button
              type="button"
              disabled={!resultsRequest || results.length === 0 || sendingId === resultsRequest.id || resultsRequest.status === "sent"}
              onClick={() => {
                if (resultsRequest) void sendToAll(resultsRequest, results);
              }}
              className="bg-amber-400 text-amber-950 hover:bg-amber-500"
            >
              {resultsRequest?.status === "sent"
                ? "Alert sent to all eligible students"
                : sendingId === resultsRequest?.id
                  ? "Sending request alert…"
                  : "Send request alert to all"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
