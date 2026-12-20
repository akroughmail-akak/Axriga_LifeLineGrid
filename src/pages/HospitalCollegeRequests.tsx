import { useEffect, useMemo, useState, type FormEvent } from "react";
import { ArrowDownToLine, CheckCircle2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { backendRequest } from "@/lib/backend";
import { getLocalRecords, refreshBackendData, type DonorRecord } from "@/lib/localData";
import { useAuth } from "@/lib/authContext";
import { toast } from "sonner";

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const collegeTiers = [
  { tier: 1, radius: "0–5 km", colleges: ["Rathinam", "Karpagam"] },
  { tier: 2, radius: "5–10 km", colleges: ["Christ King", "Hindusthan"] },
  { tier: 3, radius: "10–20 km", colleges: ["SNS"] },
] as const;

type CollegeRequest = {
  id: string;
  collegeName: string;
  hospitalId: string;
  hospitalName: string;
  bloodGroup: string;
  unitsNeeded: number;
  status: "pending" | "sent" | "fulfilled";
  createdAt: string;
};

export default function HospitalCollegeRequests() {
  const { user } = useAuth();
  const [bloodGroup, setBloodGroup] = useState("O+");
  const [units, setUnits] = useState("1");
  const [requests, setRequests] = useState<CollegeRequest[]>([]);
  const [selectedTier, setSelectedTier] = useState<1 | 2 | 3>(1);

  const load = async () => {
    setRequests(await backendRequest<CollegeRequest[]>("/api/hospital-college-requests"));
  };

  useEffect(() => { void load(); }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const tier = collegeTiers.find(item => item.tier === selectedTier);
      if (!tier) throw new Error("Choose a routing tier.");
      for (const collegeName of tier.colleges) {
        await backendRequest("/api/college-blood-requests", {
          method: "POST",
          body: JSON.stringify({ collegeName, bloodGroup, unitsNeeded: Number(units) }),
        });
      }
      await refreshBackendData();
      await load();
      toast.success(`Request sent to ${tier.colleges.join(" and ")}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send the request.");
    }
  };

  const receive = async (request: CollegeRequest) => {
    try {
      await backendRequest(`/api/college-blood-requests/${encodeURIComponent(request.id)}/received`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await refreshBackendData();
      await load();
      toast.success("Blood received and request fulfilled.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record receipt.");
    }
  };

  const responses = getLocalRecords("responses") as Array<{ id: string; alert_id: string; donor_id: string; status: string }>;
  const donors = getLocalRecords("donors") as DonorRecord[];
  const responsesByRequest = useMemo(() => {
    const map = new Map<string, typeof responses>();
    responses.filter(response => response.status === "accepted").forEach(response => {
      map.set(response.alert_id, [...(map.get(response.alert_id) ?? []), response]);
    });
    return map;
  }, [responses]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">Clg_donar_request</h1>
        <p className="text-muted-foreground">Requests are routed to Colleges automatically by distance tier.</p>
      </header>

      <section className="glass space-y-4 rounded-xl p-6">
        <h2 className="text-xl font-bold">Request student donors from nearby Colleges</h2>
        <form className="grid gap-4 sm:grid-cols-3 sm:items-end" onSubmit={submit}>
          <div className="space-y-2 sm:col-span-3">
            <p className="text-sm font-semibold">Automatic college routing</p>
            <div className="grid gap-2 md:grid-cols-3">
              {collegeTiers.map(tier => (
                <button
                  type="button"
                  key={tier.tier}
                  onClick={() => setSelectedTier(tier.tier)}
                  className={`rounded-lg border p-3 text-left ${selectedTier === tier.tier ? "border-primary bg-primary/10" : "border-border"}`}
                >
                  <p className="font-bold">Tier {tier.tier} · {tier.radius}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{tier.colleges.join(", ")}</p>
                </button>
              ))}
            </div>
          </div>
          <label className="space-y-2 text-sm font-semibold">Blood group
            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={bloodGroup} onChange={event => setBloodGroup(event.target.value)}>
              {bloodGroups.map(group => <option key={group}>{group}</option>)}
            </select>
          </label>
          <label className="space-y-2 text-sm font-semibold">Units required
            <input className="flex h-10 w-full rounded-md border border-input bg-background px-3" type="number" min={1} value={units} onChange={event => setUnits(event.target.value)} />
          </label>
          <Button type="submit" className="sm:col-span-3"><Send className="mr-2 h-4 w-4" />Send request to selected tier Colleges</Button>
        </form>
      </section>

      <section className="space-y-3">
        {requests.map(request => {
          const accepted = responsesByRequest.get(request.id) ?? [];
          return (
            <article key={request.id} className="rounded-xl border border-border bg-card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="font-bold">{request.collegeName} · {request.bloodGroup} · {request.unitsNeeded} unit(s)</p>
                  <p className="text-sm text-muted-foreground">{request.status}</p>
                </div>
                {request.status !== "fulfilled" && accepted.length > 0 && (
                  <Button onClick={() => void receive(request)}>
                    <ArrowDownToLine className="mr-2 h-4 w-4" />Confirm blood received
                  </Button>
                )}
                {request.status === "fulfilled" && <span className="inline-flex items-center gap-1 text-sm font-bold text-success"><CheckCircle2 className="h-4 w-4" />Received</span>}
              </div>
              {accepted.length > 0 && (
                <div className="mt-4 space-y-2">
                  {accepted.map(response => {
                    const donor = donors.find(item => item.id === response.donor_id);
                    return <p key={response.id} className="rounded-md bg-success/10 p-3 text-sm">{donor?.name ?? response.donor_id} · {response.donor_id} · Accepted</p>;
                  })}
                </div>
              )}
            </article>
          );
        })}
      </section>
    </div>
  );
}
