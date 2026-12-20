import { useMemo, useState, type FormEvent } from "react";
import { Eye, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendRequest } from "@/lib/backend";
import { useAuth } from "@/lib/authContext";
import { getLocalRecords, refreshBackendData, type DonorRecord } from "@/lib/localData";
import { toast } from "sonner";

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];
const collegeAliases: Record<string, string> = {
  Rathinam: "Demo College 1",
  Karpagam: "Demo College 2",
  Hindusthan: "Demo College 3",
  SNS: "Demo College 4",
  "Christ King": "Demo College 5",
};

export default function CollegeDonarStudent() {
  const { user } = useAuth();
  const collegeName = user?.collegeName ?? "";
  const alias = collegeAliases[collegeName] ?? collegeName;
  const [mode, setMode] = useState<"register" | "view">("register");
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    name: "",
    age: "",
    bloodGroup: "O+",
    department: "",
    mobile: "",
  });

  const students = useMemo(
    () => (getLocalRecords("donors") as DonorRecord[])
      .filter(donor => donor.college === alias || donor.college_name === collegeName)
      .sort((first, second) => first.id.localeCompare(second.id)),
    [alias, collegeName],
  );

  const update = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm(previous => ({ ...previous, [key]: value }));
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const age = Number(form.age);
    if (!Number.isInteger(age) || age < 17 || age > 90) {
      toast.error("Enter a valid student age.");
      return;
    }
    setSubmitting(true);
    try {
      const created = await backendRequest<DonorRecord>("/api/college-students", {
        method: "POST",
        body: JSON.stringify({
          name: form.name,
          age,
          bloodGroup: form.bloodGroup,
          department: form.department,
          mobile: form.mobile,
        }),
      });
      await refreshBackendData();
      setForm({ name: "", age: "", bloodGroup: "O+", department: "", mobile: "" });
      setMode("view");
      toast.success(`${created.name} registered with ${created.id}.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not register the student.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <header>
        <h1 className="text-3xl font-bold">{collegeName} · Donar Student</h1>
        <p className="text-muted-foreground">Register and review student donor records in ID order.</p>
      </header>

      <div className="grid gap-3 sm:grid-cols-2">
        <Button
          className={mode === "register" ? "bg-emergency text-white hover:bg-emergency/90" : "border-emergency/40 bg-emergency/10 text-emergency"}
          variant={mode === "register" ? "default" : "outline"}
          onClick={() => setMode("register")}
        >
          <UserPlus className="mr-2 h-4 w-4" />Register Student
        </Button>
        <Button
          className={mode === "view" ? "bg-success text-white hover:bg-success/90" : "border-success/40 bg-success/10 text-success"}
          variant={mode === "view" ? "default" : "outline"}
          onClick={() => setMode("view")}
        >
          <Eye className="mr-2 h-4 w-4" />View the Donar Student
        </Button>
      </div>

      {mode === "register" ? (
        <section className="glass rounded-xl p-6">
          <h2 className="text-xl font-bold">Register Student</h2>
          <form className="mt-5 grid gap-4 sm:grid-cols-2" onSubmit={submit}>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="student-name">Name</Label>
              <Input id="student-name" value={form.name} onChange={event => update("name", event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-age">Age</Label>
              <Input id="student-age" type="number" min={17} max={90} value={form.age} onChange={event => update("age", event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-blood">Blood group</Label>
              <select id="student-blood" className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={form.bloodGroup} onChange={event => update("bloodGroup", event.target.value)}>
                {bloodGroups.map(group => <option key={group}>{group}</option>)}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-department">Department</Label>
              <Input id="student-department" value={form.department} onChange={event => update("department", event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-mobile">Mobile number</Label>
              <Input id="student-mobile" value={form.mobile} onChange={event => update("mobile", event.target.value)} required />
            </div>
            <Button className="bg-emergency text-white hover:bg-emergency/90 sm:col-span-2" disabled={submitting}>
              {submitting ? "Registering…" : "Register Student"}
            </Button>
          </form>
        </section>
      ) : (
        <section className="glass space-y-4 rounded-xl p-6">
          <h2 className="text-xl font-bold">Student Donor List</h2>
          {students.length === 0 ? (
            <p className="rounded-lg border border-dashed border-border p-8 text-center text-muted-foreground">No students registered for this college.</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {students.map(student => (
                <article key={student.id} className="rounded-lg border border-border bg-card/60 p-4">
                  <p className="font-bold">{student.name}</p>
                  <p className="text-sm text-muted-foreground">{student.id} · {student.blood_group}</p>
                  <p className="mt-1 text-xs text-muted-foreground">{student.department ?? "Department unavailable"} · {student.mobile ?? "Mobile unavailable"}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
