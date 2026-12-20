import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateOnly, formatDateTime, paginateList } from "../services/api";
import type { DoctorRecord, LastActivitySummary, PaginatedResult, PatientRecord } from "../types/erp";

interface WardOption {
  id: string;
  code: string;
  name: string;
}

interface RoomOption {
  id: string;
  ward_id: string;
  room_number: string;
  room_type: string;
  daily_charge: string | number;
  ward: { name: string };
}

interface BedRow {
  id: string;
  bed_number: string;
  status: string;
  room_id?: string;
  room: { id?: string; room_number: string; room_type?: string; daily_charge: string | number; ward: { name: string } };
  last_activity?: LastActivitySummary | null;
}

interface CareLogRow {
  id?: string;
  log_id: string;
  ipd_admission_id: string;
  day_number: number;
  log_date: string;
  shift_name: string;
  nurse_name: string;
  observations: string;
  treatments_given: string[];
  intake_ml: number;
  output_ml: number;
  pain_score: number;
  patient_name?: string;
  last_activity?: LastActivitySummary | null;
}

interface AdmissionRow {
  id: string;
  ipd_number: string;
  status: string;
  patient: PatientRecord;
  admitting_doctor: DoctorRecord;
  current_bed?: { id: string; bed_number: string; room?: { room_number: string } } | null;
  last_activity?: LastActivitySummary | null;
}

export function IpdPage({ mode }: { mode: "beds" | "care-logs" }) {
  const { can } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();

  const [activeTab, setActiveTab] = useState<"ipd" | "beds">("ipd");
  const [wards, setWards] = useState<WardOption[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [beds, setBeds] = useState<BedRow[]>([]);
  const [admissions, setAdmissions] = useState<AdmissionRow[]>([]);
  const [careLogs, setCareLogs] = useState<CareLogRow[]>([]);

  const [ipdSearch, setIpdSearch] = useState("");
  const [ipdFilter, setIpdFilter] = useState("ALL");
  const [ipdPage, setIpdPage] = useState(1);

  const [bedSearch, setBedSearch] = useState("");
  const [bedFilter, setBedFilter] = useState("ALL");
  const [bedPage, setBedPage] = useState(1);

  const [logPage, setLogPage] = useState(1);
  const [logSearch, setLogSearch] = useState("");
  const [logShiftFilter, setLogShiftFilter] = useState("ALL");
  const [paginatedLogs, setPaginatedLogs] = useState<PaginatedResult<CareLogRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });

  const [admitOpen, setAdmitOpen] = useState(false);
  const [addBedOpen, setAddBedOpen] = useState(false);
  const [newRoomMode, setNewRoomMode] = useState<"new" | "existing">("new");
  const [editBed, setEditBed] = useState<BedRow | null>(null);
  const [patients, setPatients] = useState<PatientRecord[]>([]);
  const [doctors, setDoctors] = useState<DoctorRecord[]>([]);
  const [transferAdm, setTransferAdm] = useState<AdmissionRow | null>(null);
  const [careAdm, setCareAdm] = useState<AdmissionRow | null>(null);

  const load = useCallback(async () => {
    try {
      if (mode === "beds") {
        const res = await api.get<{
          wards: WardOption[];
          rooms: RoomOption[];
          beds: BedRow[];
          admissions: AdmissionRow[];
          careLogs: CareLogRow[];
        }>("/clinical/ipd");
        setWards(res.wards ?? []);
        setRooms(res.rooms ?? []);
        setBeds(res.beds);
        setAdmissions(res.admissions);
        setCareLogs(res.careLogs);
      } else {
        const qs = new URLSearchParams({ page: String(logPage), pageSize: "10", search: logSearch });
        setPaginatedLogs(await api.get<PaginatedResult<CareLogRow>>(`/clinical/ipd/care-logs?${qs.toString()}`));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load IPD data");
    }
  }, [mode, logPage, logSearch, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const openAdmit = async () => {
    try {
      const [pats, docs] = await Promise.all([
        api.get<PaginatedResult<PatientRecord>>("/patients?pageSize=100"),
        api.get<{ items: DoctorRecord[] }>("/doctors")
      ]);
      setPatients(pats.items);
      setDoctors(docs.items);
      setAdmitOpen(true);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Lookup failed");
    }
  };

  const handleAdmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/clinical/ipd/admissions", {
        patient_id: f.get("patient_id"),
        admitting_doctor_id: f.get("doctor_id"),
        bed_id: f.get("bed_id"),
        expected_discharge_date: String(f.get("expected_discharge_date") ?? "")
      });
      showToast("Patient admitted");
      setAdmitOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Admission failed");
    }
  };

  const handleAddRoomBed = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/clinical/ipd/beds", {
        ...(newRoomMode === "existing"
          ? { room_id: f.get("room_id") }
          : {
              ward_id: f.get("ward_id"),
              room_number: f.get("room_number"),
              room_type: f.get("room_type"),
              daily_charge: Number(f.get("daily_charge") || 0)
            }),
        bed_number: f.get("bed_number")
      });
      showToast("Room / Bed created");
      setAddBedOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add room / bed");
    }
  };

  const handleUpdateBed = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editBed) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.put(`/clinical/ipd/beds/${editBed.id}`, {
        bed_number: f.get("bed_number"),
        room_type: f.get("room_type"),
        daily_charge: Number(f.get("daily_charge") || 0)
      });
      showToast("Room / Bed updated");
      setEditBed(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update room / bed");
    }
  };

  const handleToggleBed = async (bedId: string) => {
    try {
      await api.patch(`/clinical/ipd/beds/${bedId}/maintenance`);
      showToast("Bed status updated");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed");
    }
  };

  const handleTransfer = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!transferAdm) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post(`/clinical/ipd/admissions/${transferAdm.id}/transfer-bed`, {
        new_bed_id: f.get("new_bed_id")
      });
      showToast("Bed transferred");
      setTransferAdm(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Transfer failed");
    }
  };

  const handleDischarge = async (admId: string) => {
    try {
      await api.post(`/clinical/ipd/admissions/${admId}/discharge`);
      showToast("Patient discharged & bed freed");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Discharge failed");
    }
  };

  const handleDeleteBed = async (b: BedRow) => {
    try {
      await api.del(`/clinical/ipd/beds/${b.id}`);
      showToast(`Bed ${b.bed_number} removed`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Delete bed failed");
    }
  };

  const handleDeleteAdmission = async (adm: AdmissionRow) => {
    try {
      await api.del(`/clinical/ipd/admissions/${adm.id}`);
      showToast(`Admission ${adm.ipd_number} cancelled`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Cancel admission failed");
    }
  };

  const handleSaveCareLog = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!careAdm) return;
    const f = new FormData(e.currentTarget);
    try {
      await api.post(`/clinical/ipd/admissions/${careAdm.id}/care-logs`, {
        day_number: Number(f.get("day_number")),
        log_date: f.get("log_date"),
        shift_name: f.get("shift_name"),
        observations: f.get("observations"),
        treatments_given: String(f.get("treatments") ?? "").split(",").map((s) => s.trim()).filter(Boolean),
        intake_ml: Number(f.get("intake_ml") || 0),
        output_ml: Number(f.get("output_ml") || 0),
        pain_score: Number(f.get("pain_score") || 0)
      });
      showToast("Care log saved");
      setCareAdm(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save care log");
    }
  };

  if (mode === "care-logs") {
    const filteredLogs =
      logShiftFilter === "ALL"
        ? paginatedLogs.items
        : paginatedLogs.items.filter((l) => l.shift_name === logShiftFilter);
    return (
      <>
        <DataTable
        rows={filteredLogs}
        rowKey={(l) => l.log_id}
        search={logSearch}
        searchPlaceholder="Search nurse, observations..."
        onSearchChange={(v) => { setLogPage(1); setLogSearch(v); }}
        filters={
          <select value={logShiftFilter} onChange={(e) => setLogShiftFilter(e.target.value)}>
            <option value="ALL">All Shifts</option>
            <option value="Morning">Morning</option>
            <option value="Evening">Evening</option>
            <option value="Night">Night</option>
          </select>
        }
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              downloadCsv(
                "ipd_10day_care_logs.csv",
                ["Day", "Patient", "Date", "Shift", "Nurse", "Observations", "Treatments", "Intake", "Output", "Pain"],
                filteredLogs.map((l) => [
                  l.day_number, l.patient_name ?? "", formatDateOnly(l.log_date), l.shift_name, l.nurse_name, l.observations, l.treatments_given.join("; "), l.intake_ml, l.output_ml, l.pain_score
                ])
              )
            }
          >
            Download CSV
          </button>
        }
        page={paginatedLogs.page}
        totalPages={paginatedLogs.totalPages}
        total={paginatedLogs.total}
        onPageChange={setLogPage}
        columns={[
          { header: "Day", render: (l) => <StatusBadge status={`Day ${l.day_number}`} tone="badge-primary" /> },
          { header: "Patient", render: (l) => l.patient_name ?? "—" },
          { header: "Date / Shift", render: (l) => `${formatDateOnly(l.log_date)} (${l.shift_name})` },
          { header: "Nurse", render: (l) => l.nurse_name },
          { header: "Observations", render: (l) => l.observations },
          { header: "Treatments", render: (l) => l.treatments_given.join(", ") },
          { header: "I/O (mL)", render: (l) => `${l.intake_ml} / ${l.output_ml}` },
          { header: "Pain", render: (l) => `${l.pain_score}/10` },
          {
            header: "Last Updated",
            render: (l) => (
              <LastUpdatedCell
                activity={l.last_activity}
                onClick={() => void openAuditHistory("ipd_daily_care_logs", l.log_id, `Day ${l.day_number} Care Log`)}
              />
            )
          }
        ]}
      />
      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
    );
  }

  const getRoomKey = (b: BedRow) => b.room.id ?? b.room_id ?? b.room.room_number;
  const bookedRoomKeys = new Set(beds.filter((b) => b.status === "Occupied").map(getRoomKey));
  const isBedBookable = (b: BedRow) =>
    b.status === "Available" && !bookedRoomKeys.has(getRoomKey(b));
  const availableBeds = beds.filter(isBedBookable);
  const availableDoctors = doctors.filter((d) => !d.on_leave_now && d.is_available_for_booking);

  const filteredBeds = beds.filter((b) => {
    const adm = admissions.find((a) => a.current_bed?.id === b.id && a.status === "Admitted");
    const roomBooked = bookedRoomKeys.has(getRoomKey(b));
    const displayStatus = b.status === "Available" && roomBooked ? "Room Booked" : b.status;
    if (bedFilter !== "ALL" && displayStatus !== bedFilter) return false;
    const q = bedSearch.trim().toLowerCase();
    if (!q) return true;
    return `${b.bed_number} ${b.room.room_number} ${b.room.ward.name} ${adm ? `${adm.patient.first_name} ${adm.patient.last_name}` : ""}`
      .toLowerCase()
      .includes(q);
  });
  const pagedBeds = paginateList(filteredBeds, bedPage, 9);

  const filteredAdmissions = admissions.filter((a) => {
    if (ipdFilter !== "ALL" && a.status !== ipdFilter) return false;
    const q = ipdSearch.trim().toLowerCase();
    if (!q) return true;
    return `${a.ipd_number} ${a.patient.first_name} ${a.patient.last_name} ${a.patient.uhid} ${a.admitting_doctor.employee.first_name} ${a.admitting_doctor.employee.last_name}`
      .toLowerCase()
      .includes(q);
  });
  const pagedAdmissions = paginateList(filteredAdmissions, ipdPage, 5);

  return (
    <>
      <div className="tabs" style={{ marginBottom: 14 }}>
        <button
          type="button"
          className={`tab-pill ${activeTab === "ipd" ? "active" : ""}`}
          onClick={() => setActiveTab("ipd")}
        >
          IPD Admissions ({admissions.length})
        </button>
        <button
          type="button"
          className={`tab-pill ${activeTab === "beds" ? "active" : ""}`}
          onClick={() => setActiveTab("beds")}
        >
          Bed Map ({availableBeds.length}/{beds.length} Free)
        </button>
      </div>

      {activeTab === "beds" ? (
        <div className="card">
          <div className="table-toolbar">
            <div className="toolbar-filters">
              <input
                type="search"
                value={bedSearch}
                placeholder="Search bed #, room #, ward, patient..."
                onChange={(e) => { setBedPage(1); setBedSearch(e.target.value); }}
              />
              <select value={bedFilter} onChange={(e) => { setBedPage(1); setBedFilter(e.target.value); }}>
                <option value="ALL">All Bed Statuses</option>
                <option value="Available">Available</option>
                <option value="Room Booked">Room Booked</option>
                <option value="Occupied">Occupied</option>
                <option value="Maintenance">Maintenance</option>
              </select>
            </div>
            <div className="action-group">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "ipd_ward_beds.csv",
                    ["Bed #", "Room #", "Ward", "Room Type", "Daily Charge", "Status", "Occupant"],
                    filteredBeds.map((b) => {
                      const adm = admissions.find((a) => a.current_bed?.id === b.id && a.status === "Admitted");
                      const roomBooked = bookedRoomKeys.has(getRoomKey(b));
                      return [
                        b.bed_number,
                        b.room.room_number,
                        b.room.ward.name,
                        b.room.room_type ?? "",
                        b.room.daily_charge,
                        b.status === "Available" && roomBooked ? "Room Booked" : b.status,
                        adm ? `${adm.patient.first_name} ${adm.patient.last_name} (${adm.patient.uhid})` : ""
                      ];
                    })
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={!can("ipd", "admit")}
                onClick={() => {
                  setNewRoomMode("new");
                  setAddBedOpen(true);
                }}
              >
                + Add Room / Bed
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!can("ipd", "admit") || availableBeds.length === 0}
                onClick={() => void openAdmit()}
              >
                + Admit Patient
              </button>
            </div>
          </div>

          <div className="bed-grid">
            {pagedBeds.items.length === 0 ? (
              <p style={{ color: "var(--muted)", margin: 0 }}>No beds match the selected filter.</p>
            ) : (
              pagedBeds.items.map((b) => {
                const adm = admissions.find((a) => a.current_bed?.id === b.id && a.status === "Admitted");
                const roomBooked = bookedRoomKeys.has(getRoomKey(b));
                return (
                  <div key={b.id} className={`bed-tile ${b.status.toLowerCase()}`}>
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong>Bed {b.bed_number}</strong>
                      <StatusBadge status={b.status === "Available" && roomBooked ? "Room Booked" : b.status} />
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)" }}>
                      {b.room.ward.name} • Rm {b.room.room_number} ({formatCurrency(b.room.daily_charge)}/day)
                    </div>
                    {adm ? (
                      <div style={{ fontSize: 12 }}>
                        <strong>{adm.patient.first_name} {adm.patient.last_name}</strong>
                      </div>
                    ) : roomBooked ? (
                      <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                        Room booked until discharged
                      </div>
                    ) : null}
                    <div className="action-group" style={{ marginTop: "auto", paddingTop: 4 }}>
                      <LastUpdatedCell
                        activity={b.last_activity}
                        onClick={() => void openAuditHistory("beds", b.id, `Bed ${b.bed_number} (Rm ${b.room.room_number})`)}
                      />
                    </div>
                    <div className="action-group">
                      {!adm && !roomBooked && (
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={!can("ipd", "admit")}
                          onClick={() => void handleToggleBed(b.id)}
                        >
                          {b.status === "Available" ? "Set Maintenance" : "Mark Available"}
                        </button>
                      )}
                      <IconViewButton
                        title="View Bed Change History"
                        onClick={() => void openAuditHistory("beds", b.id, `Bed ${b.bed_number}`)}
                      />
                      <IconEditButton
                        title="Edit Room / Bed"
                        disabled={!can("ipd", "admit")}
                        onClick={() => setEditBed(b)}
                      />
                      <IconDeleteButton
                        title="Delete Bed"
                        disabled={!can("ipd", "admit") || b.status === "Occupied"}
                        onClick={() => void handleDeleteBed(b)}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="pagination">
            <span>Showing page {pagedBeds.page} of {pagedBeds.totalPages} ({pagedBeds.total} beds)</span>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" disabled={pagedBeds.page <= 1} onClick={() => setBedPage(pagedBeds.page - 1)}>Prev</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={pagedBeds.page >= pagedBeds.totalPages} onClick={() => setBedPage(pagedBeds.page + 1)}>Next</button>
            </div>
          </div>
        </div>
      ) : (
        <div className="card">
          <div className="table-toolbar">
            <div className="toolbar-filters">
              <input
                type="search"
                value={ipdSearch}
                placeholder="Search IPD #, patient, UHID, doctor..."
                onChange={(e) => { setIpdPage(1); setIpdSearch(e.target.value); }}
              />
              <select value={ipdFilter} onChange={(e) => { setIpdPage(1); setIpdFilter(e.target.value); }}>
                <option value="ALL">All Statuses</option>
                <option value="Admitted">Admitted</option>
                <option value="Discharged">Discharged</option>
              </select>
            </div>
            <div className="action-group">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() =>
                  downloadCsv(
                    "ipd_admissions.csv",
                    ["IPD #", "UHID", "Patient", "Admitting Doctor", "Bed", "Status"],
                    filteredAdmissions.map((a) => [
                      a.ipd_number,
                      a.patient.uhid,
                      `${a.patient.first_name} ${a.patient.last_name}`,
                      `Dr. ${a.admitting_doctor.employee.first_name} ${a.admitting_doctor.employee.last_name}`,
                      a.current_bed?.bed_number ?? "",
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
                disabled={!can("ipd", "admit") || availableBeds.length === 0}
                onClick={() => void openAdmit()}
              >
                + Admit Patient
              </button>
            </div>
          </div>

          {pagedAdmissions.items.length === 0 ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>No IPD admissions match the filter.</p>
          ) : (
            pagedAdmissions.items.map((adm) => {
              const logs = careLogs.filter((l) => l.ipd_admission_id === adm.id);
              return (
                <div key={adm.id} className="card" style={{ background: "var(--surface-alt)", marginBottom: 12 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 10, marginBottom: 10 }}>
                    <div>
                      <span className="mono"><strong>{adm.ipd_number}</strong></span> •{" "}
                      <strong>{adm.patient.first_name} {adm.patient.last_name} ({adm.patient.uhid})</strong>
                      <div style={{ fontSize: 12, color: "var(--muted)" }}>
                        Doctor: Dr. {adm.admitting_doctor.employee.first_name} {adm.admitting_doctor.employee.last_name} | Bed:{" "}
                        {adm.current_bed?.bed_number ?? "—"} | <StatusBadge status={adm.status} />
                      </div>
                      <div style={{ marginTop: 4 }}>
                        <LastUpdatedCell
                          activity={adm.last_activity}
                          onClick={() => void openAuditHistory("ipd_admissions", adm.id, `${adm.ipd_number}`)}
                        />
                      </div>
                    </div>
                    <div className="action-group">
                      <IconViewButton
                        title="View Admission Audit"
                        onClick={() => void openAuditHistory("ipd_admissions", adm.id, `${adm.ipd_number}`)}
                      />
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={!can("ipd", "care_log") || adm.status !== "Admitted"}
                        onClick={() => setCareAdm(adm)}
                      >
                        + Add Day {logs.length + 1} Log
                      </button>
                      {adm.status === "Admitted" && (
                        <>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={!can("ipd", "admit")}
                            onClick={() => setTransferAdm(adm)}
                          >
                            Transfer Bed
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            disabled={!can("ipd", "discharge")}
                            onClick={() => void handleDischarge(adm.id)}
                          >
                            Discharge
                          </button>
                        </>
                      )}
                      <IconDeleteButton
                        title="Cancel Admission"
                        disabled={!can("ipd", "discharge") || adm.status === "Cancelled"}
                        onClick={() => void handleDeleteAdmission(adm)}
                      />
                    </div>
                  </div>
                  <div className="table-wrap">
                    <table>
                      <thead>
                        <tr><th>Day</th><th>Date / Shift</th><th>Nurse</th><th>Observations</th><th>Treatments</th><th>I/O (mL)</th><th>Pain</th></tr>
                      </thead>
                      <tbody>
                        {logs.length === 0 ? (
                          <tr><td colSpan={7} style={{ color: "var(--muted)" }}>No care logs yet.</td></tr>
                        ) : (
                          logs.map((l) => (
                            <tr key={l.log_id}>
                              <td><StatusBadge status={`Day ${l.day_number}`} tone="badge-primary" /></td>
                              <td>{formatDateOnly(l.log_date)} ({l.shift_name})</td>
                              <td>{l.nurse_name}</td>
                              <td>{l.observations}</td>
                              <td>{l.treatments_given.join(", ")}</td>
                              <td>{l.intake_ml} / {l.output_ml}</td>
                              <td>{l.pain_score}/10</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })
          )}

          <div className="pagination">
            <span>Showing page {pagedAdmissions.page} of {pagedAdmissions.totalPages} ({pagedAdmissions.total} admissions)</span>
            <div className="action-group">
              <button type="button" className="btn btn-outline btn-sm" disabled={pagedAdmissions.page <= 1} onClick={() => setIpdPage(pagedAdmissions.page - 1)}>Prev</button>
              <button type="button" className="btn btn-outline btn-sm" disabled={pagedAdmissions.page >= pagedAdmissions.totalPages} onClick={() => setIpdPage(pagedAdmissions.page + 1)}>Next</button>
            </div>
          </div>
        </div>
      )}

      <Modal open={addBedOpen} title="Add New Room / Bed" onClose={() => setAddBedOpen(false)}>
        <form onSubmit={(e) => void handleAddRoomBed(e)}>
          <div className="tabs" style={{ marginBottom: 12 }}>
            <button
              type="button"
              className={`tab-pill ${newRoomMode === "new" ? "active" : ""}`}
              onClick={() => setNewRoomMode("new")}
            >
              Create New Room + Bed
            </button>
            <button
              type="button"
              className={`tab-pill ${newRoomMode === "existing" ? "active" : ""}`}
              onClick={() => setNewRoomMode("existing")}
            >
              Add Bed to Existing Room
            </button>
          </div>
          <div className="form-grid">
            {newRoomMode === "new" ? (
              <>
                <div className="form-field">
                  <label>Ward *</label>
                  <select name="ward_id" required>
                    {wards.map((w) => (
                      <option key={w.id} value={w.id}>{w.name} ({w.code})</option>
                    ))}
                  </select>
                </div>
                <div className="form-field"><label>Room Number *</label><input name="room_number" placeholder="e.g. 202" required /></div>
                <div className="form-field">
                  <label>Room Type *</label>
                  <select name="room_type">
                    <option value="Single">Single</option>
                    <option value="Shared">Shared</option>
                    <option value="ICU">ICU</option>
                    <option value="Suite">Suite</option>
                  </select>
                </div>
                <div className="form-field"><label>Daily Charge (₹) *</label><input name="daily_charge" type="number" min={0} defaultValue={2200} required /></div>
              </>
            ) : (
              <div className="form-field">
                <label>Existing Room *</label>
                <select name="room_id" required>
                  {rooms.map((r) => (
                    <option key={r.id} value={r.id}>
                      Rm {r.room_number} — {r.ward.name} ({r.room_type}, {formatCurrency(r.daily_charge)}/day)
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="form-field"><label>Bed Number *</label><input name="bed_number" placeholder="e.g. 202-A" required /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setAddBedOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Save Room / Bed</button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(editBed)} title={editBed ? `Edit Bed ${editBed.bed_number} (Rm ${editBed.room.room_number})` : ""} onClose={() => setEditBed(null)}>
        {editBed && (
          <form onSubmit={(e) => void handleUpdateBed(e)}>
            <div className="form-grid">
              <div className="form-field"><label>Bed Number *</label><input name="bed_number" defaultValue={editBed.bed_number} required /></div>
              <div className="form-field">
                <label>Room Type</label>
                <select name="room_type" defaultValue={editBed.room.room_type ?? "Single"}>
                  <option value="Single">Single</option>
                  <option value="Shared">Shared</option>
                  <option value="ICU">ICU</option>
                  <option value="Suite">Suite</option>
                </select>
              </div>
              <div className="form-field"><label>Room Daily Charge (₹) *</label><input name="daily_charge" type="number" min={0} defaultValue={Number(editBed.room.daily_charge)} required /></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setEditBed(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Update Room / Bed</button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={admitOpen} title="Admit Inpatient" onClose={() => setAdmitOpen(false)}>
        <form onSubmit={(e) => void handleAdmit(e)}>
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
              <label>Admitting Doctor *</label>
              <select name="doctor_id" defaultValue={availableDoctors[0]?.id ?? ""} required>
                {doctors.map((d) => {
                  const onLeave = Boolean(d.on_leave_now);
                  const unavailable = onLeave || !d.is_available_for_booking;
                  return (
                    <option key={d.id} value={d.id} disabled={unavailable}>
                      Dr. {d.employee.first_name} {d.employee.last_name}
                      {onLeave
                        ? ` (On Leave until ${d.active_leave ? formatDateTime(d.active_leave.unavailable_to) : "blocked end"} • Disabled)`
                        : !d.is_available_for_booking
                          ? " (Unavailable • Disabled)"
                          : ""}
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="form-field">
              <label>Room / Bed *</label>
              <select name="bed_id" defaultValue={availableBeds[0]?.id ?? ""} required>
                {beds.map((b) => {
                  const bookable = isBedBookable(b);
                  const roomBooked = bookedRoomKeys.has(getRoomKey(b));
                  return (
                    <option key={b.id} value={b.id} disabled={!bookable}>
                      Bed {b.bed_number} (Rm {b.room.room_number} —{" "}
                      {bookable
                        ? `${formatCurrency(b.room.daily_charge)}/day`
                        : roomBooked
                          ? "Room Booked • Disabled"
                          : `${b.status} • Disabled`}
                      )
                    </option>
                  );
                })}
              </select>
            </div>
            <div className="form-field"><label>Expected Discharge</label><input name="expected_discharge_date" type="date" /></div>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setAdmitOpen(false)}>Cancel</button>
            <button type="submit" className="btn btn-primary" disabled={availableDoctors.length === 0 || availableBeds.length === 0}>
              Admit Patient
            </button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(transferAdm)} title="Transfer Bed" onClose={() => setTransferAdm(null)}>
        <form onSubmit={(e) => void handleTransfer(e)}>
          <div className="form-field">
            <label>Select New Room / Bed *</label>
            <select name="new_bed_id" defaultValue={availableBeds[0]?.id ?? ""} required>
              {beds.map((b) => {
                const bookable = isBedBookable(b);
                const roomBooked = bookedRoomKeys.has(getRoomKey(b));
                return (
                  <option key={b.id} value={b.id} disabled={!bookable}>
                    Bed {b.bed_number} (Rm {b.room.room_number} —{" "}
                    {bookable
                      ? `${formatCurrency(b.room.daily_charge)}/day`
                      : roomBooked
                        ? "Room Booked • Disabled"
                        : `${b.status} • Disabled`}
                    )
                  </option>
                );
              })}
            </select>
          </div>
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => setTransferAdm(null)}>Cancel</button>
            <button type="submit" className="btn btn-primary">Confirm Transfer</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(careAdm)}
        title={careAdm ? `Add Care Log — ${careAdm.ipd_number}` : ""}
        onClose={() => setCareAdm(null)}
      >
        {careAdm && (
          <form onSubmit={(e) => void handleSaveCareLog(e)}>
            <div className="form-grid">
              <div className="form-field"><label>Day #</label><input name="day_number" type="number" min={1} defaultValue={careLogs.filter((l) => l.ipd_admission_id === careAdm.id).length + 1} required /></div>
              <div className="form-field"><label>Date</label><input name="log_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
              <div className="form-field"><label>Shift</label><select name="shift_name"><option>Morning</option><option>Evening</option><option>Night</option></select></div>
              <div className="form-field"><label>Pain (0–10)</label><input name="pain_score" type="number" min={0} max={10} defaultValue={3} /></div>
              <div className="form-field"><label>Intake (mL)</label><input name="intake_ml" type="number" defaultValue={1500} /></div>
              <div className="form-field"><label>Output (mL)</label><input name="output_ml" type="number" defaultValue={1200} /></div>
            </div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Treatments (comma separated)</label><input name="treatments" defaultValue="CPM Exercise, Ice Pack" /></div>
            <div className="form-field" style={{ marginTop: 8 }}><label>Observations *</label><textarea name="observations" defaultValue="Patient comfortable, vitals stable." required /></div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setCareAdm(null)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Save Care Log</button>
            </div>
          </form>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
