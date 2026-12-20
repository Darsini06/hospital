import { useCallback, useEffect, useState } from "react";
import { IconInvoiceButton } from "../components/ActionIcons";
import {
  type AttendanceRecordRow,
  DashboardAttendanceWidget
} from "../components/DashboardAttendanceWidget";
import { InvoiceDocumentModal } from "../components/InvoiceDocumentModal";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import type { PageId } from "../config/navigation";
import { useAuth } from "../context/AuthContext";
import { api, downloadCsv, formatCurrency, formatDateOnly, formatDateTime } from "../services/api";
import type { DashboardKind, HierarchyProfile } from "../types/erp";

interface OverviewResponse {
  dashboardKind: DashboardKind;
  dashboardTitle: string;
  hierarchy: HierarchyProfile;
  pendingApprovalsCount: number;
  myAttendance: {
    todayDate: string;
    todayRecord: AttendanceRecordRow | null;
    recentRecords: AttendanceRecordRow[];
  };
  kpis: Record<string, number | string>;
  roleData?: Record<string, unknown[]>;
  departmentRevenue?: Array<{ id: string; name: string; amount: number }>;
  doctorAvailability?: Array<{
    id: string;
    name: string;
    department: string;
    specialization: string;
    room: string;
    isAvailable: boolean;
    appointmentsCount: number;
  }>;
  recentAudits?: Array<{
    event_id: string;
    actor_name: string;
    actor_role: string;
    action: string;
    entity_type: string;
    timestamp: string;
  }>;
}

export function DashboardPage({ onNavigate }: { onNavigate: (p: PageId) => void }) {
  const { can } = useAuth();
  const [data, setData] = useState<OverviewResponse | null>(null);
  const [error, setError] = useState("");
  const [dashTab, setDashTab] = useState<"revenue" | "doctors" | "audit">("revenue");
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await api.get<OverviewResponse>("/dashboard/overview");
      setData(res);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load dashboard");
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  if (error) return <div className="card" style={{ color: "var(--red)" }}>{error}</div>;
  if (!data) return <div className="card">Loading your dashboard...</div>;

  const { kpis, myAttendance, hierarchy, dashboardKind } = data;

  const renderBillingDashboard = () => {
    const pendingInvoices = (data.roleData?.pendingInvoices ?? []) as Array<{
      id: string;
      invoice_number: string;
      billing_type: string;
      total_amount: string | number;
      paid_amount: string | number;
      balance_amount: number;
      status: string;
      invoice_date: string;
      patient?: { first_name: string; last_name: string; uhid: string };
    }>;
    const recentPayments = (data.roleData?.recentPayments ?? []) as Array<{
      id: string;
      payment_number: string;
      amount: string | number;
      payment_method: string;
      payment_date: string;
      invoice?: { id: string; invoice_number: string };
      patient?: { first_name: string; last_name: string };
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Today's Billed" value={formatCurrency(kpis.todayBilled)} sub={`Total Invoices: ${kpis.totalInvoices}`} />
          <StatCard label="Collected Revenue" value={formatCurrency(kpis.totalCollected)} sub={`Paid Invoices: ${kpis.paidInvoices}`} color="var(--green)" />
          <StatCard label="Pending Balance" value={formatCurrency(kpis.pendingBalance)} sub={`${kpis.unpaidCount} Open Invoices`} color="var(--red)" />
          <StatCard label="Refunds Processed" value={formatCurrency(kpis.totalRefunded)} sub={`Total Billed: ${formatCurrency(kpis.totalBilled)}`} />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Pending &amp; Partially-Paid Invoices</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("billing-payments")}>
                Payments &amp; Refunds
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("billing")}>
                Open All Invoices
              </button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Invoice #</th>
                  <th>Patient</th>
                  <th>Type</th>
                  <th>Total</th>
                  <th>Paid</th>
                  <th>Balance</th>
                  <th>Status</th>
                  <th>Print / PDF</th>
                </tr>
              </thead>
              <tbody>
                {pendingInvoices.length === 0 ? (
                  <tr><td colSpan={8} style={{ color: "var(--muted)", textAlign: "center" }}>No pending invoices right now.</td></tr>
                ) : (
                  pendingInvoices.map((inv) => (
                    <tr key={inv.id}>
                      <td className="mono"><strong>{inv.invoice_number}</strong></td>
                      <td>{inv.patient ? `${inv.patient.first_name} ${inv.patient.last_name} (${inv.patient.uhid})` : "—"}</td>
                      <td>{inv.billing_type}</td>
                      <td>{formatCurrency(inv.total_amount)}</td>
                      <td>{formatCurrency(inv.paid_amount)}</td>
                      <td><strong>{formatCurrency(inv.balance_amount)}</strong></td>
                      <td><StatusBadge status={inv.status} /></td>
                      <td>
                        <IconInvoiceButton
                          title="Preview, Download & Print Invoice (A4 / A5)"
                          onClick={() => setPreviewInvoiceId(inv.id)}
                        />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Recent Payment Receipts</h3>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Invoice #</th>
                  <th>Patient</th>
                  <th>Method</th>
                  <th>Amount</th>
                  <th>Date</th>
                </tr>
              </thead>
              <tbody>
                {recentPayments.length === 0 ? (
                  <tr><td colSpan={6} style={{ color: "var(--muted)", textAlign: "center" }}>No payments collected yet.</td></tr>
                ) : (
                  recentPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.payment_number}</td>
                      <td className="mono">
                        {p.invoice ? (
                          <button type="button" className="audit-link" onClick={() => setPreviewInvoiceId(p.invoice!.id)}>
                            {p.invoice.invoice_number}
                          </button>
                        ) : "—"}
                      </td>
                      <td>{p.patient ? `${p.patient.first_name} ${p.patient.last_name}` : "—"}</td>
                      <td>{p.payment_method}</td>
                      <td><strong>{formatCurrency(p.amount)}</strong></td>
                      <td>{formatDateTime(p.payment_date)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  const renderDoctorDashboard = () => {
    const appts = (data.roleData?.appointments ?? []) as Array<{
      id: string;
      appointment_number: string;
      token_number: number;
      appointment_date: string;
      slot_start_time: string;
      status: string;
      patient: { first_name: string; last_name: string; uhid: string };
      doctor: { employee: { first_name: string; last_name: string } };
    }>;
    const activePlans = (data.roleData?.activePlans ?? []) as Array<{
      id: string;
      plan_number: string;
      treatment_name: string;
      attended_sessions: number;
      total_sessions: number;
      status: string;
      patient: { first_name: string; last_name: string };
    }>;
    const doctors = (data.roleData?.doctorAvailability ?? []) as Array<{
      id: string;
      name: string;
      designation: string;
      department: string;
      room: string;
      isAvailable: boolean;
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Today Appointments" value={kpis.todayAppointments} sub={`Total Upcoming: ${kpis.activeAppointments}`} />
          <StatCard label="Waiting / Checked-In" value={kpis.waitingQueue} sub="Ready for Consultation" color="var(--blue)" />
          <StatCard label="OPD Consultations" value={kpis.opdConsults} sub="Recorded Visits" />
          <StatCard label="Active Physio Plans" value={kpis.activePlans} sub={dashboardKind === "medical_ops" ? `Doctors Available: ${kpis.availableDoctors}/${kpis.totalDoctors}` : "Ongoing Therapy"} color="var(--green)" />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">{dashboardKind === "medical_ops" ? "Clinic Appointments Queue" : "My Patient Appointment Queue"}</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("opd")}>OPD Consults</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("appointments")}>Appointments</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Token</th><th>Appt #</th><th>Patient</th><th>Doctor</th><th>Date</th><th>Status</th></tr>
              </thead>
              <tbody>
                {appts.length === 0 ? (
                  <tr><td colSpan={6} style={{ color: "var(--muted)", textAlign: "center" }}>No active appointments.</td></tr>
                ) : (
                  appts.map((a) => (
                    <tr key={a.id}>
                      <td><StatusBadge status={`#${a.token_number}`} tone="badge-primary" /></td>
                      <td className="mono">{a.appointment_number}</td>
                      <td>{a.patient.first_name} {a.patient.last_name} ({a.patient.uhid})</td>
                      <td>Dr. {a.doctor.employee.first_name} {a.doctor.employee.last_name}</td>
                      <td>{formatDateOnly(a.appointment_date)}</td>
                      <td><StatusBadge status={a.status} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Physiotherapy Treatment Plans</h3>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("physio")}>Open Treatment Plans</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Plan #</th><th>Patient</th><th>Treatment</th><th>Sessions</th><th>Status</th></tr>
              </thead>
              <tbody>
                {activePlans.length === 0 ? (
                  <tr><td colSpan={5} style={{ color: "var(--muted)", textAlign: "center" }}>No physiotherapy plans assigned.</td></tr>
                ) : (
                  activePlans.map((p) => (
                    <tr key={p.id}>
                      <td className="mono">{p.plan_number}</td>
                      <td>{p.patient.first_name} {p.patient.last_name}</td>
                      <td>{p.treatment_name}</td>
                      <td>{p.attended_sessions} / {p.total_sessions}</td>
                      <td><StatusBadge status={p.status} /></td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {dashboardKind === "medical_ops" && (
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Doctor Roster (Junior / Senior / Chief → Medical Ops)</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("doctors")}>Manage Doctors</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr><th>Doctor</th><th>Grade / Designation</th><th>Department</th><th>Room</th><th>Status</th></tr>
                </thead>
                <tbody>
                  {doctors.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.name}</strong></td>
                      <td>{d.designation}</td>
                      <td>{d.department}</td>
                      <td>{d.room}</td>
                      <td><StatusBadge status={d.isAvailable ? "Available" : "On Leave / Paused"} tone={d.isAvailable ? "badge-green" : "badge-red"} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>
    );
  };

  const renderNurseDashboard = () => {
    const admissions = (data.roleData?.admittedPatients ?? []) as Array<{
      id: string;
      ipd_number: string;
      admission_date: string;
      patient: { first_name: string; last_name: string; uhid: string };
      department: { name: string };
      current_bed?: { bed_number: string; room?: { room_number: string; ward?: { name: string } } } | null;
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Active IPD Patients" value={kpis.activeIpd} sub="Currently Admitted" />
          <StatCard label="Beds Available" value={`${kpis.availableBeds} / ${kpis.totalBeds}`} sub={`${kpis.occupiedBeds} Occupied`} color="var(--green)" />
          <StatCard label="Vitals Recorded" value={kpis.vitalsRecorded} sub="OPD & Ward Vitals" />
          <StatCard label="10-Day Care Logs" value={kpis.careLogsCount} sub="Shift Nursing Logs" color="var(--blue)" />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Active Ward &amp; IPD Admissions</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("opd")}>OPD Vitals</button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("ipd-logs")}>10-Day Care Logs</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("ipd")}>IPD &amp; Bed Map</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>IPD #</th><th>Patient</th><th>Department</th><th>Ward / Room / Bed</th><th>Admitted On</th></tr>
              </thead>
              <tbody>
                {admissions.length === 0 ? (
                  <tr><td colSpan={5} style={{ color: "var(--muted)", textAlign: "center" }}>No active IPD admissions.</td></tr>
                ) : (
                  admissions.map((a) => (
                    <tr key={a.id}>
                      <td className="mono">{a.ipd_number}</td>
                      <td>{a.patient.first_name} {a.patient.last_name} ({a.patient.uhid})</td>
                      <td>{a.department.name}</td>
                      <td>{a.current_bed ? `${a.current_bed.room?.ward?.name ?? "Ward"} • Rm ${a.current_bed.room?.room_number ?? ""} • ${a.current_bed.bed_number}` : "Unassigned"}</td>
                      <td>{formatDateTime(a.admission_date)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  const renderReceptionistDashboard = () => {
    const appts = (data.roleData?.appointments ?? []) as Array<{
      id: string;
      appointment_number: string;
      token_number: number;
      appointment_date: string;
      status: string;
      patient: { first_name: string; last_name: string; uhid: string };
      doctor: { employee: { first_name: string; last_name: string } };
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Registered Patients" value={kpis.activePatients} sub="Active UHID Profiles" />
          <StatCard label="Appointments Queue" value={kpis.totalAppointments} sub={`${kpis.waitingTokens} Waiting / Checked-In`} />
          <StatCard label="Available Doctors" value={kpis.availableDoctors} sub="Ready for Booking" color="var(--green)" />
          <StatCard label="Open Invoices" value={kpis.openInvoices} sub="Awaiting Payment" />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Front Desk Appointments &amp; Tokens</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("patients")}>Patient Directory</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("appointments")}>Manage Appointments</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Token</th><th>Appt #</th><th>Patient</th><th>Doctor</th><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                {appts.map((a) => (
                  <tr key={a.id}>
                    <td><StatusBadge status={`#${a.token_number}`} tone="badge-primary" /></td>
                    <td className="mono">{a.appointment_number}</td>
                    <td>{a.patient.first_name} {a.patient.last_name} ({a.patient.uhid})</td>
                    <td>Dr. {a.doctor.employee.first_name} {a.doctor.employee.last_name}</td>
                    <td>{formatDateOnly(a.appointment_date)}</td>
                    <td><StatusBadge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  const renderAccountantDashboard = () => {
    const deptRev = (data.roleData?.departmentRevenue ?? []) as Array<{ id: string; name: string; amount: number }>;
    const txs = (data.roleData?.recentTransactions ?? []) as Array<{
      id: string;
      transaction_type: string;
      amount: string | number;
      payment_mode: string;
      category: string;
      transaction_date: string;
      account?: { account_name: string };
    }>;
    const maxRev = Math.max(1, ...deptRev.map((d) => d.amount));

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Total Income" value={formatCurrency(kpis.totalIncome)} sub="All Ledger Credits" color="var(--green)" />
          <StatCard label="Total Expenses" value={formatCurrency(kpis.totalExpense)} sub={`Refunds: ${formatCurrency(kpis.totalRefunds)}`} color="var(--red)" />
          <StatCard label="Net Balance" value={formatCurrency(kpis.netBalance)} sub="Income Minus Expenses" />
          <StatCard label="Chart of Accounts" value={kpis.accountsCount} sub="Active Ledger Accounts" />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Department Income Breakdown</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("finance-accounts")}>Chart of Accounts</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("finance")}>Transactions Ledger</button>
            </div>
          </div>
          {deptRev.map((d) => (
            <div key={d.id} className="bar-row">
              <div className="bar-label">{d.name}</div>
              <div className="bar-track">
                <div className="bar-fill" style={{ width: `${Math.round((d.amount / maxRev) * 100)}%` }} />
              </div>
              <div className="bar-val">{formatCurrency(d.amount)}</div>
            </div>
          ))}
        </div>

        <div className="card">
          <div className="card-header"><h3 className="card-title">Recent Ledger Entries</h3></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Type</th><th>Account</th><th>Category</th><th>Mode</th><th>Amount</th><th>Date</th></tr></thead>
              <tbody>
                {txs.map((t) => (
                  <tr key={t.id}>
                    <td><StatusBadge status={t.transaction_type} tone={t.transaction_type === "Income" ? "badge-green" : "badge-red"} /></td>
                    <td>{t.account?.account_name ?? "—"}</td>
                    <td>{t.category}</td>
                    <td>{t.payment_mode}</td>
                    <td><strong>{formatCurrency(t.amount)}</strong></td>
                    <td>{formatDateTime(t.transaction_date)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  const renderHrDashboard = () => {
    const todayAtt = (data.roleData?.todayAttendanceRows ?? []) as Array<{
      id: string;
      status: string;
      check_in_time: string | null;
      employee: { employee_code: string; first_name: string; last_name: string; department: { name: string } };
    }>;
    const leaves = (data.roleData?.pendingLeaves ?? []) as Array<{
      id: string;
      start_date: string;
      end_date: string;
      total_days: string | number;
      employee: { first_name: string; last_name: string };
      leave_type: { name: string };
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Active Staff" value={kpis.activeStaff} sub="Clinic Directory" />
          <StatCard label="Present Today" value={kpis.presentToday} sub={`Absent Today: ${kpis.absentToday}`} color="var(--green)" />
          <StatCard label="Pending Leaves" value={kpis.pendingLeaves} sub="Awaiting Approval" color="var(--blue)" />
          <StatCard label="Latest Payroll" value={String(kpis.latestPayrollStatus)} sub={`Today Shifts: ${kpis.scheduledShifts}`} />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Today&apos;s Staff Attendance</h3>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("hr-leaves")}>Leaves &amp; Shifts</button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("hr")}>Staff Directory</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Code</th><th>Staff</th><th>Department</th><th>Status</th><th>Check-In</th></tr></thead>
              <tbody>
                {todayAtt.length === 0 ? (
                  <tr><td colSpan={5} style={{ color: "var(--muted)", textAlign: "center" }}>No staff attendance marked yet today.</td></tr>
                ) : (
                  todayAtt.map((a) => (
                    <tr key={a.id}>
                      <td className="mono">{a.employee.employee_code}</td>
                      <td>{a.employee.first_name} {a.employee.last_name}</td>
                      <td>{a.employee.department.name}</td>
                      <td><StatusBadge status={a.status} /></td>
                      <td>{formatDateTime(a.check_in_time)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {leaves.length > 0 && (
          <div className="card">
            <div className="card-header"><h3 className="card-title">Pending Leave Requests</h3></div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Employee</th><th>Type</th><th>Dates</th><th>Days</th></tr></thead>
                <tbody>
                  {leaves.map((l) => (
                    <tr key={l.id}>
                      <td>{l.employee.first_name} {l.employee.last_name}</td>
                      <td>{l.leave_type.name}</td>
                      <td>{formatDateOnly(l.start_date)} → {formatDateOnly(l.end_date)}</td>
                      <td>{l.total_days}d</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>
    );
  };

  const renderWatchmanDashboard = () => {
    const appts = (data.roleData?.appointments ?? []) as Array<{
      id: string;
      appointment_number: string;
      token_number: number;
      appointment_date: string;
      status: string;
      patient: { first_name: string; last_name: string; uhid: string };
      doctor: { employee: { first_name: string; last_name: string } };
      department: { name: string };
    }>;

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Expected Visits" value={kpis.expectedVisits} sub="Active Appointments" />
          <StatCard label="Checked-In / Inside" value={kpis.checkedInCount} sub="In Clinic / Consultation" color="var(--green)" />
          <StatCard label="Scheduled Pending" value={kpis.scheduledToday} sub="Awaiting Arrival" />
          <StatCard label="Today Shifts" value={kpis.scheduledShifts} sub="Rostered Staff" />
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Expected Visitor &amp; Patient Gate List</h3>
            <button type="button" className="btn btn-primary btn-sm" onClick={() => onNavigate("appointments")}>
              View Appointment Queue
            </button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Token</th><th>Patient</th><th>Doctor / Dept</th><th>Date</th><th>Status</th></tr></thead>
              <tbody>
                {appts.map((a) => (
                  <tr key={a.id}>
                    <td><StatusBadge status={`#${a.token_number}`} tone="badge-primary" /></td>
                    <td>{a.patient.first_name} {a.patient.last_name} ({a.patient.uhid})</td>
                    <td>Dr. {a.doctor.employee.first_name} {a.doctor.employee.last_name} ({a.department.name})</td>
                    <td>{formatDateOnly(a.appointment_date)}</td>
                    <td><StatusBadge status={a.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>
    );
  };

  const renderAdminDashboard = () => {
    const deptRev = data.departmentRevenue ?? [];
    const docs = data.doctorAvailability ?? [];
    const audits = data.recentAudits ?? [];
    const maxDept = Math.max(1, ...deptRev.map((d) => d.amount));
    const canAudit = can("audit", "view");

    const exportSummary = () => {
      downloadCsv(
        "clinic_summary_report.csv",
        ["Metric", "Value"],
        [
          ["Total Patients", kpis.totalPatients],
          ["Active Patients", kpis.activePatients],
          ["Active Appointments", kpis.activeAppointments],
          ["Physio Plans", kpis.totalPlans],
          ["Physio Sessions Attended", kpis.attendedSessions],
          ["Total Income", kpis.totalIncome],
          ["Total Expense", kpis.totalExpense]
        ]
      );
    };

    return (
      <>
        <div className="kpi-grid">
          <StatCard label="Active Patients" value={kpis.activePatients} sub={`Total Registered: ${kpis.totalPatients}`} />
          <StatCard label="Active Appointments" value={kpis.activeAppointments} sub="Online & Walk-In" />
          <StatCard label="Physio Sessions" value={`${kpis.attendedSessions} / ${kpis.totalSessions}`} sub={`Plans: ${kpis.totalPlans}`} />
          <StatCard label="IPD Beds Available" value={`${kpis.availableBeds} / ${kpis.totalBeds}`} sub={`${kpis.activeIpd} Admitted`} />
          <StatCard label="Total Income" value={formatCurrency(kpis.totalIncome)} sub={`Expenses: ${formatCurrency(kpis.totalExpense)}`} color="var(--green)" />
          {canAudit && <StatCard label="Audit Logs" value={kpis.totalAuditCount} sub="Read-Only Scoped Logs" color="var(--blue)" />}
        </div>

        <div className="tabs" style={{ marginBottom: 0 }}>
          <button type="button" className={`tab-pill ${dashTab === "revenue" ? "active" : ""}`} onClick={() => setDashTab("revenue")}>
            Department Revenue
          </button>
          <button type="button" className={`tab-pill ${dashTab === "doctors" ? "active" : ""}`} onClick={() => setDashTab("doctors")}>
            Doctor Availability ({docs.length})
          </button>
          {canAudit && (
            <button type="button" className={`tab-pill ${dashTab === "audit" ? "active" : ""}`} onClick={() => setDashTab("audit")}>
              Recent Audit Activity ({audits.length})
            </button>
          )}
        </div>

        {dashTab === "revenue" && (
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Department Revenue</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={exportSummary}>Download CSV</button>
            </div>
            {deptRev.map((d) => (
              <div key={d.id} className="bar-row">
                <div className="bar-label">{d.name}</div>
                <div className="bar-track"><div className="bar-fill" style={{ width: `${Math.round((d.amount / maxDept) * 100)}%` }} /></div>
                <div className="bar-val">{formatCurrency(d.amount)}</div>
              </div>
            ))}
          </div>
        )}

        {dashTab === "doctors" && (
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Doctor Availability</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("doctors")}>Manage Doctors</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Doctor</th><th>Room</th><th>Status</th><th>Appts</th></tr></thead>
                <tbody>
                  {docs.map((d) => (
                    <tr key={d.id}>
                      <td><strong>{d.name}</strong><div style={{ fontSize: 11.5, color: "var(--muted)" }}>{d.specialization}</div></td>
                      <td>{d.room}</td>
                      <td><StatusBadge status={d.isAvailable ? "Available" : "Paused"} tone={d.isAvailable ? "badge-green" : "badge-red"} /></td>
                      <td>{d.appointmentsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {dashTab === "audit" && canAudit && (
          <div className="card">
            <div className="card-header">
              <h3 className="card-title">Recent Audit Activity (Read-Only)</h3>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => onNavigate("audit-events")}>Full Audit Trail</button>
            </div>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Actor (Role)</th><th>Action</th><th>Entity</th><th>Timestamp</th></tr></thead>
                <tbody>
                  {audits.map((a) => (
                    <tr key={a.event_id}>
                      <td><strong>{a.actor_name}</strong> <StatusBadge status={a.actor_role} tone="badge-purple" /></td>
                      <td><StatusBadge status={a.action} tone="badge-blue" /></td>
                      <td className="mono">{a.entity_type}</td>
                      <td style={{ fontSize: 12, color: "var(--muted)" }}>{formatDateTime(a.timestamp)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </>
    );
  };

  return (
    <>
      <DashboardAttendanceWidget
        todayDate={myAttendance.todayDate}
        todayRecord={myAttendance.todayRecord}
        recentRecords={myAttendance.recentRecords}
        hierarchy={hierarchy}
        pendingApprovalsCount={data.pendingApprovalsCount}
        onAttendanceChanged={loadOverview}
        onNavigate={onNavigate}
      />
      {dashboardKind === "billing" && renderBillingDashboard()}
      {(dashboardKind === "doctor" || dashboardKind === "medical_ops") && renderDoctorDashboard()}
      {dashboardKind === "nurse" && renderNurseDashboard()}
      {dashboardKind === "receptionist" && renderReceptionistDashboard()}
      {dashboardKind === "accountant" && renderAccountantDashboard()}
      {dashboardKind === "hr" && renderHrDashboard()}
      {dashboardKind === "watchman" && renderWatchmanDashboard()}
      {(dashboardKind === "admin" || dashboardKind === "hospital_ops") && renderAdminDashboard()}

      <InvoiceDocumentModal
        invoiceId={previewInvoiceId}
        onClose={() => setPreviewInvoiceId(null)}
      />
    </>
  );
}
