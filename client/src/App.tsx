import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router';
import { AppShell } from './components/layout/AppShell';
import { ErrorBoundary } from './components/layout/ErrorBoundary';
import { GuestOnly, RequireAuth, RequireRole } from './components/layout/Guards';
import { PublicLayout } from './components/layout/PublicLayout';
import { LoadingBlock } from './components/ui/Spinner';
import { useUser } from './context/AuthContext';
import Landing from './pages/public/Landing';
import Login from './pages/public/Login';
import NotFound from './pages/public/NotFound';

// Route-level code splitting: each portal ships only what it uses.
const Register = lazy(() => import('./pages/public/Register'));
const ForgotPassword = lazy(() => import('./pages/public/ForgotPassword'));
const ResetPassword = lazy(() => import('./pages/public/ResetPassword'));

const CustomerDashboard = lazy(() => import('./pages/customer/CustomerDashboard'));
const Vehicles = lazy(() => import('./pages/customer/Vehicles'));
const VehicleHistory = lazy(() => import('./pages/customer/VehicleHistory'));
const BookAppointment = lazy(() => import('./pages/customer/BookAppointment'));

const MechanicQueue = lazy(() => import('./pages/mechanic/MechanicQueue'));

const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const NewJob = lazy(() => import('./pages/admin/NewJob'));
const Customers = lazy(() => import('./pages/admin/Customers'));
const CustomerDetail = lazy(() => import('./pages/admin/CustomerDetail'));
const Mechanics = lazy(() => import('./pages/admin/Mechanics'));
const Settings = lazy(() => import('./pages/admin/Settings'));
const FeedbackPage = lazy(() => import('./pages/admin/FeedbackPage'));

const JobsList = lazy(() => import('./pages/shared/JobsList'));
const JobDetailPage = lazy(() => import('./pages/shared/JobDetailPage'));
const AppointmentsPage = lazy(() => import('./pages/shared/AppointmentsPage'));
const InvoicesPage = lazy(() => import('./pages/shared/InvoicesPage'));
const InvoiceDetail = lazy(() => import('./pages/shared/InvoiceDetail'));
const PayInvoice = lazy(() => import('./pages/customer/PayInvoice'));
const Inventory = lazy(() => import('./pages/shared/Inventory'));
const PartDetail = lazy(() => import('./pages/shared/PartDetail'));
const NotificationsPage = lazy(() => import('./pages/shared/NotificationsPage'));
const ProfilePage = lazy(() => import('./pages/shared/ProfilePage'));

/** /app lands on the right home screen for the signed-in role. */
function Home() {
  const user = useUser();
  if (user.role === 'admin') return <AdminDashboard />;
  if (user.role === 'mechanic') return <MechanicQueue />;
  return <CustomerDashboard />;
}

export default function App() {
  const location = useLocation();
  return (
    <ErrorBoundary resetKey={location.pathname}>
      <Suspense fallback={<LoadingBlock className="min-h-dvh" />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route index element={<Landing />} />
            <Route path="login" element={<GuestOnly><Login /></GuestOnly>} />
            <Route path="register" element={<GuestOnly><Register /></GuestOnly>} />
            <Route path="forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
            <Route path="reset-password" element={<ResetPassword />} />
          </Route>

          <Route path="app" element={<RequireAuth><AppShell /></RequireAuth>}>
            <Route index element={<Home />} />
            <Route path="profile" element={<ProfilePage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="jobs/:id" element={<JobDetailPage />} />
            <Route path="vehicles/:id" element={<RequireRole roles={['customer', 'admin']}><VehicleHistory /></RequireRole>} />

            <Route element={<RequireRole roles={['customer']} />}>
              <Route path="vehicles" element={<Vehicles />} />
              <Route path="book" element={<BookAppointment />} />
              <Route path="invoices/:id/pay" element={<PayInvoice />} />
            </Route>

            <Route element={<RequireRole roles={['customer', 'admin']} />}>
              <Route path="appointments" element={<AppointmentsPage />} />
              <Route path="invoices" element={<InvoicesPage />} />
              <Route path="invoices/:id" element={<InvoiceDetail />} />
            </Route>

            <Route element={<RequireRole roles={['mechanic', 'admin']} />}>
              <Route path="jobs" element={<JobsList />} />
              <Route path="inventory" element={<Inventory />} />
              <Route path="inventory/:id" element={<PartDetail />} />
            </Route>

            <Route element={<RequireRole roles={['admin']} />}>
              <Route path="jobs/new" element={<NewJob />} />
              <Route path="customers" element={<Customers />} />
              <Route path="customers/:id" element={<CustomerDetail />} />
              <Route path="mechanics" element={<Mechanics />} />
              <Route path="feedback" element={<FeedbackPage />} />
              <Route path="settings" element={<Settings />} />
            </Route>

            <Route path="*" element={<Navigate to="/app" replace />} />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
    </ErrorBoundary>
  );
}
