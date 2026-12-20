import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { CheckCircle2, ClipboardCheck, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendRequest } from "@/lib/backend";
import { coimbatoreAreas, getLocalRecords, refreshBackendData, type DonorRecord } from "@/lib/localData";
import { useAuth } from "@/lib/authContext";
import { toast } from "sonner";

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

export default function HospitalDonorRegister() {
  const { hospitalId: routeHospitalId = "" } = useParams();
  const { user } = useAuth();
  const hospitalId = user?.role === "hospital" ? user.hospitalId ?? "" : routeHospitalId;
  const [donors, setDonors] = useState<DonorRecord[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: "",
    bloodGroup: "O+",
    sex: "male" as "male" | "female",
    lastDonationDate: "",
    neverDonated: false,
    consent: true,
    area: "",
    mobile: "",
  });

  const refresh = useCallback(() => {
    try {
      setDonors((getLocalRecords("donors") as DonorRecord[])
        .filter(donor => donor.hospital_id === hospitalId)
        .sort((first, second) => first.id.localeCompare(second.id)));
    } catch (error) {
      console.error("Could not load hospital donor registrations:", error);
      toast.error("Could not load this hospital’s donor register.");
    }
  }, [hospitalId]);

  useEffect(() => {
    refresh();
    window.addEventListener("lifelink-local-data-changed", refresh);
    return () => window.removeEventListener("lifelink-local-data-changed", refresh);
  }, [refresh]);

  const pending = useMemo(() => donors.filter(donor => donor.verification_status === "pending"), [donors]);
  const verified = useMemo(() => donors.filter(donor => donor.verification_status !== "pending"), [donors]);

  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm(previous => ({ ...previous, [key]: value }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!coimbatoreAreas.includes(form.area)) {
      toast.error("Choose a listed Coimbatore area.");
      return;
    }
    setSubmitting(true);
    try {
      const created = await backendRequest<DonorRecord>("/api/hospital-donors", {
        method: "POST",
        body: JSON.stringify(form),
      });
      await refreshBackendData();
      refresh();
      setForm({
        name: "",
        bloodGroup: "O+",
        sex: "male",
        lastDonationDate: "",
        neverDonated: false,
        consent: true,
        area: "",
        mobile: "",
      });
      toast.success(`${created.name} registered with donor ID ${created.id}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not register this donor.");
    } finally {
      setSubmitting(false);
    }
  };

  const verify = async (donor: DonorRecord) => {
    try {
      await backendRequest<DonorRecord>(`/api/hospital-donors/${encodeURIComponent(donor.id)}/verify`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      await refreshBackendData();
      refresh();
      toast.success(`${donor.name} has been verified.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not verify this donor.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="flex items-center gap-2 text-sm font-semibold text-primary"><UserPlus className="h-4 w-4" />Hospital donor register</p>
        <h1 className="mt-2 text-3xl font-bold">Register a Donor</h1>
        <p className="mt-1 text-muted-foreground">Add people attending this hospital or verify community registrations for this hospital’s roster.</p>
      </header>

      <section className="glass rounded-xl p-6">
        <h2 className="text-xl font-bold">New hospital donor</h2>
        <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submit}>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="hospital-donor-name">Full name</Label>
            <Input id="hospital-donor-name" value={form.name} onChange={event => update("name", event.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="hospital-donor-blood">Blood group</Label>
            <select id="hospital-donor-blood" className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={form.bloodGroup} onChange={event => update("bloodGroup", event.target.value)}>
              {bloodGroups.map(group => <option key={group}>{group}</option>)}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hospital-donor-sex">Sex</Label>
            <select id="hospital-donor-sex" className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={form.sex} onChange={event => update("sex", event.target.value as "male" | "female")}>
              <option value="male">Male</option>
              <option value="female">Female</option>
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hospital-donor-last">Last donation date</Label>
            <Input
              id="hospital-donor-last"
              type="date"
              value={form.lastDonationDate}
              onChange={event => update("lastDonationDate", event.target.value)}
              disabled={form.neverDonated}
              required={!form.neverDonated}
            />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input
                type="checkbox"
                checked={form.neverDonated}
                onChange={event => {
                  update("neverDonated", event.target.checked);
                  if (event.target.checked) update("lastDonationDate", "");
                }}
              />
              Not donated yet
            </label>
          </div>
          <div className="space-y-2">
            <Label htmlFor="hospital-donor-area">Coimbatore area</Label>
            <Input id="hospital-donor-area" list="coimbatore-hospital-areas" value={form.area} onChange={event => update("area", event.target.value)} required />
            <datalist id="coimbatore-hospital-areas">
              {coimbatoreAreas.map(area => <option key={area} value={area} />)}
            </datalist>
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="hospital-donor-mobile">Mobile number</Label>
            <Input id="hospital-donor-mobile" type="tel" value={form.mobile} onChange={event => update("mobile", event.target.value)} required />
          </div>
          <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
            <input type="checkbox" checked={form.consent} onChange={event => update("consent", event.target.checked)} />
            <span>The donor consented to this hospital using their registration for donor requests.</span>
          </label>
          <Button className="sm:col-span-2" disabled={submitting}>
            {submitting ? "Registering…" : "Register donor"}
          </Button>
        </form>
      </section>

      {pending.length > 0 && (
        <section className="glass space-y-4 rounded-xl p-6">
          <h2 className="text-xl font-bold">Community registrations awaiting verification</h2>
          {pending.map(donor => (
            <article key={donor.id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-warning/30 bg-warning/5 p-4">
              <div>
                <p className="font-bold">{donor.name} · {donor.blood_group}</p>
                <p className="text-sm text-muted-foreground">{donor.id} · {donor.area} · Mobile: {donor.mobile}</p>
              </div>
              <Button onClick={() => void verify(donor)}><ClipboardCheck className="mr-2 h-4 w-4" />Verify donor</Button>
            </article>
          ))}
        </section>
      )}

      <section className="glass space-y-4 rounded-xl p-6">
        <h2 className="text-xl font-bold">This hospital’s donor register</h2>
        {verified.length === 0 ? (
          <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">No verified donors registered yet.</p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {verified.map(donor => (
              <article key={donor.id} className="rounded-lg border border-border bg-card/60 p-4">
                <p className="flex items-center gap-2 font-bold"><CheckCircle2 className="h-4 w-4 text-success" />{donor.name}</p>
                <p className="mt-1 text-sm text-muted-foreground">{donor.id} · {donor.blood_group} · {donor.area}</p>
                <p className="mt-1 text-xs text-muted-foreground">{donor.registration_type === "community" ? "Community registration" : "Hospital registration"}</p>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
