import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import { AlertCircle, CheckCircle2, ChevronDown, Clock, Filter, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "sonner";
import {
  demoColleges,
  donorScanDurationPerCollegeMs,
  getLiveDonorScan,
  getLocalRecords,
  isDonorEligible,
  saveLiveDonorScan,
  updateLocalRecord,
  type AuditRecord,
  type DonorRecord,
  type DonorResponse,
  type LiveDonorScan,
} from "@/lib/localData";
import { backendRequest } from "@/lib/backend";

type DonorResponseRow = {
  response: DonorResponse;
  donor: DonorRecord;
};

type DonorRequest = AuditRecord & {
  alert_id: string;
  blood_type: string;
  hospital: string;
  requested_units: number;
};

export default function VehicleStatus() {
  const location = useLocation();
  const requestedAlertId = new URLSearchParams(location.search).get("alertId") ?? "";
  const [selectedAlertId, setSelectedAlertId] = useState(requestedAlertId);
  const [filter, setFilter] = useState("all");
  const [requests, setRequests] = useState<DonorRequest[]>([]);
  const [donors, setDonors] = useState<DonorRecord[]>([]);
  const [responses, setResponses] = useState<DonorResponse[]>([]);
  const [liveScan, setLiveScan] = useState<LiveDonorScan | null>(null);
  const [now, setNow] = useState(Date.now());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    if (!liveScan?.active) return;
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, [liveScan?.active]);

  useEffect(() => {
    const refresh = (preferRequestedAlert: boolean) => {
      setLoading(true);
      setLoadError(false);
      try {
        const verifiedDonors = getLocalRecords("donors").filter(donor => donor.verified);
        const localResponses = getLocalRecords("responses") as DonorResponse[];
        const localRequests = (getLocalRecords("auditLogs") as AuditRecord[])
          .filter((record): record is DonorRequest =>
            record.action === "donor_request_recorded"
            && typeof record.alert_id === "string"
            && typeof record.blood_type === "string"
            && typeof record.hospital === "string"
            && Number.isInteger(record.requested_units)
            && (record.requested_units ?? 0) > 0
          )
          .sort((first, second) => second.performed_at.localeCompare(first.performed_at));
        let currentLiveScan: LiveDonorScan | null = null;
        try {
          currentLiveScan = getLiveDonorScan();
        } catch (error) {
          console.error("Could not load the live donor scan:", error);
          toast.error("The live Emergency scan could not be loaded.");
        }
        setDonors(verifiedDonors);
        setResponses(localResponses);
        setRequests(localRequests);
        setLiveScan(currentLiveScan);
        setSelectedAlertId(previous => {
          if (preferRequestedAlert && requestedAlertId
            && localRequests.some(request => request.alert_id === requestedAlertId)) {
            return requestedAlertId;
          }
          return localRequests.some(request => request.alert_id === previous)
            ? previous
            : localRequests[0]?.alert_id ?? "";
        });
      } catch (error) {
        console.error("Could not load local donor requests:", error);
        setLoadError(true);
        toast.error("Could not load local donor requests.");
      } finally {
        setLoading(false);
      }
    };
    const refreshLocalData = () => refresh(false);
    refresh(true);
    window.addEventListener("storage", refreshLocalData);
    window.addEventListener("lifelink-local-data-changed", refreshLocalData);
    window.addEventListener("focus", refreshLocalData);
    return () => {
      window.removeEventListener("storage", refreshLocalData);
      window.removeEventListener("lifelink-local-data-changed", refreshLocalData);
      window.removeEventListener("focus", refreshLocalData);
    };
  }, [requestedAlertId]);

  const selectedRequest = requests.find(request => request.alert_id === selectedAlertId);
  const requestedUnits = selectedRequest?.requested_units ?? 1;
  const rows = useMemo(() => {
    const donorById = new Map(donors.map(donor => [donor.id, donor]));
    const seen = new Set<string>();
    return responses
      .filter(response => response.alert_id === selectedAlertId)
      .filter(response => {
        const key = `${response.alert_id}:${response.donor_id}`;
        if (!donorById.has(response.donor_id) || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .flatMap(response => {
        const donor = donorById.get(response.donor_id);
        return donor ? [{ response, donor }] : [];
      });
  }, [donors, responses, selectedAlertId]);

  const fulfilledCount = rows.filter(row => row.response.status === "fulfilled").length;
  const remainingUnits = Math.max(0, requestedUnits - fulfilledCount);
  const requestComplete = remainingUnits === 0;

  const recordResponse = async (responseId: string, status: "accepted" | "declined" | "fulfilled") => {
    if (status === "fulfilled" && fulfilledCount >= requestedUnits) {
      toast.info("The requested units are already fulfilled.");
      return;
    }
    try {
      const respondedAt = new Date().toISOString();
      if (status === "fulfilled") {
        await backendRequest(`/api/donor-responses/${encodeURIComponent(responseId)}/received`, {
          method: "POST",
          body: JSON.stringify({}),
        });
      } else {
        await updateLocalRecord("responses", responseId, {
          status,
          response_time_seconds: 45,
          responded_at: respondedAt,
        });
      }
      setResponses(previous => previous.map(response => response.id === responseId
        ? { ...response, status, response_time_seconds: 45, responded_at: respondedAt }
        : response));
      toast.success(status === "fulfilled" ? "Blood received marked in the shared demo data." : `Donor response marked ${status}.`);
    } catch (error) {
      console.error("Could not save donor response:", error);
      toast.error(error instanceof Error ? error.message : "Could not save the donor response.");
    }
  };

  const filteredRows = useMemo(() => rows.filter(({ response, donor }) => {
    if (filter === "accepted") return response.status === "accepted";
    if (filter === "pending") return response.status === "pending";
    if (filter === "received") return response.status === "fulfilled";
    if (filter === "eligible") return isDonorEligible(donor);
    return true;
  }), [filter, rows]);

  const acceptedCount = rows.filter(row => row.response.status === "accepted").length;
  const pendingCount = rows.filter(row => row.response.status === "pending").length;
  const eligibleCount = rows.filter(row => isDonorEligible(row.donor)).length;
  const groupedRows = useMemo(() => {
    const groups = new Map<string, DonorResponseRow[]>();
    filteredRows.forEach(row => {
      groups.set(row.donor.college, [...(groups.get(row.donor.college) ?? []), row]);
    });
    return Array.from(groups.entries());
  }, [filteredRows]);
  const liveScanComplete = useMemo(() => {
    if (!liveScan) return null;
    const totalDuration = donorScanDurationPerCollegeMs * demoColleges.length;
    const startedAt = new Date(liveScan.started_at).getTime();
    return !liveScan.active || now - startedAt >= totalDuration;
  }, [liveScan, now]);

  useEffect(() => {
    if (!liveScan?.active || !liveScanComplete) return;
    const completedAt = new Date().toISOString();
    void saveLiveDonorScan({
        alert_id: liveScan.alert_id,
        hospital_id: liveScan.hospital_id,
        hospital: liveScan.hospital,
        blood_type: liveScan.blood_type,
        requested_units: liveScan.requested_units,
        started_at: liveScan.started_at,
        active: false,
        matches: liveScan.matches,
      }).then(() => {
      setLiveScan({ ...liveScan, active: false, updated_at: completedAt });
    }).catch(error => {
      console.error("Could not save the completed donor scan:", error);
      toast.error("The scan finished, but its saved state could not be updated.");
    });
  }, [liveScan, liveScanComplete]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="mb-2 text-3xl font-bold">Donor Responses</h1>
          <p className="text-muted-foreground">Hospital-side tracker for requests, donor responses, and received units</p>
          <span className="mt-2 inline-flex rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            Sample data: 1,000 demo donors
          </span>
        </div>
        {!loading && (
          <div className="flex items-center gap-2 rounded-full bg-success/20 px-4 py-2">
            <Radio className="h-4 w-4 text-success" />
            <span className="text-xs font-bold uppercase text-success">Local demo</span>
          </div>
        )}
      </div>

      <section className="glass grid gap-3 rounded-xl p-5 sm:grid-cols-[minmax(0,1fr)_minmax(280px,1fr)] sm:items-end">
        <div>
          <p className="text-sm font-semibold">Select a donor request</p>
          <p className="mt-1 text-xs text-muted-foreground">Requests are saved locally and grouped by alert.</p>
        </div>
        <Select value={selectedAlertId} onValueChange={setSelectedAlertId} disabled={!requests.length || loading}>
          <SelectTrigger aria-label="Select donor request">
            <SelectValue placeholder="Choose a request" />
          </SelectTrigger>
          <SelectContent>
            {requests.map(request => (
              <SelectItem key={request.alert_id} value={request.alert_id}>
                {request.hospital} · {request.blood_type} · {request.alert_id.slice(0, 8)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </section>

      {selectedRequest && (
        <div className="glass rounded-xl border-2 border-emergency/30 p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="mb-1 text-lg font-bold">{selectedRequest.hospital}</h2>
              <p className="text-sm text-muted-foreground">
                <span className="font-mono font-bold">{selectedRequest.alert_id}</span>
                {" · "}Blood group: <span className="font-bold text-emergency">{selectedRequest.blood_type}</span>
                {" · "}Radius: <span className="font-bold">{selectedRequest.radius_km ?? 0} km</span>
              </p>
              <p className="mt-2 text-xs text-muted-foreground">
                Requested {new Date(selectedRequest.performed_at).toLocaleString()} · Demo: no message is sent.
              </p>
              <p className={`mt-2 text-sm font-semibold ${requestComplete ? "text-success" : "text-foreground"}`} aria-live="polite">
                {requestComplete
                  ? `Request complete: ${fulfilledCount} of ${requestedUnits} unit(s) received.`
                  : `${fulfilledCount} of ${requestedUnits} unit(s) received · ${remainingUnits} still needed. Accepted donors count only after blood is received.`}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 text-center sm:min-w-52">
              <div className="rounded-lg bg-success/10 p-3">
                <p className="text-2xl font-bold text-success">{fulfilledCount}/{requestedUnits}</p>
                <p className="text-xs font-medium text-muted-foreground">Units received</p>
              </div>
              <div className="rounded-lg bg-success/10 p-3">
                <p className="text-2xl font-bold text-success">{acceptedCount}</p>
                <p className="text-xs font-medium text-muted-foreground">Accepted · awaiting</p>
              </div>
            </div>
          </div>
        </div>
      )}

      {selectedRequest && (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {loading ? (
              Array(3).fill(0).map((_, index) => <Skeleton key={index} className="h-24 w-full" />)
            ) : (
              <>
                <SummaryCard label="Accepted / awaiting blood" value={acceptedCount} icon={CheckCircle2} color="text-success" />
                <SummaryCard label="Eligible now" value={eligibleCount} icon={Filter} color="text-info" />
                <SummaryCard label="Blood received" value={fulfilledCount} icon={CheckCircle2} color="text-success" />
              </>
            )}
          </div>

          <div className="flex flex-wrap gap-3">
            {[
              ["all", "All verified donors"],
              ["accepted", "Accepted"],
              ["pending", `Pending (${pendingCount})`],
              ["received", "Blood received"],
              ["eligible", "Eligible now"],
            ].map(([value, label]) => (
              <Button
                key={value}
                variant={filter === value ? "default" : "outline"}
                onClick={() => setFilter(value)}
                disabled={loading}
              >
                {label}
              </Button>
            ))}
          </div>
        </>
      )}

      <div className="space-y-3">
        {loading ? (
          Array(3).fill(0).map((_, index) => <Skeleton key={index} className="h-32 w-full" />)
        ) : loadError ? (
          <div className="glass rounded-xl border-2 border-dashed p-12 text-center">
            <p className="text-xl font-medium text-muted-foreground">Donor responses could not be loaded.</p>
            <p className="mt-2 text-sm text-muted-foreground">Check the local browser data and reload this page.</p>
          </div>
        ) : !selectedRequest ? (
          <div className="glass rounded-xl border-2 border-dashed p-12 text-center">
            <p className="text-xl font-medium text-muted-foreground">No donor requests have been recorded.</p>
            <p className="mt-2 text-sm text-muted-foreground">Send a local donor request from Emergency to start tracking responses.</p>
          </div>
        ) : !selectedRequest ? null : filteredRows.length ? (
          groupedRows.map(([college, collegeRows]) => (
            <details key={college} className="group overflow-hidden rounded-xl border border-border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 border-l-4 border-emergency px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <span className="flex flex-wrap items-center gap-3">
                  <span className="font-bold text-emergency">{college}</span>
                  <span className="text-sm font-semibold text-muted-foreground">{collegeRows.length} donor responses</span>
                </span>
                <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
              </summary>
              <div className="space-y-3 border-t border-border p-3">
                {collegeRows.map(({ response, donor }) => (
                  <article
                    key={response.id}
                    className={`glass rounded-xl border p-5 transition-colors ${
                      response.status === "fulfilled" ? "border-success/30" :
                        response.status === "accepted" ? "border-success/30" :
                          response.status === "pending" ? "border-warning/30" :
                          "border-border"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div className="flex items-center gap-4">
                        <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-primary/10 text-lg font-bold text-primary">
                          {donor.avatar}
                        </div>
                        <div>
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <h3 className="text-lg font-bold">{donor.name}</h3>
                            <span className="rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary">
                              {donor.blood_group}
                            </span>
                            <span className="inline-flex items-center gap-1 rounded-full bg-success/15 px-3 py-1 text-xs font-bold text-success">
                              <CheckCircle2 className="h-3 w-3" />
                              Verified
                            </span>
                          </div>
                          <p className="text-sm text-muted-foreground">{donor.id}</p>
                          <p className="mt-1 text-sm font-medium">Distance: {response.distance_km.toFixed(2)} km</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            Last donation: {formatDonationDate(donor.last_donation_date)}
                          </p>
                          <p className="mt-2 text-xs text-muted-foreground">
                            Requested: {new Date(selectedRequest.performed_at).toLocaleString()}
                            {" · "}
                            {response.responded_at
                              ? `Response: ${new Date(response.responded_at).toLocaleString()} · ${response.response_time_seconds}s`
                              : "Awaiting donor response"}
                          </p>
                        </div>
                      </div>
                      <div className="text-right">
                        <div className={`mb-2 inline-flex items-center gap-2 rounded-lg border px-4 py-2 capitalize ${
                          response.status === "fulfilled" ? "border-success/30 bg-success/20 text-success" :
                            response.status === "accepted" ? "border-success/30 bg-success/20 text-success" :
                              response.status === "pending" ? "border-warning/30 bg-warning/20 text-warning" :
                              "border-emergency/30 bg-emergency/20 text-emergency"
                        }`}>
                          {(response.status === "fulfilled" || response.status === "accepted") && <CheckCircle2 className="h-4 w-4" />}
                          {response.status === "pending" && <Clock className="h-4 w-4" />}
                          {response.status === "declined" && <AlertCircle className="h-4 w-4" />}
                          <span className="font-bold">{response.status}</span>
                        </div>
                        {response.status === "pending" && (
                          <p className="text-xs text-muted-foreground">Awaiting donor choice in Demo Donor</p>
                        )}
                        {response.status === "accepted" && (
                          <div className="flex justify-end gap-2">
                            {!requestComplete ? (
                              <>
                                <Button size="sm" onClick={() => recordResponse(response.id, "fulfilled")}>Mark blood received</Button>
                                <Button size="sm" variant="outline" onClick={() => recordResponse(response.id, "declined")}>Not received</Button>
                              </>
                            ) : <span className="text-xs font-medium text-success">Unit request complete</span>}
                          </div>
                        )}
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </details>
          ))
        ) : (
          <div className="glass rounded-xl border-2 border-dashed p-12 text-center">
            <p className="text-xl font-medium text-muted-foreground">No verified donor responses for this alert.</p>
            <p className="mt-2 text-sm text-muted-foreground">Run the donor scanner from the dashboard to create a local demo alert.</p>
          </div>
        )}
      </div>
    </div>
  );
}

function SummaryCard({ label, value, icon: Icon, color }: {
  label: string;
  value: number;
  icon: typeof CheckCircle2;
  color: string;
}) {
  return (
    <div className="glass rounded-xl p-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="text-sm text-muted-foreground">{label}</span>
        <Icon className={`h-4 w-4 ${color}`} />
      </div>
      <p className={`text-3xl font-bold ${color}`}>{value}</p>
    </div>
  );
}

function formatDonationDate(value: string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Unavailable" : date.toLocaleDateString();
}
