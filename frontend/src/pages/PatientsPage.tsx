import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateOnly, formatDateTime } from "../services/api";
import type { PaginatedResult, PatientHistoryRecord, PatientRecord } from "../types/erp";

export function PatientsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [patientsData, setPatientsData] = useState<PaginatedResult<PatientRecord>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1
  });

  const [formOpen, setFormOpen] = useState(false);
  const [editingPatient, setEditingPatient] = useState<PatientRecord | null>(null);
  const [historyTarget, setHistoryTarget] = useState<{ patientId: string; name: string; hist?: PatientHistoryRecord | null } | null>(null);
  const [viewHistory, setViewHistory] = useState<{ patient: PatientRecord; history: PatientHistoryRecord | null } | null>(null);
  const [view360, setView360] = useState<{
    patient: PatientRecord & { physio_plans: Array<{ plan_number: string; status: string }>; invoices: Array<{ invoice_number: string; status: string }> };
    history: PatientHistoryRecord | null;
    audits: Array<{ event_id: string; actor_name: string; actor_role: string; action: string; entity_type: string; timestamp: string }>;
  } | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "10",
        search,
        status: statusFilter
      });
      setPatientsData(await api.get<PaginatedResult<PatientRecord>>(`/patients?${qs.toString()}`));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load patients");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, showToast]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleSavePatient = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload: Record<string, unknown> = {
      first_name: String(f.get("first_name") ?? ""),
      last_name: String(f.get("last_name") ?? ""),
      date_of_birth: String(f.get("date_of_birth") ?? ""),
      gender: String(f.get("gender") ?? "Male"),
      blood_group: String(f.get("blood_group") ?? "Unknown"),
      phone: String(f.get("phone") ?? ""),
      email: String(f.get("email") ?? ""),
      insurance_provider: String(f.get("insurance_provider") ?? "")
    };
    if (!editingPatient) {
      const alg = String(f.get("allergies") ?? "").trim();
      payload.allergies = alg ? alg.split(",").map((s) => s.trim()).filter(Boolean) : [];
      payload.address = String(f.get("address") ?? "");
    }
    try {
      if (editingPatient) {
        await api.put(`/patients/${editingPatient.id}`, payload);
        showToast("Patient record updated");
      } else {
        await api.post("/patients", payload);
        showToast("Patient registered with new UHID");
      }
      setFormOpen(false);
      setEditingPatient(null);
      await fetchData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Save failed");
    }
  };

  const handleDeletePatient = async (p: PatientRecord) => {
    try {
      await api.del(`/patients/${p.id}`);
      showToast(`${p.first_name} ${p.last_name} deactivated`);
      await fetchData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const openPatient360 = async (id: string) => {
    try {
      const res = await api.get<typeof view360>(`/patients/${id}/360`);
      setView360(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to load Patient 360");
    }
  };

  const openPatientHistory = async (p: PatientRecord) => {
    try {
      const res = await api.get<{ history: PatientHistoryRecord | null }>(`/patients/${p.id}/360`);
      setViewHistory({ patient: p, history: res.history });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to load medical history");
    }
  };

  const handleSaveHistory = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!historyTarget) return;
    const f = new FormData(e.currentTarget);
    const split = (val: FormDataEntryValue | null) =>
      String(val ?? "")
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
    try {
      await api.put(`/patients/${historyTarget.patientId}/history`, {
        allergies: split(f.get("allergies")),
        chronic_conditions: split(f.get("conditions")),
        past_surgeries: split(f.get("surgeries")),
        current_medications: split(f.get("meds")),
        summary_notes: String(f.get("summary") ?? "")
      });
      showToast("Medical history saved");
      setHistoryTarget(null);
      await fetchData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save history");
    }
  };

  return (
    <>
      <DataTable
        rows={patientsData.items}
        rowKey={(p) => p.id}
        loading={loading}
        search={search}
        searchPlaceholder="Search UHID, name, phone..."
        onSearchChange={(v) => {
          setPage(1);
          setSearch(v);
        }}
        filters={
          <select
            value={statusFilter}
            onChange={(e) => {
              setPage(1);
              setStatusFilter(e.target.value);
            }}
          >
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
                  "patients_export.csv",
                  ["UHID", "Name", "DOB", "Gender", "Blood", "Phone", "Insurance", "Status"],
                  patientsData.items.map((p) => [
                    p.uhid,
                    `${p.first_name} ${p.last_name}`,
                    formatDateOnly(p.date_of_birth),
                    p.gender,
                    p.blood_group ?? "Unknown",
                    p.phone,
                    p.insurance_provider || "Self-Pay",
                    p.is_active ? "Active" : "Inactive"
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!can("patients", "create")}
              onClick={() => {
                setEditingPatient(null);
                setFormOpen(true);
              }}
            >
              + Register Patient
            </button>
          </>
        }
        page={patientsData.page}
        totalPages={patientsData.totalPages}
        total={patientsData.total}
        onPageChange={setPage}
        columns={[
          { header: "UHID", render: (p) => <span className="mono">{p.uhid}</span> },
          {
            header: "Patient Name",
            render: (p) => (
              <div>
                <strong>{p.first_name} {p.last_name}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  {p.gender} • DOB {formatDateOnly(p.date_of_birth)} • {p.blood_group || "—"}
                </div>
              </div>
            )
          },
          { header: "Phone", render: (p) => p.phone },
          {
            header: "Medical History",
            render: (p) => (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => void openPatientHistory(p)}>
                Medical History
              </button>
            )
          },
          { header: "Status", render: (p) => <StatusBadge status={p.is_active ? "Active" : "Inactive"} /> },
          {
            header: "Last Updated",
            render: (p) => (
              <LastUpdatedCell
                activity={p.last_activity}
                onClick={() => void openAuditHistory("patients", p.id, `${p.first_name} ${p.last_name} (${p.uhid})`)}
              />
            )
          },
          {
            header: "Actions",
            render: (p) => (
              <div className="action-group">
                <IconViewButton title="View 360° Patient Summary" onClick={() => void openPatient360(p.id)} />
                <IconEditButton
                  title="Edit Patient"
                  disabled={!can("patients", "edit")}
                  onClick={() => {
                    setEditingPatient(p);
                    setFormOpen(true);
                  }}
                />
                <IconDeleteButton
                  title="Deactivate Patient"
                  disabled={!can("patients", "edit") || !p.is_active}
                  onClick={() => void handleDeletePatient(p)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal
        open={formOpen}
        title={editingPatient ? `Edit Patient — ${editingPatient.uhid}` : "Register New Patient (Auto UHID)"}
        onClose={() => setFormOpen(false)}
      >
        <form onSubmit={(e) => void handleSavePatient(e)}>
          <div className="form-grid">
            <div className="form-field"><label>First Name *</label><input name="first_name" defaultValue={editingPatient?.first_name ?? ""} required /></div>
            <div className="form-field"><label>Last Name *</label><input name="last_name" defaultValue={editingPatient?.last_name ?? ""} required /></div>
            <div className="form-field"><label>Date of Birth *</label><input name="date_of_birth" type="date" defaultValue={editingPatient ? formatDateOnly(editingPatient.date_of_birth) : ""} required /></div>
            <div className="form-field">
              <label>Gender *</label>
              <select name="gender" defaultValue={editingPatient?.gender ?? "Male"}>
                <option>Male</option><option>Female</option><option>Other</option>
              </select>
            </div>
            <div className="form-field">
              <label>Blood Group</label>
              <select name="blood_group" defaultValue={editingPatient?.blood_group ?? "O+"}>
                {["O+", "A+", "B+", "AB+", "O-", "A-", "B-", "AB-", "Unknown"].map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </div>
            <div className="form-field"><label>Phone *</label><input name="phone" defaultValue={editingPatient?.phone ?? ""} required /></div>
            <div className="form-field"><label>Email</label><input name="email" type="email" defaultValue={editingPatient?.email ?? ""} /></div>
            <div className="form-field"><label>Insurance Provider</label><input name="insurance_provider" defaultValue={editingPatient?.insurance_provider ?? ""} /></div>
            {!editingPatient && (
              <div className="form-field"><label>Known Allergies</label><input name="allergies" placeholder="Comma separated" /></div>
            )}
          </div>
          {!editingPatient && (
            <div className="form-field" style={{ marginTop: 10 }}>
              <label>Address &amp; Emergency Contact</label>
              <input name="address" placeholder="Residential address & emergency phone" />
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setFormOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editingPatient ? "Update Patient" : "Register & Generate UHID"}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(view360)}
        title={view360 ? `Patient 360° — ${view360.patient.first_name} ${view360.patient.last_name} (${view360.patient.uhid})` : ""}
        onClose={() => setView360(null)}
      >
        {view360 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <div className="card" style={{ padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--primary)", marginBottom: 4 }}>Demographics &amp; Summary</div>
              <div><strong>Phone:</strong> {view360.patient.phone} | <strong>Blood:</strong> {view360.patient.blood_group || "—"} | <strong>Insurance:</strong> {view360.patient.insurance_provider || "Self-Pay"}</div>
              <div><strong>Physio Plans:</strong> {view360.patient.physio_plans.length} | <strong>Invoices:</strong> {view360.patient.invoices.map((i) => `${i.invoice_number} (${i.status})`).join(", ") || "None"}</div>
            </div>
            <div className="card" style={{ padding: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--green)" }}>Medical History &amp; Allergies</div>
                {can("patients", "edit") && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setHistoryTarget({
                        patientId: view360.patient.id,
                        name: `${view360.patient.first_name} ${view360.patient.last_name}`,
                        hist: view360.history
                      });
                      setView360(null);
                    }}
                  >
                    Edit History
                  </button>
                )}
              </div>
              {view360.history ? (
                <>
                  <div><strong>Allergies:</strong> {view360.history.allergies.join(", ") || "None"}</div>
                  <div><strong>Conditions:</strong> {view360.history.chronic_conditions.join(", ") || "None"}</div>
                  <div><strong>Surgeries:</strong> {view360.history.past_surgeries.join(", ") || "None"}</div>
                  <div><strong>Medications:</strong> {view360.history.current_medications.join(", ") || "None"}</div>
                  <div><strong>Notes:</strong> {view360.history.summary_notes || "—"}</div>
                </>
              ) : (
                "No medical history recorded yet."
              )}
            </div>
            <div className="card" style={{ padding: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)", marginBottom: 6 }}>
                Audit Timeline ({view360.audits.length})
              </div>
              {view360.audits.map((a) => (
                <div key={a.event_id} style={{ padding: "5px 0", borderBottom: "1px solid var(--border)", fontSize: 12 }}>
                  <strong>{a.actor_name}</strong> <StatusBadge status={a.actor_role} tone="badge-purple" />{" "}
                  <StatusBadge status={a.action} tone="badge-blue" /> on <span className="mono">{a.entity_type}</span>{" "}
                  <span style={{ color: "var(--muted)" }}>({formatDateTime(a.timestamp)})</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(viewHistory)}
        title={viewHistory ? `Medical History — ${viewHistory.patient.first_name} ${viewHistory.patient.last_name} (${viewHistory.patient.uhid})` : ""}
        onClose={() => setViewHistory(null)}
      >
        {viewHistory && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="card" style={{ padding: 14, display: "flex", flexDirection: "column", gap: 6 }}>
              {viewHistory.history ? (
                <>
                  <div><strong>Allergies:</strong> {viewHistory.history.allergies.join(", ") || "None"}</div>
                  <div><strong>Chronic Conditions:</strong> {viewHistory.history.chronic_conditions.join(", ") || "None"}</div>
                  <div><strong>Past Surgeries:</strong> {viewHistory.history.past_surgeries.join(", ") || "None"}</div>
                  <div><strong>Current Medications:</strong> {viewHistory.history.current_medications.join(", ") || "None"}</div>
                  <div><strong>Summary Notes:</strong> {viewHistory.history.summary_notes || "—"}</div>
                </>
              ) : (
                <span style={{ color: "var(--muted)" }}>No medical history recorded for this patient yet.</span>
              )}
            </div>
            {can("patients", "edit") && (
              <div className="form-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    setHistoryTarget({
                      patientId: viewHistory.patient.id,
                      name: `${viewHistory.patient.first_name} ${viewHistory.patient.last_name}`,
                      hist: viewHistory.history
                    });
                    setViewHistory(null);
                  }}
                >
                  {viewHistory.history ? "Edit Medical History" : "+ Add Medical History"}
                </button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(historyTarget)}
        title={historyTarget ? `Edit Medical History — ${historyTarget.name}` : ""}
        onClose={() => setHistoryTarget(null)}
      >
        {historyTarget && (
          <form onSubmit={(e) => void handleSaveHistory(e)}>
            <div className="form-field"><label>Allergies (comma separated)</label><input name="allergies" defaultValue={historyTarget.hist?.allergies.join(", ") ?? ""} /></div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Chronic Conditions (comma separated)</label><input name="conditions" defaultValue={historyTarget.hist?.chronic_conditions.join(", ") ?? ""} /></div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Past Surgeries (comma separated)</label><input name="surgeries" defaultValue={historyTarget.hist?.past_surgeries.join(", ") ?? ""} /></div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Current Medications (comma separated)</label><input name="meds" defaultValue={historyTarget.hist?.current_medications.join(", ") ?? ""} /></div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Summary Notes</label><textarea name="summary" defaultValue={historyTarget.hist?.summary_notes ?? ""} /></div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setHistoryTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Medical History</button>
            </div>
          </form>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
