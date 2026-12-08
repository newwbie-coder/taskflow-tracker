import { Suspense, lazy } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { AuthProvider, useAuth } from "@/hooks/useAuth";
import ErrorBoundary from "@/components/ErrorBoundary";
import PrivacyConsentGate from "@/components/PrivacyConsentGate";

const Login = lazy(() => import("./pages/Login"));
const Dashboard = lazy(() => import("./pages/Dashboard"));
const AssignTasks = lazy(() => import("./pages/AssignTasks"));
const ActivityBoard = lazy(() => import("./pages/ActivityBoard"));
const Templates = lazy(() => import("./pages/Templates"));
const Analytics = lazy(() => import("./pages/Analytics"));
const ManageUsers = lazy(() => import("./pages/ManageUsers"));
const ShiftSettings = lazy(() => import("./pages/ShiftSettings"));
const NotificationLogs = lazy(() => import("./pages/NotificationLogs"));
const Scorecard = lazy(() => import("./pages/Scorecard"));
const NotFound = lazy(() => import("./pages/NotFound"));

const queryClient = new QueryClient();

function RouteFallback() {
  return <div className="flex items-center justify-center h-screen text-muted-foreground">Loading...</div>;
}

function isAuthCallback(hash: string, search: string) {
  const blob = `${hash} ${search}`;
  return /type=(recovery|invite|signup|magiclink)|access_token|error=|error_code=/.test(blob);
}

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, loading, highestRole, needsPasswordSetup } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-screen text-muted-foreground">Loading...</div>;
  if (needsPasswordSetup) return <Navigate to="/login" replace />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(highestRole)) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function AuthRoute({ children }: { children: React.ReactNode }) {
  const { user, loading, needsPasswordSetup } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-screen text-muted-foreground">Loading...</div>;
  if (user && !needsPasswordSetup) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function RootRedirect() {
  const loc = useLocation();
  if (isAuthCallback(loc.hash, loc.search)) {
    return <Navigate to={{ pathname: '/login', hash: loc.hash, search: loc.search }} replace />;
  }
  return <Navigate to="/dashboard" replace />;
}

const App = () => (
  <ErrorBoundary>
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <BrowserRouter>
        <AuthProvider>
          <PrivacyConsentGate>
            <Suspense fallback={<RouteFallback />}>
              <Routes>
              <Route path="/" element={<RootRedirect />} />
              <Route path="/login" element={<AuthRoute><Login /></AuthRoute>} />
              <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
              <Route path="/scorecard" element={<ProtectedRoute roles={['employee']}><Scorecard /></ProtectedRoute>} />
              <Route path="/assign" element={<ProtectedRoute roles={['owner', 'manager']}><AssignTasks /></ProtectedRoute>} />
              <Route path="/activity" element={<ProtectedRoute roles={['owner', 'manager']}><ActivityBoard /></ProtectedRoute>} />
              <Route path="/templates" element={<ProtectedRoute roles={['owner', 'manager']}><Templates /></ProtectedRoute>} />
              <Route path="/shifts" element={<ProtectedRoute><ShiftSettings /></ProtectedRoute>} />
              <Route path="/analytics" element={<ProtectedRoute roles={['owner']}><Analytics /></ProtectedRoute>} />
              <Route path="/users" element={<ProtectedRoute roles={['owner']}><ManageUsers /></ProtectedRoute>} />
              <Route path="/notification-logs" element={<ProtectedRoute roles={['owner', 'manager']}><NotificationLogs /></ProtectedRoute>} />
              <Route path="*" element={<NotFound />} />
            </Routes>
            </Suspense>
          </PrivacyConsentGate>
        </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
