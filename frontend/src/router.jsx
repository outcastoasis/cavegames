import { createBrowserRouter, createRoutesFromElements, Navigate, Outlet, Route, RouterProvider, useNavigate, useOutletContext, useParams } from "react-router-dom";
import PendingChangesGuard from "./components/PendingChangesGuard";
import ProtectedRoute from "./components/ProtectedRoute";
import ContentStage from "./components/ui/ContentStage";
import Button from "./components/ui/Button";
import PageLoader from "./components/ui/PageLoader";
import { useTestMode } from "./context/testMode";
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

function PresentationRoute() {
  const { year } = useParams();
  const { testMode } = useTestMode();
  const navigate = useNavigate();
  const loading = <div className="page-shell page-shell--compact presentation-loading">
    <Button variant="ghost" onClick={() => navigate(`/admin/years/${year}`)}>Zur Jahresverwaltung</Button>
    <PageLoader compact title="Verkündung wird geladen" stageIndicator />
  </div>;
  return <ContentStage key={`${year}-${testMode}`} mode="standalone" fallback={loading}>
    <YearPresentationPage />
  </ContentStage>;
}

const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<PendingChangesGuard />} errorElement={<RouteError standalone />}>
    <Route path="/login" element={<ContentStage mode="standalone"><Login /></ContentStage>} />
    <Route element={<ProtectedRoute><AdminRoute /></ProtectedRoute>}>
      <Route path="/admin/years/:year/verkuendung" element={<PresentationRoute />} />
    </Route>
    <Route path="/" element={<ProtectedRoute><DashboardLayout /></ProtectedRoute>}>
      <Route errorElement={<RouteError />}>
        <Route index element={<Home />} handle={{ title: "Cavegames" }} />
        <Route element={<AdminRoute />}>
          <Route path="admin/users" element={<AdminUsers />} handle={{ title: "Benutzerverwaltung" }} />
          <Route path="admin/backups" element={<AdminBackups />} handle={{ title: "Backups" }} />
          <Route path="admin/games" element={<AdminGames />} handle={{ title: "Spieleverwaltung" }} />
          <Route path="admin/polls" element={<AdminPolls />} handle={{ title: "Umfragenverwaltung" }} />
          <Route path="admin/test-mode" element={<AdminTestMode />} handle={{ title: "Testmodus" }} />
          <Route path="admin/years" element={<AdminYears />} handle={{ title: "Jahresverwaltung" }} />
          <Route path="admin/years/:year" element={<YearDetail />} handle={{ title: (params) => `Jahr ${params.year}` }} />
        </Route>
        <Route path="abende" element={<Abende />} handle={{ title: "Abende" }} />
        <Route path="abende/:id" element={<AbendDetail />} handle={{ title: "Abenddetails" }} />
        <Route path="umfragen" element={<Polls />} handle={{ title: "Umfragen" }} />
        <Route path="profil" element={<Profile />} handle={{ title: "Profil" }} />
        <Route path="einstellungen" element={<Settings />} handle={{ title: "Einstellungen" }} />
        <Route path="historie" element={<Historie />} handle={{ title: "Historie" }} />
        <Route path="*" element={<NotFound />} handle={{ notFound: true }} />
      </Route>
    </Route>
  </Route>,
));

export default function AppRouter() {
  return <RouterProvider router={router} />;
}
