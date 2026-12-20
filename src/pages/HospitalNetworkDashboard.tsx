import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, CheckCircle2, Clock3, MapPin, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  getHospitalTransferRequests,
  refreshBackendData,
  type HospitalTransferRequest,
} from "@/lib/localData";
import { formatCountdown, getCurrentHospitalTransferAttempt, getHospitalEtaRemainingSeconds } from "@/lib/hospitalTransfers";
import { toast } from "sonner";
import HospitalRequestFlow from "@/components/HospitalRequestFlow";

export default function HospitalNetworkDashboard() {
  const [requests, setRequests] = useState<HospitalTransferRequest[]>([]);
  const [now, setNow] = useState(Date.now());
  const [loadError, setLoadError] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setRequests(getHospitalTransferRequests().sort((first, second) =>
        second.createdAt.localeCompare(first.createdAt)
      ));
      setLoadError(false);
    } catch (error) {
      try {
        await refreshBackendData();
        setRequests(getHospitalTransferRequests().sort((first, second) =>
          second.createdAt.localeCompare(first.createdAt)
        ));
        setLoadError(false);
      } catch (retryError) {
        console.error("Could not load the hospital network dashboard:", retryError);
        setLoadError(true);
        toast.error("Could not load local hospital transfer requests.");
      }
    }
  }, []);

  useEffect(() => {
    void refresh();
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
  }, [refresh]);

  const summary = useMemo(() => ({
    routing: requests.filter(request => request.status === "pending_admin").length,
    waiting: requests.filter(request => request.status === "awaiting_response").length,
    accepted: requests.filter(request => request.status === "accepted").length,
    fulfilled: requests.filter(request => request.status === "fulfilled").length,
  }), [requests]);

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-sm font-semibold text-primary">
            <Building2 className="h-4 w-4" />Centralized local hospital network
          </div>
          <h1 className="mt-2 text-3xl font-bold">Hospital Network Dashboard</h1>
          <p className="text-muted-foreground">Administer requests from NRP, FIMS, and Abirami Hospital demo portals with shared PostgreSQL state.</p>
        </div>
        <span className="rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary">
          Existing Health Command Center remains unchanged
        </span>
      </header>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Summary label="Routing request" value={summary.routing} />
        <Summary label="Waiting for hospital reply" value={summary.waiting} />
        <Summary label="Accepted · delivery pending" value={summary.accepted} />
        <Summary label="Fulfilled" value={summary.fulfilled} />
      </div>

      <section className="glass space-y-4 rounded-xl p-6">
        <div>
          <h2 className="text-xl font-bold">Central request queue</h2>
          <p className="text-sm text-muted-foreground">
            Dispatch one nearby provider at a time. Each provider has five minutes to respond; a timeout automatically advances to the next available hospital.
          </p>
        </div>

        {loadError ? (
          <div className="rounded-lg border border-dashed border-emergency/40 p-8 text-center">
            <p className="font-semibold">Hospital queue could not be loaded.</p>
            <Button className="mt-3" variant="outline" onClick={() => void refresh()}>Retry</Button>
          </div>
        ) : requests.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">
            No hospital requests yet. Submit a request from any demo hospital portal.
          </p>
        ) : (
          <div className="space-y-4">
            {requests.map(request => {
              const currentAttempt = getCurrentHospitalTransferAttempt(request);
              const responseSeconds = currentAttempt?.status === "pending"
                ? Math.max(0, Math.floor((new Date(currentAttempt.responseDeadlineAt).getTime() - now) / 1_000))
                : null;
              const etaSeconds = currentAttempt?.status === "accepted"
                ? getHospitalEtaRemainingSeconds(currentAttempt, now)
                : null;
              return (
                <article key={request.id} className="space-y-4 rounded-xl border border-border bg-card/60 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xl font-bold text-emergency">{request.bloodGroup} · {request.unitsNeeded} unit(s) needed</p>
                      <p className="mt-1 text-sm font-medium">
                        Requester: {request.requestingHospitalName}
                        {" · "}{request.unitsReceived} received
                        {" · "}{Math.max(0, request.unitsNeeded - request.unitsReceived)} remaining
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        Created {new Date(request.createdAt).toLocaleString()}
                      </p>
                    </div>
                    <RequestStatus status={request.status} />
                  </div>

                  {request.status === "pending_admin" && (
                    <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                      <p className="text-sm">Searching nearby providers automatically.</p>
                    </div>
                  )}

                  {request.status === "awaiting_response" && currentAttempt && (
                    <div className="rounded-lg border border-warning/30 bg-warning/5 p-4">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">
                        <Clock3 className="h-4 w-4 text-warning" />
                        Waiting for {currentAttempt.recipientHospitalName}
                        <span className="inline-flex items-center gap-1 text-primary">
                          <MapPin className="h-3.5 w-3.5" />{currentAttempt.distanceKm.toFixed(2)} km
                        </span>
                      </p>
                      <p className="mt-2 text-sm font-bold">Automatic next-hospital dispatch in {formatCountdown(responseSeconds ?? 0)}</p>
                    </div>
                  )}

                  {request.status === "accepted" && currentAttempt && (
                    <div className="rounded-lg border border-success/30 bg-success/5 p-4">
                      <p className="font-bold text-success">Response confirmed from {currentAttempt.recipientHospitalName}</p>
                      <p className="mt-1 text-sm">
                        {currentAttempt.offeredUnits} unit(s) · {currentAttempt.distanceKm.toFixed(2)} km · ETA estimate: 30 minutes minimum.
                      </p>
                      <p className="mt-1 text-sm font-bold text-success">
                        {etaSeconds === 0 ? "Estimated arrival reached · awaiting requester confirmation" : `ETA ${formatCountdown(etaSeconds ?? 0)}`}
                      </p>
                    </div>
                  )}

                  {request.status === "fulfilled" && (
                    <p className="rounded-lg bg-success/10 p-3 font-semibold text-success">
                      Blood received by {request.requestingHospitalName}. Both hospital inventories are updated.
                    </p>
                  )}
                  {request.status === "unavailable" && (
                    <div className="rounded-lg bg-emergency/10 p-3">
                      <p className="font-semibold text-emergency">No provider response within the given time.</p>
                    </div>
                  )}

                  {request.attempts.length > 0 && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <h3 className="text-sm font-bold">Provider attempt history</h3>
                      <ol className="grid gap-2 md:grid-cols-2">
                        {request.attempts.map((attempt, index) => (
                          <li key={attempt.id} className="flex items-center justify-between gap-3 rounded-md border border-border bg-background/70 p-3 text-sm">
                            <span>
                              <span className="font-semibold">Attempt {index + 1}: {attempt.recipientHospitalName}</span>
                              <span className="block text-xs text-muted-foreground">{attempt.distanceKm.toFixed(2)} km · {new Date(attempt.sentAt).toLocaleTimeString()}</span>
                            </span>
                            <AttemptStatus status={attempt.status} />
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>
      <HospitalRequestFlow open={false} showQueue onOpenChange={() => undefined} />
      <p className="text-xs text-muted-foreground">Demo inbox only: no external messages are sent. Five-minute response timers run on the backend across pages and tabs.</p>
    </div>
  );
}

function Summary({ label, value }: { label: string; value: number }) {
  return (
    <div className="glass rounded-xl p-4">
      <p className="text-sm font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
    </div>
  );
}

function RequestStatus({ status }: { status: HospitalTransferRequest["status"] }) {
  const label = {
    pending_admin: "Finding provider",
    awaiting_response: "Awaiting response",
    accepted: "Accepted",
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
  return <span className={`rounded-full px-3 py-1 text-xs font-bold ${style}`}>{label}</span>;
}

function AttemptStatus({ status }: { status: string }) {
  const style = status === "accepted" || status === "received"
    ? "text-success"
    : status === "pending"
      ? "text-warning"
      : status === "declined"
        ? "text-emergency"
        : "text-muted-foreground";
  return <span className={`flex shrink-0 items-center gap-1 text-xs font-bold capitalize ${style}`}>
    {status === "accepted" || status === "received"
      ? <CheckCircle2 className="h-3.5 w-3.5" />
      : status === "declined" || status === "timed_out"
        ? <XCircle className="h-3.5 w-3.5" />
        : <Clock3 className="h-3.5 w-3.5" />}
    {status.replace("_", " ")}
  </span>;
}
