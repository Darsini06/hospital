import { MessageCircle } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatCard } from "../components/StatCard";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateOnly } from "../services/api";
import type { LastActivitySummary, PaginatedResult } from "../types/erp";

const DOCTOR_OPTIONS = [
  "Dr. Abdul Cader",
  "Associate Physiotherapist",
  "Home Visit Specialist",
  "Neuro Rehab Specialist"
];

const CONSULT_TYPES = [
  "In-Clinic Consultation",
  "Home Visit / Bedside",
  "Online Consultation"
];

const TIME_SLOTS = [
  "Morning (9:30 AM - 12:30 PM)",
  "Afternoon (2:00 PM - 4:30 PM)",
  "Evening (5:00 PM - 8:30 PM)"
];

const SOURCE_CHANNELS = ["Call", "WhatsApp", "Instagram"];

const CONDITIONS = [
  "Post-Surgery Rehabilitation",
  "Class IV Laser Therapy",
  "Neurodynamic Physiotherapy",
  "Medical Acupuncture",
  "Electrophysiotherapy",
  "Back & Neck Pain Rehab",
  "Knee / Joint Physiotherapy",
  "Stroke / Neuro Rehab",
  "Home Visit Physiotherapy",
  "General Consultation"
];

const STATUS_OPTIONS = [
  "SCHEDULED",
  "ARRIVED",
  "COMPLETED",
  "NEEDS_FOLLOW_UP",
  "RESCHEDULED",
  "CANCELLED"
] as const;

const STATUS_LABELS: Record<string, string> = {
  SCHEDULED: "Scheduled",
  ARRIVED: "Arrived",
  COMPLETED: "Completed",
  NEEDS_FOLLOW_UP: "Needs Follow-Up",
  RESCHEDULED: "Rescheduled",
  CANCELLED: "Cancelled"
};

interface ConsultationRow {
  consultation_id: string;
  consultation_code: string;
  lead_code?: string | null;
  name: string;
  date_of_birth?: string | null;
  gender?: string | null;
  native_place?: string | null;
  phone: string;
  alternate_phone?: string | null;
  email?: string | null;
  source_channel: string;
  doctor: string;
  consultation_type: string;
  consultation_date: string;
  time_slot: string;
  condition: string;
  treatments_planned?: string | null;
  consultation_fee?: string | null;
  notes?: string | null;
  status: string;
  created_by_name?: string | null;
  updated_by_name?: string | null;
  last_activity?: LastActivitySummary | null;
}

interface ConsultationStats {
  total: number;
  today: number;
  scheduled: number;
  arrived: number;
  completed: number;
  needsFollowUp: number;
}

function getWhatsAppUrl(phone: string, name: string): string {
  const digits = phone.replace(/\D/g, "");
  if (!digits) return "#";
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(`Hello ${name}, reminder regarding your consultation at PhysioCare Clinic.`);
  return `https://wa.me/${normalized}?text=${text}`;
}

export function ConsultationsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const canCreate = can("patients", "create");
  const canEdit = can("patients", "edit");

  const [quickFilter, setQuickFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [doctorFilter, setDoctorFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [data, setData] = useState<PaginatedResult<ConsultationRow> & { stats: ConsultationStats; doctors: string[] }>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1,
    stats: { total: 0, today: 0, scheduled: 0, arrived: 0, completed: 0, needsFollowUp: 0 },
    doctors: []
  });

  const [viewingItem, setViewingItem] = useState<ConsultationRow | null>(null);
  const [editingItem, setEditingItem] = useState<ConsultationRow | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: "10",
        quick: quickFilter,
        status: statusFilter,
        doctor: doctorFilter,
        search
      });
      const res = await api.get<PaginatedResult<ConsultationRow> & { stats: ConsultationStats; doctors: string[] }>(
        `/consultations?${qs.toString()}`
      );
      setData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load consultations");
    } finally {
      setLoading(false);
    }
  }, [page, quickFilter, statusFilter, doctorFilter, search, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const payload = {
      lead_code: String(f.get("lead_code") || "").trim() || null,
      name: String(f.get("name") || "").trim(),
      date_of_birth: String(f.get("date_of_birth") || "").trim() || null,
      gender: String(f.get("gender") || "").trim() || null,
      native_place: String(f.get("native_place") || "").trim() || null,
      phone: String(f.get("phone") || "").trim(),
      alternate_phone: String(f.get("alternate_phone") || "").trim() || null,
      email: String(f.get("email") || "").trim() || null,
      source_channel: String(f.get("source_channel") || "Call"),
      doctor: String(f.get("doctor") || DOCTOR_OPTIONS[0]),
      consultation_type: String(f.get("consultation_type") || CONSULT_TYPES[0]),
      consultation_date: String(f.get("consultation_date") || new Date().toISOString().slice(0, 10)),
      time_slot: String(f.get("time_slot") || TIME_SLOTS[0]),
      condition: String(f.get("condition") || "").trim(),
      treatments_planned: String(f.get("treatments_planned") || "").trim() || null,
      consultation_fee: String(f.get("consultation_fee") || "").trim() || null,
      notes: String(f.get("notes") || "").trim() || null,
      status: String(f.get("status") || "SCHEDULED")
    };

    try {
      if (editingItem) {
        await api.put(`/consultations/${encodeURIComponent(editingItem.consultation_id)}`, payload);
        showToast("Consultation updated");
      } else {
        await api.post("/consultations", payload);
        showToast("Consultation created");
      }
      setModalOpen(false);
      setEditingItem(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save consultation");
    }
  };

  const handleQuickStatus = async (row: ConsultationRow, status: string) => {
    try {
      await api.patch(`/consultations/${encodeURIComponent(row.consultation_id)}/status`, { status });
      showToast(`${row.consultation_code} marked ${STATUS_LABELS[status] ?? status}`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Status update failed");
    }
  };

  const handleDelete = async (row: ConsultationRow) => {
    if (!window.confirm(`Remove consultation ${row.consultation_code} (${row.name})?`)) return;
    try {
      await api.del(`/consultations/${encodeURIComponent(row.consultation_id)}`);
      showToast("Consultation removed (audit history preserved)");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to remove consultation");
    }
  };

  const allDoctors = Array.from(new Set([...DOCTOR_OPTIONS, ...data.doctors]));

  return (
    <>
      <div className="kpi-grid">
        <StatCard label="Total Active" value={data.stats.total} sub="Excludes Follow-Up Queue" />
        <StatCard label="Today" value={data.stats.today} sub="Scheduled Today" color="var(--blue)" />
        <StatCard label="Scheduled" value={data.stats.scheduled} sub="Upcoming Visits" />
        <StatCard label="Arrived" value={data.stats.arrived} sub="In Clinic" color="var(--green)" />
        <StatCard label="Completed" value={data.stats.completed} sub="Consult Done" color="var(--green)" />
        <StatCard label="Needs Follow-Up" value={data.stats.needsFollowUp} sub="Return to Leads" color="var(--red)" />
      </div>

      <div className="tabs">
        {[
          { id: "ALL", label: "All Active" },
          { id: "TODAY", label: `Today (${data.stats.today})` },
          { id: "SCHEDULED", label: `Scheduled (${data.stats.scheduled})` },
          { id: "ARRIVED", label: `Arrived (${data.stats.arrived})` },
          { id: "COMPLETED", label: `Completed (${data.stats.completed})` },
          { id: "NEEDS_FOLLOW_UP", label: `Needs Follow-Up (${data.stats.needsFollowUp})` },
          { id: "RESCHEDULED", label: "Rescheduled" },
          { id: "CANCELLED", label: "Cancelled" }
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            className={`tab-pill ${quickFilter === t.id ? "active" : ""}`}
            onClick={() => {
              setPage(1);
              setQuickFilter(t.id);
              setStatusFilter("ALL");
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <DataTable
        rows={data.items}
        rowKey={(c) => c.consultation_id}
        loading={loading}
        search={search}
        searchPlaceholder="Search CON #, patient, phone, place, doctor, condition..."
        onSearchChange={(v) => {
          setPage(1);
          setSearch(v);
        }}
        filters={
          <>
            <select
              value={doctorFilter}
              onChange={(e) => {
                setPage(1);
                setDoctorFilter(e.target.value);
              }}
            >
              <option value="ALL">All Doctors</option>
              {allDoctors.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value);
              }}
            >
              <option value="ALL">All Statuses</option>
              {STATUS_OPTIONS.map((s) => (
                <option key={s} value={s}>{STATUS_LABELS[s]}</option>
              ))}
            </select>
          </>
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "consultations_export.csv",
                  ["Code", "Lead #", "Patient", "Gender", "DOB", "Place", "Phone", "Alt Phone", "Source", "Doctor", "Type", "Date", "Slot", "Condition", "Treatments Planned", "Fee", "Status", "Notes"],
                  data.items.map((c) => [
                    c.consultation_code,
                    c.lead_code ?? "",
                    c.name,
                    c.gender ?? "",
                    c.date_of_birth ?? "",
                    c.native_place ?? "",
                    c.phone,
                    c.alternate_phone ?? "",
                    c.source_channel,
                    c.doctor,
                    c.consultation_type,
                    c.consultation_date,
                    c.time_slot,
                    c.condition,
                    c.treatments_planned ?? "",
                    c.consultation_fee ?? "",
                    STATUS_LABELS[c.status] ?? c.status,
                    c.notes ?? ""
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canCreate}
              onClick={() => {
                setEditingItem(null);
                setModalOpen(true);
              }}
            >
              + New Consultation
            </button>
          </>
        }
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        onPageChange={setPage}
        columns={[
          {
            header: "Code",
            render: (c) => (
              <div>
                <span className="mono"><strong>{c.consultation_code}</strong></span>
                {c.lead_code && <div className="mono" style={{ fontSize: 11, color: "var(--muted)" }}>{c.lead_code}</div>}
              </div>
            )
          },
          {
            header: "Patient",
            render: (c) => (
              <div>
                <strong>{c.name}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                  {[c.gender, c.date_of_birth ? formatDateOnly(c.date_of_birth) : null, c.native_place].filter(Boolean).join(" • ") || "—"}
                </div>
              </div>
            )
          },
          {
            header: "Contact",
            render: (c) => (
              <div>
                <div className="mono" style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span>{c.phone}</span>
                  <a
                    href={getWhatsAppUrl(c.phone, c.name)}
                    target="_blank"
                    rel="noreferrer"
                    title="Send WhatsApp Reminder"
                    style={{ color: "#15803d" }}
                  >
                    <MessageCircle size={13} />
                  </a>
                </div>
                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                  {c.source_channel}{c.alternate_phone ? ` • Alt: ${c.alternate_phone}` : ""}
                </div>
              </div>
            )
          },
          {
            header: "Doctor & Type",
            render: (c) => (
              <div>
                <strong>{c.doctor}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{c.consultation_type}</div>
              </div>
            )
          },
          {
            header: "Date & Slot",
            render: (c) => (
              <div>
                <strong>{formatDateOnly(c.consultation_date)}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{c.time_slot}</div>
              </div>
            )
          },
          {
            header: "Condition & Fee",
            render: (c) => (
              <div>
                <div>{c.condition}</div>
                {c.consultation_fee && <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--clinic-800)" }}>{c.consultation_fee}</div>}
              </div>
            )
          },
          {
            header: "Status",
            render: (c) =>
              canEdit ? (
                <select
                  value={c.status}
                  onChange={(e) => void handleQuickStatus(c, e.target.value)}
                  style={{ fontSize: 12, padding: "4px 6px" }}
                >
                  {STATUS_OPTIONS.map((s) => (
                    <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                  ))}
                </select>
              ) : (
                <StatusBadge status={STATUS_LABELS[c.status] ?? c.status} />
              )
          },
          {
            header: "Last Updated",
            render: (c) => (
              <LastUpdatedCell
                activity={c.last_activity}
                onClick={() => openAuditHistory("consultation_bookings", c.consultation_id, `${c.consultation_code} (${c.name})`)}
              />
            )
          },
          {
            header: "Actions",
            render: (c) => (
              <div className="action-group">
                <IconViewButton title="View Consultation Details" onClick={() => setViewingItem(c)} />
                <IconEditButton
                  title="Edit Consultation"
                  disabled={!canEdit}
                  onClick={() => {
                    setEditingItem(c);
                    setModalOpen(true);
                  }}
                />
                <IconDeleteButton
                  title="Delete Consultation"
                  disabled={!canEdit}
                  onClick={() => void handleDelete(c)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal
        open={Boolean(viewingItem)}
        title={viewingItem ? `Consultation Details — ${viewingItem.consultation_code}` : ""}
        onClose={() => setViewingItem(null)}
        size="wide"
      >
        {viewingItem && (
          <div style={{ display: "grid", gap: 12 }}>
            <div className="card" style={{ padding: 14 }}>
              <div className="form-grid">
                <div><strong>Patient Name:</strong> {viewingItem.name}</div>
                <div><strong>Lead Code:</strong> <span className="mono">{viewingItem.lead_code || "Direct"}</span></div>
                <div><strong>Gender / DOB:</strong> {viewingItem.gender || "—"} • {viewingItem.date_of_birth ? formatDateOnly(viewingItem.date_of_birth) : "—"}</div>
                <div><strong>Native Place:</strong> {viewingItem.native_place || "—"}</div>
                <div><strong>Phone:</strong> <span className="mono">{viewingItem.phone}</span></div>
                <div><strong>Alt Phone:</strong> <span className="mono">{viewingItem.alternate_phone || "—"}</span></div>
                <div><strong>Email:</strong> {viewingItem.email || "—"}</div>
                <div><strong>Source Channel:</strong> {viewingItem.source_channel}</div>
                <div><strong>Doctor:</strong> {viewingItem.doctor}</div>
                <div><strong>Consultation Type:</strong> {viewingItem.consultation_type}</div>
                <div><strong>Date:</strong> {formatDateOnly(viewingItem.consultation_date)}</div>
                <div><strong>Time Slot:</strong> {viewingItem.time_slot}</div>
                <div><strong>Condition:</strong> {viewingItem.condition}</div>
                <div><strong>Fee:</strong> <strong>{viewingItem.consultation_fee || "—"}</strong></div>
                <div><strong>Status:</strong> <StatusBadge status={STATUS_LABELS[viewingItem.status] ?? viewingItem.status} /></div>
              </div>
              <div style={{ marginTop: 10 }}>
                <strong>Treatments Planned:</strong> {viewingItem.treatments_planned || "—"}
              </div>
              <div style={{ marginTop: 6 }}>
                <strong>Clinical / Booking Notes:</strong> {viewingItem.notes || "—"}
              </div>
            </div>
            <div className="form-actions" style={{ marginTop: 0 }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const target = viewingItem;
                  setViewingItem(null);
                  openAuditHistory("consultation_bookings", target.consultation_id, `${target.consultation_code} (${target.name})`);
                }}
              >
                View Change History
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal
        open={modalOpen}
        title={editingItem ? `Edit Consultation — ${editingItem.consultation_code}` : "Add New Consultation"}
        onClose={() => {
          setModalOpen(false);
          setEditingItem(null);
        }}
        size="wide"
      >
        <form key={editingItem?.consultation_id ?? "new-consult"} onSubmit={(e) => void handleSave(e)}>
          <div className="form-grid">
            <div className="form-field"><label>Patient Name *</label><input name="name" defaultValue={editingItem?.name ?? ""} required /></div>
            <div className="form-field"><label>Phone *</label><input name="phone" defaultValue={editingItem?.phone ?? ""} required /></div>
            <div className="form-field"><label>Alternate Phone</label><input name="alternate_phone" defaultValue={editingItem?.alternate_phone ?? ""} /></div>
            <div className="form-field"><label>Date of Birth</label><input name="date_of_birth" type="date" defaultValue={editingItem?.date_of_birth ?? ""} /></div>
            <div className="form-field">
              <label>Gender</label>
              <select name="gender" defaultValue={editingItem?.gender ?? "Male"}>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="form-field"><label>Native Place</label><input name="native_place" defaultValue={editingItem?.native_place ?? ""} /></div>
            <div className="form-field"><label>Email</label><input name="email" type="email" defaultValue={editingItem?.email ?? ""} /></div>
            <div className="form-field"><label>Lead Code (Optional)</label><input name="lead_code" defaultValue={editingItem?.lead_code ?? ""} placeholder="e.g. CRM-1007" /></div>
            <div className="form-field">
              <label>Source Channel</label>
              <select name="source_channel" defaultValue={editingItem?.source_channel ?? "Call"}>
                {SOURCE_CHANNELS.map((ch) => <option key={ch}>{ch}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Doctor *</label>
              <select name="doctor" defaultValue={editingItem?.doctor ?? DOCTOR_OPTIONS[0]}>
                {allDoctors.map((d) => <option key={d}>{d}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Consultation Type</label>
              <select name="consultation_type" defaultValue={editingItem?.consultation_type ?? CONSULT_TYPES[0]}>
                {CONSULT_TYPES.map((ct) => <option key={ct}>{ct}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Consultation Date *</label>
              <input name="consultation_date" type="date" defaultValue={editingItem?.consultation_date ?? new Date().toISOString().slice(0, 10)} required />
            </div>
            <div className="form-field">
              <label>Time Slot</label>
              <select name="time_slot" defaultValue={editingItem?.time_slot ?? TIME_SLOTS[0]}>
                {TIME_SLOTS.map((ts) => <option key={ts}>{ts}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Condition / Chief Complaint *</label>
              <input name="condition" list="consult-conditions" defaultValue={editingItem?.condition ?? ""} required />
              <datalist id="consult-conditions">
                {CONDITIONS.map((cond) => <option key={cond} value={cond} />)}
              </datalist>
            </div>
            <div className="form-field"><label>Treatments Planned</label><input name="treatments_planned" defaultValue={editingItem?.treatments_planned ?? ""} /></div>
            <div className="form-field"><label>Consultation Fee</label><input name="consultation_fee" defaultValue={editingItem?.consultation_fee ?? ""} placeholder="e.g. ₹7,500" /></div>
            <div className="form-field">
              <label>Status</label>
              <select name="status" defaultValue={editingItem?.status ?? "SCHEDULED"}>
                {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
              </select>
            </div>
          </div>
          <div className="form-field" style={{ marginTop: 10 }}>
            <label>Notes</label>
            <textarea name="notes" defaultValue={editingItem?.notes ?? ""} placeholder="Symptoms, history, follow-up notes..." />
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => { setModalOpen(false); setEditingItem(null); }}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editingItem ? "Update Consultation" : "Save Consultation"}</button>
          </div>
        </form>
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
