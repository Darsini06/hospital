import { useEffect, useState } from "react";
import { Layout } from "./components/Layout";
import { ALL_NAV_ITEMS, canAccessNavPage, type PageId } from "./config/navigation";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { ToastProvider } from "./context/ToastContext";
import { AppointmentsPage } from "./pages/AppointmentsPage";
import { AuditPage } from "./pages/AuditPage";
import { BillingPage } from "./pages/BillingPage";
import { ConsultationsPage } from "./pages/ConsultationsPage";
import { DashboardPage } from "./pages/DashboardPage";
import { DoctorsPage } from "./pages/DoctorsPage";
import { FinancePage } from "./pages/FinancePage";
import { HospitalConfigPage } from "./pages/HospitalConfigPage";
import { HrPage } from "./pages/HrPage";
import { IpdPage } from "./pages/IpdPage";
import { LoginPage } from "./pages/LoginPage";
import { OpdPage } from "./pages/OpdPage";
import { PatientsPage } from "./pages/PatientsPage";
import { PhysioPage } from "./pages/PhysioPage";

function ErpRouter() {
  const { user, loading, can } = useAuth();
  const [activePage, setActivePage] = useState<PageId>("dashboard");

  useEffect(() => {
    if (!user) return;
    if (!can("dashboard") && activePage === "dashboard") {
      setActivePage("patients");
    }
  }, [user, can, activePage]);

  if (loading) {
    return (
      <div className="login-shell">
        <div className="login-card" style={{ textAlign: "center" }}>
          Loading clinic session...
        </div>
      </div>
    );
  }

  if (!user) return <LoginPage />;

  const renderPage = () => {
    const navItem = ALL_NAV_ITEMS.find((i) => i.id === activePage);
    if (navItem && !canAccessNavPage(navItem.id, navItem.perm, can, user.hierarchy?.tier)) {
      return (
        <div className="card">
          <h3 className="card-title">Access Restricted</h3>
          <p style={{ color: "var(--muted)" }}>
            Your current role ({user.roleName}) does not have page permission for <strong>{navItem.label}</strong>.
          </p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => setActivePage("dashboard")}>
            Go to Dashboard
          </button>
        </div>
      );
    }

    switch (activePage) {
      case "dashboard":
        return <DashboardPage onNavigate={setActivePage} />;
      case "patients":
        return <PatientsPage />;
      case "patients-consultations":
        return <ConsultationsPage onNavigate={setActivePage} />;
      case "doctors":
        return <DoctorsPage mode="doctors" />;
      case "doctors-schedules":
        return <DoctorsPage mode="schedules" />;
      case "appointments":
        return <AppointmentsPage />;
      case "physio-treatments":
        return <PhysioPage mode="treatments" onNavigate={setActivePage} />;
      case "physio":
        return <PhysioPage mode="plans" onNavigate={setActivePage} />;
      case "opd":
        return <OpdPage />;
      case "ipd":
        return <IpdPage mode="beds" />;
      case "ipd-logs":
        return <IpdPage mode="care-logs" />;
      case "billing":
        return <BillingPage mode="invoices" />;
      case "billing-payments":
        return <BillingPage mode="payments" />;
      case "finance":
        return <FinancePage mode="ledger" />;
      case "finance-accounts":
        return <FinancePage mode="accounts" />;
      case "hr":
      case "hr-permissions":
        return <HrPage mode="permissions" />;
      case "hr-leaves":
        return <HrPage mode="leaves" />;
      case "hr-payroll":
        return <HrPage mode="payroll" />;
      case "my-salary-slips":
        return <HrPage mode="my-slips" />;
      case "hospital-config":
        return <HospitalConfigPage />;
      case "audit-events":
        return <AuditPage mode="events" />;
      case "audit-notes":
        return <AuditPage mode="notes" />;
      case "audit-logs":
        return <AuditPage mode="logs" />;
      default:
        return <DashboardPage onNavigate={setActivePage} />;
    }
  };

  return (
    <Layout activePage={activePage} onNavigate={setActivePage}>
      {renderPage()}
    </Layout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <ErpRouter />
      </AuthProvider>
    </ToastProvider>
  );
}
