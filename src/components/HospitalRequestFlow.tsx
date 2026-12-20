import { useCallback, useEffect, useState } from "react";
import { Building2, ChevronDown, Clock3, MapPin, MessageSquare, Radio, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { backendRequest } from "@/lib/backend";
import {
  getDemoHospitals,
  getLocalRecords,
  refreshBackendData,
} from "@/lib/localData";
import { toast } from "sonner";

const radiusTiersKm = [5, 10, 15];
const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
type QueueFilter = "current" | "fulfilled" | "timed_out";

type NearbyHospital = {
  id: string;
  name: string;
  distanceKm: number;
  availableUnits: number;
};

type RequestStage = {
  tier: number;
  radiusKm: number;
  startedAt: string;
  deadlineAt: string;
  notifiedHospitals: NearbyHospital[];
};

type HospitalRequestRecord = {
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
  notifiedHospitals: NearbyHospital[];
  stages: RequestStage[];
  respondedHospitalId?: string;
  respondedAt?: string;
  createdAt: string;
};

type Props = {
  open: boolean;
  showQueue?: boolean;
  defaultHospitalId?: string;
  defaultBloodGroup?: string;
  onOpenChange: (open: boolean) => void;
  onRequestChange?: () => void;
};

const demoHospitals = getDemoHospitals();

function getStoredRequests() {
  return getLocalRecords("transferRequests") as HospitalRequestRecord[];
}

function formatRemaining(deadlineAt: string, now: number) {
  const remaining = Math.max(0, new Date(deadlineAt).getTime() - now);
  const minutes = Math.floor(remaining / 60_000);
  const seconds = Math.floor((remaining % 60_000) / 1_000);
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

export default function HospitalRequestFlow({
  open,
  showQueue = true,
  defaultHospitalId,
  defaultBloodGroup,
  onOpenChange,
  onRequestChange,
}: Props) {
  const [requestingHospitalId, setRequestingHospitalId] = useState(defaultHospitalId ?? "");
  const [bloodGroup, setBloodGroup] = useState(defaultBloodGroup ?? "");
  const [unitsNeeded, setUnitsNeeded] = useState("1");
  const [requests, setRequests] = useState<HospitalRequestRecord[]>([]);
  const [now, setNow] = useState(Date.now());
  const [queueFilter, setQueueFilter] = useState<QueueFilter>("fulfilled");

  const refreshRequests = useCallback(() => {
    setRequests(getStoredRequests().slice().reverse());
  }, []);

  useEffect(() => {
    try {
      refreshRequests();
    } catch (error) {
      console.error("Could not load hospital requests:", error);
      toast.error("Could not load hospital requests.");
    }
    window.addEventListener("lifelink-local-data-changed", refreshRequests);
    window.addEventListener("focus", refreshRequests);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refreshRequests);
      window.removeEventListener("focus", refreshRequests);
    };
  }, [refreshRequests]);

  useEffect(() => {
    if (!open) return;
    setRequestingHospitalId(defaultHospitalId ?? "");
    setBloodGroup(defaultBloodGroup ?? "");
  }, [open, defaultHospitalId, defaultBloodGroup]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedHospital = demoHospitals.find(hospital => hospital.id === requestingHospitalId);
  const parsedUnits = Number(unitsNeeded);
  const filteredRequests = requests.filter(request => {
    if (queueFilter === "current") return request.status === "active";
    if (queueFilter === "fulfilled") return request.status === "accepted";
    return request.status === "timed_out";
  });

  const createRequest = async () => {
    if (!selectedHospital || !bloodGroup || !Number.isInteger(parsedUnits) || parsedUnits < 1) {
      toast.error("Select the requesting hospital and blood group, then enter at least one unit.");
      return;
    }

    try {
      await backendRequest("/api/transfer-requests", {
        method: "POST",
        body: JSON.stringify({
          hospitalId: selectedHospital.id,
        bloodGroup,
        unitsNeeded: parsedUnits,
        }),
      });
      await refreshBackendData();
      refreshRequests();
      onRequestChange?.();
      onOpenChange(false);
      toast.success(`Request opened for nearby hospitals within ${radiusTiersKm[0]} km.`);
    } catch (error) {
      console.error("Could not create the hospital request:", error);
      toast.error(error instanceof Error ? error.message : "Could not save the hospital request.");
    }
  };

  const recordHospitalResponse = async (request: HospitalRequestRecord, hospitalId: string) => {
    try {
      await backendRequest(`/api/transfer-requests/${encodeURIComponent(request.id)}/response`, {
        method: "POST",
        body: JSON.stringify({ hospitalId }),
      });
      await refreshBackendData();
      refreshRequests();
      onRequestChange?.();
      toast.success("Hospital response recorded and shared with the requester.");
    } catch (error) {
      console.error("Could not record the hospital response:", error);
      toast.error(error instanceof Error ? error.message : "Could not record the hospital response.");
    }
  };

  const openRadiusTier = async (request: HospitalRequestRecord, tier: number) => {
    if (request.status !== "active" || tier <= request.tier || tier > radiusTiersKm.length) return;
    try {
      await backendRequest(`/api/transfer-requests/${encodeURIComponent(request.id)}/radius`, {
        method: "POST",
        body: JSON.stringify({ tier }),
      });
      await refreshBackendData();
      refreshRequests();
      onRequestChange?.();
      toast.success(`Hospital request widened to ${radiusTiersKm[tier - 1]} km.`);
    } catch (error) {
      console.error("Could not widen the hospital request:", error);
      toast.error(error instanceof Error ? error.message : "Could not widen the hospital request.");
    }
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Building2 className="h-5 w-5 text-emergency" />
              Request Nearby Hospitals
            </DialogTitle>
            <DialogDescription>
              Shared hospital-to-hospital stock request. Each radius tier waits 5 minutes for a response.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="requesting-hospital">Requesting hospital</Label>
              <Select value={requestingHospitalId} onValueChange={setRequestingHospitalId}>
                <SelectTrigger id="requesting-hospital"><SelectValue placeholder="Choose hospital" /></SelectTrigger>
                <SelectContent>
                  {demoHospitals.map(hospital => (
                    <SelectItem key={hospital.id} value={hospital.id}>{hospital.name} — {hospital.area}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor="request-blood-group">Blood group</Label>
                <Select value={bloodGroup} onValueChange={setBloodGroup}>
                  <SelectTrigger id="request-blood-group"><SelectValue placeholder="Select group" /></SelectTrigger>
                  <SelectContent>
                    {bloodGroups.map(group => <SelectItem key={group} value={group}>{group}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="request-units">Units needed</Label>
                <Input
                  id="request-units"
                  type="number"
                  min={1}
                  step={1}
                  value={unitsNeeded}
                  onChange={event => setUnitsNeeded(event.target.value)}
                />
              </div>
            </div>
            <div className="rounded-lg border border-info/30 bg-info/10 p-4 text-sm">
              <p className="font-medium">Escalation: 5 km → 10 km → 15 km</p>
              <p className="mt-1 text-xs text-muted-foreground">Each tier waits 5 minutes before automatic escalation.</p>
              <p className="mt-2 text-xs font-semibold text-primary">
                Requests appear in the responding hospital portal. SMS and WhatsApp are not configured.
              </p>
            </div>
          </div>
          <div className="flex gap-3">
            <Button variant="outline" className="flex-1" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button className="flex-1 bg-emergency hover:bg-emergency/90" onClick={createRequest}>
              <Send className="mr-2 h-4 w-4" />
              Open Hospital Request
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {showQueue && <section className="glass space-y-5 rounded-xl p-7">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-[21px] font-bold"><Radio className="h-5 w-5 text-primary" />Hospital Request Queue</h2>
            <p className="mt-1 text-[13px] font-medium text-foreground">Shared inter-hospital request status · 5-minute response window per tier.</p>
          </div>
          <span className="rounded-full border border-info/30 bg-info/10 px-3 py-1 text-sm font-semibold text-info">
            SMS / WhatsApp: demo only
          </span>
        </div>
        <div className="grid gap-2 sm:grid-cols-3" role="tablist" aria-label="Hospital request queue filter">
          {([
            { id: "fulfilled" as const, label: "Fulfilled", activeClass: "bg-success text-white", idleClass: "border-success/40 bg-success/10 text-success" },
            { id: "current" as const, label: "Current", activeClass: "bg-warning text-warning-foreground", idleClass: "border-warning/40 bg-warning/10 text-warning" },
            { id: "timed_out" as const, label: "Time Out", activeClass: "bg-emergency text-white", idleClass: "border-emergency/40 bg-emergency/10 text-emergency" },
          ]).map(option => (
            <button
              key={option.id}
              type="button"
              role="tab"
              aria-selected={queueFilter === option.id}
              onClick={() => setQueueFilter(option.id)}
              className={`w-full rounded-lg border px-4 py-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${queueFilter === option.id ? option.activeClass : option.idleClass}`}
            >
              {option.label}
            </button>
          ))}
        </div>
        {filteredRequests.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-5 text-center text-base font-medium text-foreground">
            No {queueFilter === "timed_out" ? "timed-out" : queueFilter} hospital requests.
          </p>
        ) : (
          <div className="space-y-3">
            {filteredRequests.slice(0, 5).map(request => {
              const respondedHospital = demoHospitals.find(hospital => hospital.id === request.respondedHospitalId);
              return (
                <details key={request.id} className="group overflow-hidden rounded-lg border border-border bg-card/60">
                  <summary className="grid cursor-pointer list-none gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:grid-cols-3 sm:items-center">
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base font-bold">
                      <span className="text-emergency">{request.bloodGroup}</span>
                      <span className="text-primary">{request.unitsNeeded} unit(s)</span>
                      <span className="text-foreground">{request.requestingHospitalName}</span>
                    </span>
                    <span className={`text-sm font-semibold ${
                      request.status === "active" ? "text-primary" :
                        request.status === "accepted" ? "text-success" : "text-emergency"
                    }`}>
                      {request.status === "active" ? (
                        <>Tier {request.tier} of {radiusTiersKm.length} · <span className="font-bold">{request.radiusKm} km radius</span></>
                      ) : request.status === "accepted" ? (
                        <>Response recorded from {respondedHospital?.name ?? "nearby hospital"}</>
                      ) : (
                        "No response within 15 km; request timed out"
                      )}
                    </span>
                    <span className="flex items-center justify-between gap-2 sm:justify-end">
                      <span className={`rounded-full px-2.5 py-1 text-xs font-bold capitalize ${
                        request.status === "active" ? "bg-warning/15 text-warning" :
                          request.status === "accepted" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                      }`}>{request.status.replace("_", " ")}</span>
                      <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                    </span>
                  </summary>
                  <div className="space-y-4 border-t border-border p-4">
                    <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                      <p><span className="font-semibold">Requester:</span> {request.requestingHospitalName}</p>
                      <p><span className="font-semibold">Blood group:</span> {request.bloodGroup}</p>
                      <p><span className="font-semibold">Units needed:</span> {request.unitsNeeded}</p>
                      <p><span className="font-semibold">Current tier:</span> {request.tier} of {radiusTiersKm.length}</p>
                      <p><span className="font-semibold">Radius:</span> {request.radiusKm} km</p>
                      <p><span className="font-semibold">Created:</span> {new Date(request.createdAt).toLocaleString()}</p>
                      {request.respondedHospitalId && (
                        <p><span className="font-semibold">Responding hospital:</span> {respondedHospital?.name ?? request.respondedHospitalId}</p>
                      )}
                      {request.respondedAt && (
                        <p><span className="font-semibold">Responded:</span> {new Date(request.respondedAt).toLocaleString()}</p>
                      )}
                    </div>
                    {request.status === "active" && (
                      <>
                      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] font-medium text-foreground">
                        <span className="inline-flex items-center gap-1"><Clock3 className="h-3.5 w-3.5 text-primary" />Next tier in <strong className="text-primary">{formatRemaining(request.responseDeadlineAt, now)}</strong></span>
                        <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5 text-primary" /><strong className="text-primary">{request.notifiedHospitals.length}</strong> matching hospital(s) with available stock</span>
                      </div>
                      {request.notifiedHospitals.length > 0 ? (
                        <div className="mt-3 space-y-2">
                          {request.notifiedHospitals.map(hospital => (
                            <div key={hospital.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-primary/10 bg-primary/5 px-3 py-2 text-[13px]">
                              <span className="font-semibold text-foreground">
                                {hospital.name}
                                <span className="ml-1.5 font-bold text-primary">· {hospital.distanceKm.toFixed(2)} km</span>
                                <span className="ml-1.5 font-bold text-success">· {hospital.availableUnits} units</span>
                              </span>
                              <Button size="sm" variant="outline" onClick={() => recordHospitalResponse(request, hospital.id)}>
                                <MessageSquare className="mr-1.5 h-3.5 w-3.5" />Record response
                              </Button>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="mt-2 text-[13px] font-medium text-foreground">No matching stock at this tier. It will widen automatically after the response window.</p>
                      )}
                      <div className="mt-4 flex flex-wrap justify-end gap-2">
                        {[2, 3].filter(tier => tier > request.tier).map(tier => (
                          <Button
                            key={tier}
                            size="sm"
                            variant="outline"
                            onClick={() => openRadiusTier(request, tier)}
                          >
                            Tier {tier} radius · {radiusTiersKm[tier - 1]} km
                          </Button>
                        ))}
                      </div>
                      </>
                    )}
                    {request.status === "timed_out" && (
                      <p className="text-[13px] font-medium text-foreground">Tried 5 km, 10 km, and 15 km. SMS/WhatsApp were not sent.</p>
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        )}
      </section>}
    </>
  );
}
