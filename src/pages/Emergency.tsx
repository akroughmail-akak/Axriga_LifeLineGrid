import { Mic, AlertCircle, Phone, Database } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { getDemoHospitals, getLocalRecords, saveLocalRecord, updateLocalRecord } from "@/lib/localData";
import { toast } from "sonner";
import DonorRequestFlow from "@/components/DonorRequestFlow";
import { useAuth } from "@/lib/authContext";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

type EmergencyRecord = {
  id: string;
  hospital_id?: string;
  blood_type?: string;
  activated_at?: string;
  status?: string;
};

export default function Emergency() {
  const { user } = useAuth();
  const hospitalId = user?.role === "hospital" ? user.hospitalId ?? "" : "";
  const hospital = getDemoHospitals().find(item => item.id === hospitalId);
  const [activated, setActivated] = useState(false);
  const [caseId, setCaseId] = useState("");
  const [loading, setLoading] = useState(false);
  const [emergencyTrigger, setEmergencyTrigger] = useState(0);
  const [patScanBloodGroup, setPatScanBloodGroup] = useState("B-");
  const [patRequestDialogOpen, setPatRequestDialogOpen] = useState(false);

  useEffect(() => {
    if (!hospitalId) return;
    const activeEmergency = (getLocalRecords("emergencies") as EmergencyRecord[])
      .filter(record => record.hospital_id === hospitalId && record.status === "active")
      .sort((first, second) => (second.activated_at ?? "").localeCompare(first.activated_at ?? ""))[0];
    if (!activeEmergency) return;
    setCaseId(activeEmergency.id);
    if (activeEmergency.blood_type) setPatScanBloodGroup(activeEmergency.blood_type);
    setActivated(true);
  }, [hospitalId]);

  const handleEmergencyActivation = async () => {
    setLoading(true);
    setCaseId("");
    try {
      const emergencyData = {
        blood_type: patScanBloodGroup,
        hospital: hospital?.name ?? "Hospital",
        hospital_id: hospitalId,
        activated_at: new Date().toISOString(),
        corridor_activated: true,
        voice_command: `I need ${patScanBloodGroup} blood at ${hospital?.name ?? "the hospital"} now`,
        status: "active"
      };

      const localId = await saveLocalRecord("emergencies", emergencyData);
      setCaseId(localId);
      setActivated(true);
      setEmergencyTrigger(previous => previous + 1);
      setPatRequestDialogOpen(false);
      toast.success("Pat-donor request saved. Patient-donor scan started; WhatsApp sending is simulated.");

      if ("speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
        const utterance = new SpeechSynthesisUtterance(
          `Pat-donor request for ${patScanBloodGroup} saved. Patient-donor scan started at ${hospital?.name ?? "the hospital"}.`
        );
        window.speechSynthesis.speak(utterance);
      }

    } catch (error) {
      console.error("Emergency Activation Error:", error);
      toast.error(
        error instanceof Error
          ? `Emergency request could not be saved: ${error.message}`
          : "Emergency request could not be saved because of an unexpected error.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleReset = async () => {
    if (!caseId) {
      setActivated(false);
      return;
    }

    setLoading(true);
    try {
      await updateLocalRecord("emergencies", caseId, {
        status: "resolved",
        resolved_at: new Date().toISOString(),
      });
      setActivated(false);
      setCaseId("");
      toast.success("Emergency marked resolved.");
    } catch (error) {
      console.error("Emergency reset failed:", error);
      toast.error("Could not resolve the saved local emergency request.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <div>
        <h1 className="text-3xl font-bold mb-2">Emergency Mode</h1>
        <p className="text-muted-foreground">Create a local donor request or activate the separate emergency corridor demo.</p>
      </div>

      <DonorRequestFlow
        defaultHospitalId={hospitalId}
        emergencyBloodGroup={patScanBloodGroup}
        emergencyTrigger={emergencyTrigger}
        emergencyControl={
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setPatRequestDialogOpen(true)}
              disabled={loading || activated}
              aria-label={activated ? "Pat-donor request recorded" : "Pat_donor_request"}
              className="flex h-24 w-24 items-center justify-center rounded-full border-4 border-white bg-emergency shadow-lg transition-transform hover:scale-105 active:scale-95 disabled:cursor-default sm:h-28 sm:w-28"
            >
              {activated
                ? <AlertCircle className="h-10 w-10 text-white sm:h-11 sm:w-11" />
                : <Mic className="h-10 w-10 text-white sm:h-11 sm:w-11" />}
            </button>
            <span className="text-base font-bold leading-5 text-red-700">
              {loading ? "Saving..." : activated ? "Pat-donor request recorded" : "Pat_donor_request"}
            </span>
          </div>
        }
        emergencyStatus={activated ? (
          <div className="relative grid gap-3 rounded-xl border border-success/30 bg-success/5 p-4 sm:grid-cols-[1fr_auto] sm:items-center">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-success/10 p-2 text-success"><Phone className="h-5 w-5" /></div>
              <div>
                <p className="font-bold text-success">                Pat-donor request recorded locally</p>
                <p className="mt-1 text-sm text-foreground">
                  Own-hospital patient-donor scanning is active; real WhatsApp is not sent.
                </p>
                {caseId && (
                  <p className="mt-1 flex items-center gap-2 text-xs font-medium text-primary">
                    <Database className="h-3.5 w-3.5" />
                    Case reference: <span className="font-mono">{caseId}</span>
                  </p>
                )}
              </div>
            </div>
            <Button size="sm" onClick={handleReset} variant="outline" disabled={loading}>
              {loading ? "Saving..." : "Reset System"}
            </Button>
          </div>
        ) : undefined}
      />

      <Dialog open={patRequestDialogOpen} onOpenChange={setPatRequestDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pat_donor_request</DialogTitle>
            <DialogDescription>
              Select the patient’s blood group, then start the scan of this hospital’s patient-donor records.
            </DialogDescription>
          </DialogHeader>
          <label className="space-y-2 text-sm font-medium">
            Blood group
            <Select value={patScanBloodGroup} onValueChange={setPatScanBloodGroup}>
              <SelectTrigger aria-label="Patient blood group">
                <SelectValue placeholder="Select blood group" />
              </SelectTrigger>
              <SelectContent>
                {["A+", "A-", "B+", "B-", "O+", "O-", "AB+", "AB-"].map(group => (
                  <SelectItem key={group} value={group}>{group}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => setPatRequestDialogOpen(false)} disabled={loading}>
              Cancel
            </Button>
            <Button type="button" onClick={handleEmergencyActivation} disabled={loading || activated}>
              {loading ? "Saving..." : "Start patient donor scan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Instructions */}
      <div className="glass rounded-xl p-6">
        <h3 className="text-lg font-bold mb-4">How Emergency Mode Works (Demo)</h3>
        <div className="grid md:grid-cols-2 gap-4">
          <div className="space-y-3">
            <div className="flex gap-3">
              <div className="w-8 h-8 bg-primary/20 rounded-full flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-primary">1</span>
              </div>
              <div>
                <p className="font-medium">Log Request</p>
                <p className="text-sm text-muted-foreground">Press Pat_donor_request, choose the blood group in its dialog, then start scanning this hospital’s patient-donor records.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="w-8 h-8 bg-primary/20 rounded-full flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-primary">2</span>
              </div>
              <div>
                <p className="font-medium">Save Request</p>
                <p className="text-sm text-muted-foreground">
                  The request is saved in PostgreSQL with a local case reference
                </p>
              </div>
            </div>
          </div>
          <div className="space-y-3">
            <div className="flex gap-3">
              <div className="w-8 h-8 bg-primary/20 rounded-full flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-primary">3</span>
              </div>
              <div>
                <p className="font-medium">Donor Notifications</p>
                <p className="text-sm text-muted-foreground">Pat_donor_request opens the verified profile scanner for this hospital’s patient-donor records. WhatsApp is simulated in this demo.</p>
              </div>
            </div>
            <div className="flex gap-3">
              <div className="w-8 h-8 bg-primary/20 rounded-full flex items-center justify-center shrink-0">
                <span className="text-sm font-bold text-primary">4</span>
              </div>
              <div>
                <p className="font-medium">Traffic Signals</p>
                <p className="text-sm text-muted-foreground">The corridor is simulated locally; real traffic signals are not controlled</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
