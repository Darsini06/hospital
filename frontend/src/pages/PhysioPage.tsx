import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconInvoiceButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { InvoiceDocumentModal } from "../components/InvoiceDocumentModal";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import type { PageId } from "../config/navigation";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateOnly, paginateList } from "../services/api";
import type {
  DoctorRecord,
  LastActivitySummary,
  PaginatedResult,
  PatientRecord,
  PhysioPlanRecord,
  PhysioSessionRecord
} from "../types/erp";

interface PhysioTreatmentItem {
  id: string;
  code: string;
  name: string;
  category: string;
  default_sessions: number;
  session_gap_days: number;
  skip_sundays: boolean;
  default_package_fee: string | number;
  per_session_fee: string | number;
  is_active: boolean;
  last_activity?: LastActivitySummary | null;
}

export function PhysioPage({
  mode,
  onNavigate
}: {
  mode: "treatments" | "plans";
  onNavigate?: (page: PageId) => void;
}) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [previewInvoiceId, setPreviewInvoiceId] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [filterVal, setFilterVal] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [treatments, setTreatments] = useState<PhysioTreatmentItem[]>([]);
  const [plans, setPlans] = useState<PaginatedResult<PhysioPlanRecord>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [savingSessionId, setSavingSessionId] = useState<string | null>(null);

  const [addTreatmentOpen, setAddTreatmentOpen] = useState(false);
  const [editingTreatment, setEditingTreatment] = useState<PhysioTreatmentItem | null>(null);
  const [treatStatusFilter, setTreatStatusFilter] = useState("ALL");
  const [treatPage, setTreatPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [catalogOptions, setCatalogOptions] = useState<PhysioTreatmentItem[]>([]);
  const [selectedTreatmentId, setSelectedTreatmentId] = useState("");
  const [planSessions, setPlanSessions] = useState(10);
  const [planGapDays, setPlanGapDays] = useState(2);
  const [planSkipSundays, setPlanSkipSundays] = useState(true);
  const [planPerSessionFee, setPlanPerSessionFee] = useState(600);
  const [planPayType, setPlanPayType] = useState<"Full-Package" | "Per-Session">("Full-Package");
  const [treatDefaultSessions, setTreatDefaultSessions] = useState(10);
  const [treatPerSessionFee, setTreatPerSessionFee] = useState(600);
  const [editingSession, setEditingSession] = useState<PhysioSessionRecord | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "10",
        search,
        payment_type: filterVal
      });
      if (mode === "treatments") {
        const res = await api.get<{ items: PhysioTreatmentItem[] }>(
          `/physio/treatments?search=${encodeURIComponent(search)}`
        );
        setTreatments(res.items);
      } else {
        setPlans(await api.get<PaginatedResult<PhysioPlanRecord>>(`/physio/plans?${qs.toString()}`));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load physiotherapy data");
    } finally {
      setLoading(false);
    }
  }, [mode, page, search, filterVal, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveTreatment = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const sessionsCount = Number(f.get("default_sessions")) || 1;
    const perSessionFee = Number(f.get("per_session_fee")) || 0;
    const payload = {
      name: f.get("name"),
      category: f.get("category"),
      default_sessions: sessionsCount,
      session_gap_days: Number(f.get("session_gap_days") || 2),
      skip_sundays: f.get("skip_sundays") === "on",
      per_session_fee: perSessionFee,
      default_package_fee: Math.round(perSessionFee * sessionsCount * 100) / 100
    };
    try {
      if (editingTreatment) {
        await api.put(`/physio/treatments/${editingTreatment.id}`, payload);
        showToast("Treatment name updated");
      } else {
        await api.post("/physio/treatments", payload);
        showToast("Treatment name added");
      }
      setAddTreatmentOpen(false);
      setEditingTreatment(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save treatment name");
    }
  };

  const toggleTreatmentStatus = async (t: PhysioTreatmentItem) => {
    try {
      await api.patch(`/physio/treatments/${t.id}/status`);
      showToast(`${t.name} ${t.is_active ? "deactivated" : "activated"}`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Status update failed");
    }
  };

  const deleteTreatment = async (t: PhysioTreatmentItem) => {
    try {
      await api.del(`/physio/treatments/${t.id}`);
      showToast(`${t.name} removed / deactivated`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const deletePlan = async (p: PhysioPlanRecord) => {
    try {
      await api.del(`/physio/plans/${p.id}`);
      showToast(`Plan ${p.plan_number} cancelled`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const applyCatalogDefaults = (
    item: PhysioTreatmentItem | undefined
  ) => {
    if (!item) return;
    setPlanSessions(item.default_sessions);
    setPlanGapDays(item.session_gap_days ?? 2);
    setPlanSkipSundays(item.skip_sundays ?? true);
    setPlanPerSessionFee(Number(item.per_session_fee));
  };

  const openCreatePlan = async () => {
    try {
      const [pats, docs, trts] = await Promise.all([
        api.get<PaginatedResult<PatientRecord>>("/patients?pageSize=100"),
        api.get<{ items: DoctorRecord[] }>("/doctors"),
        api.get<{ items: PhysioTreatmentItem[] }>("/physio/treatments?activeOnly=true")
      ]);
      setPatients(pats.items);
      setDoctors(docs.items);
      setCatalogOptions(trts.items);
      const first = trts.items[0];
      setSelectedTreatmentId(first?.id ?? "");
      setPlanPayType("Full-Package");
      if (first) applyCatalogDefaults(first);
      setCreateOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load lookups");
    }
  };

  const handleCreatePlan = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedTreatmentId) {
      showToast("Please select a treatment name");
      return;
    }
    const f = new FormData(e.currentTarget);
    const fullPackageFee = Math.round(planPerSessionFee * planSessions * 100) / 100;
    try {
      await api.post("/physio/plans", {
        patient_id: f.get("patient_id"),
        doctor_id: f.get("doctor_id"),
        treatment_catalog_id: selectedTreatmentId,
        total_sessions: planSessions,
        session_gap_days: planGapDays,
        skip_sundays: planSkipSundays,
        payment_type: planPayType,
        per_session_fee: planPerSessionFee,
        package_fee: fullPackageFee,
        discount_amount: Number(f.get("discount_amount") || 0),
        start_date: f.get("start_date")
      });
      showToast(
        planPayType === "Per-Session"
          ? "Plan created with Session #1 invoice (per-session billing)"
          : "Physiotherapy plan & full package invoice created"
      );
      setCreateOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Plan creation failed");
    }
  };

  const handleGenerateSessionInvoice = async (sessionId: string) => {
    setSavingSessionId(sessionId);
    try {
      const inv = await api.post<{ id: string; invoice_number: string }>(`/physio/sessions/${sessionId}/invoice`);
      showToast(`Generated session invoice ${inv.invoice_number}`);
      await load();
      setPreviewInvoiceId(inv.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to generate session invoice");
    } finally {
      setSavingSessionId(null);
    }
  };

  const handleSaveSession = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editingSession) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.put(`/physio/sessions/${editingSession.id}`, {
        attendance_status: f.get("attendance_status"),
        scheduled_date: f.get("scheduled_date"),
        note_content: String(f.get("note_content") ?? "")
      });
      showToast(`Session #${editingSession.session_number} updated`);
      setEditingSession(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Session update failed");
    }
  };

  const quickUpdateSessionStatus = async (
    s: PhysioSessionRecord,
    attendanceStatus: "Attended" | "Missed"
  ) => {
    setSavingSessionId(s.id);
    try {
      await api.put(`/physio/sessions/${s.id}`, {
        attendance_status: attendanceStatus,
        scheduled_date: formatDateOnly(s.scheduled_date),
        note_content: s.clinical_note?.content ?? ""
      });
      showToast(`Session #${s.session_number} marked ${attendanceStatus === "Attended" ? "Completed" : "Not Attended"}`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Session update failed");
    } finally {
      setSavingSessionId(null);
    }
  };

  const activePlan = selectedPlanId
    ? plans.items.find((p) => p.id === selectedPlanId) ?? null
    : null;

  return (
    <>
      {mode === "treatments" ? (() => {
        const filteredTreatments = treatments.filter((t) => {
          if (treatStatusFilter === "Active") return t.is_active;
          if (treatStatusFilter === "Inactive") return !t.is_active;
          return true;
        });
        const pagedTreatments = paginateList(filteredTreatments, treatPage, 10);
        return (
          <DataTable
            rows={pagedTreatments.items}
            rowKey={(t) => t.id}
            loading={loading}
            search={search}
            searchPlaceholder="Search code, treatment name, category..."
            onSearchChange={(v) => { setTreatPage(1); setSearch(v); }}
            filters={
              <select value={treatStatusFilter} onChange={(e) => { setTreatPage(1); setTreatStatusFilter(e.target.value); }}>
                <option value="ALL">All Statuses</option>
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            }
            actions={
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    downloadCsv(
                      "physio_treatment_names.csv",
                      ["Code", "Treatment Name", "Category", "Default Sessions", "Gap (Days)", "Skip Sundays", "Package Fee", "Per-Session Fee", "Status"],
                      filteredTreatments.map((t) => [
                        t.code,
                        t.name,
                        t.category,
                        t.default_sessions,
                        t.session_gap_days,
                        t.skip_sundays ? "Yes" : "No",
                        t.default_package_fee,
                        t.per_session_fee,
                        t.is_active ? "Active" : "Inactive"
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!can("physio", "create")}
                  onClick={() => {
                    setEditingTreatment(null);
                    setTreatDefaultSessions(10);
                    setTreatPerSessionFee(600);
                    setAddTreatmentOpen(true);
                  }}
                >
                  + Add Treatment Name
                </button>
              </>
            }
            page={pagedTreatments.page}
            totalPages={pagedTreatments.totalPages}
            total={pagedTreatments.total}
            onPageChange={setTreatPage}
            columns={[
              { header: "Code", render: (t) => <span className="mono">{t.code}</span> },
              { header: "Treatment Name", render: (t) => <strong>{t.name}</strong> },
              { header: "Category", render: (t) => t.category },
              { header: "Default Sessions", render: (t) => `${t.default_sessions} sessions` },
              {
                header: "Session Schedule",
                render: (t) =>
                  `Every ${t.session_gap_days}d${t.skip_sundays ? " (Skip Sun)" : ""}`
              },
              { header: "Package Fee", render: (t) => formatCurrency(t.default_package_fee) },
              { header: "Per-Session Fee", render: (t) => formatCurrency(t.per_session_fee) },
              { header: "Status", render: (t) => <StatusBadge status={t.is_active ? "Active" : "Inactive"} /> },
              {
                header: "Last Updated",
                render: (t) => (
                  <LastUpdatedCell
                    activity={t.last_activity}
                    onClick={() => void openAuditHistory("physio_treatments", t.id, `${t.name} (${t.code})`)}
                  />
                )
              },
              {
                header: "Actions",
                render: (t) => (
                  <div className="action-group">
                    <IconViewButton
                      title="View Treatment Audit"
                      onClick={() => void openAuditHistory("physio_treatments", t.id, `${t.name}`)}
                    />
                    <IconEditButton
                      title="Edit Treatment"
                      disabled={!can("physio", "edit")}
                      onClick={() => {
                        setEditingTreatment(t);
                        setTreatDefaultSessions(t.default_sessions);
                        setTreatPerSessionFee(Number(t.per_session_fee));
                        setAddTreatmentOpen(true);
                      }}
                    />
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!can("physio", "edit")}
                      onClick={() => void toggleTreatmentStatus(t)}
                    >
                      {t.is_active ? "Deactivate" : "Activate"}
                    </button>
                    <IconDeleteButton
                      title="Delete / Deactivate Treatment"
                      disabled={!can("physio", "edit")}
                      onClick={() => void deleteTreatment(t)}
                    />
                  </div>
                )
              }
            ]}
          />
        );
      })() : !activePlan ? (
        <DataTable
          rows={plans.items}
          rowKey={(p) => p.id}
          loading={loading}
          search={search}
          searchPlaceholder="Search plan #, treatment, patient..."
          onSearchChange={(v) => { setPage(1); setSearch(v); }}
          filters={
            <select value={filterVal} onChange={(e) => { setPage(1); setFilterVal(e.target.value); }}>
              <option value="ALL">All Payment Types</option>
              <option value="Full-Package">Full-Package</option>
              <option value="Per-Session">Per-Session</option>
            </select>
          }
          actions={
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "physio_plans.csv",
                    ["Plan #", "Patient", "Treatment", "Payment Type", "Total", "Attended", "Gap Days", "Fee", "Discount", "Status"],
                    plans.items.map((p) => [
                      p.plan_number,
                      `${p.patient.first_name} ${p.patient.last_name}`,
                      p.treatment_name,
                      p.payment_type,
                      p.total_sessions,
                      p.attended_sessions,
                      p.session_gap_days,
                      p.package_fee,
                      p.discount_amount,
                      p.status
                    ])
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("physio", "create")}
                onClick={() => void openCreatePlan()}
              >
                + New Physio Plan
              </button>
            </>
          }
          page={plans.page}
          totalPages={plans.totalPages}
          total={plans.total}
          onPageChange={setPage}
          columns={[
            { header: "Plan #", render: (p) => <span className="mono">{p.plan_number}</span> },
            {
              header: "Patient",
              render: (p) => (
                <div>
                  <strong>{p.patient.first_name} {p.patient.last_name}</strong>
                  <div className="mono" style={{ color: "var(--muted)" }}>{p.patient.uhid}</div>
                </div>
              )
            },
            { header: "Treatment & Therapist", render: (p) => (
              <div>
                <strong>{p.treatment_name}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  Dr. {p.doctor.employee.first_name} {p.doctor.employee.last_name} • {p.payment_type} • Every {p.session_gap_days ?? 2}d
                </div>
              </div>
            )},
            {
              header: "Sessions & Notes",
              render: (p) => {
                const notesCount = p.sessions.filter((s) => Boolean(s.clinical_note?.content)).length;
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 6, alignItems: "flex-start" }}>
                    <StatusBadge status={`${p.attended_sessions}/${p.total_sessions} Completed`} tone="badge-primary" />
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setSelectedPlanId(p.id)}
                    >
                      Track Sessions ({notesCount} notes)
                    </button>
                  </div>
                );
              }
            },
            {
              header: "Billing",
              render: (p) => {
                const perSession = Math.round((Number(p.package_fee) / Math.max(1, p.total_sessions)) * 100) / 100;
                return (
                  <div>
                    <div>
                      {p.payment_type === "Per-Session"
                        ? `${formatCurrency(perSession)} / session (Total ${formatCurrency(p.package_fee)})`
                        : formatCurrency(Number(p.package_fee) - Number(p.discount_amount))}
                    </div>
                    {p.invoice && (
                      <button
                        type="button"
                        className="audit-link mono"
                        title="Open Professional Invoice (A4 / A5)"
                        onClick={() => setPreviewInvoiceId(p.invoice!.id)}
                      >
                        {p.invoice.invoice_number} ({p.invoice.status})
                      </button>
                    )}
                  </div>
                );
              }
            },
            { header: "Status", render: (p) => <StatusBadge status={p.status} /> },
            {
              header: "Last Updated",
              render: (p) => (
                <LastUpdatedCell
                  activity={p.last_activity}
                  onClick={() => void openAuditHistory("physio_treatment_plans", p.id, `${p.plan_number}`)}
                />
              )
            },
            {
              header: "Actions",
              render: (p) => (
                <div className="action-group">
                  {p.invoice && (
                    <IconInvoiceButton
                      title="View, Download & Print Invoice (A4 / A5)"
                      onClick={() => setPreviewInvoiceId(p.invoice!.id)}
                    />
                  )}
                  <IconViewButton title="Track Sessions & Notes" onClick={() => setSelectedPlanId(p.id)} />
                  <IconDeleteButton
                    title="Cancel Treatment Plan"
                    disabled={!can("physio", "edit") || p.status === "Cancelled"}
                    onClick={() => void deletePlan(p)}
                  />
                </div>
              )
            }
          ]}
        />
      ) : (
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">
                Session Attendance &amp; Clinical Notes — {activePlan.plan_number} ({activePlan.patient.first_name} {activePlan.patient.last_name})
              </h3>
              <p style={{ margin: "2px 0 0", fontSize: 12, color: "var(--muted)" }}>
                {activePlan.treatment_name} • Gap: Every {activePlan.session_gap_days ?? 2} day(s)
                {activePlan.skip_sundays ? " (Sundays skipped)" : ""} • {activePlan.attended_sessions}/{activePlan.total_sessions} Completed
              </p>
            </div>
            <div className="action-group">
              <StatusBadge status={activePlan.status} />
              {activePlan.invoice && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setPreviewInvoiceId(activePlan.invoice!.id)}
                >
                  Invoice ({activePlan.invoice.invoice_number})
                </button>
              )}
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelectedPlanId(null)}
              >
                ← Back to Plans
              </button>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Session #</th>
                  <th>Scheduled Date</th>
                  <th>Status</th>
                  <th>Session Invoice</th>
                  <th>Clinical Note</th>
                  <th>Attendance &amp; Date Actions</th>
                </tr>
              </thead>
              <tbody>
                {activePlan.sessions.map((s) => {
                  const isBusy = savingSessionId === s.id;
                  const noteText = s.clinical_note?.content;
                  const perSessionAmt =
                    Math.round((Number(activePlan.package_fee) / Math.max(1, activePlan.total_sessions)) * 100) / 100;
                  return (
                    <tr key={s.id}>
                      <td><StatusBadge status={`#${s.session_number}`} tone="badge-primary" /></td>
                      <td>{formatDateOnly(s.scheduled_date)}</td>
                      <td><StatusBadge status={s.attendance_status} /></td>
                      <td>
                        {s.invoice ? (
                          <button
                            type="button"
                            className="audit-link mono"
                            title="View / Print Session Invoice"
                            onClick={() => setPreviewInvoiceId(s.invoice!.id)}
                          >
                            {s.invoice.invoice_number} ({s.invoice.status})
                          </button>
                        ) : activePlan.payment_type === "Per-Session" ? (
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={!can("physio", "session") || isBusy}
                            onClick={() => void handleGenerateSessionInvoice(s.id)}
                          >
                            Generate Invoice ({formatCurrency(perSessionAmt)})
                          </button>
                        ) : (
                          <span style={{ color: "var(--muted)", fontSize: 12 }}>Covered in Package</span>
                        )}
                      </td>
                      <td style={{ maxWidth: 340 }}>
                        {noteText ? (
                          <span>{noteText}</span>
                        ) : (
                          <span style={{ color: "var(--muted)" }}>No session note yet</span>
                        )}
                      </td>
                      <td>
                        <div className="action-group">
                          <button
                            type="button"
                            className={`btn btn-sm ${s.attendance_status === "Attended" ? "btn-primary" : "btn-outline"}`}
                            disabled={!can("physio", "session") || isBusy}
                            onClick={() => void quickUpdateSessionStatus(s, "Attended")}
                          >
                            Completed
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={!can("physio", "session") || isBusy}
                            onClick={() => void quickUpdateSessionStatus(s, "Missed")}
                          >
                            Not Attended
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={!can("physio", "session") || isBusy}
                            onClick={() =>
                              setEditingSession({
                                ...s,
                                treatment_plan: {
                                  id: activePlan.id,
                                  plan_number: activePlan.plan_number,
                                  treatment_name: activePlan.treatment_name
                                }
                              })
                            }
                          >
                            Reschedule / Note
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={addTreatmentOpen}
        title={editingTreatment ? `Edit Treatment — ${editingTreatment.code}` : "Add Treatment Name"}
        onClose={() => { setAddTreatmentOpen(false); setEditingTreatment(null); }}
      >
        <form key={editingTreatment?.id ?? "new-treat"} onSubmit={(e) => void handleSaveTreatment(e)}>
          <div className="form-grid">
            <div className="form-field"><label>Treatment Name *</label><input name="name" defaultValue={editingTreatment?.name ?? ""} placeholder="e.g. Sports Ankle Rehab" required /></div>
            <div className="form-field"><label>Category *</label><input name="category" defaultValue={editingTreatment?.category ?? "Orthopedic Rehab"} required /></div>
            <div className="form-field">
              <label>Default Sessions *</label>
              <input
                name="default_sessions"
                type="number"
                min={1}
                max={100}
                value={treatDefaultSessions}
                onChange={(e) => setTreatDefaultSessions(Math.max(1, Number(e.target.value) || 1))}
                required
              />
            </div>
            <div className="form-field">
              <label>Default Session Gap (Days) *</label>
              <input name="session_gap_days" type="number" min={1} max={30} defaultValue={editingTreatment?.session_gap_days ?? 2} required />
            </div>
            <div className="form-field">
              <label>Per-Session Fee (₹) *</label>
              <input
                name="per_session_fee"
                type="number"
                min={0}
                value={treatPerSessionFee}
                onChange={(e) => setTreatPerSessionFee(Math.max(0, Number(e.target.value) || 0))}
                required
              />
            </div>
            <div className="form-field">
              <label>Auto Full Package Fee (Sessions × Per-Session)</label>
              <input
                type="text"
                readOnly
                value={formatCurrency(treatPerSessionFee * treatDefaultSessions)}
                style={{ background: "var(--surface)", fontWeight: 700 }}
              />
            </div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13 }}>
            <input name="skip_sundays" type="checkbox" defaultChecked={editingTreatment ? editingTreatment.skip_sundays : true} />
            Skip Sundays automatically (shift Sunday session to Monday) • 1=Daily, 2=Alternate Days, 7=Weekly
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => { setAddTreatmentOpen(false); setEditingTreatment(null); }}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editingTreatment ? "Update Treatment Name" : "Save Treatment Name"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={createOpen} title="Create Physiotherapy Treatment Plan" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreatePlan(e)}>
          {catalogOptions.length === 0 ? (
            <div style={{ padding: 12, background: "var(--clinic-50)", borderRadius: 8, marginBottom: 12 }}>
              No active treatment names found.{" "}
              {onNavigate && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    setCreateOpen(false);
                    onNavigate("physio-treatments");
                  }}
                >
                  + Add Treatment Name First
                </button>
              )}
            </div>
          ) : null}
          <div className="form-grid">
            <div className="form-field">
              <label>Patient *</label>
              <select name="patient_id" required>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>{p.first_name} {p.last_name} ({p.uhid})</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Physiotherapist *</label>
              <select name="doctor_id" required>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.employee.first_name} {d.employee.last_name}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Treatment Name *</label>
              <select
                value={selectedTreatmentId}
                required
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedTreatmentId(id);
                  applyCatalogDefaults(catalogOptions.find((x) => x.id === id));
                }}
              >
                {catalogOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.default_sessions} sessions • {formatCurrency(t.per_session_fee)}/session)
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Total Sessions *</label>
              <input
                type="number"
                min={1}
                max={100}
                value={planSessions}
                onChange={(e) => setPlanSessions(Math.max(1, Number(e.target.value) || 1))}
                required
              />
            </div>
            <div className="form-field">
              <label>Session Gap (Days) *</label>
              <input
                type="number"
                min={1}
                max={30}
                value={planGapDays}
                onChange={(e) => setPlanGapDays(Number(e.target.value) || 1)}
                required
              />
            </div>
            <div className="form-field">
              <label>Payment Type</label>
              <select
                value={planPayType}
                onChange={(e) => setPlanPayType(e.target.value as "Full-Package" | "Per-Session")}
              >
                <option value="Full-Package">Full-Package</option>
                <option value="Per-Session">Per-Session</option>
              </select>
            </div>
            <div className="form-field">
              <label>Per-Session Fee (₹) *</label>
              <input
                type="number"
                min={0}
                value={planPerSessionFee}
                onChange={(e) => setPlanPerSessionFee(Math.max(0, Number(e.target.value) || 0))}
                required
              />
            </div>
            <div className="form-field">
              <label>{planPayType === "Full-Package" ? "Full Package Invoice Amount (₹)" : "Invoice Now (Session #1) / Total Package"}</label>
              <input
                type="text"
                readOnly
                value={
                  planPayType === "Full-Package"
                    ? formatCurrency(planPerSessionFee * planSessions)
                    : `${formatCurrency(planPerSessionFee)} now • Total ${formatCurrency(planPerSessionFee * planSessions)}`
                }
                style={{ background: "var(--surface)", fontWeight: 700 }}
              />
            </div>
            <div className="form-field"><label>Discount (₹)</label><input name="discount_amount" type="number" min={0} defaultValue={0} /></div>
            <div className="form-field"><label>Start Date *</label><input name="start_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13 }}>
            <input
              type="checkbox"
              checked={planSkipSundays}
              onChange={(e) => setPlanSkipSundays(e.target.checked)}
            />
            Skip Sundays automatically when scheduling sessions (1=Daily, 2=Alternate, 7=Weekly)
          </label>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setCreateOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={!selectedTreatmentId}>Create Plan &amp; Invoice</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingSession)}
        title={editingSession ? `Session #${editingSession.session_number} — ${editingSession.treatment_plan?.treatment_name ?? ""}` : ""}
        onClose={() => setEditingSession(null)}
      >
        {editingSession && (
          <form onSubmit={(e) => void handleSaveSession(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Attendance Status</label>
                <select name="attendance_status" defaultValue={editingSession.attendance_status}>
                  {["Scheduled", "Attended", "Missed", "Rescheduled", "Cancelled"].map((st) => (
                    <option key={st}>{st}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Scheduled Date</label>
                <input name="scheduled_date" type="date" defaultValue={formatDateOnly(editingSession.scheduled_date)} required />
              </div>
            </div>
            <div className="form-field" style={{ marginTop: 10 }}>
              <label>Session Clinical Notes</label>
              <textarea name="note_content" defaultValue={editingSession.clinical_note?.content ?? ""} placeholder="ROM progress, exercises, pain score..." />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditingSession(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Session</button>
            </div>
          </form>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
      <InvoiceDocumentModal
        invoiceId={previewInvoiceId}
        onClose={() => setPreviewInvoiceId(null)}
      />
    </>
  );
}
