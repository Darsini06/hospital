import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateTime } from "../services/api";
import type { DoctorRecord, LastActivitySummary, PaginatedResult, PatientRecord } from "../types/erp";

interface OpdRow {
  id: string;
  opd_number: string;
  visit_date: string;
  visit_status: string;
  patient_id: string;
  patient: PatientRecord;
  doctor: DoctorRecord;
  vitals: Array<{
    id?: string;
    temperature_c: string | number;
    blood_pressure_systolic: number;
    blood_pressure_diastolic: number;
    pulse_bpm: number;
    spo2_percent: string | number;
    weight_kg?: string | number | null;
    height_cm?: string | number | null;
    recorded_at?: string;
    recorder?: { first_name: string; last_name: string } | null;
  }>;
  consultations: Array<{
    id?: string;
    consultation_date?: string;
    diagnosis_code: string | null;
    diagnosis_summary: string;
    doctor?: { employee: { first_name: string; last_name: string } };
    clinical_note?: { content: string } | null;
  }>;
  consultation_note?: { content: string } | null;
  last_activity?: LastActivitySummary | null;
}

export function OpdPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [opdData, setOpdData] = useState<PaginatedResult<OpdRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });

  const [newOpdOpen, setNewOpdOpen] = useState(false);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [vitalsTarget, setVitalsTarget] = useState<{ patientId: string; opdId: string } | null>(null);
  const [vitalsHistoryTarget, setVitalsHistoryTarget] = useState<OpdRow | null>(null);
  const [consultTarget, setConsultTarget] = useState<OpdRow | null>(null);
  const [consultHistoryTarget, setConsultHistoryTarget] = useState<OpdRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "10",
        search,
        status: statusFilter
      });
      setOpdData(await api.get<PaginatedResult<OpdRow>>(`/clinical/opd?${qs.toString()}`));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load OPD data");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openWalkIn = async () => {
    try {
      const [pats, docs] = await Promise.all([
        api.get<PaginatedResult<PatientRecord>>("/patients?pageSize=100"),
        api.get<{ items: DoctorRecord[] }>("/doctors")
      ]);
      setPatients(pats.items);
      setDoctors(docs.items);
      setNewOpdOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Lookup failed");
    }
  };

  const handleCreateOpd = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/clinical/opd", {
        patient_id: f.get("patient_id"),
        doctor_id: f.get("doctor_id"),
        follow_up_date: String(f.get("follow_up_date") ?? "")
      });
      showToast("OPD visit registered");
      setNewOpdOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to create OPD visit");
    }
  };

  const handleSaveVitals = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!vitalsTarget) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/clinical/vitals", {
        patient_id: vitalsTarget.patientId,
        opd_visit_id: vitalsTarget.opdId,
        temperature_c: Number(f.get("temperature_c")),
        blood_pressure_systolic: Number(f.get("bp_sys")),
        blood_pressure_diastolic: Number(f.get("bp_dia")),
        pulse_bpm: Number(f.get("pulse_bpm")),
        spo2_percent: Number(f.get("spo2_percent")),
        weight_kg: Number(f.get("weight_kg") || 0) || undefined,
        height_cm: Number(f.get("height_cm") || 0) || undefined
      });
      showToast("Vitals recorded");
      setVitalsTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to record vitals");
    }
  };

  const handleSaveConsult = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!consultTarget) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post(`/clinical/opd/${consultTarget.id}/consult`, {
        diagnosis_code: f.get("diagnosis_code"),
        diagnosis_summary: f.get("diagnosis_summary"),
        clinical_notes: f.get("clinical_notes")
      });
      showToast("Consultation & clinical note saved");
      setConsultTarget(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save consultation");
    }
  };

  const deleteOpdVisit = async (v: OpdRow) => {
    try {
      await api.del(`/clinical/opd/${v.id}`);
      showToast(`OPD ${v.opd_number} cancelled`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel failed");
    }
  };

  return (
    <>
      <DataTable
        rows={opdData.items}
        rowKey={(v) => v.id}
        loading={loading}
        search={search}
        searchPlaceholder="Search OPD #, patient, UHID..."
        onSearchChange={(v) => { setPage(1); setSearch(v); }}
        filters={
          <select value={statusFilter} onChange={(e) => { setPage(1); setStatusFilter(e.target.value); }}>
            <option value="ALL">All Statuses</option>
            {["Waiting", "Vitals-Recorded", "In-Consultation", "Completed", "Referred-To-IPD", "Cancelled"].map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "opd_visits.csv",
                  ["OPD #", "UHID", "Patient", "Doctor", "Status", "Latest Vitals", "Diagnosis"],
                  opdData.items.map((v) => {
                    const vit = v.vitals[0];
                    const con = v.consultations[0];
                    return [
                      v.opd_number,
                      v.patient.uhid,
                      `${v.patient.first_name} ${v.patient.last_name}`,
                      `Dr. ${v.doctor.employee.first_name} ${v.doctor.employee.last_name}`,
                      v.visit_status,
                      vit ? `BP ${vit.blood_pressure_systolic}/${vit.blood_pressure_diastolic} SpO2 ${vit.spo2_percent}% ${vit.temperature_c}C` : "Not recorded",
                      con ? `${con.diagnosis_code ?? ""}: ${con.diagnosis_summary}` : "Pending"
                    ];
                  })
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!can("opd", "create")}
              onClick={() => void openWalkIn()}
            >
              + New Walk-In OPD
            </button>
          </>
        }
        page={opdData.page}
        totalPages={opdData.totalPages}
        total={opdData.total}
        onPageChange={setPage}
        columns={[
          { header: "OPD #", render: (v) => <span className="mono">{v.opd_number}</span> },
          { header: "Patient", render: (v) => `${v.patient.first_name} ${v.patient.last_name} (${v.patient.uhid})` },
          { header: "Doctor", render: (v) => `Dr. ${v.doctor.employee.first_name} ${v.doctor.employee.last_name}` },
          { header: "Status", render: (v) => <StatusBadge status={v.visit_status} /> },
          {
            header: "Vitals",
            render: (v) => {
              const vit = v.vitals[0];
              if (!vit) {
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                    <span style={{ color: "var(--muted)" }}>Not recorded</span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      disabled={!can("opd", "vitals")}
                      onClick={() => setVitalsTarget({ patientId: v.patient_id, opdId: v.id })}
                    >
                      + Add Vitals
                    </button>
                  </div>
                );
              }
              return (
                <div>
                  <div>{`BP ${vit.blood_pressure_systolic}/${vit.blood_pressure_diastolic} • SpO₂ ${vit.spo2_percent}% • ${vit.temperature_c}°C`}</div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ marginTop: 4 }}
                    onClick={() => setVitalsHistoryTarget(v)}
                  >
                    Vitals Log ({v.vitals.length})
                  </button>
                </div>
              );
            }
          },
          {
            header: "Diagnosis & Consult",
            render: (v) => {
              const c = v.consultations[0];
              if (!c) {
                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                    <span style={{ color: "var(--muted)" }}>Pending</span>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={!can("opd", "consult")}
                      onClick={() => setConsultTarget(v)}
                    >
                      + Add Consult
                    </button>
                  </div>
                );
              }
              return (
                <div>
                  <div>
                    <strong>{c.diagnosis_code}:</strong> {c.diagnosis_summary}
                  </div>
                  {(c.clinical_note?.content || v.consultation_note?.content) && (
                    <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                      {c.clinical_note?.content ?? v.consultation_note?.content}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ marginTop: 4 }}
                    onClick={() => setConsultHistoryTarget(v)}
                  >
                    Consult Log ({v.consultations.length})
                  </button>
                </div>
              );
            }
          },
          {
            header: "Last Updated",
            render: (v) => (
              <LastUpdatedCell
                activity={v.last_activity}
                onClick={() => void openAuditHistory("opd_visits", v.id, `${v.opd_number} (${v.patient.first_name})`)}
              />
            )
          },
          {
            header: "Actions",
            render: (v) => (
              <div className="action-group">
                <IconViewButton
                  title="View Visit Audit"
                  onClick={() => void openAuditHistory("opd_visits", v.id, `${v.opd_number}`)}
                />
                <IconDeleteButton
                  title="Cancel OPD Visit"
                  disabled={!can("opd", "create") || v.visit_status === "Cancelled"}
                  onClick={() => void deleteOpdVisit(v)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal open={newOpdOpen} title="Register Walk-In OPD Visit" onClose={() => setNewOpdOpen(false)}>
        <form onSubmit={(e) => void handleCreateOpd(e)}>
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
              <label>Doctor *</label>
              <select name="doctor_id" required>
                {doctors.map((d) => (
                  <option key={d.id} value={d.id}>Dr. {d.employee.first_name} {d.employee.last_name}</option>
                ))}
              </select>
            </div>
            <div className="form-field"><label>Follow-Up Date</label><input name="follow_up_date" type="date" /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setNewOpdOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Register OPD</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(vitalsTarget)} title="Record Patient Vitals" onClose={() => setVitalsTarget(null)}>
        <form onSubmit={(e) => void handleSaveVitals(e)}>
          <div className="form-grid">
            <div className="form-field"><label>Temp (°C)</label><input name="temperature_c" type="number" step="0.1" defaultValue={36.8} required /></div>
            <div className="form-field"><label>BP Systolic</label><input name="bp_sys" type="number" defaultValue={120} required /></div>
            <div className="form-field"><label>BP Diastolic</label><input name="bp_dia" type="number" defaultValue={80} required /></div>
            <div className="form-field"><label>Pulse (bpm)</label><input name="pulse_bpm" type="number" defaultValue={76} required /></div>
            <div className="form-field"><label>SpO₂ (%)</label><input name="spo2_percent" type="number" defaultValue={98} required /></div>
            <div className="form-field"><label>Weight (kg)</label><input name="weight_kg" type="number" step="0.1" /></div>
            <div className="form-field"><label>Height (cm)</label><input name="height_cm" type="number" step="0.1" /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setVitalsTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Vitals</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(consultTarget)}
        title={consultTarget ? `Consultation — ${consultTarget.patient.first_name} ${consultTarget.patient.last_name}` : ""}
        onClose={() => setConsultTarget(null)}
      >
        <form onSubmit={(e) => void handleSaveConsult(e)}>
          <div className="form-grid">
            <div className="form-field"><label>Diagnosis Code (ICD-10)</label><input name="diagnosis_code" defaultValue="M54.5" /></div>
            <div className="form-field"><label>Diagnosis Summary *</label><input name="diagnosis_summary" defaultValue="Lumbar mechanical strain" required /></div>
          </div>
          <div className="form-field" style={{ marginTop: 10 }}>
            <label>Clinical Notes &amp; Plan *</label>
            <textarea name="clinical_notes" defaultValue="Hot pack, core stability exercises, follow-up in 1 week." required />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setConsultTarget(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Consultation</button>
          </div>
        </form>
      </Modal>
      <Modal
        open={Boolean(vitalsHistoryTarget)}
        title={vitalsHistoryTarget ? `Vitals History — ${vitalsHistoryTarget.patient.first_name} ${vitalsHistoryTarget.patient.last_name} (${vitalsHistoryTarget.opd_number})` : ""}
        onClose={() => setVitalsHistoryTarget(null)}
      >
        {vitalsHistoryTarget && (
          <div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Recorded At</th>
                    <th>Temp (°C)</th>
                    <th>BP</th>
                    <th>Pulse</th>
                    <th>SpO₂</th>
                    <th>Weight / Height</th>
                    <th>Recorded By</th>
                  </tr>
                </thead>
                <tbody>
                  {vitalsHistoryTarget.vitals.map((vit, idx) => (
                    <tr key={vit.id ?? idx}>
                      <td>{vit.recorded_at ? formatDateTime(vit.recorded_at) : "—"}</td>
                      <td>{vit.temperature_c}°C</td>
                      <td>{vit.blood_pressure_systolic}/{vit.blood_pressure_diastolic}</td>
                      <td>{vit.pulse_bpm} bpm</td>
                      <td>{vit.spo2_percent}%</td>
                      <td>{vit.weight_kg ? `${vit.weight_kg} kg` : "—"} / {vit.height_cm ? `${vit.height_cm} cm` : "—"}</td>
                      <td>{vit.recorder ? `${vit.recorder.first_name} ${vit.recorder.last_name}` : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("opd", "vitals")}
                onClick={() => {
                  const target = { patientId: vitalsHistoryTarget.patient_id, opdId: vitalsHistoryTarget.id };
                  setVitalsHistoryTarget(null);
                  setVitalsTarget(target);
                }}
              >
                + Record New Vitals
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(consultHistoryTarget)}
        title={consultHistoryTarget ? `Diagnosis & Consult Log — ${consultHistoryTarget.patient.first_name} ${consultHistoryTarget.patient.last_name} (${consultHistoryTarget.opd_number})` : ""}
        onClose={() => setConsultHistoryTarget(null)}
      >
        {consultHistoryTarget && (
          <div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Doctor</th>
                    <th>Code</th>
                    <th>Diagnosis Summary</th>
                    <th>Clinical Notes</th>
                  </tr>
                </thead>
                <tbody>
                  {consultHistoryTarget.consultations.map((c, idx) => (
                    <tr key={c.id ?? idx}>
                      <td>{c.consultation_date ? formatDateTime(c.consultation_date) : "—"}</td>
                      <td>
                        {c.doctor?.employee
                          ? `Dr. ${c.doctor.employee.first_name} ${c.doctor.employee.last_name}`
                          : `Dr. ${consultHistoryTarget.doctor.employee.first_name} ${consultHistoryTarget.doctor.employee.last_name}`}
                      </td>
                      <td className="mono">{c.diagnosis_code || "—"}</td>
                      <td><strong>{c.diagnosis_summary}</strong></td>
                      <td>{c.clinical_note?.content || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("opd", "consult")}
                onClick={() => {
                  const target = consultHistoryTarget;
                  setConsultHistoryTarget(null);
                  setConsultTarget(target);
                }}
              >
                + Add Consultation
              </button>
            </div>
          </div>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
