import React, { lazy, Suspense, useEffect } from 'react';
import { Routes, Route, Navigate, Outlet, useLocation } from 'react-router-dom';

// ── Admin Components (Lazy loaded) ──────────────────────────────────────────
const ProtectedRoute = lazy(() => import('./admin/ProtectedRoute'));
const AdminLayout = lazy(() => import('./admin/AdminLayout'));
const AdminLogin = lazy(() => import('./pages/admin/AdminLogin'));
const AdminDashboard = lazy(() => import('./pages/admin/AdminDashboard'));
const CrmTool = lazy(() => import('./pages/admin/CrmTool'));
const Consultations = lazy(() => import('./pages/admin/Consultations'));
const BillingDashboardPage = lazy(() => import('./pages/admin/BillingDashboard'));
const BillingNewBillPage = lazy(() => import('./pages/admin/BillingNewBill'));
const BillingTreatmentsPage = lazy(() => import('./pages/admin/BillingTreatments'));
const BillingHistoryPage = lazy(() => import('./pages/admin/BillingHistory'));
const Students = lazy(() => import('./pages/admin/Students'));
const StudentDetails = lazy(() => import('./pages/admin/StudentDetails'));
const Invitations = lazy(() => import('./pages/admin/Invitations'));
const StaffIam = lazy(() => import('./pages/admin/StaffIam'));
const Approvals = lazy(() => import('./pages/admin/Approvals'));
const ActivityLogs = lazy(() => import('./pages/admin/ActivityLogs'));
const NotFound = lazy(() => import('./pages/NotFound'));

function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function PageLoader() {
  return (
    <div className="admin-auth-loading">
      <div className="admin-auth-spinner"></div>
    </div>
  );
}

function BillingSectionShell() {
  return (
    <div className="admin-page billing-scope">
      <Outlet />
    </div>
  );
}

export default function App() {
  return (
    <Suspense fallback={<PageLoader />}>
      <ScrollToTop />
      <Routes>
        {/* ── Subdomain Root Redirects ───────────────── */}
        <Route path="/" element={<Navigate to="/admin" replace />} />
        <Route path="/login" element={<Navigate to="/admin/login" replace />} />

        {/* ── Admin Login (Unprotected) ──────────────── */}
        <Route path="/admin/login" element={<AdminLogin />} />

        {/* ── Admin Protected Routes ─────────────────── */}
        <Route
          path="/admin"
          element={
            <ProtectedRoute>
              <AdminLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<AdminDashboard />} />
          <Route path="crm" element={<CrmTool />} />
          <Route path="consultation" element={<Consultations />} />
          <Route path="billing" element={<BillingSectionShell />}>
            <Route index element={<BillingDashboardPage />} />
            <Route path="new" element={<BillingNewBillPage />} />
            <Route path="treatments" element={<BillingTreatmentsPage />} />
            <Route path="history" element={<BillingHistoryPage />} />
          </Route>
          <Route path="students" element={<Students />} />
          <Route path="students/:id" element={<StudentDetails />} />
          <Route path="invitations" element={<Invitations />} />
          <Route path="staff" element={<StaffIam />} />
          <Route path="approvals" element={<Approvals />} />
          <Route path="logs" element={<ActivityLogs />} />
        </Route>

        {/* ── Fallback ───────────────────────────────── */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
