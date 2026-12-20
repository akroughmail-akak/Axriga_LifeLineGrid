import { BrowserRouter, Navigate, Route, Routes, useLocation, useParams } from "react-router-dom";
import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import Layout from "./components/Layout";
import Dashboard from "./pages/Dashboard";
import LiveMap from "./pages/LiveMap";
import BloodPassport from "./pages/BloodPassport";
import Gamification from "./pages/Gamification";
import Emergency from "./pages/Emergency";
import CorridorMap from "./pages/CorridorMap";
import Simulations from "./pages/Simulations";
import ProjectInfo from "./pages/ProjectInfo";
import Privacy from "./pages/Privacy";
import DemoDonor from "./pages/DemoDonor";
import HospitalPortal from "./pages/HospitalPortal";
import HospitalNetworkDashboard from "./pages/HospitalNetworkDashboard";
import HospitalDonorRegister from "./pages/HospitalDonorRegister";
import RegisteredCollege from "./pages/RegisteredCollege";
import CommunityDonorRegistration from "./pages/CommunityDonorRegistration";
import CollegeDashboard from "./pages/CollegeDashboard";
import CollegeDonarStudent from "./pages/CollegeDonarStudent";
import CollegeOlderHistory from "./pages/CollegeOlderHistory";
import AmbulancePage from "./pages/AmbulancePage";
import TrafficOfficerPage from "./pages/TrafficOfficerPage";
import PortalAdminPage from "./pages/Dashboard";
import NotFound from "./pages/NotFound";
import AuthPage from "./pages/AuthPage";
import { AuthProvider } from "./lib/auth";
import { getRoleHome, useAuth, type AuthRole } from "./lib/authContext";

const queryClient = new QueryClient();

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles: AuthRole[] }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <main className="grid min-h-screen place-items-center text-muted-foreground">Loading your workspace…</main>;
  if (!user) return <Navigate to="/auth" state={{ from: location.pathname }} replace />;
  if (!roles.includes(user.role)) return <Navigate to={getRoleHome(user)} replace />;
  return <Layout>{children}</Layout>;
}

function HospitalRoute() {
  const { hospitalId } = useParams();
  const { user } = useAuth();
  if (user?.role === "hospital" && user.hospitalId !== hospitalId) {
    return <Navigate to={getRoleHome(user)} replace />;
  }

  return <HospitalPortal />;
}

function HospitalRoleRoute({ children }: { children: React.ReactNode }) {
  const { hospitalId } = useParams();
  const { user } = useAuth();
  if (user?.role === "hospital" && user.hospitalId !== hospitalId) {
    return <Navigate to={getRoleHome(user)} replace />;
  }
  return <>{children}</>;
}

const adminOnly: AuthRole[] = ["admin"];

const App = () => (
  <AuthProvider>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
          <Routes>
            <Route path="/auth" element={<AuthPage />} />
            <Route path="/register-donor" element={<CommunityDonorRegistration />} />
            <Route path="/" element={<ProtectedRoute roles={adminOnly}><ProjectInfo /></ProtectedRoute>} />
            <Route path="/dashboard" element={<ProtectedRoute roles={adminOnly}><Dashboard /></ProtectedRoute>} />
            <Route path="/hospital-network" element={<ProtectedRoute roles={adminOnly}><HospitalNetworkDashboard /></ProtectedRoute>} />
            <Route path="/hospital/:hospitalId" element={<ProtectedRoute roles={["hospital"]}><HospitalRoute /></ProtectedRoute>} />
            <Route path="/hospital/:hospitalId/donor-register" element={<ProtectedRoute roles={["hospital"]}><HospitalRoleRoute><HospitalDonorRegister /></HospitalRoleRoute></ProtectedRoute>} />
            <Route path="/hospital/:hospitalId/emergency" element={<ProtectedRoute roles={["hospital"]}><HospitalRoleRoute><Emergency /></HospitalRoleRoute></ProtectedRoute>} />
            <Route path="/college/dashboard" element={<ProtectedRoute roles={["college"]}><CollegeDashboard /></ProtectedRoute>} />
            <Route path="/college/donar-student" element={<ProtectedRoute roles={["college"]}><CollegeDonarStudent /></ProtectedRoute>} />
            <Route path="/college/older-history" element={<ProtectedRoute roles={["college"]}><CollegeOlderHistory /></ProtectedRoute>} />
            <Route path="/live-map" element={<ProtectedRoute roles={adminOnly}><LiveMap /></ProtectedRoute>} />
            <Route path="/blood-passport" element={<ProtectedRoute roles={adminOnly}><BloodPassport /></ProtectedRoute>} />
            <Route path="/registered-college" element={<ProtectedRoute roles={adminOnly}><RegisteredCollege /></ProtectedRoute>} />
            <Route path="/gamification" element={<ProtectedRoute roles={adminOnly}><Gamification /></ProtectedRoute>} />
            <Route path="/corridor-map" element={<ProtectedRoute roles={adminOnly}><CorridorMap /></ProtectedRoute>} />
            <Route path="/donor/inbox" element={<ProtectedRoute roles={["donor"]}><DemoDonor /></ProtectedRoute>} />
            <Route path="/donor/passport" element={<ProtectedRoute roles={["donor"]}><BloodPassport /></ProtectedRoute>} />
            <Route path="/student/blood-required" element={<ProtectedRoute roles={["student"]}><DemoDonor /></ProtectedRoute>} />
            <Route path="/student/passport" element={<ProtectedRoute roles={["student"]}><BloodPassport /></ProtectedRoute>} />
            <Route path="/ambulance" element={<ProtectedRoute roles={["ambulance_driver"]}><AmbulancePage /></ProtectedRoute>} />
            <Route path="/traffic" element={<ProtectedRoute roles={["traffic_officer"]}><TrafficOfficerPage /></ProtectedRoute>} />
            <Route path="/simulations" element={<ProtectedRoute roles={adminOnly}><Simulations /></ProtectedRoute>} />
            <Route path="/privacy" element={<ProtectedRoute roles={["admin", "hospital", "donor", "college"]}><Privacy /></ProtectedRoute>} />
            <Route path="*" element={<NotFound />} />
          </Routes>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </AuthProvider>
);

export default App;
