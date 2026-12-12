import { Suspense } from "react";
import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider, useOutletContext } from "react-router-dom";
import PendingChangesGuard from "./components/PendingChangesGuard";
import ProtectedRoute from "./components/ProtectedRoute";
import PageLoader from "./components/ui/PageLoader";
import { useAuth } from "./context/authState";
import DashboardLayout from "./layouts/DashboardLayout";
import NotFound from "./pages/NotFound";
import RouteError from "./pages/RouteError";
import lazyComponent from "./utils/lazyComponent";

const Login = lazyComponent(() => import("./pages/Login"));
const Home = lazyComponent(() => import("./pages/Home"));
const Abende = lazyComponent(() => import("./pages/Abende"));
const AbendDetail = lazyComponent(() => import("./pages/AbendDetail"));
const Polls = lazyComponent(() => import("./pages/Polls"));
const Profile = lazyComponent(() => import("./pages/Profile"));
const Settings = lazyComponent(() => import("./pages/Settings"));
const Historie = lazyComponent(() => import("./pages/Historie"));
const AdminUsers = lazyComponent(() => import("./pages/AdminUsers"));
const AdminBackups = lazyComponent(() => import("./pages/AdminBackups"));
const AdminYears = lazyComponent(() => import("./pages/AdminYears"));
const AdminGames = lazyComponent(() => import("./pages/AdminGames"));
const AdminPolls = lazyComponent(() => import("./pages/AdminPolls"));
const AdminTestMode = lazyComponent(() => import("./pages/AdminTestMode"));
const YearDetail = lazyComponent(() => import("./pages/YearDetail"));
const YearPresentationPage = lazyComponent(() => import("./pages/YearPresentationPage"));

function AdminRoute() {
  const { user } = useAuth();
  const context = useOutletContext();
  return user?.role === "admin" ? <Outlet context={context} /> : <Navigate to="/" replace />;
}

const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<PendingChangesGuard />} errorElement={<RouteError standalone />}>
    <Route path="/login" element={<Suspense fallback={<PageLoader />}><Login /></Suspense>} />
    <Route element={<ProtectedRoute><AdminRoute /></ProtectedRoute>}>
      <Route path="/admin/years/:year/verkuendung" element={<Suspense fallback={<PageLoader />}><YearPresentationPage /></Suspense>} />
    </Route>
    <Route path="/" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
      <Route errorElement={<RouteError />}>
        <Route index element={<Home />} />
        <Route element={<AdminRoute />}>
          <Route path="admin/users" element={<AdminUsers />} />
          <Route path="admin/backups" element={<AdminBackups />} />
          <Route path="admin/games" element={<AdminGames />} />
          <Route path="admin/polls" element={<AdminPolls />} />
          <Route path="admin/test-mode" element={<AdminTestMode />} />
          <Route path="admin/years" element={<AdminYears />} />
          <Route path="admin/years/:year" element={<YearDetail />} />
        </Route>
        <Route path="abende" element={<Abende />} />
        <Route path="abende/:id" element={<AbendDetail />} />
        <Route path="umfragen" element={<Polls />} />
        <Route path="profil" element={<Profile />} />
        <Route path="einstellungen" element={<Settings />} />
        <Route path="historie" element={<Historie />} />
        <Route path="*" element={<NotFound />} handle={{ notFound: true }} />
      </Route>
    </Route>
  </Route>,
));

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
