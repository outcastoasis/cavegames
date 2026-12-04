// frontend/src/router.jsx
import { createBrowserRouter, createRoutesFromElements, RouterProvider, Route } from "react-router-dom";
import PendingChangesGuard from "./components/PendingChangesGuard";
import Home from "./pages/Home";
import Login from "./pages/Login";
import ProtectedRoute from "./components/ProtectedRoute";
import DashboardLayout from "./layouts/DashboardLayout";
import AdminUsers from "./pages/AdminUsers";
import AdminBackups from "./pages/AdminBackups";
import AdminYears from "./pages/AdminYears";
import AdminGames from "./pages/AdminGames";
import AdminPolls from "./pages/AdminPolls";
import AdminTestMode from "./pages/AdminTestMode";
import YearDetail from "./pages/YearDetail";
import Abende from "./pages/Abende";
import AbendDetail from "./pages/AbendDetail";
import Polls from "./pages/Polls";
import Profile from "./pages/Profile";
import Settings from "./pages/Settings";
import Historie from "./pages/Historie";
import NotFound from "./pages/NotFound";
import RouteError from "./pages/RouteError";

const router = createBrowserRouter(createRoutesFromElements(
      <Route element={<PendingChangesGuard />} errorElement={<RouteError standalone />}>
        {/* Öffentliche Seiten */}
        <Route path="/login" element={<Login />} />

        {/* Geschützte Seiten mit Layout */}
        <Route
          path="/"
          element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }
        >
          <Route errorElement={<RouteError />}>
          {/* Standardseite */}
          <Route index element={<Home />} />
          {/* Admin-Unterseiten */}
          <Route path="admin/users" element={<AdminUsers />} />
          <Route path="admin/backups" element={<AdminBackups />} />
          <Route path="admin/games" element={<AdminGames />} />
          <Route path="admin/polls" element={<AdminPolls />} />
          <Route path="admin/test-mode" element={<AdminTestMode />} />
          <Route path="admin/years" element={<AdminYears />} />
          <Route path="admin/years/:year" element={<YearDetail />} />{" "}
          <Route path="abende" element={<Abende />} />
          <Route path="abende/:id" element={<AbendDetail />} />
          <Route path="umfragen" element={<Polls />} />
          <Route path="/profil" element={<Profile />} />
          <Route path="/einstellungen" element={<Settings />} />
          <Route path="/historie" element={<Historie />} />
          <Route path="*" element={<NotFound />} handle={{ notFound: true }} />
          </Route>
        </Route>
      </Route>
));

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
