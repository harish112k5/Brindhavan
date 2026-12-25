import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { useDispatch, useSelector } from 'react-redux';
import {
  LayoutDashboard,
  CalendarDays,
  Sparkles,
  Bell,
  Building2,
  Users,
  Percent,
  FileText,
  ClipboardList,
  Headphones,
  CreditCard,
  Settings,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import type { AppDispatch, RootState } from './store';
import { fetchCurrentUser } from './store/authSlice';
import { PublicLayout } from './layouts/PublicLayout';
import { DashboardLayout } from './layouts/DashboardLayout';
import { LoadingState } from './components/ui';
import { HomePage } from './pages/HomePage';
import { PropertiesPage } from './pages/PropertiesPage';
import { PropertyDetailPage } from './pages/PropertyDetailPage';
import { MembershipsPage } from './pages/MembershipsPage';
import { EventsPage } from './pages/EventsPage';
import { SupportPage } from './pages/SupportPage';
import { LoginPage, RegisterPage, VerifyOtpPage, ForgotPasswordPage, OwnerRegisterPage } from './pages/AuthPages';
import { MemberOverview, MemberBookingsPage, MemberEventsPage, MemberNotificationsPage } from './pages/MemberDashboard';
import { MemberSpecialRequestsPage, MemberPaymentsPage, MemberSupportPage } from './pages/MemberExtraPages';
import { OwnerOverview } from './pages/OwnerPortal';
import { OwnerPropertyWizard } from './pages/OwnerPropertyWizard';
import { OwnerCalendarPage } from './pages/OwnerCalendarPage';
import { OwnerStaffPage } from './pages/OwnerStaffPage';
import { AccountProfilePage } from './pages/AccountProfilePage';
import { InvestorRegisterPage, InvestorDashboardPage } from './pages/InvestorPortal';
import { AdminOverview, AdminOwnersPage, AdminPropertiesPage, AdminCommissionPage, AdminAuditLogsPage } from './pages/AdminDashboard';
import { AdminPlansPage, AdminSettlementsPage, AdminSettingsPage, AdminUsersPage, AdminBookingsPage, AdminPaymentsPage } from './pages/AdminExtraPages';
import { AdminLedgerPage } from './pages/AdminLedgerPage';
import { AdminInvestorsPage } from './pages/AdminInvestorsPage';
import { AdminDiscountsPage, AdminAlertsPage } from './pages/AdminDiscountsAlertsPage';
import { MembershipVerifyPage } from './pages/MembershipVerifyPage';
import { OpsArrivalsPage, BookingStaffQueuePage } from './pages/OpsAndStaffPages';

function ProtectedRoute({ children, roles }: { children: React.ReactNode; roles?: string[] }) {
  const { user, initialized } = useSelector((s: RootState) => s.auth);
  if (!initialized) return <LoadingState label="Restoring session..." />;
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.some((r) => user.roles.includes(r))) {
    return <Navigate to="/" replace />;
  }
  return <>{children}</>;
}

export function App() {
  const dispatch = useDispatch<AppDispatch>();
  useEffect(() => {
    void dispatch(fetchCurrentUser());
  }, [dispatch]);

  return (
    <BrowserRouter>
      <Routes>
        {/* Public Website */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/properties" element={<PropertiesPage />} />
          <Route path="/properties/:idOrSlug" element={<PropertyDetailPage />} />
          <Route path="/memberships" element={<MembershipsPage />} />
          <Route path="/events" element={<EventsPage />} />
          <Route path="/support" element={<SupportPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-otp" element={<VerifyOtpPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/owner/register" element={<OwnerRegisterPage />} />
          <Route path="/investor/register" element={<InvestorRegisterPage />} />
          <Route path="/verify-membership/:codeOrToken" element={<MembershipVerifyPage />} />
        </Route>

        {/* Member Dashboard */}
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardLayout
                portalTitle="Member Portal"
                navItems={[
                  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
                  { to: '/dashboard/bookings', label: 'My Bookings', icon: CalendarDays },
                  { to: '/dashboard/special-requests', label: 'Special Requests', icon: ClipboardList },
                  { to: '/dashboard/events', label: 'Events & Quotes', icon: Sparkles },
                  { to: '/dashboard/payments', label: 'Payments & Refunds', icon: CreditCard },
                  { to: '/dashboard/notifications', label: 'Notifications', icon: Bell },
                  { to: '/dashboard/support', label: 'Support Tickets', icon: Headphones },
                  { to: '/dashboard/profile', label: 'Profile & Password', icon: Settings },
                ]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<MemberOverview />} />
          <Route path="bookings" element={<MemberBookingsPage />} />
          <Route path="special-requests" element={<MemberSpecialRequestsPage />} />
          <Route path="events" element={<MemberEventsPage />} />
          <Route path="payments" element={<MemberPaymentsPage />} />
          <Route path="notifications" element={<MemberNotificationsPage />} />
          <Route path="support" element={<MemberSupportPage />} />
          <Route path="profile" element={<AccountProfilePage />} />
        </Route>

        {/* Third-Party Owner Portal */}
        <Route
          path="/owner"
          element={
            <ProtectedRoute roles={['OWNER', 'ADMIN', 'SUPER_ADMIN']}>
              <DashboardLayout
                portalTitle="Owner Portal"
                navItems={[
                  { to: '/owner', label: 'Overview & Properties', icon: Building2 },
                  { to: '/owner/properties/new', label: 'Add Property Wizard', icon: Sparkles },
                  { to: '/owner/calendar', label: 'Availability Calendar', icon: CalendarDays },
                  { to: '/owner/staff', label: 'Staff Members (Max 2)', icon: Users },
                  { to: '/properties', label: 'Book Stays (Member)', icon: ShieldCheck },
                  { to: '/dashboard', label: 'My Membership', icon: LayoutDashboard },
                  { to: '/owner/profile', label: 'Profile & Password', icon: Settings },
                ]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<OwnerOverview />} />
          <Route path="properties/new" element={<OwnerPropertyWizard />} />
          <Route path="calendar" element={<OwnerCalendarPage />} />
          <Route path="staff" element={<OwnerStaffPage />} />
          <Route path="profile" element={<AccountProfilePage />} />
        </Route>

        {/* Controlled Investor Portal */}
        <Route
          path="/investor"
          element={
            <ProtectedRoute roles={['INVESTOR', 'ADMIN', 'SUPER_ADMIN']}>
              <DashboardLayout
                portalTitle="Investor Portal"
                navItems={[
                  { to: '/investor', label: 'Portfolio & Schedule', icon: Wallet },
                  { to: '/properties', label: 'Book Stays (Member)', icon: ShieldCheck },
                  { to: '/dashboard', label: 'My Membership', icon: LayoutDashboard },
                  { to: '/investor/profile', label: 'Profile & Password', icon: Settings },
                ]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<InvestorDashboardPage />} />
          <Route path="profile" element={<AccountProfilePage />} />
        </Route>

        {/* Property Operations Desk */}
        <Route
          path="/ops"
          element={
            <ProtectedRoute roles={['PROPERTY_MANAGER', 'OWNER_STAFF', 'OWNER', 'ADMIN']}>
              <DashboardLayout
                portalTitle="Operations Desk"
                navItems={[
                  { to: '/ops', label: 'Arrivals & Rooms', icon: ClipboardList },
                  { to: '/ops/profile', label: 'Profile & Password', icon: Settings },
                ]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<OpsArrivalsPage />} />
          <Route path="profile" element={<AccountProfilePage />} />
        </Route>

        {/* Booking Staff Desk */}
        <Route
          path="/staff"
          element={
            <ProtectedRoute roles={['BOOKING_STAFF', 'ADMIN']}>
              <DashboardLayout
                portalTitle="Booking Staff"
                navItems={[{ to: '/staff', label: 'Enquiries & Events', icon: Headphones }]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<BookingStaffQueuePage />} />
        </Route>

        {/* Admin Dashboard */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute roles={['ADMIN', 'SUPER_ADMIN']}>
              <DashboardLayout
                portalTitle="Admin Console"
                navItems={[
                  { to: '/admin', label: 'Overview KPIs', icon: LayoutDashboard },
                  { to: '/admin/users', label: 'Users & Roles', icon: Users },
                  { to: '/admin/plans', label: 'Membership Plans', icon: ShieldCheck },
                  { to: '/admin/owners', label: 'Owner Verification', icon: Users },
                  { to: '/admin/properties', label: 'Property Approvals', icon: Building2 },
                  { to: '/admin/bookings', label: 'All Bookings', icon: CalendarDays },
                  { to: '/admin/investors', label: 'Investors & Plans', icon: Wallet },
                  { to: '/admin/payments', label: 'Payments & Refunds', icon: CreditCard },
                  { to: '/admin/commissions', label: 'Commission Rules', icon: Percent },
                  { to: '/admin/discounts', label: 'Promo Campaigns', icon: Sparkles },
                  { to: '/admin/settlements', label: 'Settlements', icon: Wallet },
                  { to: '/admin/ledger', label: 'Financial Ledger', icon: FileText },
                  { to: '/admin/alerts', label: 'Alerts & Security', icon: Bell },
                  { to: '/admin/settings', label: 'System Settings', icon: Settings },
                  { to: '/admin/audit-logs', label: 'Audit Logs', icon: FileText },
                ]}
              />
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminOverview />} />
          <Route path="users" element={<AdminUsersPage />} />
          <Route path="plans" element={<AdminPlansPage />} />
          <Route path="owners" element={<AdminOwnersPage />} />
          <Route path="properties" element={<AdminPropertiesPage />} />
          <Route path="properties/new" element={<OwnerPropertyWizard mode="ADMIN" />} />
          <Route path="bookings" element={<AdminBookingsPage />} />
          <Route path="investors" element={<AdminInvestorsPage />} />
          <Route path="payments" element={<AdminPaymentsPage />} />
          <Route path="commissions" element={<AdminCommissionPage />} />
          <Route path="discounts" element={<AdminDiscountsPage />} />
          <Route path="settlements" element={<AdminSettlementsPage />} />
          <Route path="ledger" element={<AdminLedgerPage />} />
          <Route path="alerts" element={<AdminAlertsPage />} />
          <Route path="settings" element={<AdminSettingsPage />} />
          <Route path="audit-logs" element={<AdminAuditLogsPage />} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
