import { useEffect, useState, type FormEvent } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { Activity, Building2, GraduationCap, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { backendRequest } from "@/lib/backend";
import { coimbatoreAreas, getDemoHospitals } from "@/lib/localData";
import { getRoleHome, useAuth, type AuthRole } from "@/lib/authContext";
import { Ambulance, RadioTower } from "lucide-react";

type SetupState = { firstAdminRequired: boolean };
type FormMode = "signin" | "signup";

type AuthRoleChoice = AuthRole;

const roles: Array<{ id: AuthRoleChoice; label: string }> = [
  { id: "admin", label: "Admin" },
  { id: "hospital", label: "Hospital" },
  { id: "college", label: "College" },
  { id: "student", label: "Student" },
  { id: "donor", label: "Common Donar" },
  { id: "ambulance_driver", label: "Ambulance Driver" },
  { id: "traffic_officer", label: "Traffic Officer" },
];

const bloodGroups = ["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"];

export default function AuthPage() {
  const { user, loading, signIn, signUp, signUpCollege, signUpStudent, registerCommunity } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState<AuthRoleChoice | null>(null);
  const [mode, setMode] = useState<FormMode | null>(null);
  const [setup, setSetup] = useState<SetupState | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [setupError, setSetupError] = useState<string | null>(null);

  const [district, setDistrict] = useState("Coimbatore");
  const [hospitalId, setHospitalId] = useState("nrp");
  const [accountName, setAccountName] = useState("");
  const [collegeName, setCollegeName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [donorId, setDonorId] = useState("");
  const [commonName, setCommonName] = useState("");
  const [commonMobile, setCommonMobile] = useState("");
  const [commonBlood, setCommonBlood] = useState("O+");
  const [commonSex, setCommonSex] = useState<"male" | "female">("male");
  const [commonArea, setCommonArea] = useState("");
  const [commonHospital, setCommonHospital] = useState<"nrp" | "fims" | "abirami">("nrp");
  const [neverDonated, setNeverDonated] = useState(false);
  const [lastDonation, setLastDonation] = useState("");
  const [studentName, setStudentName] = useState("");
  const [studentCollege, setStudentCollege] = useState("Rathinam");
  const [studentBlood, setStudentBlood] = useState("O+");
  const [studentDepartment, setStudentDepartment] = useState("");
  const [studentMobile, setStudentMobile] = useState("");

  useEffect(() => {
    let active = true;
    void backendRequest<SetupState>("/api/auth/setup")
      .then(value => {
        if (active) setSetup(value);
      })
      .catch(error => {
        if (active) setSetupError(error instanceof Error ? error.message : "Could not connect to the backend.");
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) return <main className="grid min-h-screen place-items-center text-muted-foreground">Restoring your secure session…</main>;
  if (user) return <Navigate to={getRoleHome(user)} replace />;

  const nearbyHospitals = getDemoHospitals().filter(hospital =>
    ["nrp", "fims", "abirami"].includes(hospital.id) && hospital.area === commonArea
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!role || !mode) return;
    setSubmitting(true);
    setFormError(null);
    try {
      let account;
      if (mode === "signin") {
        const identifier = role === "college"
          ? accountName
          : role === "hospital" || role === "admin" || role === "ambulance_driver" || role === "traffic_officer"
            ? email
            : role === "donor" || role === "student"
              ? donorId
              : email;
        account = await signIn(identifier, password);
      } else if (role === "ambulance_driver" || role === "traffic_officer") {
        account = await signUp({ email, password, role });
      } else if (role === "college") {
        account = await signUpCollege({ accountName, password, collegeName, district: district as "Coimbatore" | "Chennai" });
      } else if (role === "student") {
        account = await signUpStudent({
          name: studentName,
          password,
          collegeName: studentCollege,
          bloodGroup: studentBlood as "A+" | "A-" | "B+" | "B-" | "O+" | "O-" | "AB+" | "AB-",
          department: studentDepartment,
          mobile: studentMobile,
        });
      } else if (role === "donor") {
        if (!coimbatoreAreas.includes(commonArea)) throw new Error("Choose a listed Coimbatore area.");
        if (!nearbyHospitals.some(hospital => hospital.id === commonHospital)) throw new Error("Choose a nearby hospital.");
        if (!neverDonated && !lastDonation) throw new Error("Choose a last donation date or Not donated yet.");
        account = await registerCommunity({
          password,
          name: commonName,
          bloodGroup: commonBlood,
          sex: commonSex,
          neverDonated,
          consent: true,
          area: commonArea,
          hospitalId: commonHospital,
          mobile: commonMobile,
          lastDonationDate: neverDonated ? undefined : lastDonation,
        });
      } else {
        account = await signUp({
          email,
          password,
          role,
          hospitalId,
          district: district as "Coimbatore" | "Chennai",
          accountName,
        });
      }
      navigate(getRoleHome(account), { replace: true });
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not complete authentication.");
    } finally {
      setSubmitting(false);
    }
  };

  const roleIcon = (id: AuthRoleChoice) =>
    id === "hospital" ? Building2
      : id === "college" ? GraduationCap
        : id === "ambulance_driver" ? Ambulance
          : id === "traffic_officer" ? RadioTower
            : id === "admin" ? Activity
              : UserRound;

  return (
    <main className="grid min-h-screen place-items-center bg-background px-4 py-10">
      <Card className="w-full max-w-2xl border-border/80 shadow-xl">
        <CardHeader className="text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
            <Activity className="h-7 w-7" />
          </div>
          <CardTitle className="text-2xl">LifeLink Grid</CardTitle>
          <CardDescription>{role ? `${role === "donor" ? "Common Donar" : role} account` : "Choose an account type"}</CardDescription>
        </CardHeader>
        <CardContent>
          {setupError ? (
            <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">{setupError}</p>
          ) : !setup ? (
            <p role="status" className="py-6 text-center text-sm text-muted-foreground">Connecting to the local backend…</p>
          ) : (
            <div className="space-y-5">
              {!role && (
                <div className="grid gap-3 sm:grid-cols-2">
                  {roles.map(item => {
                    const Icon = roleIcon(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setRole(item.id);
                          setMode(null);
                          setFormError(null);
                        }}
                        className="flex min-h-24 items-center gap-3 rounded-xl border border-border bg-card p-4 text-left transition hover:border-primary/50"
                      >
                        <Icon className="h-7 w-7 text-primary" />
                        <span className="font-bold">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}

              {role && (
                <>
                  {(() => {
                    const selectedRole = roles.find(item => item.id === role);
                    const SelectedIcon = roleIcon(role);
                    return (
                      <div className="flex items-center justify-between rounded-xl border border-primary/30 bg-primary/5 p-4">
                        <div className="flex items-center gap-3">
                          <SelectedIcon className="h-7 w-7 text-primary" />
                          <div>
                            <p className="text-xs text-muted-foreground">Selected role</p>
                            <p className="font-bold">{selectedRole?.label}</p>
                          </div>
                        </div>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => {
                            setRole(null);
                            setMode(null);
                            setFormError(null);
                          }}
                        >
                          Change role
                        </Button>
                      </div>
                    );
                  })()}
                  {
                    <div className={`grid gap-2 ${role === "admin" ? "grid-cols-1" : "grid-cols-2"}`}>
                      <Button type="button" variant={mode === "signin" ? "default" : "outline"} onClick={() => setMode("signin")}>Sign In</Button>
                      {role !== "admin" && <Button type="button" variant={mode === "signup" ? "default" : "outline"} onClick={() => setMode("signup")}>Sign Up</Button>}
                    </div>
                  }
                </>
              )}

              {role && mode && (
                <form className="space-y-4" onSubmit={submit}>
                  {(role === "ambulance_driver" || role === "traffic_officer") && (
                    <>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input type="email" value={email} onChange={event => setEmail(event.target.value)} required />
                      </div>
                      <div className="space-y-2">
                        <Label>Password</Label>
                        <Input type="password" value={password} onChange={event => setPassword(event.target.value)} required />
                      </div>
                    </>
                  )}
                  {role === "admin" && (
                    <>
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input type="email" value={email} onChange={event => setEmail(event.target.value)} required />
                      </div>
                      <div className="space-y-2">
                        <Label>Password</Label>
                        <Input type="password" value={password} onChange={event => setPassword(event.target.value)} required />
                      </div>
                    </>
                  )}
                  {role === "hospital" && (
                    <>
                      {mode === "signup" && (
                        <>
                          <div className="space-y-2">
                            <Label>District</Label>
                            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={district} onChange={event => setDistrict(event.target.value)}>
                              <option>Coimbatore</option><option>Chennai</option>
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label>Hospital name</Label>
                            <select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={hospitalId} onChange={event => setHospitalId(event.target.value)}>
                              <option value="nrp">NRP Hospital</option><option value="fims">FIMS Hospital</option><option value="abirami">Abirami Hospital</option>
                            </select>
                          </div>
                          <div className="space-y-2">
                            <Label>Name of hospital user</Label>
                            <Input value={accountName} onChange={event => setAccountName(event.target.value)} required />
                          </div>
                        </>
                      )}
                      <div className="space-y-2">
                        <Label>Email</Label>
                        <Input type="email" value={email} onChange={event => setEmail(event.target.value)} required />
                      </div>
                    </>
                  )}
                  {role === "college" && (
                    mode === "signin"
                      ? <div className="space-y-2"><Label>College account name</Label><Input value={accountName} onChange={event => setAccountName(event.target.value)} required /></div>
                      : <>
                          <div className="space-y-2"><Label>District</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={district} onChange={event => setDistrict(event.target.value)}><option>Coimbatore</option><option>Chennai</option></select></div>
                          <div className="space-y-2"><Label>College name</Label><Input list="college-options" value={collegeName} onChange={event => setCollegeName(event.target.value)} required /><datalist id="college-options">{["Rathinam", "Karpagam", "Hindusthan", "SNS", "Christ King"].map(name => <option key={name} value={name} />)}</datalist></div>
                          <div className="space-y-2"><Label>Name of user</Label><Input value={accountName} onChange={event => setAccountName(event.target.value)} required /></div>
                        </>
                  )}
                  {role === "student" && (
                    mode === "signin"
                      ? <div className="space-y-2"><Label>Student ID</Label><Input value={donorId} onChange={event => setDonorId(event.target.value)} required /></div>
                      : <>
                          <div className="space-y-2"><Label>Student name</Label><Input value={studentName} onChange={event => setStudentName(event.target.value)} required /></div>
                          <div className="space-y-2"><Label>College</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={studentCollege} onChange={event => setStudentCollege(event.target.value)}>{["Rathinam", "Karpagam", "Hindusthan", "SNS", "Christ King"].map(name => <option key={name}>{name}</option>)}</select></div>
                          <div className="space-y-2"><Label>Blood group</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={studentBlood} onChange={event => setStudentBlood(event.target.value)}>{bloodGroups.map(group => <option key={group}>{group}</option>)}</select></div>
                          <div className="space-y-2"><Label>Department</Label><Input value={studentDepartment} onChange={event => setStudentDepartment(event.target.value)} required /></div>
                          <div className="space-y-2"><Label>Mobile number</Label><Input value={studentMobile} onChange={event => setStudentMobile(event.target.value)} required /></div>
                        </>
                  )}
                  {role === "donor" && (
                    mode === "signin"
                      ? <div className="space-y-2"><Label>Registered donor ID</Label><Input value={donorId} onChange={event => setDonorId(event.target.value)} required /></div>
                      : <>
                          <div className="space-y-2"><Label>Name</Label><Input value={commonName} onChange={event => setCommonName(event.target.value)} required /></div>
                          <div className="space-y-2"><Label>Mobile number</Label><Input value={commonMobile} onChange={event => setCommonMobile(event.target.value)} required /></div>
                          <div className="space-y-2"><Label>Blood group</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={commonBlood} onChange={event => setCommonBlood(event.target.value)}>{bloodGroups.map(group => <option key={group}>{group}</option>)}</select></div>
                          <div className="space-y-2"><Label>Sex</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={commonSex} onChange={event => setCommonSex(event.target.value as "male" | "female")}><option value="male">Male</option><option value="female">Female</option></select></div>
                          <div className="space-y-2"><Label>Area</Label><Input list="common-areas" value={commonArea} onChange={event => setCommonArea(event.target.value)} required /><datalist id="common-areas">{coimbatoreAreas.map(area => <option key={area} value={area} />)}</datalist></div>
                          <div className="space-y-2"><Label>Nearby hospital</Label><select className="flex h-10 w-full rounded-md border border-input bg-background px-3" value={commonHospital} onChange={event => setCommonHospital(event.target.value as "nrp" | "fims" | "abirami")}>{nearbyHospitals.map(hospital => <option key={hospital.id} value={hospital.id}>{hospital.name}</option>)}</select></div>
                          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={neverDonated} onChange={event => setNeverDonated(event.target.checked)} /> Not donated yet</label>
                          {!neverDonated && <div className="space-y-2"><Label>Last donation date</Label><Input type="date" value={lastDonation} onChange={event => setLastDonation(event.target.value)} /></div>}
                        </>
                  )}
                  {role !== "college" && mode === "signin" && role === "hospital" && (
                    <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></div>
                  )}
                  {role === "college" && <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></div>}
                  {role === "student" && <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></div>}
                  {role === "donor" && <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></div>}
                  {role === "hospital" && mode === "signup" && <div className="space-y-2"><Label>Password</Label><Input type="password" value={password} onChange={event => setPassword(event.target.value)} required /></div>}
                  {formError && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{formError}</p>}
                  <Button className="w-full" disabled={submitting}>
                    {submitting ? "Please wait…" : mode === "signin" ? "Continue" : "Create account"}
                  </Button>
                </form>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </main>
  );
}
