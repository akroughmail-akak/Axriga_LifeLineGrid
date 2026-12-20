import { useMemo, useState } from "react";
import { Eye, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { demoColleges, getLocalRecords, saveLocalRecord, type DonorRecord } from "@/lib/localData";
import { toast } from "sonner";

export default function RegisteredCollege() {
  const [selectedCollege, setSelectedCollege] = useState<string | null>(null);
  const donors = useMemo(() => getLocalRecords("donors") as DonorRecord[], []);
  const collegeDonors = selectedCollege
    ? donors.filter(donor => donor.college === selectedCollege)
    : [];

  const requestMore = async (college: string) => {
    try {
      await saveLocalRecord("auditLogs", {
        action: "college_donor_registration_request",
        college,
        performed_at: new Date().toISOString(),
      });
      toast.success(`Registration request recorded for ${college}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the registration request.");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">Registered College</h1>
        <p className="mt-1 text-muted-foreground">Demo college donor rosters and registration requests.</p>
      </header>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {demoColleges.map((college, index) => {
          const count = donors.filter(donor => donor.college === college.name).length;
          return (
            <article key={college.name} className="glass space-y-4 rounded-xl p-5">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-primary">Demo College {index + 1}</p>
                <h2 className="mt-1 text-xl font-bold">{college.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{count} STU donors registered</p>
              </div>
              <div className="grid gap-2">
                <Button className="bg-success text-success-foreground hover:bg-success/90" onClick={() => setSelectedCollege(selectedCollege === college.name ? null : college.name)}>
                  <Eye className="mr-2 h-4 w-4" />View the STU-Donors List
                </Button>
                <Button className="bg-info text-white hover:bg-info/90" onClick={() => void requestMore(college.name)}>
                  <UserPlus className="mr-2 h-4 w-4" />Request for More Donar Register
                </Button>
              </div>
            </article>
          );
        })}
      </div>
      {selectedCollege && (
        <section className="glass space-y-4 rounded-xl p-6">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold">{selectedCollege}</h2>
              <p className="text-sm text-muted-foreground">{collegeDonors.length} registered STU donors</p>
            </div>
            <Button variant="outline" onClick={() => setSelectedCollege(null)}>Close list</Button>
          </div>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {collegeDonors.map(donor => (
              <article key={donor.id} className="rounded-lg border border-border bg-card/60 p-3">
                <p className="font-semibold">{donor.name}</p>
                <p className="text-sm text-muted-foreground">{donor.id} · {donor.blood_group}</p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
