import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateOnly, formatDateTime } from "../services/api";
import type { PaginatedResult, PatientHistoryRecord, PatientRecord, TreatmentReportItem } from "../types/erp";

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
  const [newPatientReports, setNewPatientReports] = useState<
    Array<{ title: string; photo_data: string; file_name?: string; source?: string }>
  >([]);
  const [reportUploading, setReportUploading] = useState(false);
  const [previewReport, setPreviewReport] = useState<TreatmentReportItem | null>(null);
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
      payload.treatment_reports = newPatientReports;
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
      setNewPatientReports([]);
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

  const readImagesAsReports = async (files: File[], source: string) =>
    Promise.all(
      files.map(
        (file) =>
          new Promise<{ title: string; photo_data: string; file_name: string; source: string }>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () =>
              resolve({
                title: file.name.replace(/\.[^.]+$/, "") || "Treatment Report",
                photo_data: String(reader.result || ""),
                file_name: file.name,
                source
              });
            reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
            reader.readAsDataURL(file);
          })
      )
    );

  const handleNewPatientReportFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      const items = await readImagesAsReports(files, "Registration Upload");
      setNewPatientReports((prev) => [...prev, ...items]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to read image files");
    } finally {
      e.target.value = "";
    }
  };

  const handleUploadHistoryReports = async (patientId: string, e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setReportUploading(true);
    try {
      const reports = await readImagesAsReports(files, "Medical History Upload");
      const updatedDoc = await api.post<PatientHistoryRecord>(`/patients/${patientId}/history/reports`, { reports });
      setViewHistory((prev) => (prev && prev.patient.id === patientId ? { ...prev, history: updatedDoc } : prev));
      setView360((prev) => (prev && prev.patient.id === patientId ? { ...prev, history: updatedDoc } : prev));
      showToast(`${reports.length} treatment report${reports.length > 1 ? "s" : ""} uploaded`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to upload treatment reports");
    } finally {
      setReportUploading(false);
      e.target.value = "";
    }
  };

  const handleDeleteHistoryReport = async (patientId: string, reportId: string) => {
    try {
      const updatedDoc = await api.del<PatientHistoryRecord>(`/patients/${patientId}/history/reports/${reportId}`);
      setViewHistory((prev) => (prev && prev.patient.id === patientId ? { ...prev, history: updatedDoc } : prev));
      setView360((prev) => (prev && prev.patient.id === patientId ? { ...prev, history: updatedDoc } : prev));
      showToast("Treatment report removed");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to remove treatment report");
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
                setNewPatientReports([]);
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
            <>
              <div className="form-field" style={{ marginTop: 10 }}>
                <label>Address &amp; Emergency Contact</label>
                <input name="address" placeholder="Residential address & emergency phone" />
              </div>
              <div className="form-field" style={{ marginTop: 10 }}>
                <label>Treatment Report Photos (Optional — Multiple Allowed)</label>
                <input type="file" accept="image/*" multiple onChange={(e) => void handleNewPatientReportFiles(e)} />
                {newPatientReports.length > 0 && (
                  <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                    {newPatientReports.map((rep, idx) => (
                      <div key={`${rep.file_name || "rep"}-${idx}`} style={{ position: "relative", border: "1px solid var(--border)", borderRadius: 6, padding: 4, width: 96 }}>
                        <img src={rep.photo_data} alt={rep.title} style={{ width: "100%", height: 60, objectFit: "cover", borderRadius: 4 }} />
                        <button
                          type="button"
                          title="Remove"
                          onClick={() => setNewPatientReports((prev) => prev.filter((_, i) => i !== idx))}
                          style={{ position: "absolute", top: 2, right: 2, width: 18, height: 18, borderRadius: "50%", border: "none", background: "rgba(0,0,0,0.65)", color: "#fff", cursor: "pointer", fontSize: 11, lineHeight: "18px" }}
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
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
                  {(view360.history.treatment_reports?.length ?? 0) > 0 && (
                    <div style={{ marginTop: 8 }}>
                      <strong>Treatment Reports ({view360.history.treatment_reports!.length}):</strong>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 6 }}>
                        {view360.history.treatment_reports!.map((rep) => (
                          <div
                            key={rep.report_id}
                            style={{ border: "1px solid var(--border)", borderRadius: 6, padding: 4, width: 104, cursor: "pointer" }}
                            onClick={() => setPreviewReport(rep)}
                          >
                            <img src={rep.photo_data} alt={rep.title} style={{ width: "100%", height: 62, objectFit: "cover", borderRadius: 4 }} />
                            <div style={{ fontSize: 10.5, marginTop: 3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{rep.title}</div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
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
            <div className="card" style={{ padding: 14 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 700, color: "var(--primary)" }}>
                  Treatment Report Photos ({viewHistory.history?.treatment_reports?.length ?? 0})
                </div>
                {can("patients", "edit") && (
                  <label className="btn btn-outline btn-sm" style={{ cursor: reportUploading ? "wait" : "pointer", margin: 0 }}>
                    {reportUploading ? "Uploading..." : "+ Upload Reports (Multiple)"}
                    <input
                      type="file"
                      accept="image/*"
                      multiple
                      disabled={reportUploading}
                      style={{ display: "none" }}
                      onChange={(e) => void handleUploadHistoryReports(viewHistory.patient.id, e)}
                    />
                  </label>
                )}
              </div>
              {(viewHistory.history?.treatment_reports?.length ?? 0) > 0 ? (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                  {viewHistory.history!.treatment_reports!.map((rep) => (
                    <div
                      key={rep.report_id}
                      style={{
                        position: "relative",
                        border: "1px solid var(--border)",
                        borderRadius: 8,
                        padding: 6,
                        width: 132,
                        background: "var(--surface)"
                      }}
                    >
                      <img
                        src={rep.photo_data}
                        alt={rep.title}
                        onClick={() => setPreviewReport(rep)}
                        style={{ width: "100%", height: 84, objectFit: "cover", borderRadius: 6, cursor: "pointer" }}
                      />
                      <div style={{ fontSize: 11.5, fontWeight: 600, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {rep.title}
                      </div>
                      <div style={{ fontSize: 10.5, color: "var(--muted)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {rep.source || "Uploaded"}
                      </div>
                      {can("patients", "edit") && (
                        <button
                          type="button"
                          title="Delete report"
                          onClick={() => void handleDeleteHistoryReport(viewHistory.patient.id, rep.report_id)}
                          style={{
                            position: "absolute",
                            top: 4,
                            right: 4,
                            width: 20,
                            height: 20,
                            borderRadius: "50%",
                            border: "none",
                            background: "rgba(0,0,0,0.65)",
                            color: "#fff",
                            cursor: "pointer",
                            fontSize: 12,
                            lineHeight: "20px"
                          }}
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <span style={{ color: "var(--muted)", fontSize: 12.5 }}>
                  No treatment report photos uploaded yet. You can upload multiple images at once.
                </span>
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

      <Modal
        open={Boolean(previewReport)}
        title={previewReport ? `${previewReport.title}${previewReport.source ? ` (${previewReport.source})` : ""}` : ""}
        onClose={() => setPreviewReport(null)}
        size="wide"
      >
        {previewReport && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, alignItems: "center" }}>
            <img
              src={previewReport.photo_data}
              alt={previewReport.title}
              style={{ maxWidth: "100%", maxHeight: "70vh", borderRadius: 8, border: "1px solid var(--border)" }}
            />
            <div style={{ fontSize: 12, color: "var(--muted)" }}>
              {previewReport.file_name || "Image"}
              {previewReport.uploaded_at ? ` • Uploaded ${formatDateTime(previewReport.uploaded_at)}` : ""}
            </div>
          </div>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
