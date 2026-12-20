import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { ShieldCheck, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getRoleHome, useAuth } from "@/lib/authContext";
import { coimbatoreAreas, getDemoHospitals } from "@/lib/localData";
import { toast } from "sonner";

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const communityHospitalIds = ["nrp", "fims", "abirami"] as const;

export default function CommunityDonorRegistration() {
  const navigate = useNavigate();
  const { registerCommunity } = useAuth();
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    password: "",
    name: "",
    bloodGroup: "O+",
    sex: "male" as "male" | "female",
    lastDonationDate: "",
    neverDonated: false,
    consent: true,
    area: "",
    hospitalId: "" as "" | (typeof communityHospitalIds)[number],
    mobile: "",
  });

  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm(previous => ({ ...previous, [key]: value }));
  };

  const nearbyHospitals = getDemoHospitals()
    .filter(hospital =>
      communityHospitalIds.includes(hospital.id as (typeof communityHospitalIds)[number])
      && hospital.area === form.area
    );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!coimbatoreAreas.includes(form.area)) {
      toast.error("Choose a listed Coimbatore area.");
      return;
    }
    if (!communityHospitalIds.includes(form.hospitalId as (typeof communityHospitalIds)[number])) {
      toast.error("Choose a nearby hospital for the selected area.");
      return;
    }
    setSubmitting(true);
    try {
      const user = await registerCommunity({
        ...form,
        hospitalId: form.hospitalId as (typeof communityHospitalIds)[number],
        lastDonationDate: form.neverDonated ? undefined : form.lastDonationDate,
        mobile: form.mobile,
      });
      toast.success("Community donor registered. Your hospital will verify the supplied proof.");
      navigate(getRoleHome(user), { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not register this donor.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <UserRound className="h-6 w-6" />
            </div>
            <div>
              <CardTitle>Community Donor Registration</CardTitle>
              <CardDescription>Register yourself with a nearby hospital. Verification is reviewed by that hospital.</CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <form className="grid gap-5 sm:grid-cols-2" onSubmit={submit}>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="community-name">Full name</Label>
              <Input id="community-name" value={form.name} onChange={event => update("name", event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-password">Password</Label>
              <Input id="community-password" type="password" minLength={12} value={form.password} onChange={event => update("password", event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-blood-group">Blood group</Label>
              <select id="community-blood-group" className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={form.bloodGroup} onChange={event => update("bloodGroup", event.target.value)}>
                {bloodGroups.map(group => <option key={group}>{group}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-sex">Sex</Label>
              <select id="community-sex" className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={form.sex} onChange={event => update("sex", event.target.value as "male" | "female")}>
                <option value="male">Male</option>
                <option value="female">Female</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-last-donation">Last donation date</Label>
              <Input
                id="community-last-donation"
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
              <Label htmlFor="community-area">Coimbatore area</Label>
              <Input
                id="community-area"
                list="coimbatore-community-areas"
                value={form.area}
                onChange={event => {
                  update("area", event.target.value);
                  update("hospitalId", "");
                }}
                required
              />
              <datalist id="coimbatore-community-areas">
                {coimbatoreAreas.map(area => <option key={area} value={area} />)}
              </datalist>
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-hospital">Nearby Hospital</Label>
              <select
                id="community-hospital"
                className="flex h-10 w-full rounded-md border border-input bg-background px-3"
                value={form.hospitalId}
                onChange={event => update("hospitalId", event.target.value as (typeof communityHospitalIds)[number])}
                disabled={!nearbyHospitals.length}
                required
              >
                <option value="">
                  {form.area ? "Choose a nearby hospital" : "Choose an area first"}
                </option>
                {nearbyHospitals.map(hospital => (
                  <option key={hospital.id} value={hospital.id}>{hospital.name}</option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">
                {form.area
                  ? nearbyHospitals.length
                    ? "Hospitals shown are in the selected area."
                    : "No nearby demo hospital is available in this area."
                  : "Select a Coimbatore area to see nearby hospitals."}
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="community-mobile">Mobile number</Label>
              <Input id="community-mobile" type="tel" value={form.mobile} onChange={event => update("mobile", event.target.value)} required />
            </div>
            <label className="flex items-start gap-3 rounded-lg border border-border p-3 text-sm sm:col-span-2">
              <input type="checkbox" checked={form.consent} onChange={event => update("consent", event.target.checked)} />
              <span>I consent to this hospital using my registration for donor requests and eligibility checks.</span>
            </label>
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-sm sm:col-span-2">
              <p className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" />Pending verification</p>
              <p className="mt-1 text-muted-foreground">The hospital reviews your proof. Your account can sign in, but you won’t receive alerts until verified.</p>
            </div>
            <Button className="sm:col-span-2" disabled={submitting}>
              {submitting ? "Registering…" : "Register community donor"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
