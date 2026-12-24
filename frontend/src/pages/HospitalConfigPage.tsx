import { Building2, CheckCircle2, History, Lock, Network, Plus, ShieldCheck, Unlock } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../services/api";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useToast } from "../context/ToastContext";

type HospitalSize = "SMALL" | "MEDIUM" | "LARGE" | "CUSTOM";
type ConfigTab = "templates" | "departments" | "designations" | "reporting" | "history";

interface TemplateDef {
  size: HospitalSize;
  label: string;
  tagline: string;
  description: string;
  defaultGeneralTiers: string[];
  defaultMedicalTiers: string[];
  optionalTiers: string[];
}

interface DeptConfigRow {
  id: string;
  department_id: string;
  is_enabled: boolean;
  enabled_tiers: string[];
  department: { id: string; code: string; name: string; is_clinical: boolean; is_active: boolean };
}

interface DesignationRow {
  id: string;
  department_id: string | null;
  employee_type: string;
  name: string;
  hierarchy_tier: string;
  is_active: boolean;
  is_optional: boolean;
  department?: { name: string } | null;
}

interface EmployeeReportingRow {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  employee_type: string;
  designation: string;
  department_id: string;
  reporting_manager_id: string | null;
  hierarchy_tier: string | null;
}

interface HistoryRow {
  id: string;
  version: number;
  previous_size: string | null;
  new_size: string;
  action: string;
  changes_summary: Record<string, unknown>;
  created_at: string;
  changer?: { first_name: string; last_name: string; employee_code: string } | null;
}

interface PreviewPayload {
  currentSize: HospitalSize;
  targetSize: HospitalSize;
  isLocked: boolean;
  preservedEmployeesCount: number;
  preservedReportingCount: number;
  departmentPreviews: Array<{
    department_id: string;
    department_name: string;
    department_code: string;
    current_tiers: string[];
    proposed_tiers: string[];
    changed: boolean;
  }>;
  guarantees: string[];
}

interface ConfigBundle {
  hospital: { id: string; code: string; name: string; is_active: boolean } | null;
  configuration: {
    id: string;
    hospital_size: HospitalSize;
    is_locked: boolean;
    version: number;
    workflow_rules: Record<string, unknown>;
    updated_at: string;
    updater?: { first_name: string; last_name: string; employee_code: string } | null;
  } | null;
  templates: TemplateDef[];
  departments: Array<{ id: string; code: string; name: string; is_clinical: boolean; is_active: boolean }>;
  departmentConfigs: DeptConfigRow[];
  designations: DesignationRow[];
  history: HistoryRow[];
  employees: EmployeeReportingRow[];
}

const CORE_EMPLOYEE_TYPES = [
  "Doctor",
  "Nurse",
  "Receptionist",
  "Biller",
  "Accountant",
  "Watchman"
] as const;

const EXCLUDED_DEPT_CODES = new Set(["HR", "ADMIN", "ADM"]);
const MEDICAL_DEPT_CODES = new Set(["PHYSIO", "ORTHO", "GEN", "MED"]);

function isCoreConfigDepartment(dept: { code: string; name: string }): boolean {
  return !EXCLUDED_DEPT_CODES.has(dept.code.toUpperCase());
}

function isMedicalDeptCode(code: string): boolean {
  return MEDICAL_DEPT_CODES.has(code.toUpperCase());
}

function isCoreEmployeeType(empType: string): boolean {
  return (CORE_EMPLOYEE_TYPES as readonly string[]).includes(empType);
}

const ALL_TIER_OPTIONS = [
  "EMPLOYEE",
  "SUPERVISOR",
  "TEAM_LEADER",
  "MANAGER",
  "DEPT_HEAD",
  "DOCTOR_JUNIOR",
  "DOCTOR_SENIOR",
  "DOCTOR_CHIEF",
  "MEDICAL_OPS_MANAGER",
  "HOSPITAL_OPS_MANAGER"
];

export function HospitalConfigPage() {
  const { showToast } = useToast();
  const [bundle, setBundle] = useState<ConfigBundle | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<ConfigTab>("templates");

  const [preview, setPreview] = useState<PreviewPayload | null>(null);
  const [applyNote, setApplyNote] = useState("");
  const [busy, setBusy] = useState(false);

  const [deptFormOpen, setDeptFormOpen] = useState(false);
  const [newDept, setNewDept] = useState({ code: "", name: "", is_clinical: true });

  const [desigFormOpen, setDesigFormOpen] = useState(false);
  const [newDesig, setNewDesig] = useState({
    employee_type: "Nurse",
    name: "",
    hierarchy_tier: "EMPLOYEE",
    is_optional: false
  });

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.get<ConfigBundle>("/hospital-config");
      setBundle(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load hospital configuration");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const isLocked = bundle?.configuration?.is_locked ?? true;
  const currentSize = bundle?.configuration?.hospital_size ?? "LARGE";

  const handleToggleLock = async () => {
    const nextLocked = !isLocked;
    const msg = nextLocked
      ? "Lock hospital configuration to prevent accidental hierarchy or template changes?"
      : "Unlock hospital configuration for Super Admin edits? All changes will be versioned and audited.";
    if (!window.confirm(msg)) return;
    setBusy(true);
    try {
      await api.patch("/hospital-config/lock", { is_locked: nextLocked });
      showToast(nextLocked ? "Configuration locked" : "Configuration unlocked");
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update lock status");
    } finally {
      setBusy(false);
    }
  };

  const handlePreviewTemplate = async (targetSize: HospitalSize) => {
    setBusy(true);
    try {
      const data = await api.post<PreviewPayload>("/hospital-config/preview", {
        target_size: targetSize
      });
      setPreview(data);
      setApplyNote("");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to generate preview");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmApply = async () => {
    if (!preview) return;
    if (isLocked) {
      const ok = window.confirm(
        `Hospital configuration is currently locked. Unlock and apply ${preview.currentSize} → ${preview.targetSize}?`
      );
      if (!ok) return;
    }
    setBusy(true);
    try {
      if (isLocked) {
        await api.patch("/hospital-config/lock", {
          is_locked: false,
          reason: `Unlocked during template change to ${preview.targetSize}`
        });
      }
      await api.post("/hospital-config/apply-template", {
        target_size: preview.targetSize,
        note: applyNote.trim() || undefined
      });
      showToast(`Hospital configuration updated to ${preview.targetSize}`);
      setPreview(null);
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to apply configuration");
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDeptTier = async (dc: DeptConfigRow, tier: string) => {
    if (isLocked) {
      showToast("Unlock configuration first to edit department hierarchy");
      return;
    }
    const current = Array.isArray(dc.enabled_tiers) ? dc.enabled_tiers : [];
    const next = current.includes(tier)
      ? current.filter((t) => t !== tier)
      : [...current, tier];
    if (next.length === 0) {
      showToast("Each department must keep at least 1 active tier");
      return;
    }
    try {
      const targets =
        isMedicalDeptCode(dc.department.code) && bundle
          ? bundle.departmentConfigs.filter((item) => isMedicalDeptCode(item.department.code))
          : [dc];
      await Promise.all(
        targets.map((target) =>
          api.put(`/hospital-config/departments/${target.department_id}`, {
            is_enabled: target.is_enabled,
            enabled_tiers: next
          })
        )
      );
      showToast(
        isMedicalDeptCode(dc.department.code)
          ? "Updated Doctor hierarchy"
          : `Updated ${dc.department.name} hierarchy`
      );
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update department");
    }
  };

  const handleToggleDesignation = async (d: DesignationRow) => {
    if (isLocked) {
      showToast("Unlock configuration first to enable/disable designations");
      return;
    }
    try {
      await api.patch(`/hospital-config/designations/${d.id}`, {
        is_active: !d.is_active
      });
      showToast(`${d.name} ${!d.is_active ? "enabled" : "disabled"}`);
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to update designation");
    }
  };

  const handleUpdateReporting = async (empId: string, managerId: string) => {
    if (isLocked) {
      showToast("Unlock configuration first to update reporting lines");
      return;
    }
    try {
      await api.put("/hospital-config/reporting", {
        employee_id: empId,
        reporting_manager_id: managerId || null
      });
      showToast("Reporting manager updated");
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Invalid reporting relationship");
    }
  };

  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/hospital-config/departments", newDept);
      showToast("Department added");
      setDeptFormOpen(false);
      setNewDept({ code: "", name: "", is_clinical: true });
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add department");
    }
  };

  const handleCreateDesignation = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/hospital-config/designations", newDesig);
      showToast("Designation added");
      setDesigFormOpen(false);
      setNewDesig({ employee_type: "Nurse", name: "", hierarchy_tier: "EMPLOYEE", is_optional: false });
      await loadConfig();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to add designation");
    }
  };

  if (loading && !bundle) {
    return <div className="card">Loading hospital configuration...</div>;
  }

  return (
    <div style={{ display: "grid", gap: "1rem" }}>
      {/* Top Status & Lock Banner */}
      <div className="card" style={{ display: "flex", flexWrap: "wrap", gap: "1rem", alignItems: "center", justifyContent: "space-between" }}>
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <Building2 size={20} color="var(--brand)" />
            <h3 className="card-title" style={{ margin: 0 }}>
              {bundle?.hospital?.name ?? "Hospital"} ({bundle?.hospital?.code ?? "HOSP-001"})
            </h3>
            <StatusBadge status={currentSize} />
            <span className="badge badge-neutral">v{bundle?.configuration?.version ?? 1}</span>
            <span className={`badge ${isLocked ? "badge-warning" : "badge-success"}`}>
              {isLocked ? "Locked" : "Unlocked"}
            </span>
          </div>
          <div style={{ fontSize: "0.82rem", color: "var(--muted)", marginTop: "0.25rem" }}>
            Single shared database architecture with strict <code>hospital_id</code> isolation. Only Super Admin can modify hospital configuration.
          </div>
        </div>

        <button
          type="button"
          className={`btn btn-sm ${isLocked ? "btn-primary" : "btn-outline"}`}
          disabled={busy}
          onClick={() => void handleToggleLock()}
        >
          {isLocked ? <Unlock size={15} /> : <Lock size={15} />}
          <span style={{ marginLeft: 6 }}>{isLocked ? "Unlock to Edit" : "Lock Configuration"}</span>
        </button>
      </div>

      {/* Navigation Tabs */}
      <div className="card" style={{ padding: "0.65rem 1rem", display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
        {(
          [
            { id: "templates", label: "Hospital Size & Templates", icon: Building2 },
            { id: "departments", label: "Department Hierarchy", icon: ShieldCheck },
            { id: "designations", label: "Designations", icon: CheckCircle2 },
            { id: "reporting", label: "Reporting Structure", icon: Network },
            { id: "history", label: "Version History", icon: History }
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              className={`btn btn-sm ${active ? "btn-primary" : "btn-outline"}`}
              onClick={() => setActiveTab(t.id)}
            >
              <Icon size={14} />
              <span style={{ marginLeft: 6 }}>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* Tab 1: Four Hospital Size Cards */}
      {activeTab === "templates" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(250px, 1fr))", gap: "1rem" }}>
          {bundle?.templates.map((tpl) => {
            const isCurrent = currentSize === tpl.size;
            return (
              <div
                key={tpl.size}
                className="card"
                style={{
                  border: isCurrent ? "2px solid var(--brand)" : "1px solid var(--border)",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "space-between",
                  gap: "0.75rem"
                }}
              >
                <div>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.35rem" }}>
                    <h4 style={{ margin: 0, fontSize: "1.05rem" }}>{tpl.label}</h4>
                    {isCurrent && <span className="badge badge-success">Active</span>}
                  </div>
                  <div style={{ fontSize: "0.78rem", fontWeight: 600, color: "var(--brand)", marginBottom: "0.45rem" }}>
                    {tpl.tagline}
                  </div>
                  <p style={{ fontSize: "0.84rem", color: "var(--muted)", margin: 0, lineHeight: 1.45 }}>
                    {tpl.description}
                  </p>
                  <div style={{ marginTop: "0.75rem", fontSize: "0.76rem", color: "var(--muted)" }}>
                    <strong>Default Tiers:</strong> {tpl.defaultGeneralTiers.join(" → ")}
                  </div>
                </div>

                <button
                  type="button"
                  className={`btn btn-sm ${isCurrent ? "btn-outline" : "btn-primary"}`}
                  disabled={busy}
                  onClick={() => void handlePreviewTemplate(tpl.size)}
                >
                  {isCurrent ? "Preview Template" : `Preview & Switch to ${tpl.label}`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Tab 2: Department-Wise Hierarchy */}
      {activeTab === "departments" && (
        <div className="card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Department-Wise Hierarchy Configuration</h3>
              <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                Hospital size sets defaults only. Toggle active tiers per department independently.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isLocked}
              onClick={() => setDeptFormOpen(true)}
            >
              <Plus size={14} /> Add Department
            </button>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Department</th>
                  <th>Type</th>
                  <th>Enabled Hierarchy Tiers</th>
                </tr>
              </thead>
              <tbody>
                {(() => {
                  const filtered = (bundle?.departmentConfigs ?? []).filter((dc) =>
                    isCoreConfigDepartment(dc.department)
                  );
                  let seenDoctor = false;
                  return filtered
                    .filter((dc) => {
                      if (!isMedicalDeptCode(dc.department.code)) return true;
                      if (seenDoctor) return false;
                      seenDoctor = true;
                      return true;
                    })
                    .map((dc) => {
                      const isDoc = isMedicalDeptCode(dc.department.code);
                      return (
                        <tr key={dc.id}>
                          <td>
                            <strong>{isDoc ? "Doctor" : dc.department.name}</strong>
                            <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>
                              {isDoc ? "DOCTOR" : dc.department.code}
                            </div>
                          </td>
                          <td>{dc.department.is_clinical ? "Clinical" : "Administrative"}</td>
                          <td>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.35rem" }}>
                              {ALL_TIER_OPTIONS.map((tier) => {
                                const enabled = (dc.enabled_tiers ?? []).includes(tier);
                                return (
                                  <button
                                    key={tier}
                                    type="button"
                                    onClick={() => void handleToggleDeptTier(dc, tier)}
                                    className={`badge ${enabled ? "badge-success" : "badge-neutral"}`}
                                    style={{
                                      cursor: isLocked ? "not-allowed" : "pointer",
                                      border: "none",
                                      opacity: enabled ? 1 : 0.55
                                    }}
                                  >
                                    {tier}
                                  </button>
                                );
                              })}
                            </div>
                          </td>
                        </tr>
                      );
                    });
                })()}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 3: Designations */}
      {activeTab === "designations" && (
        <div className="card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Enabled &amp; Disabled Designations</h3>
              <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                Disabled designations cannot be assigned to new staff, while existing staff profiles are preserved.
              </div>
            </div>
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={isLocked}
              onClick={() => setDesigFormOpen(true)}
            >
              <Plus size={14} /> Add Designation
            </button>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Employee Type</th>
                  <th>Designation Name</th>
                  <th>Hierarchy Tier</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {bundle?.designations
                  .filter((d) => isCoreEmployeeType(d.employee_type))
                  .map((d) => (
                  <tr key={d.id}>
                    <td>{d.employee_type}</td>
                    <td><strong>{d.name}</strong></td>
                    <td><span className="badge badge-neutral">{d.hierarchy_tier}</span></td>
                    <td><StatusBadge status={d.is_active ? "Active" : "Inactive"} /></td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled={isLocked}
                        onClick={() => void handleToggleDesignation(d)}
                      >
                        {d.is_active ? "Disable" : "Enable"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 4: Reporting Structure */}
      {activeTab === "reporting" && (
        <div className="card">
          <div className="card-head">
            <div>
              <h3 className="card-title">Employee Reporting Structure</h3>
              <div style={{ fontSize: "0.82rem", color: "var(--muted)" }}>
                Assign each employee&apos;s actual supervisor. Self-reporting, circular chains, and cross-department violations are blocked automatically.
              </div>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Staff</th>
                  <th>Role / Designation</th>
                  <th>Reports To (Supervisor)</th>
                </tr>
              </thead>
              <tbody>
                {bundle?.employees
                  .filter((emp) => isCoreEmployeeType(emp.employee_type))
                  .map((emp) => (
                  <tr key={emp.id}>
                    <td>
                      <strong>{emp.first_name} {emp.last_name}</strong>
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{emp.employee_code}</div>
                    </td>
                    <td>
                      {emp.designation}
                      <div style={{ fontSize: "0.75rem", color: "var(--muted)" }}>{emp.employee_type}</div>
                    </td>
                    <td>
                      <select
                        className="input"
                        disabled={isLocked}
                        value={emp.reporting_manager_id ?? ""}
                        onChange={(e) => void handleUpdateReporting(emp.id, e.target.value)}
                      >
                        <option value="">— No Direct Supervisor (Auto-Escalate) —</option>
                        {bundle.employees
                          .filter((m) => m.id !== emp.id)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.first_name} {m.last_name} ({m.designation})
                            </option>
                          ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tab 5: Version History */}
      {activeTab === "history" && (
        <div className="card">
          <div className="card-head">
            <h3 className="card-title">Configuration Version History</h3>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Version</th>
                  <th>Action</th>
                  <th>Size Change</th>
                  <th>Changed By</th>
                  <th>Timestamp</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {bundle?.history.map((h) => (
                  <tr key={h.id}>
                    <td><strong>v{h.version}</strong></td>
                    <td><StatusBadge status={h.action} /></td>
                    <td>{h.previous_size ? `${h.previous_size} → ${h.new_size}` : h.new_size}</td>
                    <td>{h.changer ? `${h.changer.first_name} ${h.changer.last_name}` : "System"}</td>
                    <td>{new Date(h.created_at).toLocaleString()}</td>
                    <td style={{ fontSize: "0.78rem", color: "var(--muted)" }}>
                      {JSON.stringify(h.changes_summary)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Preview & Confirm Modal */}
      <Modal
        open={Boolean(preview)}
        title={preview ? `Preview Configuration Change: ${preview.currentSize} → ${preview.targetSize}` : ""}
        onClose={() => setPreview(null)}
        size="wide"
      >
        {preview && (
          <div style={{ display: "grid", gap: "0.9rem" }}>
            <div
              style={{
                fontSize: "0.85rem",
                background: "var(--surface-2, #f8fafc)",
                border: "1px solid var(--border)",
                padding: "0.75rem 0.9rem",
                borderRadius: 8
              }}
            >
              <strong>Preservation Guarantees:</strong>
              <ul style={{ margin: "0.4rem 0 0 1.2rem", padding: 0, display: "grid", gap: "0.2rem" }}>
                {preview.guarantees.map((g) => (
                  <li key={g}>{g}</li>
                ))}
                <li>
                  Preserved active staff: <strong>{preview.preservedEmployeesCount}</strong> | Preserved reporting links:{" "}
                  <strong>{preview.preservedReportingCount}</strong>
                </li>
              </ul>
            </div>

            <div className="table-wrap" style={{ maxHeight: 260, overflowY: "auto" }}>
              <table className="table">
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>Current Tiers</th>
                    <th>Proposed Tiers</th>
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    const filtered = preview.departmentPreviews.filter((dp) =>
                      isCoreConfigDepartment({ code: dp.department_code, name: dp.department_name })
                    );
                    let seenDoctor = false;
                    return filtered
                      .filter((dp) => {
                        if (!isMedicalDeptCode(dp.department_code)) return true;
                        if (seenDoctor) return false;
                        seenDoctor = true;
                        return true;
                      })
                      .map((dp) => (
                        <tr key={dp.department_id}>
                          <td>
                            <strong>
                              {isMedicalDeptCode(dp.department_code) ? "Doctor" : dp.department_name}
                            </strong>
                          </td>
                          <td>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                              {dp.current_tiers.map((t) => (
                                <span key={t} className="badge badge-neutral" style={{ fontSize: "0.7rem" }}>
                                  {t.replace(/_/g, " ")}
                                </span>
                              ))}
                            </div>
                          </td>
                          <td>
                            <div style={{ display: "flex", flexWrap: "wrap", gap: "0.25rem" }}>
                              {dp.proposed_tiers.map((t) => (
                                <span
                                  key={t}
                                  className={`badge ${dp.changed ? "badge-success" : "badge-neutral"}`}
                                  style={{ fontSize: "0.7rem" }}
                                >
                                  {t.replace(/_/g, " ")}
                                </span>
                              ))}
                            </div>
                          </td>
                        </tr>
                      ));
                  })()}
                </tbody>
              </table>
            </div>

            <div className="field">
              <label>Change Note / Reason</label>
              <input
                className="input"
                placeholder="e.g., Upgrading clinic to Medium Hospital"
                value={applyNote}
                onChange={(e) => setApplyNote(e.target.value)}
              />
            </div>

            {isLocked && (
              <div
                style={{
                  color: "#92400e",
                  background: "#fffbeb",
                  border: "1px solid #fde68a",
                  borderRadius: 6,
                  padding: "0.55rem 0.75rem",
                  fontSize: "0.84rem"
                }}
              >
                Configuration is currently <strong>Locked</strong>. Clicking{" "}
                <strong>Unlock &amp; Apply</strong> will ask for confirmation, unlock, and apply this change with full version history.
              </div>
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPreview(null)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={busy}
                onClick={() => void handleConfirmApply()}
              >
                {isLocked ? "Unlock & Apply" : "Confirm & Apply"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Add Department Modal */}
      <Modal open={deptFormOpen} title="Add Department" onClose={() => setDeptFormOpen(false)}>
        <form onSubmit={(e) => void handleCreateDept(e)} style={{ display: "grid", gap: "0.75rem" }}>
          <div className="field">
            <label>Department Code</label>
            <input
              className="input"
              required
              value={newDept.code}
              onChange={(e) => setNewDept({ ...newDept, code: e.target.value.toUpperCase() })}
              placeholder="e.g., CARDIO"
            />
          </div>
          <div className="field">
            <label>Department Name</label>
            <input
              className="input"
              required
              value={newDept.name}
              onChange={(e) => setNewDept({ ...newDept, name: e.target.value })}
              placeholder="e.g., Cardiology"
            />
          </div>
          <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: "0.85rem" }}>
            <input
              type="checkbox"
              checked={newDept.is_clinical}
              onChange={(e) => setNewDept({ ...newDept, is_clinical: e.target.checked })}
            />
            Clinical Department
          </label>
          <button type="submit" className="btn btn-primary btn-sm">Create Department</button>
        </form>
      </Modal>

      {/* Add Designation Modal */}
      <Modal open={desigFormOpen} title="Add Designation" onClose={() => setDesigFormOpen(false)}>
        <form onSubmit={(e) => void handleCreateDesignation(e)} style={{ display: "grid", gap: "0.75rem" }}>
          <div className="field">
            <label>Employee Type</label>
            <select
              className="input"
              value={newDesig.employee_type}
              onChange={(e) => setNewDesig({ ...newDesig, employee_type: e.target.value })}
            >
              {CORE_EMPLOYEE_TYPES.map((t) => (
                <option key={t} value={t}>{t === "Accountant" ? "Accountant & Finance" : t}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Designation Name</label>
            <input
              className="input"
              required
              value={newDesig.name}
              onChange={(e) => setNewDesig({ ...newDesig, name: e.target.value })}
              placeholder="e.g., ICU Charge Nurse"
            />
          </div>
          <div className="field">
            <label>Hierarchy Tier</label>
            <select
              className="input"
              value={newDesig.hierarchy_tier}
              onChange={(e) => setNewDesig({ ...newDesig, hierarchy_tier: e.target.value })}
            >
              {ALL_TIER_OPTIONS.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <button type="submit" className="btn btn-primary btn-sm">Add Designation</button>
        </form>
      </Modal>
    </div>
  );
}
