import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateTime, paginateList } from "../services/api";
import type { DoctorRecord } from "../types/erp";

interface ScheduleItem {
  id: string;
  day_of_week: number;
  start_time: string;
  end_time: string;
  slot_duration_minutes: number;
  consultation_room: string | null;
  doctor: DoctorRecord;
}

interface LeaveItem {
  id: string;
  unavailable_from: string;
  unavailable_to: string;
  doctor: DoctorRecord;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function DoctorsPage({ mode }: { mode: "doctors" | "schedules" }) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const [search, setSearch] = useState("");
  const [availFilter, setAvailFilter] = useState("ALL");
  const [page, setPage] = useState(1);

  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [leaves, setLeaves] = useState<LeaveItem[]>([]);
  const [schedTab, setSchedTab] = useState<"schedules" | "leaves">("schedules");
  const [schedSearch, setSchedSearch] = useState("");
  const [dayFilter, setDayFilter] = useState("ALL");
  const [schedPage, setSchedPage] = useState(1);
  const [leaveSearch, setLeaveSearch] = useState("");
  const [leavePage, setLeavePage] = useState(1);

  const [modalMode, setModalMode] = useState<"doctor" | "schedule" | "leave" | null>(null);
  const [editingDoctor, setEditingDoctor] = useState<DoctorRecord | null>(null);
  const [departments, setDepartments] = useState<Array<{ id: string; name: string }>>([]);

  const load = useCallback(async () => {
    try {
      const docs = await api.get<{ items: DoctorRecord[] }>(`/doctors?search=${encodeURIComponent(search)}`);
      setDoctors(docs.items);
      if (mode === "schedules") {
        const s = await api.get<{ schedules: ScheduleItem[]; leaves: LeaveItem[] }>("/doctors/schedules");
        setSchedules(s.schedules);
        setLeaves(s.leaves);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load doctors");
    }
  }, [mode, search, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const toggleAvailability = async (id: string) => {
    try {
      await api.patch(`/doctors/${id}/availability`);
      showToast("Doctor availability updated");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Update failed");
    }
  };

  const openDoctorModal = async (doc: DoctorRecord | null) => {
    try {
      const meta = await api.get<{ departments: Array<{ id: string; name: string }> }>("/doctors/meta");
      setDepartments(meta.departments);
      setEditingDoctor(doc);
      setModalMode("doctor");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load departments");
    }
  };

  const handleSaveDoctor = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (editingDoctor) {
        await api.put(`/doctors/${editingDoctor.id}`, {
          department_id: f.get("department_id"),
          specialization: f.get("specialization"),
          qualification: f.get("qualification"),
          experience_years: Number(f.get("experience_years") || 0),
          consultation_fee: Number(f.get("consultation_fee") || 0),
          follow_up_fee: Number(f.get("follow_up_fee") || 0)
        });
        showToast("Doctor updated");
      } else {
        await api.post("/doctors", {
          first_name: f.get("first_name"),
          last_name: f.get("last_name"),
          phone: f.get("phone"),
          email: String(f.get("email") ?? ""),
          department_id: f.get("department_id"),
          registration_number: f.get("registration_number"),
          specialization: f.get("specialization"),
          qualification: f.get("qualification"),
          experience_years: Number(f.get("experience_years") || 0),
          consultation_fee: Number(f.get("consultation_fee") || 0),
          follow_up_fee: Number(f.get("follow_up_fee") || 0)
        });
        showToast("Doctor added");
      }
      setModalMode(null);
      setEditingDoctor(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save doctor");
    }
  };

  const handleAddSchedule = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/doctors/schedules", {
        doctor_id: f.get("doctor_id"),
        day_of_week: Number(f.get("day_of_week")),
        start_time: f.get("start_time"),
        end_time: f.get("end_time"),
        slot_duration_minutes: Number(f.get("slot_duration_minutes") || 30),
        consultation_room: f.get("consultation_room")
      });
      showToast("Schedule added");
      setModalMode(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add schedule");
    }
  };

  const handleAddLeave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/doctors/leaves", {
        doctor_id: f.get("doctor_id"),
        unavailable_from: f.get("unavailable_from"),
        unavailable_to: f.get("unavailable_to")
      });
      showToast("Leave block added");
      setModalMode(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add leave");
    }
  };

  const deleteDoctor = async (d: DoctorRecord) => {
    try {
      await api.del(`/doctors/${d.id}`);
      showToast(`Dr. ${d.employee.first_name} ${d.employee.last_name} deactivated`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const deleteSchedule = async (id: string) => {
    try {
      await api.del(`/doctors/schedules/${id}`);
      showToast("Schedule removed");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete failed");
    }
  };

  const deleteLeave = async (id: string) => {
    try {
      await api.del(`/doctors/leaves/${id}`);
      showToast("Leave block removed");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Remove failed");
    }
  };

  if (mode === "schedules") {
    const filteredSchedules = schedules.filter((s) => {
      if (dayFilter !== "ALL" && String(s.day_of_week) !== dayFilter) return false;
      const q = schedSearch.trim().toLowerCase();
      if (!q) return true;
      return `${s.doctor.employee.first_name} ${s.doctor.employee.last_name} ${s.consultation_room ?? ""}`
        .toLowerCase()
        .includes(q);
    });
    const pagedSchedules = paginateList(filteredSchedules, schedPage, 10);

    const filteredLeaves = leaves.filter((l) => {
      const q = leaveSearch.trim().toLowerCase();
      if (!q) return true;
      return `${l.doctor.employee.first_name} ${l.doctor.employee.last_name}`.toLowerCase().includes(q);
    });
    const pagedLeaves = paginateList(filteredLeaves, leavePage, 10);

    return (
      <>
        <div className="tabs" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`tab-pill ${schedTab === "schedules" ? "active" : ""}`}
            onClick={() => setSchedTab("schedules")}
          >
            Weekly OPD Schedules ({schedules.length})
          </button>
          <button
            type="button"
            className={`tab-pill ${schedTab === "leaves" ? "active" : ""}`}
            onClick={() => setSchedTab("leaves")}
          >
            Doctor Leaves ({leaves.length})
          </button>
        </div>

        {schedTab === "schedules" ? (
          <DataTable
            rows={pagedSchedules.items}
            rowKey={(s) => s.id}
            search={schedSearch}
            searchPlaceholder="Search doctor or room..."
            onSearchChange={(v) => { setSchedPage(1); setSchedSearch(v); }}
            filters={
              <select value={dayFilter} onChange={(e) => { setSchedPage(1); setDayFilter(e.target.value); }}>
                <option value="ALL">All Days</option>
                {DAYS.map((d, idx) => (
                  <option key={d} value={String(idx)}>{d}</option>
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
                      "doctor_weekly_schedules.csv",
                      ["Doctor", "Day", "Start", "End", "Room", "Slot (Min)"],
                      filteredSchedules.map((s) => [
                        `Dr. ${s.doctor.employee.first_name} ${s.doctor.employee.last_name}`,
                        DAYS[s.day_of_week] ?? s.day_of_week,
                        s.start_time.slice(11, 16),
                        s.end_time.slice(11, 16),
                        s.consultation_room || "",
                        s.slot_duration_minutes
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!can("doctors", "manage")}
                  onClick={() => setModalMode("schedule")}
                >
                  + Add Schedule
                </button>
              </>
            }
            page={pagedSchedules.page}
            totalPages={pagedSchedules.totalPages}
            total={pagedSchedules.total}
            onPageChange={setSchedPage}
            columns={[
              { header: "Doctor", render: (s) => <strong>Dr. {s.doctor.employee.first_name} {s.doctor.employee.last_name}</strong> },
              { header: "Day", render: (s) => DAYS[s.day_of_week] ?? s.day_of_week },
              { header: "Hours", render: (s) => `${s.start_time.slice(11, 16)} – ${s.end_time.slice(11, 16)}` },
              { header: "Room", render: (s) => s.consultation_room || "—" },
              { header: "Slot", render: (s) => `${s.slot_duration_minutes} min` },
              {
                header: "Action",
                render: (s) => (
                  <IconDeleteButton
                    title="Delete Schedule"
                    disabled={!can("doctors", "manage")}
                    onClick={() => void deleteSchedule(s.id)}
                  />
                )
              }
            ]}
          />
        ) : (
          <DataTable
            rows={pagedLeaves.items}
            rowKey={(l) => l.id}
            search={leaveSearch}
            searchPlaceholder="Search doctor name..."
            onSearchChange={(v) => { setLeavePage(1); setLeaveSearch(v); }}
            actions={
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() =>
                    downloadCsv(
                      "doctor_leave_blocks.csv",
                      ["Doctor", "From", "To"],
                      filteredLeaves.map((l) => [
                        `Dr. ${l.doctor.employee.first_name} ${l.doctor.employee.last_name}`,
                        formatDateTime(l.unavailable_from),
                        formatDateTime(l.unavailable_to)
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!can("doctors", "manage")}
                  onClick={() => setModalMode("leave")}
                >
                  + Block Leave
                </button>
              </>
            }
            page={pagedLeaves.page}
            totalPages={pagedLeaves.totalPages}
            total={pagedLeaves.total}
            onPageChange={setLeavePage}
            columns={[
              { header: "Doctor", render: (l) => <strong>Dr. {l.doctor.employee.first_name} {l.doctor.employee.last_name}</strong> },
              { header: "From", render: (l) => formatDateTime(l.unavailable_from) },
              { header: "To", render: (l) => formatDateTime(l.unavailable_to) },
              {
                header: "Action",
                render: (l) => (
                  <IconDeleteButton
                    title="Remove Leave Block"
                    disabled={!can("doctors", "manage")}
                    onClick={() => void deleteLeave(l.id)}
                  />
                )
              }
            ]}
          />
        )}

        <Modal open={modalMode === "schedule"} title="Add Doctor Weekly Schedule" onClose={() => setModalMode(null)}>
          <form onSubmit={(e) => void handleAddSchedule(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Doctor *</label>
                <select name="doctor_id" required>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>Dr. {d.employee.first_name} {d.employee.last_name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Day of Week</label>
                <select name="day_of_week" defaultValue="1">
                  {DAYS.map((d, idx) => <option key={d} value={idx}>{d}</option>)}
                </select>
              </div>
              <div className="form-field"><label>Start Time</label><input name="start_time" type="time" defaultValue="09:00" required /></div>
              <div className="form-field"><label>End Time</label><input name="end_time" type="time" defaultValue="13:00" required /></div>
              <div className="form-field"><label>Room</label><input name="consultation_room" defaultValue="OPD-01" /></div>
              <div className="form-field"><label>Slot Minutes</label><input name="slot_duration_minutes" type="number" defaultValue={30} /></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setModalMode(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Schedule</button>
            </div>
          </form>
        </Modal>

        <Modal open={modalMode === "leave"} title="Block Doctor Unavailability" onClose={() => setModalMode(null)}>
          <form onSubmit={(e) => void handleAddLeave(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Doctor *</label>
                <select name="doctor_id" required>
                  {doctors.map((d) => (
                    <option key={d.id} value={d.id}>Dr. {d.employee.first_name} {d.employee.last_name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field"><label>From *</label><input name="unavailable_from" type="datetime-local" required /></div>
              <div className="form-field"><label>To *</label><input name="unavailable_to" type="datetime-local" required /></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setModalMode(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Leave Block</button>
            </div>
          </form>
        </Modal>
      </>
    );
  }

  const filteredDoctors = doctors.filter((d) => {
    if (availFilter === "Available" && !d.is_available_for_booking) return false;
    if (availFilter === "Paused" && d.is_available_for_booking) return false;
    return true;
  });
  const pagedDoctors = paginateList(filteredDoctors, page, 10);

  return (
    <>
      <DataTable
        rows={pagedDoctors.items}
        rowKey={(d) => d.id}
        search={search}
        searchPlaceholder="Search doctor, specialization, license..."
        onSearchChange={(v) => { setPage(1); setSearch(v); }}
        filters={
          <select value={availFilter} onChange={(e) => { setPage(1); setAvailFilter(e.target.value); }}>
            <option value="ALL">All Availability</option>
            <option value="Available">Available</option>
            <option value="Paused">Paused</option>
          </select>
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "doctors_list.csv",
                  ["Name", "License #", "Department", "Specialization", "Qualification", "Consult Fee", "Follow-Up Fee", "Booking"],
                  filteredDoctors.map((d) => [
                    `Dr. ${d.employee.first_name} ${d.employee.last_name}`,
                    d.registration_number,
                    d.department.name,
                    d.specialization,
                    d.qualification,
                    d.consultation_fee,
                    d.follow_up_fee,
                    d.is_available_for_booking ? "Available" : "Paused"
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!can("doctors", "manage")}
              onClick={() => void openDoctorModal(null)}
            >
              + Add Doctor
            </button>
          </>
        }
        page={pagedDoctors.page}
        totalPages={pagedDoctors.totalPages}
        total={pagedDoctors.total}
        onPageChange={setPage}
        columns={[
          {
            header: "Doctor",
            render: (d) => (
              <div>
                <strong>Dr. {d.employee.first_name} {d.employee.last_name}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{d.qualification}</div>
              </div>
            )
          },
          { header: "License #", render: (d) => <span className="mono">{d.registration_number}</span> },
          { header: "Department", render: (d) => d.department.name },
          { header: "Specialization", render: (d) => d.specialization },
          { header: "Consultation / Follow-Up", render: (d) => `${formatCurrency(d.consultation_fee)} / ${formatCurrency(d.follow_up_fee)}` },
          { header: "Booking", render: (d) => <StatusBadge status={d.is_available_for_booking ? "Available" : "Paused"} tone={d.is_available_for_booking ? "badge-green" : "badge-red"} /> },
          {
            header: "Last Updated",
            render: (d) => (
              <LastUpdatedCell
                activity={d.last_activity}
                onClick={() => void openAuditHistory("doctors", d.id, `Dr. ${d.employee.first_name} ${d.employee.last_name}`)}
              />
            )
          },
          {
            header: "Actions",
            render: (d) => (
              <div className="action-group">
                <IconViewButton
                  title="View Doctor Changes"
                  onClick={() => void openAuditHistory("doctors", d.id, `Dr. ${d.employee.first_name} ${d.employee.last_name}`)}
                />
                <IconEditButton
                  title="Edit Doctor"
                  disabled={!can("doctors", "manage")}
                  onClick={() => void openDoctorModal(d)}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!can("doctors", "manage")}
                  onClick={() => void toggleAvailability(d.id)}
                >
                  {d.is_available_for_booking ? "Pause" : "Enable"}
                </button>
                <IconDeleteButton
                  title="Deactivate Doctor"
                  disabled={!can("doctors", "manage")}
                  onClick={() => void deleteDoctor(d)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal
        open={modalMode === "doctor"}
        title={editingDoctor ? `Edit Dr. ${editingDoctor.employee.first_name} ${editingDoctor.employee.last_name}` : "Add New Doctor / Physiotherapist"}
        onClose={() => { setModalMode(null); setEditingDoctor(null); }}
      >
        <form key={editingDoctor?.id ?? "new-doc"} onSubmit={(e) => void handleSaveDoctor(e)}>
          <div className="form-grid">
            {!editingDoctor && (
              <>
                <div className="form-field"><label>First Name *</label><input name="first_name" required /></div>
                <div className="form-field"><label>Last Name *</label><input name="last_name" required /></div>
                <div className="form-field"><label>Phone *</label><input name="phone" required /></div>
                <div className="form-field"><label>Email</label><input name="email" type="email" /></div>
                <div className="form-field"><label>License / Reg # *</label><input name="registration_number" placeholder="e.g. IAP-PT-60112" required /></div>
              </>
            )}
            <div className="form-field">
              <label>Department *</label>
              <select name="department_id" defaultValue={editingDoctor?.department_id} required>
                {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="form-field"><label>Specialization *</label><input name="specialization" defaultValue={editingDoctor?.specialization ?? ""} placeholder="e.g. Sports Physiotherapy" required /></div>
            <div className="form-field"><label>Qualification *</label><input name="qualification" defaultValue={editingDoctor?.qualification ?? ""} placeholder="e.g. BPT, MPT" required /></div>
            <div className="form-field"><label>Experience (Years)</label><input name="experience_years" type="number" min={0} defaultValue={editingDoctor?.experience_years ?? 5} /></div>
            <div className="form-field"><label>Consultation Fee (₹) *</label><input name="consultation_fee" type="number" min={0} defaultValue={editingDoctor ? Number(editingDoctor.consultation_fee) : 600} required /></div>
            <div className="form-field"><label>Follow-Up Fee (₹) *</label><input name="follow_up_fee" type="number" min={0} defaultValue={editingDoctor ? Number(editingDoctor.follow_up_fee) : 400} required /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => { setModalMode(null); setEditingDoctor(null); }}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editingDoctor ? "Update Doctor" : "Save Doctor"}</button>
          </div>
        </form>
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
