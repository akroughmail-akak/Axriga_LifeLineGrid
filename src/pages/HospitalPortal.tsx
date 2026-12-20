import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ArrowDownToLine, Building2, CheckCircle2, ChevronDown, Clock3, History, Send, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backendRequest } from "@/lib/backend";
import { getDemoHospitals, getHospitalTransferRequests, getLocalRecords, refreshBackendData, type HospitalTransferRequest, type InventoryRecord, type NearbyHospitalRequest } from "@/lib/localData";
import { getBloodStockPresentation } from "@/lib/bloodStockPresentation";
import {
  confirmHospitalTransferReceived,
  createHospitalTransferRequest,
  formatCountdown,
  getCurrentHospitalTransferAttempt,
  getHospitalEtaMinutes,
  getHospitalEtaRemainingSeconds,
  getHospitalTransferAttemptForHospital,
  hospitalRequestResponseWindowMs,
  recordHospitalRecipientResponse,
} from "@/lib/hospitalTransfers";
import { toast } from "sonner";
import { useAuth } from "@/lib/authContext";

const demoHospitals = getDemoHospitals().filter(hospital => ["nrp", "fims", "abirami"].includes(hospital.id));
const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const collegeNames = ["Rathinam", "Karpagam", "Hindusthan", "SNS", "Christ King"];

type HospitalCollegeRequestHistory = {
  id: string;
  collegeName: string;
  hospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  status: "pending" | "sent" | "fulfilled";
  createdAt: string;
  fulfilledStudents?: Array<{ id: string; name: string }>;
};

export default function HospitalPortal() {
  const { hospitalId: routeHospitalId = "nrp" } = useParams();
  const { user } = useAuth();
  const hospitalId = user?.role === "hospital" ? user.hospitalId ?? "" : routeHospitalId;
  const navigate = useNavigate();
  const hospital = demoHospitals.find(item => item.id === hospitalId);
  const [inventory, setInventory] = useState<InventoryRecord[]>([]);
  const [requests, setRequests] = useState<HospitalTransferRequest[]>([]);
  const [nearbyRequests, setNearbyRequests] = useState<NearbyHospitalRequest[]>([]);
  const [bloodGroup, setBloodGroup] = useState("");
  const [requestPromptFor, setRequestPromptFor] = useState<string | null>(null);
  const [unitsNeeded, setUnitsNeeded] = useState("1");
  const [requestSubmitting, setRequestSubmitting] = useState(false);
  const [respondingRequestId, setRespondingRequestId] = useState<string | null>(null);
  const [collegeName, setCollegeName] = useState("Rathinam");
  const [collegeBloodGroup, setCollegeBloodGroup] = useState("O+");
  const [collegeUnitsNeeded, setCollegeUnitsNeeded] = useState("1");
  const [offerUnits, setOfferUnits] = useState<Record<string, string>>({});
  const [now, setNow] = useState(Date.now());
  const [loadError, setLoadError] = useState(false);
  const [collegeRequestHistory, setCollegeRequestHistory] = useState<HospitalCollegeRequestHistory[]>([]);
  const requestSectionRef = useRef<HTMLElement>(null);

  const refresh = useCallback(() => {
    try {
      setInventory(getLocalRecords("inventory") as InventoryRecord[]);
      setRequests(getHospitalTransferRequests());
      setNearbyRequests(getLocalRecords("transferRequests") as NearbyHospitalRequest[]);
      setLoadError(false);
    } catch (error) {
      console.error("Could not load local hospital portal data:", error);
      setLoadError(true);
      toast.error("Could not load this hospital's local data.");
    }
  }, []);

  const loadCollegeRequestHistory = useCallback(async () => {
    try {
      setCollegeRequestHistory(
        await backendRequest<HospitalCollegeRequestHistory[]>("/api/hospital-college-requests"),
      );
    } catch (error) {
      console.error("Could not load student donor request history:", error);
      toast.error(error instanceof Error ? error.message : "Could not load student donor request history.");
    }
  }, []);

  useEffect(() => {
    refresh();
    void loadCollegeRequestHistory();
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    window.addEventListener("storage", refresh);
    window.addEventListener("lifelink-local-data-changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", refresh);
      window.removeEventListener("lifelink-local-data-changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [loadCollegeRequestHistory, refresh]);

  useEffect(() => {
    const refreshCollegeHistory = (event: Event) => {
      if (event.type === "focus" || event.type === "storage") {
        void loadCollegeRequestHistory();
        return;
      }
      const collectionName = (event as CustomEvent<{ collectionName?: unknown }>).detail?.collectionName;
      if (collectionName === "collegeRequests" || collectionName === "responses") {
        void loadCollegeRequestHistory();
      }
    };
    window.addEventListener("lifelink-local-data-changed", refreshCollegeHistory);
    window.addEventListener("storage", refreshCollegeHistory);
    window.addEventListener("focus", refreshCollegeHistory);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refreshCollegeHistory);
      window.removeEventListener("storage", refreshCollegeHistory);
      window.removeEventListener("focus", refreshCollegeHistory);
    };
  }, [loadCollegeRequestHistory]);

  useEffect(() => {
    setRequestPromptFor(null);
  }, [hospitalId]);

  const hospitalInventory = useMemo(
    () => inventory.filter(record => record.hospital_id === hospitalId),
    [hospitalId, inventory],
  );
  const outgoingRequests = useMemo(
    () => requests.filter(request => request.requestingHospitalId === hospitalId)
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt)),
    [hospitalId, requests],
  );
  const incomingRequests = useMemo(
    () => requests.filter(request => {
      const hospitalAttempt = getHospitalTransferAttemptForHospital(request, hospitalId);
      return hospitalAttempt
        && (request.status === "awaiting_response" || request.status === "accepted");
    }).sort((first, second) => second.updatedAt.localeCompare(first.updatedAt)),
    [hospitalId, requests],
  );
  const incomingNearbyRequests = useMemo(
    () => nearbyRequests
      .filter(request =>
        request.requestingHospitalId !== hospitalId
        && request.notifiedHospitals.some(recipient => recipient.id === hospitalId)
        && (request.status === "active"
          || (request.status === "accepted" && request.respondedHospitalId === hospitalId))
      )
      .sort((first, second) => second.createdAt.localeCompare(first.createdAt)),
    [hospitalId, nearbyRequests],
  );
  const historyGroups = useMemo(() => ({
    sent: outgoingRequests
      .filter(request => request.status === "fulfilled" || request.status === "unavailable")
      .map(request => ({
        id: request.id,
        request,
        timestamp: request.updatedAt,
      })),
    received: requests
      .filter(request =>
        request.requestingHospitalId !== hospitalId
        && request.attempts.some(attempt =>
          attempt.recipientHospitalId === hospitalId
          && (attempt.status === "declined" || attempt.status === "timed_out" || attempt.status === "received")
        )
      )
      .map(request => ({
        id: request.id,
        request,
        timestamp: request.updatedAt,
      })),
    admin: nearbyRequests
      .filter(request =>
        request.requestingHospitalId !== hospitalId
        && request.notifiedHospitals.some(recipient => recipient.id === hospitalId)
        && request.status !== "active"
      )
      .map(request => ({
        id: `nearby:${request.id}`,
        nearbyRequest: request,
        timestamp: request.createdAt,
      })),
    college: collegeRequestHistory
      .filter(request => (request.fulfilledStudents?.length ?? 0) >= request.unitsNeeded)
      .map(request => ({
        id: `college:${request.id}`,
        collegeRequest: request,
        timestamp: request.createdAt,
      })),
  }), [collegeRequestHistory, hospitalId, nearbyRequests, outgoingRequests, requests]);
  const requestHistory = useMemo(() => [
    ...historyGroups.sent.map(item => ({ ...item, category: "sent" as const })),
    ...historyGroups.received.map(item => ({ ...item, category: "received" as const })),
    ...historyGroups.admin.map(item => ({ ...item, category: "admin" as const })),
    ...historyGroups.college.map(item => ({ ...item, category: "college" as const })),
  ].sort((first, second) => second.timestamp.localeCompare(first.timestamp)), [historyGroups]);
  const stockByGroup = useMemo(
    () => new Map(hospitalInventory.map(record => [record.blood_type, record.units])),
    [hospitalInventory],
  );

  if (!hospital) {
    return (
      <div className="mx-auto max-w-3xl rounded-xl border border-emergency/30 bg-card p-8 text-center">
        <h1 className="text-2xl font-bold">Hospital demo not found</h1>
        <p className="mt-2 text-muted-foreground">Choose NRP, FIMS, or Abirami Hospital.</p>
        <Button className="mt-5" onClick={() => navigate("/hospital/nrp")}>Open NRP Hospital</Button>
      </div>
    );
  }

  const submitRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const count = Number(unitsNeeded);
    if (!requestPromptFor || requestPromptFor !== bloodGroup) {
      toast.error("Choose a blood group from this hospital’s stock first.");
      return;
    }
    if (!Number.isInteger(count) || count < 1) {
      toast.error("Enter a whole number of units to request.");
      return;
    }
    setRequestSubmitting(true);
    try {
      const result = await createHospitalTransferRequest(hospital, bloodGroup, count);
      setRequestPromptFor(null);
      setUnitsNeeded("1");
      if (result.status === "awaiting_response") {
        toast.success(`Request sent to ${result.recipientHospitalName ?? "a nearby hospital"} (Tier ${result.radiusTier}).`);
      } else {
        toast.error("No nearby participating hospital has enough stock. The request is recorded as unavailable.");
      }
      void refreshBackendData()
        .then(refresh)
        .catch(error => {
          console.error("Blood request was sent, but its status could not be refreshed:", error);
          toast.error("Blood request was sent, but its latest status could not be refreshed. It will update when the connection recovers.");
        });
    } catch (error) {
      console.error("Could not create hospital blood request:", error);
      toast.error(error instanceof Error ? error.message : "Could not save this blood request.");
    } finally {
      setRequestSubmitting(false);
    }
  };

  const submitCollegeRequest = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const units = Number(collegeUnitsNeeded);
    if (!Number.isInteger(units) || units < 1) {
      toast.error("Enter at least one unit.");
      return;
    }
    try {
      await backendRequest("/api/college-blood-requests", {
        method: "POST",
        body: JSON.stringify({
          collegeName,
          bloodGroup: collegeBloodGroup,
          unitsNeeded: units,
        }),
      });
      await loadCollegeRequestHistory();
      toast.success(`Blood request sent to ${collegeName} College.`);
      setCollegeUnitsNeeded("1");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the College blood request.");
    }
  };

  const chooseBloodGroup = (group: string) => {
    setBloodGroup(group);
    setRequestPromptFor(group);
    requestSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
  };

  const respond = async (request: HospitalTransferRequest, decision: "accepted" | "declined") => {
    const currentAttempt = getCurrentHospitalTransferAttempt(request);
    if (!currentAttempt || respondingRequestId) return;
    setRespondingRequestId(request.id);
    try {
      if (decision === "accepted") {
        const stock = stockByGroup.get(request.bloodGroup) ?? 0;
        const maxOffer = Math.min(stock, request.unitsNeeded - request.unitsReceived);
        const count = Number(offerUnits[request.id] ?? maxOffer);
        await recordHospitalRecipientResponse(request.id, hospital.id, decision, count);
        toast.success(`Accepted ${count} unit(s). The response was saved.`);
      } else {
        await recordHospitalRecipientResponse(request.id, hospital.id, decision);
        toast.info("Declined. The response was saved and the next nearby hospital has been contacted.");
      }
      void refreshBackendData()
        .then(refresh)
        .catch(error => {
          console.error("Hospital response was saved, but its latest status could not be refreshed:", error);
          toast.error("Your response was saved, but the latest request status could not be refreshed. It will update when the connection recovers.");
        });
    } catch (error) {
      console.error("Could not record hospital response:", error);
      toast.error(error instanceof Error ? error.message : "Could not save this response.");
    } finally {
      setRespondingRequestId(null);
    }
  };

  const confirmReceipt = async (request: HospitalTransferRequest) => {
    try {
      await confirmHospitalTransferReceived(request.id, hospital.id);
      await refreshBackendData();
      refresh();
      toast.success("Received units and both hospital inventories have been updated.");
    } catch (error) {
      console.error("Could not confirm hospital blood receipt:", error);
      toast.error(error instanceof Error ? error.message : "Could not confirm receipt.");
    }
  };

  const respondToNearbyRequest = async (request: NearbyHospitalRequest) => {
    try {
      await backendRequest<void>(`/api/transfer-requests/${encodeURIComponent(request.id)}/response`, {
        method: "POST",
        body: JSON.stringify({ hospitalId }),
      });
      await refreshBackendData();
      refresh();
      toast.success("Response sent to the requesting hospital and admin dashboard.");
    } catch (error) {
      console.error("Could not respond to the nearby hospital request:", error);
      toast.error(error instanceof Error ? error.message : "Could not send this hospital response.");
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Building2 className="h-4 w-4" />Hospital portal
          </div>
          <h1 className="mt-2 text-3xl font-bold">{hospital.name}</h1>
          <p className="text-muted-foreground">{hospital.area}, Coimbatore · Shared PostgreSQL demo inventory</p>
        </div>
        {user?.role === "admin" && (
          <Link to="/hospital-network" className="text-sm font-semibold text-primary underline-offset-4 hover:underline">
            Open Central Admin Dashboard
          </Link>
        )}
      </header>

      {user?.role === "admin" && (
        <nav className="flex flex-wrap gap-2" aria-label="Demo hospital portals">
          {demoHospitals.map(item => (
            <Button
              key={item.id}
              variant={item.id === hospital.id ? "default" : "outline"}
              onClick={() => navigate(`/hospital/${item.id}`)}
            >
              {item.name}
            </Button>
          ))}
        </nav>
      )}

      {loadError ? (
        <div className="rounded-xl border border-dashed border-emergency/40 p-8 text-center">
          <p className="font-semibold">Hospital data could not be loaded.</p>
          <Button className="mt-4" variant="outline" onClick={refresh}>Retry</Button>
        </div>
      ) : (
        <>
          <section className="space-y-4 rounded-xl border border-border bg-card p-6">
            <div>
              <h2 className="text-xl font-bold">This hospital’s blood bank</h2>
              <p className="text-sm text-muted-foreground">Only {hospital.name} inventory is shown here. Units update when a transfer is received.</p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {hospitalInventory.map(record => {
                const { status, colorClass } = getBloodStockPresentation(record.units);
                const selected = requestPromptFor === record.blood_type;
                return (
                  <button
                    key={record.blood_type}
                    type="button"
                    aria-pressed={selected}
                    aria-label={`Select ${record.blood_type} blood for a request, ${record.units} units available, ${status}`}
                    title={`Request ${record.blood_type} blood from another hospital`}
                    onClick={() => chooseBloodGroup(record.blood_type)}
                    className={`rounded-lg border p-4 text-left transition hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${colorClass} ${selected ? "ring-2 ring-primary ring-offset-2 ring-offset-card" : ""}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-bold">{record.blood_type}</span>
                      <span className="text-xs font-medium">{status}</span>
                    </div>
                    <p className="mt-3 text-3xl font-bold">{record.units}</p>
                    <p className="text-xs opacity-80">units available</p>
                  </button>
                );
              })}
            </div>
          </section>

          <section ref={requestSectionRef} className="glass space-y-4 rounded-xl p-6">
            <div>
              <h2 className="text-xl font-bold">Request blood from another hospital</h2>
              <p className="text-sm text-muted-foreground">Choose a blood group from this hospital’s stock container; the nearest provider will receive the request directly.</p>
            </div>
            <form className="grid gap-4 sm:grid-cols-[1fr_180px_auto] sm:items-end" onSubmit={submitRequest}>
              <div className="rounded-lg border border-border bg-muted/30 px-4 py-3">
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Selected blood group</p>
                <p className="mt-1 text-2xl font-bold">{bloodGroup || "Choose from stock above"}</p>
              </div>
              <label className="space-y-2 text-sm font-semibold">
                Units required
                <input className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2" type="number" min={1} step={1} value={unitsNeeded} onChange={event => setUnitsNeeded(event.target.value)} />
              </label>
              <Button
                type="submit"
                className={`bg-emergency hover:bg-emergency/90 ${requestPromptFor === bloodGroup ? "glow-emergency animate-pulse-slow ring-2 ring-emergency/50" : ""}`}
                disabled={requestSubmitting || !requestPromptFor || requestPromptFor !== bloodGroup
                  || !Number.isInteger(Number(unitsNeeded)) || Number(unitsNeeded) < 1}
              >
                <Send className="mr-2 h-4 w-4" />{requestSubmitting ? "Sending request…" : "Request blood"}
              </Button>
            </form>
            {requestPromptFor && (
              <div role="status" aria-live="polite" className="rounded-md border border-emergency/40 bg-card p-3 text-xs">
                <p className="font-bold text-emergency">Request {requestPromptFor} blood?</p>
                <p className="mt-1 text-muted-foreground">Selected from the stock cards. Choose units, then send your request.</p>
              </div>
            )}
            {!requestPromptFor && (
              <p className="text-xs text-muted-foreground">Select a blood-group card above to enable the request button.</p>
            )}
          </section>

          <section className="grid gap-6 xl:grid-cols-2">
            <div className="glass space-y-4 rounded-xl p-6">
              <div>
                <h2 className="text-xl font-bold">Requests from this hospital</h2>
                <p className="text-sm text-muted-foreground">Track nearby hospital replies, ETA, and received units.</p>
              </div>
              {outgoingRequests.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No requests yet.</p>
              ) : outgoingRequests.map(request => {
                const currentAttempt = getCurrentHospitalTransferAttempt(request);
                const responseSeconds = currentAttempt?.status === "pending"
                  ? Math.max(0, Math.floor((new Date(currentAttempt.responseDeadlineAt).getTime() - now) / 1_000))
                  : null;
                const etaSeconds = currentAttempt?.status === "accepted"
                  ? getHospitalEtaRemainingSeconds(currentAttempt, now)
                  : null;
                return (
                  <article key={request.id} className="space-y-3 rounded-lg border border-border bg-card/60 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-lg font-bold text-emergency">{request.bloodGroup} · {request.unitsNeeded} unit(s)</p>
                        <p className="text-sm text-muted-foreground">{request.unitsReceived} received · {Math.max(0, request.unitsNeeded - request.unitsReceived)} remaining</p>
                      </div>
                      <RequestStatus status={request.status} />
                    </div>
                    {request.status === "pending_admin" && <p className="text-sm">Searching nearby hospitals directly.</p>}
                    {request.status === "awaiting_response" && currentAttempt && (
                      <p className="flex items-center gap-2 text-sm">
                        <Clock3 className="h-4 w-4 text-warning" />
                        Waiting for {currentAttempt.recipientHospitalName} · {currentAttempt.distanceKm.toFixed(1)} km · response in {formatCountdown(responseSeconds ?? 0)}
                      </p>
                    )}
                    {request.status === "accepted" && currentAttempt && (
                      <div className="space-y-2 rounded-md border border-success/30 bg-success/5 p-3">
                        <p className="font-semibold text-success">Response confirmed: {currentAttempt.recipientHospitalName}</p>
                        <p className="text-sm">{currentAttempt.offeredUnits} unit(s) · {currentAttempt.distanceKm.toFixed(1)} km · ETA estimate: {getHospitalEtaMinutes(currentAttempt) ?? 30} min (30-minute minimum)</p>
                        <p className="text-sm font-bold text-success">{etaSeconds === 0 ? "Estimated arrival reached" : `ETA ${formatCountdown(etaSeconds ?? 0)}`}</p>
                        <Button size="sm" onClick={() => confirmReceipt(request)}>
                          <ArrowDownToLine className="mr-2 h-4 w-4" />Received Blood
                        </Button>
                      </div>
                    )}
                    {request.status === "fulfilled" && <p className="font-semibold text-success">Request fulfilled · all requested units received.</p>}
                    {request.status === "unavailable" && <p className="text-sm text-emergency">No nearby hospital with enough available stock could fulfill this request.</p>}
                    {request.attempts.length > 0 && (
                      <ol className="space-y-1 border-l border-border pl-3 text-xs text-muted-foreground">
                        {request.attempts.map(attempt => (
                          <li key={attempt.id}>{attempt.recipientHospitalName} · {attempt.distanceKm.toFixed(1)} km · {attempt.status}</li>
                        ))}
                      </ol>
                    )}
                  </article>
                );
              })}
            </div>

            <div className="glass space-y-4 rounded-xl p-6">
              <div>
                <h2 className="text-xl font-bold">Requests sent to this hospital</h2>
                <p className="text-sm text-muted-foreground">
                  Accept or decline the current request. A decline or {hospitalRequestResponseWindowMs / 60_000}-minute timeout moves it to the next nearby provider.
                </p>
              </div>
              {incomingRequests.length === 0 ? (
                <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">No incoming hospital requests.</p>
              ) : incomingRequests.map(request => {
                const currentAttempt = getHospitalTransferAttemptForHospital(request, hospitalId);
                if (!currentAttempt) return null;
                const responseSeconds = Math.max(0, Math.floor((new Date(currentAttempt.responseDeadlineAt).getTime() - now) / 1_000));
                const etaSeconds = getHospitalEtaRemainingSeconds(currentAttempt, now);
                const availableUnits = stockByGroup.get(request.bloodGroup) ?? 0;
                const maximumOffer = Math.min(availableUnits, request.unitsNeeded - request.unitsReceived);
                const offerCount = Number(offerUnits[request.id] ?? maximumOffer);
                return (
                  <article key={request.id} className="space-y-3 rounded-lg border border-border bg-card/60 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-lg font-bold text-emergency">{request.bloodGroup} · {request.unitsNeeded} needed</p>
                        <p className="text-sm text-muted-foreground">From {request.requestingHospitalName} · {currentAttempt.distanceKm.toFixed(1)} km</p>
                      </div>
                      <RequestStatus status={request.status} />
                    </div>
                    {request.status === "awaiting_response" ? (
                      <>
                        <p className="flex items-center gap-2 text-sm"><Clock3 className="h-4 w-4 text-warning" />Respond within {formatCountdown(responseSeconds)}</p>
                        <label className="block space-y-1 text-sm font-semibold">
                          Units you can provide (stock: {availableUnits})
                          <input
                            className="mt-1 flex h-10 w-full rounded-md border border-input bg-background px-3 py-2"
                            type="number"
                            min={1}
                            max={maximumOffer}
                            step={1}
                            value={offerUnits[request.id] ?? String(maximumOffer)}
                            onChange={event => setOfferUnits(previous => ({ ...previous, [request.id]: event.target.value }))}
                          />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <Button disabled={Boolean(respondingRequestId) || !Number.isInteger(offerCount) || offerCount < 1 || offerCount > maximumOffer} onClick={() => respond(request, "accepted")}>
                            <CheckCircle2 className="mr-2 h-4 w-4" />{respondingRequestId === request.id ? "Saving response…" : "Accept request"}
                          </Button>
                          <Button variant="outline" disabled={Boolean(respondingRequestId)} onClick={() => respond(request, "declined")}>
                            <XCircle className="mr-2 h-4 w-4" />Decline
                          </Button>
                        </div>
                      </>
                    ) : (
                      <div className="rounded-md border border-success/30 bg-success/5 p-3">
                        <p className="font-semibold text-success">Offer accepted · {currentAttempt.offeredUnits} unit(s)</p>
                        <p className="text-sm">{currentAttempt.distanceKm.toFixed(1)} km · ETA estimate: {getHospitalEtaMinutes(currentAttempt) ?? 30} min (30-minute minimum)</p>
                        <p className="mt-1 text-sm font-bold text-success">{etaSeconds === 0 ? "Estimated arrival reached" : `ETA ${formatCountdown(etaSeconds ?? 0)}`}</p>
                        <p className="mt-2 text-xs text-muted-foreground">Waiting for the requesting hospital to confirm receipt.</p>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          </section>
          <section className="glass space-y-4 rounded-xl p-6">
            <div>
              <h2 className="text-xl font-bold">Nearby requests from the admin hub</h2>
              <p className="text-sm text-muted-foreground">Requests sent to this hospital based on blood group, available units, and radius.</p>
            </div>
            {incomingNearbyRequests.length === 0 ? (
              <p className="rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No nearby hospital requests are waiting for this hospital.
              </p>
            ) : incomingNearbyRequests.map(request => {
              const recipient = request.notifiedHospitals.find(item => item.id === hospitalId);
              const remainingSeconds = Math.max(0, Math.floor(
                (new Date(request.responseDeadlineAt).getTime() - now) / 1_000,
              ));
              const acceptedHere = request.status === "accepted" && request.respondedHospitalId === hospitalId;
              return (
                <article key={request.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-card/60 p-4">
                  <div>
                    <p className="text-lg font-bold text-emergency">{request.bloodGroup} · {request.unitsNeeded} unit(s) needed</p>
                    <p className="text-sm text-muted-foreground">
                      From {request.requestingHospitalName} · {recipient?.distanceKm.toFixed(2)} km · {recipient?.availableUnits} unit(s) available
                    </p>
                    {acceptedHere ? (
                      <p className="mt-1 text-sm font-semibold text-success">Response sent · waiting for the admin hub to update the requester.</p>
                    ) : (
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-warning">
                        <Clock3 className="h-4 w-4" />Reply within {formatCountdown(remainingSeconds)}
                      </p>
                    )}
                  </div>
                  {acceptedHere ? (
                    <RequestStatus status="accepted" />
                  ) : (
                    <Button onClick={() => void respondToNearbyRequest(request)}>
                      <CheckCircle2 className="mr-2 h-4 w-4" />Accept request
                    </Button>
                  )}
                </article>
              );
            })}
          </section>
          <section className="glass space-y-4 rounded-xl p-6">
            <div>
              <h2 className="flex items-center gap-2 text-xl font-bold">
                <History className="h-5 w-5 text-primary" />Request History
              </h2>
              <p className="text-sm text-muted-foreground">
                Expand each request to review its direction, status, units, hospital, and response history.
              </p>
            </div>
            <div className="grid gap-6 xl:grid-cols-3">
              {([
                {
                  id: "sent" as const,
                  label: "Requests from this hospital",
                  description: "Track nearby hospital replies, ETA, and received units.",
                },
                {
                  id: "received" as const,
                  label: "Requests sent to this hospital",
                  description: "Accept or decline the current request. A decline or 5-minute timeout moves it to the next nearby provider.",
                },
                {
                  id: "admin" as const,
                  label: "Nearby requests from the admin hub",
                  description: "Requests sent to this hospital based on blood group, available units, and radius.",
                },
                {
                  id: "college" as const,
                  label: "Student donor requests",
                  description: "Completed requests sent to colleges, including the students who fulfilled them.",
                },
              ]).map(category => {
                const categoryItems = requestHistory.filter(item => item.category === category.id);
                return (
                  <div
                    key={category.id}
                    className="glass rounded-xl p-6"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h3 className="text-xl font-bold">{category.label}</h3>
                        <p className="mt-1 text-sm text-muted-foreground">{category.description}</p>
                      </div>
                      <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-bold text-muted-foreground">
                        {categoryItems.length}
                      </span>
                    </div>
                    <div className="mt-4 space-y-3">
                      {categoryItems.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-border p-5 text-center text-sm text-muted-foreground">
                          No history in this category.
                        </p>
                      ) : categoryItems.map(item => {
                  if ("nearbyRequest" in item) {
                    const request = item.nearbyRequest;
                    const recipient = request.notifiedHospitals.find(recipient => recipient.id === hospitalId);
                    return (
                      <details key={item.id} className="group overflow-hidden rounded-lg border border-border bg-card/60">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-info/15 px-2.5 py-1 text-xs font-bold text-info">Incoming</span>
                            <span className="font-bold">{request.bloodGroup} · {request.unitsNeeded} unit(s)</span>
                            <span className="text-sm text-muted-foreground">From {request.requestingHospitalName}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">{new Date(request.createdAt).toLocaleString()}</span>
                            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                          </span>
                        </summary>
                        <div className="grid gap-3 border-t border-border p-4 text-sm sm:grid-cols-2">
                          <p><span className="font-semibold">Status:</span> {request.status === "active" ? "Awaiting reply" : request.status === "accepted" ? "Accepted" : "Timed out"}</p>
                          <p><span className="font-semibold">Requesting hospital:</span> {request.requestingHospitalName}</p>
                          <p><span className="font-semibold">Distance:</span> {recipient?.distanceKm.toFixed(2) ?? "Unavailable"} km</p>
                          <p><span className="font-semibold">Available at this hospital:</span> {recipient?.availableUnits ?? 0} unit(s)</p>
                          {request.respondedHospitalId === hospitalId && (
                            <p className="sm:col-span-2"><span className="font-semibold">Response:</span> Accepted by this hospital</p>
                          )}
                        </div>
                      </details>
                    );
                  }

                  if ("collegeRequest" in item) {
                    const request = item.collegeRequest;
                    return (
                      <details key={item.id} className="group overflow-hidden rounded-lg border border-border bg-card/60">
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-success/15 px-2.5 py-1 text-xs font-bold text-success">Fulfilled</span>
                            <span className="font-bold">{request.bloodGroup} · {request.unitsNeeded} unit(s)</span>
                            <span className="text-sm text-muted-foreground">{request.collegeName}</span>
                          </span>
                          <span className="flex items-center gap-2">
                            <span className="text-xs text-muted-foreground">{new Date(request.createdAt).toLocaleString()}</span>
                            <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                          </span>
                        </summary>
                        <div className="space-y-2 border-t border-border p-4 text-sm">
                          <p><span className="font-semibold">Hospital:</span> {request.hospitalName}</p>
                          <p><span className="font-semibold">College:</span> {request.collegeName}</p>
                          <p><span className="font-semibold">Blood group:</span> {request.bloodGroup}</p>
                          <p><span className="font-semibold">Units requested:</span> {request.unitsNeeded}</p>
                          <div>
                            <p className="font-semibold">Students who fulfilled it:</p>
                            <ul className="mt-1 list-inside list-disc">
                              {request.fulfilledStudents?.map(student => (
                                <li key={student.id}>{student.name} <span className="font-mono text-muted-foreground">({student.id})</span></li>
                              ))}
                            </ul>
                          </div>
                        </div>
                      </details>
                    );
                  }

                  const request = item.request;
                  const attempt = request.attempts.find(current => current.recipientHospitalId === hospitalId);
                  return (
                    <details key={item.id} className="group overflow-hidden rounded-lg border border-border bg-card/60">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                        <span className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${item.category === "sent" ? "bg-emergency/15 text-emergency" : "bg-warning/15 text-warning"}`}>
                            {item.category === "sent" ? "Sent" : "Received"}
                          </span>
                          <span className="font-bold">{request.bloodGroup} · {request.unitsNeeded} unit(s)</span>
                          <span className="text-sm text-muted-foreground">
                            {item.category === "sent"
                              ? `Requested from ${attempt?.recipientHospitalName ?? "nearby hospital"}`
                              : `From ${request.requestingHospitalName}`}
                          </span>
                        </span>
                        <span className="flex items-center gap-2">
                          <RequestStatus status={request.status} />
                          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
                        </span>
                      </summary>
                      <div className="grid gap-3 border-t border-border p-4 text-sm sm:grid-cols-2">
                        <p><span className="font-semibold">Created:</span> {new Date(request.createdAt).toLocaleString()}</p>
                        <p><span className="font-semibold">Updated:</span> {new Date(request.updatedAt).toLocaleString()}</p>
                        <p><span className="font-semibold">Units needed:</span> {request.unitsNeeded}</p>
                        <p><span className="font-semibold">Units received:</span> {request.unitsReceived}</p>
                        <p><span className="font-semibold">Blood group:</span> {request.bloodGroup}</p>
                        <p><span className="font-semibold">Status:</span> {request.status.replace("_", " ")}</p>
                        {attempt && (
                          <>
                            <p><span className="font-semibold">Provider:</span> {attempt.recipientHospitalName}</p>
                            <p><span className="font-semibold">Distance:</span> {attempt.distanceKm.toFixed(2)} km</p>
                            <p><span className="font-semibold">Provider response:</span> {attempt.status.replace("_", " ")}</p>
                            {attempt.offeredUnits && <p><span className="font-semibold">Offered units:</span> {attempt.offeredUnits}</p>}
                          </>
                        )}
                      </div>
                    </details>
                  );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
          <p className="text-xs text-muted-foreground">Hospital data is shared through the local PostgreSQL backend. SMS, WhatsApp, and real blood transport are not triggered.</p>
        </>
      )}
    </div>
  );
}

function RequestStatus({ status }: { status: HospitalTransferRequest["status"] }) {
  const display = {
    pending_admin: "Searching nearby",
    awaiting_response: "Awaiting response",
    accepted: "Accepted · delivery pending",
    fulfilled: "Fulfilled",
    unavailable: "No response within time",
  }[status];
  const style = status === "fulfilled" || status === "accepted"
    ? "bg-success/15 text-success"
    : status === "awaiting_response"
      ? "bg-warning/15 text-warning"
      : status === "unavailable"
        ? "bg-emergency/15 text-emergency"
        : "bg-muted text-muted-foreground";
  return <span className={`rounded-full px-3 py-1 text-xs font-bold ${style}`}>{display}</span>;
}
