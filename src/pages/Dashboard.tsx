import { AlertTriangle, Activity, Users, TrendingDown, MapPin, Send, Building2, CheckCircle2, Clock3, XCircle } from "lucide-react";
import StatCard from "@/components/StatCard";
import { Button } from "@/components/ui/button";
import { useCallback, useState, useEffect } from "react";
import { toast } from "sonner";
import {
  getDemoHospitals,
  getLocalRecords,
  isDonorEligible,
  type AuditRecord,
  type DonorRecord,
  type DonorResponse,
  type InventoryRecord,
} from "@/lib/localData";
import { Skeleton } from "@/components/ui/skeleton";
import { useNavigate } from "react-router-dom";
import HospitalRequestFlow from "@/components/HospitalRequestFlow";

type Shortage = {
  hospital: string;
  type: string;
  units: number;
  days: number | null;
  severity: "high" | "medium";
};

type ActivityItem = {
  id: string;
  action: string;
  detail: string;
  time: string;
  type: "emergency" | "success" | "info";
  responseStatus: "fulfilled" | "pending" | "declined";
};

const demoHospitals = getDemoHospitals();

export default function Dashboard() {
  const navigate = useNavigate();
  const [hospitalRequestOpen, setHospitalRequestOpen] = useState(false);
  const [hospitalLocation, setHospitalLocation] = useState("");
  const [currentTime, setCurrentTime] = useState(new Date());
  const [donors, setDonors] = useState<DonorRecord[]>([]);
  const [requestBloodGroup, setRequestBloodGroup] = useState("");

  const [stats, setStats] = useState({
    registeredDonors: 0,
    eligibleNow: 0,
    criticalShortages: 0,
    hospitalRequests: 0,
  });
  const [shortages, setShortages] = useState<Shortage[]>([]);
  const [recentActivity, setRecentActivity] = useState<ActivityItem[]>([]);
  const [loading, setLoading] = useState(true);

  // IST Clock
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const formatIST = (date: Date) => {
    return date.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false
    }) + " IST";
  };

  const refreshLocalDashboard = useCallback(() => {
    const donors = getLocalRecords("donors") as DonorRecord[];
    const inventory = getLocalRecords("inventory") as InventoryRecord[];
    const audits = getLocalRecords("auditLogs") as AuditRecord[];
    const responses = getLocalRecords("responses") as DonorResponse[];
    const hospitalRequests = getLocalRecords("transferRequests");
    setDonors(donors);
    setStats({
      registeredDonors: donors.length,
      eligibleNow: donors.filter(donor => donor.verified && isDonorEligible(donor)).length,
      criticalShortages: inventory.filter(item => item.units < 3).length,
      hospitalRequests: hospitalRequests.length,
    });
    setShortages(inventory
      .filter(item => item.units < 5)
      .map(item => ({
        hospital: item.hospital_name,
        type: item.blood_type,
        units: item.units,
        days: item.units < 3 ? 2 : 4,
        severity: item.units < 3 ? "high" as const : "medium" as const,
      }))
      .sort((a, b) => a.units - b.units)
      .slice(0, 5));
    const donorsById = new Map(donors.filter(donor => donor.verified).map(donor => [donor.id, donor]));
    const auditsByAlert = new Map(audits.filter(item => item.alert_id).map(item => [item.alert_id, item]));
    const responseActivity = responses.flatMap(response => {
      const donor = donorsById.get(response.donor_id);
      if (!donor) return [];
      const alert = auditsByAlert.get(response.alert_id);
      const responseStatus = response.status === "fulfilled"
        ? "fulfilled" as const
        : response.status === "declined"
          ? "declined" as const
          : "pending" as const;
      const action = responseStatus === "fulfilled"
        ? "Blood received from donor"
        : responseStatus === "declined"
          ? "Not received"
          : response.status === "accepted"
            ? "Donor accepted; awaiting blood"
            : "Donor response pending";
      const timestamp = response.responded_at ?? alert?.performed_at ?? "";
      return [{
        id: response.id,
        action,
        detail: [donor.name, donor.blood_group, alert?.hospital].filter(Boolean).join(" • "),
        time: getRelativeTime(timestamp),
        type: responseStatus === "fulfilled"
          ? "success" as const
          : responseStatus === "declined"
            ? "emergency" as const
            : "info" as const,
        responseStatus,
        timestamp: new Date(timestamp).getTime(),
      }];
    });
    setRecentActivity(responseActivity
      .sort((first, second) => second.timestamp - first.timestamp)
      .slice(0, 4));
  }, []);

  useEffect(() => {
    try {
      refreshLocalDashboard();
    } catch (error) {
      console.error("Could not load local dashboard data:", error);
      toast.error("Could not load local dashboard data.");
    } finally {
      setLoading(false);
    }
    window.addEventListener("lifelink-local-data-changed", refreshLocalDashboard);
    window.addEventListener("focus", refreshLocalDashboard);
    return () => {
      window.removeEventListener("lifelink-local-data-changed", refreshLocalDashboard);
      window.removeEventListener("focus", refreshLocalDashboard);
    };
  }, [refreshLocalDashboard]);

  const featuredShortage = shortages.find(shortage => shortage.severity === "high");

  return (
    <div className="max-w-7xl mx-auto space-y-6">
      <div className="flex justify-between items-center mb-4">
        <div>
          <h1 className="text-2xl font-bold">Health Command Center</h1>
          <p className="text-muted-foreground text-sm">
            Rathinam Technical Campus, Eachanari • Shared Coimbatore donor and hospital data
          </p>
          <span className="mt-2 inline-flex rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">
            Sample data: {donors.length.toLocaleString()} demo donors
          </span>
        </div>
        <div className="text-right">
          <p className="text-2xl font-mono font-bold text-primary">{formatIST(currentTime)}</p>
          <p className="text-xs text-muted-foreground">Coimbatore Regional Grid</p>
        </div>
      </div>

      {/* Critical Alert Banner */}
      <div className="bg-gradient-emergency rounded-xl p-6 glow-emergency animate-pulse-slow">
        <div className="flex items-start gap-4">
          <div className="p-3 bg-white/20 rounded-lg">
            <AlertTriangle className="w-8 h-8 text-white" />
          </div>
          <div className="flex-1">
            <h2 className="text-2xl font-bold text-white mb-2">
              {loading
                ? "Checking Blood Inventory"
                : featuredShortage
                  ? `CRITICAL: ${featuredShortage.type} Blood Shortage Predicted`
                  : "No Critical Blood Shortages"}
            </h2>
            <p className="text-white/90 text-lg mb-4">
              {loading
                ? "Loading the latest hospital inventory"
                : featuredShortage
                  ? `${featuredShortage.hospital} - ${featuredShortage.days === null ? `${featuredShortage.units} units remaining` : `Shortage expected in ${featuredShortage.days} days`}`
                  : "No inventory record is currently below the critical threshold"}
            </p>
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                size="lg"
                className="bg-white text-emergency hover:bg-white/90"
                onClick={() => navigate('/live-map')}
              >
                <MapPin className="w-4 h-4 mr-2" />
                View on Map
              </Button>
              <Button 
                variant="secondary" 
                size="lg" 
                className="bg-white/20 text-white hover:bg-white/30"
                onClick={() => {
                  if (featuredShortage) {
                    setHospitalLocation(demoHospitals.find(hospital => hospital.name === featuredShortage.hospital)?.id ?? "");
                    setRequestBloodGroup(featuredShortage.type);
                  } else {
                    setHospitalLocation("");
                    setRequestBloodGroup("");
                  }
                  setHospitalRequestOpen(true);
                }}
              >
                <Send className="w-4 h-4 mr-2" />
                Request Nearby Hospitals
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {loading ? (
          Array(4).fill(0).map((_, i) => <Skeleton key={i} className="h-32 w-full rounded-xl" />)
        ) : (
          <>
            <StatCard
              title="Registered Donors"
              value={stats.registeredDonors.toLocaleString()}
              icon={Users}
              variant="default"
            />
            <StatCard
              title="Hospital Requests"
              value={stats.hospitalRequests.toString()}
              icon={Building2}
              variant="default"
            />
            <StatCard
              title="Eligible Now"
              value={stats.eligibleNow.toLocaleString()}
              icon={Activity}
              variant="success"
            />
            <StatCard
              title="Critical Shortages"
              value={stats.criticalShortages.toString()}
              icon={TrendingDown}
              variant="emergency"
            />
          </>
        )}
      </div>

      <p className="text-xs text-muted-foreground italic px-1">
        Showing data stored on this device
      </p>

      {/* Shortage Predictions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass rounded-xl p-6">
          <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
            <TrendingDown className="w-5 h-5 text-emergency" />
            Predicted Shortages (Next 7 Days)
          </h3>
          <div className="space-y-4">
            {loading ? (
              Array(3).fill(0).map((_, i) => <Skeleton key={i} className="h-24 w-full" />)
            ) : (
              shortages.map((shortage, i) => (
                <div
                  key={i}
                  className={`p-4 rounded-lg border ${
                    shortage.severity === "high"
                      ? "bg-emergency/10 border-emergency/30"
                      : shortage.severity === "medium"
                      ? "bg-warning/10 border-warning/30"
                      : "bg-info/10 border-info/30"
                  }`}
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="font-semibold">{shortage.hospital}</span>
                    <span className="text-2xl font-bold">{shortage.type}</span>
                  </div>
                  <div className="flex items-center justify-between text-sm">
                    <span className="text-muted-foreground">
                      {shortage.days === null ? "Low stock" : `Shortage in ${shortage.days} days`} ({shortage.units} units left)
                    </span>
                    <Button size="sm" variant="outline" onClick={() => {
                      setHospitalLocation(demoHospitals.find(hospital => hospital.name === shortage.hospital)?.id ?? "");
                      setRequestBloodGroup(shortage.type);
                      setHospitalRequestOpen(true);
                    }}>
                      Take Action
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Recent Activity */}
        <div className="glass rounded-xl p-6">
          <h3 className="text-xl font-bold mb-6 flex items-center gap-2">
            <Activity className="w-5 h-5 text-primary" />
            Recent Activity
          </h3>
          <div className="space-y-4">
            {recentActivity.length > 0 ? recentActivity.map((activity) => (
              <div key={activity.id} className="flex items-start gap-3 p-3 rounded-lg hover:bg-accent/50 transition-colors">
                <div className={`w-2 h-2 rounded-full mt-2 ${
                  activity.type === "emergency" ? "bg-emergency" :
                  activity.type === "success" ? "bg-success" : "bg-info"
                }`} />
                <div className="flex-1">
                  <p className="font-medium">{activity.action}</p>
                  <p className="text-sm text-muted-foreground">{activity.detail}</p>
                </div>
                <span className="text-xs text-muted-foreground whitespace-nowrap">{activity.time}</span>
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    activity.responseStatus === "fulfilled"
                      ? "bg-success/15 text-success"
                      : activity.responseStatus === "pending"
                        ? "bg-warning/15 text-warning"
                        : "bg-emergency/15 text-emergency"
                  }`}
                  role="img"
                  aria-label={
                    activity.responseStatus === "fulfilled"
                      ? "Blood received"
                      : activity.responseStatus === "pending"
                        ? "Awaiting response or blood"
                        : "Blood not received"
                  }
                >
                  {activity.responseStatus === "fulfilled"
                    ? <CheckCircle2 className="h-4 w-4" />
                    : activity.responseStatus === "pending"
                      ? <Clock3 className="h-4 w-4" />
                      : <XCircle className="h-4 w-4" />}
                </span>
              </div>
            )) : (
              <p className="text-sm text-muted-foreground text-center py-8">No activity has been recorded yet.</p>
            )}
          </div>
        </div>

      </div>

      <HospitalRequestFlow
        open={hospitalRequestOpen}
        showQueue={false}
        defaultHospitalId={hospitalLocation}
        defaultBloodGroup={requestBloodGroup}
        onOpenChange={setHospitalRequestOpen}
        onRequestChange={refreshLocalDashboard}
      />
    </div>
  );
}

function getRelativeTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Time unavailable";
  const elapsedMs = Math.max(0, Date.now() - date.getTime());
  if (elapsedMs < 60_000) return "Just now";
  if (elapsedMs < 60 * 60_000) return `${Math.floor(elapsedMs / 60_000)} min ago`;
  if (elapsedMs < 24 * 60 * 60_000) return `${Math.floor(elapsedMs / (60 * 60_000))} hr ago`;
  if (elapsedMs < 30 * 24 * 60 * 60_000) return `${Math.floor(elapsedMs / (24 * 60 * 60_000))} days ago`;
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}
