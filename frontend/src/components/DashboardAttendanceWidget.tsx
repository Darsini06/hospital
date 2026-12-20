import { CalendarDays, CalendarPlus, CheckCircle2, Clock, LogIn, LogOut, Users } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import type { PageId } from "../config/navigation";
import { api, downloadCsv, formatDateOnly, formatDateTime } from "../services/api";
import type { HierarchyProfile, PaginatedResult } from "../types/erp";
import { DataTable } from "./DataTable";
import { Modal } from "./Modal";
import { StatusBadge } from "./StatusBadge";

export interface AttendanceRecordRow {
  id: string;
  attendance_date: string;
  check_in_time: string | null;
  check_out_time: string | null;
  status: string;
}

interface TeamAttendanceRow {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  employee_type: string;
  designation: string;
  department: { name: string };
  attendance_records: AttendanceRecordRow[];
}

interface PersonHistoryRow extends AttendanceRecordRow {
  employee: {
    id: string;
    employee_code: string;
    first_name: string;
    last_name: string;
    employee_type: string;
    designation: string;
    department: { name: string };
  };
}

interface EditTarget {
  id: string;
  employeeLabel: string;
  attendance_date: string;
  status: string;
  check_in_time: string | null;
  check_out_time: string | null;
}

const ROLE_TABS = [
  { id: "ALL", label: "All Staff" },
  { id: "Doctor", label: "Doctor" },
  { id: "Nurse", label: "Nurse" },
  { id: "Receptionist", label: "Receptionist" },
  { id: "Biller", label: "Biller" },
  { id: "HR", label: "HR" },
  { id: "Accountant", label: "Accountant" },
  { id: "Watchman", label: "Watchman" },
  { id: "Admin", label: "Admin" }
] as const;

function toDatetimeLocalValue(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatShortTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function formatWorkedDuration(checkIn: string | null | undefined, checkOut: string | null | undefined, nowMs: number): string {
  if (!checkIn) return "—";
  const start = new Date(checkIn).getTime();
  const end = checkOut ? new Date(checkOut).getTime() : nowMs;
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return "—";
  const totalMins = Math.floor((end - start) / 60000);
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${String(hrs).padStart(2, "0")}h ${String(mins).padStart(2, "0")}m`;
}

export function DashboardAttendanceWidget({
  todayDate,
  todayRecord,
  recentRecords,
  hierarchy,
  onAttendanceChanged
}: {
  todayDate: string;
  todayRecord: AttendanceRecordRow | null;
  recentRecords: AttendanceRecordRow[];
  hierarchy: HierarchyProfile;
  pendingApprovalsCount: number;
  onAttendanceChanged: () => Promise<void>;
  onNavigate: (p: PageId) => void;
}) {
  const { user, can } = useAuth();
  const { showToast } = useToast();
  const canViewTeam = can("hr", "view");
  const canManageTeam = can("hr", "manage");
  const isAdmin = Boolean(can("all", "*") || user?.actorRole === "Admin");
  const isCrossDept =
    ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"].includes(hierarchy.tier) ||
    user?.employeeType?.toLowerCase() === "hr" ||
    user?.departmentCode?.toUpperCase() === "HR";
  const visibleRoleTabs = isCrossDept
    ? ROLE_TABS
    : ROLE_TABS.filter((rt) => rt.id === user?.employeeType);

  const [now, setNow] = useState(() => Date.now());
  const [saving, setSaving] = useState(false);

  // Full My Attendance History Modal state
  const [historyOpen, setHistoryOpen] = useState(false);
  const [myLoading, setMyLoading] = useState(false);
  const [myStatusFilter, setMyStatusFilter] = useState("ALL");
  const [myPage, setMyPage] = useState(1);
  const [myData, setMyData] = useState<PaginatedResult<AttendanceRecordRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });

  // Team Attendance Modal state
  const [teamOpen, setTeamOpen] = useState(false);
  const [teamLoading, setTeamLoading] = useState(false);
  const [teamDate, setTeamDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [teamRole, setTeamRole] = useState<string>(() =>
    isCrossDept ? "ALL" : (user?.employeeType ?? "ALL")
  );
  const [teamSearch, setTeamSearch] = useState("");
  const [teamPage, setTeamPage] = useState(1);
  const [teamData, setTeamData] = useState<PaginatedResult<TeamAttendanceRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });

  const [personModal, setPersonModal] = useState<{
    employeeId: string;
    label: string;
    items: PersonHistoryRow[];
    loading: boolean;
  } | null>(null);
  const [editTarget, setEditTarget] = useState<EditTarget | null>(null);

  // Self-service Leave Request Modal state
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [leaveLoading, setLeaveLoading] = useState(false);
  const [leaveTypes, setLeaveTypes] = useState<Array<{ id: string; name: string }>>([]);
  const [myLeaves, setMyLeaves] = useState<
    Array<{
      id: string;
      start_date: string;
      end_date: string;
      total_days: string | number;
      status: string;
      leave_type: { name: string };
      approver?: { first_name: string; last_name: string } | null;
    }>
  >([]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const loadMyHistory = useCallback(async () => {
    setMyLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(myPage),
        pageSize: "10",
        status: myStatusFilter
      });
      const res = await api.get<PaginatedResult<AttendanceRecordRow>>(`/hr/my-attendance?${qs.toString()}`);
      setMyData({
        items: res.items,
        total: res.total,
        page: res.page,
        pageSize: res.pageSize,
        totalPages: res.totalPages
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load attendance history");
    } finally {
      setMyLoading(false);
    }
  }, [myPage, myStatusFilter, showToast]);

  const loadTeam = useCallback(async () => {
    if (!canViewTeam) return;
    setTeamLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(teamPage),
        pageSize: "10",
        search: teamSearch,
        date: teamDate,
        employee_type: teamRole
      });
      setTeamData(await api.get<PaginatedResult<TeamAttendanceRow>>(`/hr/attendance?${qs.toString()}`));
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load team attendance");
    } finally {
      setTeamLoading(false);
    }
  }, [canViewTeam, teamPage, teamSearch, teamDate, teamRole, showToast]);

  useEffect(() => {
    if (historyOpen) void loadMyHistory();
  }, [historyOpen, loadMyHistory]);

  useEffect(() => {
    if (teamOpen && canViewTeam) void loadTeam();
  }, [teamOpen, canViewTeam, loadTeam]);

  const loadMyLeaves = useCallback(async () => {
    setLeaveLoading(true);
    try {
      const res = await api.get<{
        leaveTypes: Array<{ id: string; name: string }>;
        items: typeof myLeaves;
      }>("/hr/my-leaves");
      setLeaveTypes(res.leaveTypes ?? []);
      setMyLeaves(res.items ?? []);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load leaves");
    } finally {
      setLeaveLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    if (leaveOpen) void loadMyLeaves();
  }, [leaveOpen, loadMyLeaves]);

  const handleApplyMyLeave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setSaving(true);
    try {
      await api.post("/hr/my-leaves", {
        leave_type_id: f.get("leave_type_id"),
        start_date: f.get("start_date"),
        end_date: f.get("end_date"),
        reason: String(f.get("reason") || "").trim()
      });
      showToast("Leave request sent for approval");
      (e.target as HTMLFormElement).reset();
      await loadMyLeaves();
      await onAttendanceChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to apply leave");
    } finally {
      setSaving(false);
    }
  };

  const handleCancelMyLeave = async (leaveId: string) => {
    try {
      await api.patch(`/hr/leaves/${leaveId}`, { status: "Cancelled" });
      showToast("Leave request cancelled");
      await loadMyLeaves();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to cancel leave");
    }
  };

  const markMine = async (status: "Present" | "Absent" | "Half-Day" | "Late") => {
    if (todayRecord) return;
    setSaving(true);
    try {
      await api.post("/hr/my-attendance", { attendance_date: todayDate, status });
      showToast(`Attendance marked as ${status}`);
      await onAttendanceChanged();
      if (historyOpen) await loadMyHistory();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to mark attendance");
    } finally {
      setSaving(false);
    }
  };

  const checkoutMine = async () => {
    if (!todayRecord || todayRecord.check_out_time) return;
    setSaving(true);
    try {
      await api.post("/hr/my-attendance/checkout", { attendance_date: todayDate });
      showToast("Clocked out successfully");
      await onAttendanceChanged();
      if (historyOpen) await loadMyHistory();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Check-out failed");
    } finally {
      setSaving(false);
    }
  };

  const markTeam = async (employeeId: string, status: "Present" | "Absent") => {
    setSaving(true);
    try {
      await api.post("/hr/attendance", {
        employee_id: employeeId,
        attendance_date: teamDate,
        status
      });
      showToast(`Team attendance marked ${status}`);
      await loadTeam();
      await onAttendanceChanged();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Team attendance update failed");
    } finally {
      setSaving(false);
    }
  };

  const openPersonHistory = async (employeeId: string, label: string) => {
    setPersonModal({ employeeId, label, items: [], loading: true });
    try {
      const qs = new URLSearchParams({ employee_id: employeeId, page: "1", pageSize: "50" });
      const res = await api.get<PaginatedResult<PersonHistoryRow>>(`/hr/attendance/history?${qs.toString()}`);
      setPersonModal({ employeeId, label, items: res.items, loading: false });
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load staff history");
      setPersonModal(null);
    }
  };

  const handleAdminEditSave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editTarget) return;
    const f = new FormData(e.currentTarget);
    const checkInVal = String(f.get("check_in_time") ?? "").trim();
    const checkOutVal = String(f.get("check_out_time") ?? "").trim();
    setSaving(true);
    try {
      await api.put(`/hr/attendance/${editTarget.id}`, {
        attendance_date: String(f.get("attendance_date") ?? "").trim(),
        status: String(f.get("status") ?? "Present"),
        check_in_time: checkInVal ? new Date(checkInVal).toISOString() : null,
        check_out_time: checkOutVal ? new Date(checkOutVal).toISOString() : null
      });
      showToast("Attendance record updated");
      const openEmployee = personModal ? { id: personModal.employeeId, label: personModal.label } : null;
      setEditTarget(null);
      await onAttendanceChanged();
      if (historyOpen) await loadMyHistory();
      if (teamOpen) await loadTeam();
      if (openEmployee) await openPersonHistory(openEmployee.id, openEmployee.label);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Attendance update failed");
    } finally {
      setSaving(false);
    }
  };

  const nowObj = new Date(now);
  const formattedToday = nowObj.toLocaleDateString("en-IN", {
    weekday: "long",
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
  const liveClock = nowObj.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit"
  });

  const canCheckout = Boolean(
    todayRecord &&
      todayRecord.status !== "Absent" &&
      todayRecord.status !== "On-Leave" &&
      todayRecord.status !== "Holiday" &&
      !todayRecord.check_out_time
  );
  const initials =
    (user?.fullName ?? "U")
      .replace(/^Dr\.\s+/i, "")
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0].toUpperCase())
      .join("") || "U";

  const statusTone =
    todayRecord?.status === "Present"
      ? "badge-green"
      : todayRecord?.status === "Absent"
        ? "badge-red"
        : todayRecord
          ? "badge-primary"
          : "badge-blue";

  return (
    <>
      <section className="att-portal-card">
        <div className="att-portal-top">
          <div className="att-identity">
            <div className="att-avatar">{initials}</div>
            <div>
              <div className="att-name-row">
                <h2 className="att-employee-name">{user?.fullName}</h2>
                <StatusBadge status={hierarchy.title} tone="badge-primary" />
              </div>
              <div className="att-subline">
                <span>{user?.employeeCode}</span>
                <span>•</span>
                <span>{user?.departmentName}</span>
                <span>•</span>
                <span>Reports To: <strong>{hierarchy.reportingToLabel}</strong></span>
              </div>
            </div>
          </div>

          <div className="att-clock-box">
            <div className="att-clock-time">
              <Clock size={15} />
              <span className="mono">{liveClock}</span>
            </div>
            <div className="att-clock-date">{formattedToday}</div>
          </div>
        </div>

        <div className="att-portal-body">
          <div className="att-metrics-grid">
            <div className="att-metric-tile">
              <span className="att-metric-label">Today&apos;s Status</span>
              <div style={{ marginTop: 4 }}>
                <StatusBadge
                  status={
                    todayRecord?.check_out_time
                      ? `${todayRecord.status} • Shift Complete`
                      : todayRecord
                        ? `${todayRecord.status} • Active`
                        : "Not Clocked In"
                  }
                  tone={statusTone}
                />
              </div>
            </div>

            <div className="att-metric-tile">
              <span className="att-metric-label">Clock In</span>
              <div className="att-metric-value mono">{formatShortTime(todayRecord?.check_in_time)}</div>
            </div>

            <div className="att-metric-tile">
              <span className="att-metric-label">Clock Out</span>
              <div className="att-metric-value mono">{formatShortTime(todayRecord?.check_out_time)}</div>
            </div>

            <div className="att-metric-tile">
              <span className="att-metric-label">Working Hours</span>
              <div className="att-metric-value mono">
                {formatWorkedDuration(todayRecord?.check_in_time, todayRecord?.check_out_time, now)}
              </div>
            </div>
          </div>

          <div className="att-actions-bar">
            {!todayRecord ? (
              <div className="att-punch-group">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={saving}
                  onClick={() => void markMine("Present")}
                >
                  <LogIn size={15} /> Clock In (Present)
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={saving}
                  onClick={() => void markMine("Late")}
                >
                  Mark Late
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={saving}
                  onClick={() => void markMine("Half-Day")}
                >
                  Half-Day
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={saving}
                  onClick={() => void markMine("Absent")}
                >
                  Mark Absent
                </button>
              </div>
            ) : (
              <div className="att-punch-group">
                {canCheckout ? (
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={saving}
                    onClick={() => void checkoutMine()}
                  >
                    <LogOut size={15} /> Clock Out Now
                  </button>
                ) : (
                  <span className="att-locked-pill">
                    <CheckCircle2 size={14} /> Attendance Recorded ({todayRecord.status})
                  </span>
                )}
              </div>
            )}

            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setLeaveOpen(true)}>
                <CalendarPlus size={14} /> Apply Leave
              </button>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setHistoryOpen(true)}>
                <CalendarDays size={14} /> My Attendance Log
              </button>
              {canViewTeam && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setTeamOpen(true)}>
                  <Users size={14} /> Team Attendance
                </button>
              )}
            </div>
          </div>

          {recentRecords.length > 0 && (
            <div className="att-recent-strip">
              <span className="att-recent-title">Recent 7 Days</span>
              <div className="att-recent-chips">
                {recentRecords.map((r) => (
                  <div
                    key={r.id}
                    className={`att-day-chip ${
                      r.status === "Present" ? "ok" : r.status === "Absent" ? "abs" : "warn"
                    }`}
                  >
                    <span>{formatDateOnly(r.attendance_date)}</span>
                    <strong>{r.status}</strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Full Personal Attendance Log Modal */}
      <Modal
        open={historyOpen}
        title={`My Attendance Log — ${user?.fullName ?? ""}`}
        onClose={() => setHistoryOpen(false)}
        size="wide"
      >
        <DataTable
          rows={myData.items}
          rowKey={(r) => r.id}
          loading={myLoading}
          filters={
            <select
              value={myStatusFilter}
              onChange={(e) => {
                setMyPage(1);
                setMyStatusFilter(e.target.value);
              }}
            >
              <option value="ALL">All Statuses</option>
              {["Present", "Absent", "Half-Day", "Late", "On-Leave", "Holiday"].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          }
          actions={
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() =>
                downloadCsv(
                  "my_attendance_history.csv",
                  ["Date", "Status", "Check-In Time", "Check-Out Time"],
                  myData.items.map((r) => [
                    formatDateOnly(r.attendance_date),
                    r.status,
                    r.check_in_time ? formatDateTime(r.check_in_time) : "",
                    r.check_out_time ? formatDateTime(r.check_out_time) : ""
                  ])
                )
              }
            >
              Download CSV
            </button>
          }
          page={myData.page}
          totalPages={myData.totalPages}
          total={myData.total}
          onPageChange={setMyPage}
          columns={[
            { header: "Date", render: (r) => <strong>{formatDateOnly(r.attendance_date)}</strong> },
            { header: "Status", render: (r) => <StatusBadge status={r.status} /> },
            { header: "Clock In", render: (r) => (r.check_in_time ? formatDateTime(r.check_in_time) : "—") },
            { header: "Clock Out", render: (r) => (r.check_out_time ? formatDateTime(r.check_out_time) : "—") },
            {
              header: "Duration",
              render: (r) => (
                <span className="mono">
                  {formatWorkedDuration(r.check_in_time, r.check_out_time, r.check_out_time ? new Date(r.check_out_time).getTime() : now)}
                </span>
              )
            },
            ...(isAdmin
              ? [
                  {
                    header: "Edit",
                    render: (r: AttendanceRecordRow) => (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          setEditTarget({
                            id: r.id,
                            employeeLabel: user?.fullName ?? "Me",
                            attendance_date: formatDateOnly(r.attendance_date),
                            status: r.status,
                            check_in_time: r.check_in_time,
                            check_out_time: r.check_out_time
                          })
                        }
                      >
                        Edit
                      </button>
                    )
                  }
                ]
              : [])
          ]}
        />
      </Modal>

      {/* Team Attendance Modal (for Team Leaders / Managers / Heads / HR / Admins) */}
      <Modal
        open={teamOpen}
        title={`Team Attendance Sheet — ${teamDate}`}
        onClose={() => setTeamOpen(false)}
        size="wide"
      >
        <div style={{ display: "grid", gap: 12 }}>
          <div className="tabs">
            {visibleRoleTabs.map((rt) => (
              <button
                key={rt.id}
                type="button"
                className={`tab-pill ${teamRole === rt.id ? "active" : ""}`}
                onClick={() => {
                  setTeamPage(1);
                  setTeamRole(rt.id);
                }}
              >
                {rt.label}
              </button>
            ))}
          </div>

          <DataTable
            rows={teamData.items}
            rowKey={(e) => e.id}
            loading={teamLoading}
            search={teamSearch}
            searchPlaceholder="Search staff code or name..."
            onSearchChange={(v) => { setTeamPage(1); setTeamSearch(v); }}
            filters={
              <input
                type="date"
                value={teamDate}
                onChange={(e) => { setTeamPage(1); setTeamDate(e.target.value); }}
              />
            }
            actions={
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() =>
                  downloadCsv(
                    `team_attendance_${teamRole.toLowerCase()}_${teamDate}.csv`,
                    ["Code", "Staff Member", "Role Type", "Department", "Date", "Status", "Check-In", "Check-Out"],
                    teamData.items.map((e) => {
                      const rec = e.attendance_records[0];
                      return [
                        e.employee_code,
                        `${e.first_name} ${e.last_name}`,
                        e.employee_type,
                        e.department.name,
                        teamDate,
                        rec?.status ?? "Not Marked",
                        rec?.check_in_time ? formatDateTime(rec.check_in_time) : "",
                        rec?.check_out_time ? formatDateTime(rec.check_out_time) : ""
                      ];
                    })
                  )
                }
              >
                Download CSV
              </button>
            }
            page={teamData.page}
            totalPages={teamData.totalPages}
            total={teamData.total}
            onPageChange={setTeamPage}
            columns={[
              { header: "Code", render: (e) => <span className="mono">{e.employee_code}</span> },
              {
                header: "Staff Member",
                render: (e) => {
                  const label = `${e.first_name} ${e.last_name} (${e.employee_code})`;
                  return (
                    <button
                      type="button"
                      className="audit-link"
                      title="Click to view attendance history"
                      onClick={() => void openPersonHistory(e.id, label)}
                    >
                      <strong>{e.first_name} {e.last_name}</strong>
                      <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{e.designation}</div>
                    </button>
                  );
                }
              },
              { header: "Role", render: (e) => <StatusBadge status={e.employee_type} tone="badge-purple" /> },
              { header: "Department", render: (e) => e.department.name },
              {
                header: "Status",
                render: (e) => <StatusBadge status={e.attendance_records[0]?.status ?? "Not Marked"} />
              },
              {
                header: "In / Out",
                render: (e) => {
                  const rec = e.attendance_records[0];
                  return rec ? (
                    <span className="mono" style={{ fontSize: 12 }}>
                      {formatShortTime(rec.check_in_time)} / {formatShortTime(rec.check_out_time)}
                    </span>
                  ) : (
                    "—"
                  );
                }
              },
              {
                header: "Actions",
                render: (e) => {
                  const rec = e.attendance_records[0];
                  const locked = Boolean(rec);
                  const label = `${e.first_name} ${e.last_name} (${e.employee_code})`;
                  return (
                    <div className="action-group">
                      {!locked ? (
                        <>
                          <button type="button" className="btn btn-outline btn-sm" disabled={!canManageTeam || saving} onClick={() => void markTeam(e.id, "Present")}>Present</button>
                          <button type="button" className="btn btn-outline btn-sm" disabled={!canManageTeam || saving} onClick={() => void markTeam(e.id, "Absent")}>Absent</button>
                        </>
                      ) : isAdmin ? (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() =>
                            setEditTarget({
                              id: rec.id,
                              employeeLabel: label,
                              attendance_date: formatDateOnly(rec.attendance_date),
                              status: rec.status,
                              check_in_time: rec.check_in_time,
                              check_out_time: rec.check_out_time
                            })
                          }
                        >
                          Edit
                        </button>
                      ) : null}
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => void openPersonHistory(e.id, label)}>History</button>
                    </div>
                  );
                }
              }
            ]}
          />
        </div>
      </Modal>

      <Modal
        open={Boolean(personModal)}
        title={personModal ? `Attendance History — ${personModal.label}` : ""}
        onClose={() => setPersonModal(null)}
      >
        {personModal && (
          <div>
            {personModal.loading ? (
              <p style={{ color: "var(--muted)" }}>Loading staff attendance history...</p>
            ) : personModal.items.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>No attendance records found for this staff member yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr><th>Date</th><th>Status</th><th>Check-In</th><th>Check-Out</th>{isAdmin && <th>Edit</th>}</tr>
                  </thead>
                  <tbody>
                    {personModal.items.map((item) => (
                      <tr key={item.id}>
                        <td><strong>{formatDateOnly(item.attendance_date)}</strong></td>
                        <td><StatusBadge status={item.status} /></td>
                        <td>{item.check_in_time ? formatDateTime(item.check_in_time) : "—"}</td>
                        <td>{item.check_out_time ? formatDateTime(item.check_out_time) : "—"}</td>
                        {isAdmin && (
                          <td>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() =>
                                setEditTarget({
                                  id: item.id,
                                  employeeLabel: personModal.label,
                                  attendance_date: formatDateOnly(item.attendance_date),
                                  status: item.status,
                                  check_in_time: item.check_in_time,
                                  check_out_time: item.check_out_time
                                })
                              }
                            >
                              Edit
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(editTarget)}
        title={editTarget ? `Edit Attendance — ${editTarget.employeeLabel}` : ""}
        onClose={() => setEditTarget(null)}
      >
        {editTarget && (
          <form onSubmit={(e) => void handleAdminEditSave(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Attendance Date *</label>
                <input name="attendance_date" type="date" defaultValue={editTarget.attendance_date} required />
              </div>
              <div className="form-field">
                <label>Status *</label>
                <select name="status" defaultValue={editTarget.status} required>
                  {["Present", "Absent", "Half-Day", "Late", "On-Leave", "Holiday"].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Check-In Time</label>
                <input name="check_in_time" type="datetime-local" defaultValue={toDatetimeLocalValue(editTarget.check_in_time)} />
              </div>
              <div className="form-field">
                <label>Check-Out Time</label>
                <input name="check_out_time" type="datetime-local" defaultValue={toDatetimeLocalValue(editTarget.check_out_time)} />
              </div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditTarget(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary" disabled={saving}>Save Attendance</button>
            </div>
          </form>
        )}
      </Modal>
      <Modal
        open={leaveOpen}
        title={`Apply Leave & My Leave Status — ${user?.fullName ?? ""}`}
        onClose={() => setLeaveOpen(false)}
        size="wide"
      >
        <div style={{ display: "grid", gap: 16 }}>
          <form onSubmit={(e) => void handleApplyMyLeave(e)} className="card" style={{ padding: 14 }}>
            <h4 style={{ margin: "0 0 10px", fontSize: 13.5, color: "var(--clinic-900)" }}>
              Request New Leave
            </h4>
            <div className="form-grid">
              <div className="form-field">
                <label>Leave Type *</label>
                <select name="leave_type_id" required>
                  {leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>{lt.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>From Date *</label>
                <input name="start_date" type="date" defaultValue={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} required />
              </div>
              <div className="form-field">
                <label>To Date *</label>
                <input name="end_date" type="date" defaultValue={new Date(Date.now() + 86400000).toISOString().slice(0, 10)} required />
              </div>
            </div>
            <div className="form-field" style={{ marginTop: 10 }}>
              <label>Reason / Details *</label>
              <textarea name="reason" required placeholder="Type leave reason (e.g., family function, medical rest, personal work)..." />
            </div>
            <div className="form-actions">
              <button type="submit" className="btn btn-primary" disabled={saving || leaveTypes.length === 0}>
                Send Leave Request
              </button>
            </div>
          </form>

          <div>
            <h4 style={{ margin: "0 0 8px", fontSize: 13.5, color: "var(--clinic-900)" }}>
              My Leave Requests ({myLeaves.length})
            </h4>
            {leaveLoading ? (
              <p style={{ color: "var(--muted)" }}>Loading your leave requests...</p>
            ) : myLeaves.length === 0 ? (
              <p style={{ color: "var(--muted)" }}>No leave requests submitted yet.</p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Leave Type</th>
                      <th>Dates</th>
                      <th>Days</th>
                      <th>Status</th>
                      <th>Approved By</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {myLeaves.map((l) => (
                      <tr key={l.id}>
                        <td><strong>{l.leave_type.name}</strong></td>
                        <td>{formatDateOnly(l.start_date)} → {formatDateOnly(l.end_date)}</td>
                        <td>{l.total_days}d</td>
                        <td><StatusBadge status={l.status} /></td>
                        <td>{l.approver ? `${l.approver.first_name} ${l.approver.last_name}` : "—"}</td>
                        <td>
                          {l.status === "Pending" ? (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() => void handleCancelMyLeave(l.id)}
                            >
                              Cancel
                            </button>
                          ) : (
                            "—"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      </Modal>
    </>
  );
}
