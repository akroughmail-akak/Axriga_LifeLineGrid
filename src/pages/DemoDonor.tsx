import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Bell, CheckCircle2, Clock3, MapPin, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { demoColleges, getLocalRecords, refreshBackendData, updateLocalRecord, type AuditRecord, type DonorRecord, type DonorResponse } from "@/lib/localData";
import { toast } from "sonner";
import { useAuth } from "@/lib/authContext";

type InboxItem = {
  response: DonorResponse;
  alert: AuditRecord;
};

export default function DemoDonor() {
  const { user } = useAuth();
  const [college, setCollege] = useState(demoColleges[0]?.name ?? "");
  const [donorId, setDonorId] = useState("");
  const [donors, setDonors] = useState<DonorRecord[]>([]);
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [respondingId, setRespondingId] = useState<string | null>(null);
  const [responseErrors, setResponseErrors] = useState<Record<string, string>>({});

  const refreshInbox = useCallback(() => {
    try {
      const donorRecords = getLocalRecords("donors");
      const alertById = new Map<string, AuditRecord>();
      (getLocalRecords("auditLogs") as AuditRecord[]).forEach(alert => {
        if ((alert.action === "donor_request_recorded" || alert.action === "college_blood_request_recorded")
          && alert.alert_id) {
          alertById.set(alert.alert_id, alert);
        }
      });
      const seen = new Set<string>();
      const items = (getLocalRecords("responses") as DonorResponse[])
        .filter(response => {
          const alert = alertById.get(response.alert_id);
          const key = `${response.alert_id}:${response.donor_id}`;
          if (!alert || seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .flatMap(response => {
          const alert = alertById.get(response.alert_id);
          return alert ? [{ response, alert }] : [];
        });
      setDonors(donorRecords);
      setInbox(items);
      setLoadError(false);
    } catch (error) {
      console.error("Could not load the demo donor inbox:", error);
      setLoadError(true);
      toast.error("Could not load the demo donor inbox.");
    }
  }, []);

  useEffect(() => {
    refreshInbox();
    const refreshFromBackend = () => {
      void refreshBackendData().then(refreshInbox).catch(error => {
        console.error("Could not refresh the demo donor inbox:", error);
      });
    };
    window.addEventListener("storage", refreshInbox);
    window.addEventListener("lifelink-local-data-changed", refreshInbox);
    window.addEventListener("focus", refreshFromBackend);
    return () => {
      window.removeEventListener("storage", refreshInbox);
      window.removeEventListener("lifelink-local-data-changed", refreshInbox);
      window.removeEventListener("focus", refreshFromBackend);
    };
  }, [refreshInbox]);

  const collegeDonors = useMemo(
    () => donors.filter(donor => donor.college === college),
    [college, donors],
  );
  const selectedDonorId = user?.role === "donor"
    ? user.donorId ?? ""
    : user?.role === "student"
      ? user.studentId ?? ""
    : collegeDonors.some(donor => donor.id === donorId) ? donorId : collegeDonors[0]?.id ?? "";
  const selectedDonor = donors.find(donor => donor.id === selectedDonorId);
  const donorInbox = inbox
    .filter(item => item.response.donor_id === selectedDonorId)
    .sort((first, second) => second.alert.performed_at.localeCompare(first.alert.performed_at));
  const activeDonorInbox = donorInbox.filter(item => item.response.status === "pending");
  const requestHistory = donorInbox.filter(item => item.response.status !== "pending");
  const pendingCount = donorInbox.filter(item => item.response.status === "pending").length;

  const respond = async (item: InboxItem, status: "accepted" | "declined") => {
    setRespondingId(item.response.id);
    setResponseErrors(previous => {
      const next = { ...previous };
      delete next[item.response.id];
      return next;
    });
    try {
      await updateLocalRecord("responses", item.response.id, {
        status,
      });
      setInbox(previous => previous.map(entry =>
        entry.response.id === item.response.id
          ? { ...entry, response: { ...entry.response, status } }
          : entry
      ));
      refreshInbox();
      toast.success(`Demo response recorded: ${status}.`);
    } catch (error) {
      console.error("Could not save the demo donor response:", error);
      const message = error instanceof Error ? error.message : "Could not save the response.";
      setResponseErrors(previous => ({ ...previous, [item.response.id]: message }));
      toast.error(message);
    } finally {
      setRespondingId(null);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">
            {user?.role === "student"
                ? "My Student Blood Requests"
                : user?.role === "donor"
                ? "My Donor Inbox"
                : "Demo Donor"}
          </h1>
          <p className="mt-1 text-muted-foreground">
            {user?.role === "student"
              ? "Review blood requests assigned to your Student account and respond to them."
              : user?.role === "donor"
              ? "Review and respond to blood requests sent to your registered donor account."
              : "Donor inbox: choose a demo student to review and respond to shared blood requests."}
          </p>
        </div>
        <span className="inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/10 px-3 py-1.5 text-sm font-semibold text-primary">
          <Bell className="h-4 w-4" />Donor inbox · no real messages
        </span>
      </header>

      {user?.role === "admin" && <section className="glass grid gap-4 rounded-xl p-5 sm:grid-cols-2">
        <div className="space-y-2">
          <label htmlFor="demo-donor-college" className="text-sm font-semibold">College</label>
          <Select value={college} onValueChange={value => {
            setCollege(value);
            setDonorId("");
          }}>
            <SelectTrigger id="demo-donor-college"><SelectValue placeholder="Choose college" /></SelectTrigger>
            <SelectContent>
              {demoColleges.map(item => <SelectItem key={item.name} value={item.name}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <label htmlFor="demo-donor-student" className="text-sm font-semibold">Demo donor</label>
          <Select value={selectedDonorId} onValueChange={setDonorId} disabled={!collegeDonors.length}>
            <SelectTrigger id="demo-donor-student"><SelectValue placeholder="Choose donor" /></SelectTrigger>
            <SelectContent>
              {collegeDonors.map(donor => (
                <SelectItem key={donor.id} value={donor.id}>
                  {donor.name} · {donor.blood_group} · {donor.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </section>}

      {selectedDonor && (
        <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card p-5">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-primary/10 text-lg font-bold text-primary">
              {selectedDonor.avatar}
            </div>
            <div>
              <h2 className="text-lg font-bold">{selectedDonor.name}</h2>
              <p className="text-sm text-muted-foreground">{selectedDonor.id} · {selectedDonor.college}</p>
              <p className="mt-1 text-xs font-bold uppercase tracking-wider text-primary">Donor ID: {selectedDonor.id}</p>
              <p className="mt-1 text-sm font-semibold text-primary">{selectedDonor.blood_group}</p>
            </div>
          </div>
          <p className="rounded-full bg-warning/15 px-3 py-1.5 text-sm font-bold text-warning">
            {pendingCount} pending request{pendingCount === 1 ? "" : "s"}
          </p>
        </section>
      )}

      <section className="space-y-4">
        <h2 className="text-xl font-bold">Requests received</h2>
        {loadError ? (
          <div className="rounded-xl border border-dashed border-emergency/40 p-8 text-center">
            <p className="font-semibold">Demo inbox could not be loaded.</p>
            <Button className="mt-4" variant="outline" onClick={refreshInbox}>Retry</Button>
          </div>
        ) : !selectedDonor ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">No donor record is linked to this account.</p>
        ) : selectedDonor.verification_status === "pending" || !selectedDonor.verified ? (
          <div className="rounded-xl border border-dashed border-warning/40 bg-warning/5 p-10 text-center">
            <Bell className="mx-auto mb-3 h-8 w-8 text-warning" />
            <p className="font-semibold">Verification pending</p>
            <p className="mt-1 text-sm text-muted-foreground">Your selected hospital will review your proof ID before donor alerts are enabled.</p>
          </div>
        ) : activeDonorInbox.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <Bell className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="font-semibold">No pending requests for this donor</p>
          </div>
        ) : (
          activeDonorInbox.map(item => (
            <article key={item.response.id} className="glass rounded-xl border border-border p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-lg font-bold">
                    <span className="text-emergency">{item.alert.blood_type}</span>
                    <span>blood request</span>
                  </p>
                  <p className="mt-2 text-sm font-semibold">{item.alert.hospital}</p>
                  <p className="mt-1 flex items-center gap-1.5 text-sm text-muted-foreground">
                    <MapPin className="h-4 w-4" />{item.response.distance_km.toFixed(2)} km away
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.alert.performed_at ? new Date(item.alert.performed_at).toLocaleString() : "Time unavailable"}
                    {" · "}Request {item.response.alert_id.slice(0, 8)}
                  </p>
                  {user?.role === "admin" && <Link
                    className="mt-2 inline-flex text-sm font-semibold text-primary underline-offset-4 hover:underline"
                    to={`/vehicle-status?alertId=${encodeURIComponent(item.response.alert_id)}`}
                  >
                    View hospital tracker
                  </Link>}
                </div>
                {item.response.status === "pending" ? (
                  <div className="flex gap-2">
                    <Button
                      className="bg-success text-success-foreground hover:bg-success/90"
                      disabled={respondingId === item.response.id}
                      onClick={() => void respond(item, "accepted")}
                    >
                      <CheckCircle2 className="mr-2 h-4 w-4" />
                      {respondingId === item.response.id ? "Saving…" : "Accept"}
                    </Button>
                    <Button
                      variant="outline"
                      disabled={respondingId === item.response.id}
                      onClick={() => void respond(item, "declined")}
                    >
                      <XCircle className="mr-2 h-4 w-4" />
                      {respondingId === item.response.id ? "Saving…" : "Reject"}
                    </Button>
                  </div>
                ) : (
                  <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold capitalize ${
                    item.response.status === "accepted" ? "bg-success/15 text-success" : "bg-muted text-muted-foreground"
                  }`}>
                    {item.response.status === "accepted" ? <CheckCircle2 className="h-4 w-4" /> : <Clock3 className="h-4 w-4" />}
                    {item.response.status}
                  </span>
                )}
              </div>
              {responseErrors[item.response.id] && (
                <p role="alert" className="mt-3 rounded-lg border border-emergency/30 bg-emergency/5 p-3 text-sm text-emergency">
                  Could not save your response: {responseErrors[item.response.id]}
                </p>
              )}
              {item.response.status === "accepted" && (
                <p className="mt-4 rounded-lg bg-success/10 p-3 text-sm text-success">
                  Acceptance is recorded locally. The request stays open until the hospital marks a unit received. Use “View hospital tracker” to see its progress.
                </p>
              )}
            </article>
          ))
        )}
      </section>

      <section className="space-y-4">
        <h2 className="text-xl font-bold">Request History</h2>
        {!selectedDonor ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
            Link a donor record to view its request history.
          </p>
        ) : requestHistory.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-8 text-center text-muted-foreground">
            No responded or completed requests yet.
          </p>
        ) : (
          <div className="space-y-3">
            {requestHistory.map(item => {
              const statusLabel = item.response.status === "fulfilled"
                ? "Donation received"
                : item.response.status === "accepted"
                  ? "Accepted · waiting for hospital"
                  : "Declined";
              const statusClass = item.response.status === "fulfilled" || item.response.status === "accepted"
                ? "bg-success/15 text-success"
                : "bg-muted text-muted-foreground";
              return (
                <article key={item.response.id} className="rounded-xl border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-bold">{item.alert.blood_type} blood request</p>
                      <p className="text-sm text-muted-foreground">{item.alert.hospital}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {item.response.responded_at
                          ? new Date(item.response.responded_at).toLocaleString()
                          : item.alert.performed_at
                            ? new Date(item.alert.performed_at).toLocaleString()
                            : "Time unavailable"}
                        {" · "}Request {item.response.alert_id.slice(0, 8)}
                      </p>
                    </div>
                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${statusClass}`}>
                      {statusLabel}
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
