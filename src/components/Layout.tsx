import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Activity, Map, CreditCard, Trophy, AlertCircle, Navigation, Play, Info, Shield, UserRound, Building2, Network, LogOut, UserPlus, Mic, GraduationCap, ClipboardList, History, Ambulance, RadioTower } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/authContext";
import { backendRequest } from "@/lib/backend";
import { refreshBackendData } from "@/lib/localData";
import { toast } from "sonner";

const adminNavItems = [
  { name: "Dashboard", path: "/dashboard", icon: Activity },
  { name: "Hospital Network", path: "/hospital-network", icon: Network },
  { name: "Live Map", path: "/live-map", icon: Map },
  { name: "Blood Passport", path: "/blood-passport", icon: CreditCard },
  { name: "Registered College", path: "/registered-college", icon: UserPlus },
  { name: "Gamification", path: "/gamification", icon: Trophy },
  { name: "About", path: "/", icon: Info },
];

const ambulanceNavItems = [
  { name: "Corridor Map", path: "/corridor-map", icon: Navigation },
  { name: "Green Corridor Demo", path: "/simulations", icon: Play },
];

export default function Layout({ children }: { children: React.ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, signOut } = useAuth();
  const [resetting, setResetting] = useState(false);
  const navItems = user?.role === "admin"
    ? adminNavItems
    : user?.role === "hospital"
      ? [
          { name: "Hospital Portal", path: `/hospital/${user.hospitalId}`, icon: Building2 },
          { name: "Emergency", path: `/hospital/${user.hospitalId}/emergency`, icon: Mic },
          { name: "Donor Register", path: `/hospital/${user.hospitalId}/donor-register`, icon: UserPlus },
        ]
      : user?.role === "college"
        ? [
            { name: "Blood Request", path: "/college/dashboard", icon: ClipboardList },
            { name: "Donar Student", path: "/college/donar-student", icon: GraduationCap },
            { name: "Older History", path: "/college/older-history", icon: History },
          ]
      : user?.role === "student"
        ? [
            { name: "Blood Required", path: "/student/blood-required", icon: UserRound },
            { name: "Blood Passport", path: "/student/passport", icon: CreditCard },
          ]
        : user?.role === "ambulance_driver"
          ? [{ name: "Ambulance", path: "/ambulance", icon: Ambulance }]
        : user?.role === "traffic_officer"
          ? [{ name: "Traffic Corridor", path: "/traffic", icon: RadioTower }]
          : user?.role === "donor"
            ? [
                { name: "Donor Inbox", path: "/donor/inbox", icon: UserRound },
                { name: "Blood Passport", path: "/donor/passport", icon: CreditCard },
              ]
        : [
            { name: "Donor Inbox", path: "/donor/inbox", icon: UserRound },
          ];
  const logout = async () => {
    try {
      await signOut();
      navigate("/auth", { replace: true });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not end the session cleanly.");
      navigate("/auth", { replace: true });
    }
  };

  const resetRoleData = async () => {
    if (resetting) return;
    if (!window.confirm("Clear all shared requests, responses, and operational history? Donor, patient-donor, and student records will be preserved.")) return;
    setResetting(true);
    let resetCompleted = false;
    try {
      await backendRequest("/api/reset-role-data", { method: "POST", body: JSON.stringify({}) });
      resetCompleted = true;
      await refreshBackendData();
      toast.success("Shared requests, responses, and operational history cleared.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not reset role data.";
      toast.error(resetCompleted
        ? `Reset completed, but the page could not refresh: ${message}`
        : message);
    } finally {
      setResetting(false);
    }
  };

  return (
    <div className="min-h-screen bg-background flex flex-col">
      {/* Top Navigation */}
      <nav className="fixed top-0 left-0 right-0 z-50 bg-sidebar border-b border-sidebar-border">
        <div className="flex items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-primary rounded-lg flex items-center justify-center">
              <Activity className="w-6 h-6 text-primary-foreground" />
            </div>
            <div>
              <h1 className="text-xl font-bold text-sidebar-foreground">LifeLink Grid</h1>
              <p className="text-xs text-sidebar-foreground/60">Emergency Response Network</p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="px-3 py-1 bg-success/20 rounded-full">
              <span className="text-xs font-medium text-success">
                ● Local Data
              </span>
            </div>
            <div className="hidden text-right sm:block">
              <p className="max-w-48 truncate text-xs font-semibold text-sidebar-foreground">{user?.displayName}</p>
              <p className="text-[10px] capitalize text-sidebar-foreground/60">{user?.role} account</p>
            </div>
            <Button size="sm" variant="outline" className="h-8" onClick={() => void logout()}>
              <LogOut className="h-3.5 w-3.5" />Sign out
            </Button>
            <Button size="sm" variant="outline" className="h-8" disabled={resetting} onClick={() => void resetRoleData()}>
              {resetting ? "Resetting…" : "Reset"}
            </Button>
          </div>
        </div>
        
        {/* Navigation Links */}
        <div className="flex items-center gap-1 px-6 pb-3 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={cn(
                  "flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap",
                  isActive
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                )}
              >
                <Icon className="w-4 h-4" />
                {item.name}
              </Link>
            );
          })}
          {user?.role === "admin" && <div className="ml-auto flex shrink-0 items-center gap-1 rounded-xl border border-emergency/30 bg-emergency/5 p-1">
            <span className="px-2 text-[10px] font-bold uppercase tracking-wider text-sidebar-foreground/60">
              Ambulance Strike:
            </span>
            {ambulanceNavItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  className={cn(
                    "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition-all whitespace-nowrap",
                    isActive
                      ? "bg-sidebar-primary text-sidebar-primary-foreground"
                      : "text-sidebar-foreground/70 hover:text-sidebar-foreground hover:bg-sidebar-accent"
                  )}
                >
                  <Icon className="h-4 w-4" />
                  {item.name}
                </Link>
              );
            })}
          </div>}
        </div>
      </nav>

      {/* Main Content */}
      <main className="pt-36 px-6 pb-20 flex-1">
        {children}
      </main>

      {/* Footer */}
      <footer className="py-6 px-6 border-t border-border/40 bg-card/30 backdrop-blur-sm mt-auto">
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Shield className="w-3 h-3" />
            <span>DPDP Act 2023 Compliant</span>
          </div>
          <div className="flex items-center gap-6 text-xs font-medium">
            <Link to="/privacy" className="text-muted-foreground hover:text-primary transition-colors">
              Privacy Policy
            </Link>
            <span className="text-muted-foreground/30">|</span>
            <span className="text-muted-foreground">© 2026 LifeLink Grid Coimbatore</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
