import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatDateOnly } from "../services/api";
import type { AppointmentRecord, DoctorRecord, PaginatedResult, PatientRecord } from "../types/erp";

export function AppointmentsPage() {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<PaginatedResult<AppointmentRecord>>({
    items: [],
    total: 0,
    page: 1,
    pageSize: 10,
    totalPages: 1
  });

  const [bookOpen, setBookOpen] = useState(false);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), pageSize: "10", search, status: statusFilter });
      const res = await api.get<PaginatedResult<AppointmentRecord>>(`/appointments?${qs.toString()}`);
      setData(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load appointments");
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openBookModal = async () => {
    try {
      const [pats, docs] = await Promise.all([
        api.get<PaginatedResult<PatientRecord>>("/patients?pageSize=100"),
        api.get<{ items: DoctorRecord[] }>("/doctors")
      ]);
      setPatients(pats.items);
      setDoctors(docs.items.filter((d) => d.is_available_for_booking));
      setBookOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Unable to load lookup lists");
    }
  };

  const handleBook = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/appointments", {
        patient_id: f.get("patient_id"),
        doctor_id: f.get("doctor_id"),
        appointment_date: f.get("appointment_date"),
        slot_start_time: f.get("slot_start_time"),
        booking_channel: f.get("booking_channel"),
        visit_type: f.get("visit_type")
      });
      showToast("Appointment booked & token assigned");
      setBookOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Booking failed");
    }
  };

  const updateStatus = async (id: string, status: string) => {
    try {
      await api.patch(`/appointments/${id}/status`, { status });
      showToast(`Appointment marked ${status}`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed");
    }
  };

  const convertToOpd = async (id: string) => {
    try {
      await api.post(`/appointments/${id}/convert-opd`);
      showToast("OPD visit created");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Conversion failed");
    }
  };

  const deleteAppt = async (id: string) => {
    try {
      await api.del(`/appointments/${id}`);
      showToast("Appointment removed / cancelled");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  return (
    <>
      <DataTable
        rows={data.items}
        rowKey={(a) => a.id}
        loading={loading}
        search={search}
        searchPlaceholder="Search appointment #, patient, UHID..."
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
            {["Scheduled", "Checked-In", "In-Consultation", "Completed", "Cancelled", "No-Show"].map((s) => (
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
                  "appointments.csv",
                  ["Token", "Appt #", "UHID", "Patient", "Doctor", "Date", "Slot", "Channel", "Visit Type", "Status"],
                  data.items.map((a) => [
                    a.token_number,
                    a.appointment_number,
                    a.patient.uhid,
                    `${a.patient.first_name} ${a.patient.last_name}`,
                    `Dr. ${a.doctor.employee.first_name} ${a.doctor.employee.last_name}`,
                    formatDateOnly(a.appointment_date),
                    a.slot_start_time.slice(11, 16),
                    a.booking_channel,
                    a.visit_type,
                    a.status
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!can("appointments", "create")}
              onClick={() => void openBookModal()}
            >
              + Book Appointment
            </button>
          </>
        }
        page={data.page}
        totalPages={data.totalPages}
        total={data.total}
        onPageChange={setPage}
        columns={[
          { header: "Token", render: (a) => <StatusBadge status={`#${a.token_number}`} tone="badge-primary" /> },
          { header: "Appt #", render: (a) => <span className="mono">{a.appointment_number}</span> },
          {
            header: "Patient",
            render: (a) => (
              <div>
                <strong>{a.patient.first_name} {a.patient.last_name}</strong>
                <div className="mono" style={{ color: "var(--muted)" }}>{a.patient.uhid}</div>
              </div>
            )
          },
          { header: "Doctor", render: (a) => `Dr. ${a.doctor.employee.first_name} ${a.doctor.employee.last_name}` },
          { header: "Date & Time", render: (a) => `${formatDateOnly(a.appointment_date)} • ${a.slot_start_time.slice(11, 16)}` },
          { header: "Channel", render: (a) => `${a.booking_channel} (${a.visit_type})` },
          { header: "Status", render: (a) => <StatusBadge status={a.status} /> },
          {
            header: "Last Updated",
            render: (a) => (
              <LastUpdatedCell
                activity={a.last_activity}
                onClick={() => void openAuditHistory("appointments", a.id, `${a.appointment_number} (${a.patient.first_name})`)}
              />
            )
          },
          {
            header: "Actions",
            render: (a) => (
              <div className="action-group">
                <IconViewButton
                  title="View Appointment Audit"
                  onClick={() => void openAuditHistory("appointments", a.id, `${a.appointment_number}`)}
                />
                {a.status === "Scheduled" && (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={!can("appointments", "edit")}
                    onClick={() => void updateStatus(a.id, "Checked-In")}
                  >
                    Check-In
                  </button>
                )}
                {(a.status === "Scheduled" || a.status === "Checked-In") && !a.opd_visit && (
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!can("opd", "create")}
                    onClick={() => void convertToOpd(a.id)}
                  >
                    Start OPD
                  </button>
                )}
                <IconEditButton
                  title="Mark Completed"
                  disabled={!can("appointments", "edit") || a.status === "Completed" || a.status === "Cancelled"}
                  onClick={() => void updateStatus(a.id, "Completed")}
                />
                <IconDeleteButton
                  title="Cancel / Delete Appointment"
                  disabled={!can("appointments", "edit")}
                  onClick={() => void deleteAppt(a.id)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal open={bookOpen} title="Book Appointment & Generate Token" onClose={() => setBookOpen(false)}>
        <form onSubmit={(e) => void handleBook(e)}>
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
            <div className="form-field"><label>Date *</label><input name="appointment_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
            <div className="form-field"><label>Slot Time *</label><input name="slot_start_time" type="time" defaultValue="10:30" required /></div>
            <div className="form-field">
              <label>Channel</label>
              <select name="booking_channel">
                <option>Walk-In</option><option>Online</option><option>Phone</option><option>Referral</option>
              </select>
            </div>
            <div className="form-field">
              <label>Visit Type</label>
              <select name="visit_type">
                <option>New</option><option>Follow-Up</option><option>Emergency</option>
              </select>
            </div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setBookOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Book &amp; Issue Token</button>
          </div>
        </form>
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
