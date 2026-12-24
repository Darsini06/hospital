import { Eye, EyeOff } from "lucide-react";
import React, { useCallback, useEffect, useState } from "react";
import { IconDeleteButton, IconEditButton, IconViewButton } from "../components/ActionIcons";
import { AuditHistoryModal, LastUpdatedCell, useEntityAuditHistory } from "../components/AuditHistoryModal";
import { DataTable } from "../components/DataTable";
import { Modal } from "../components/Modal";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { api, downloadCsv, formatCurrency, formatDateOnly, paginateList } from "../services/api";
import type { HierarchyProfile, LastActivitySummary, PaginatedResult, PermissionModuleDef } from "../types/erp";

interface EmployeeRow {
  id: string;
  employee_code: string;
  first_name: string;
  last_name: string;
  employee_type: string;
  designation: string;
  phone: string;
  basic_salary: string | number;
  status: string;
  reporting_manager_id?: string | null;
  reporting_manager?: { id: string; employee_code: string; first_name: string; last_name: string; designation: string } | null;
  department: { id: string; name: string };
  last_activity?: LastActivitySummary | null;
}

interface UserAccountRow {
  id: string;
  username: string;
  email: string;
  is_active: boolean;
  extra_permissions: Record<string, string[]>;
  revoked_permissions: Record<string, string[]>;
  role: { id: string; code: string; name: string; permissions: Record<string, string[]> };
  employee: {
    id: string;
    employee_code?: string;
    first_name: string;
    last_name: string;
    employee_type: string;
    designation: string;
    phone?: string;
    basic_salary?: string | number;
    status?: string;
    department: { id?: string; name: string };
  };
  hierarchy?: HierarchyProfile;
  last_activity?: LastActivitySummary | null;
}

const DESIGNATION_BY_TYPE: Record<string, string[]> = {
  Doctor: [
    "Junior Doctor",
    "Senior Doctor",
    "Chief Doctor",
    "Medical Operations Manager"
  ],
  Nurse: [
    "Staff Nurse",
    "Team Leader (Nurse)",
    "Manager (Nurse)",
    "Department Head (Nursing)"
  ],
  Receptionist: [
    "Receptionist",
    "Front Desk Coordinator",
    "Team Leader (Reception)",
    "Manager (Reception)",
    "Department Head (Reception)"
  ],
  Biller: [
    "Billing Executive",
    "Senior Billing Executive",
    "Team Leader (Billing)",
    "Manager (Billing)",
    "Department Head (Billing)"
  ],
  Accountant: [
    "Accountant",
    "Senior Accountant",
    "Team Leader (Accounts)",
    "Manager (Accounts)",
    "Department Head (Accounts)"
  ],
  Watchman: [
    "Watchman",
    "Main Gate Security",
    "Supervisor (Watchman)",
    "Manager (Security)",
    "Department Head (Security)"
  ],
  Admin: [
    "Hospital Operations Manager",
    "Hospital Administrator",
    "Super Admin",
    "Clinic Director"
  ]
};

const ROLE_HIERARCHY_ORDER: Record<string, number> = {
  DOCTOR: 1,
  NURSE: 2,
  RECEPTIONIST: 3,
  BILLING_STAFF: 4,
  ACCOUNTANT: 5,
  WATCHMAN: 7,
  SUPERVISOR: 10,
  TEAM_LEADER: 11,
  MANAGER: 12,
  DEPT_HEAD: 13,
  MEDICAL_OPS_MANAGER: 14,
  HOSPITAL_OPS_MANAGER: 15,
  HOSPITAL_ADMIN: 16,
  SUPER_ADMIN: 17
};

function inferDesignationTier(designation: string): string {
  const d = designation.toLowerCase();
  if (d.includes("super admin")) return "SUPER_ADMIN";
  if (d.includes("hospital administrator")) return "HOSPITAL_ADMIN";
  if (d.includes("hospital operations manager")) return "HOSPITAL_OPS_MANAGER";
  if (d.includes("medical operations manager")) return "MEDICAL_OPS_MANAGER";
  if (d.includes("department head")) return "DEPT_HEAD";
  if (d.includes("manager")) return "MANAGER";
  if (d.includes("team leader")) return "TEAM_LEADER";
  if (d.includes("supervisor")) return "SUPERVISOR";
  if (d.includes("chief doctor")) return "DOCTOR_CHIEF";
  if (d.includes("senior doctor")) return "DOCTOR_SENIOR";
  if (d.includes("junior doctor")) return "DOCTOR_JUNIOR";
  return "EMPLOYEE";
}

function getDesignationOptions(
  employeeType: string,
  currentValue?: string,
  enabledTiers?: Set<string> | null,
  disabledNames?: Set<string> | null
): string[] {
  const base = DESIGNATION_BY_TYPE[employeeType] ?? Object.values(DESIGNATION_BY_TYPE).flat();
  const filtered = base.filter((name) => {
    if (disabledNames && disabledNames.has(`${employeeType}::${name}`)) return false;
    if (enabledTiers && enabledTiers.size > 0) {
      const tier = inferDesignationTier(name);
      if (!enabledTiers.has(tier)) return false;
    }
    return true;
  });
  if (currentValue && !filtered.includes(currentValue)) {
    return [currentValue, ...filtered];
  }
  return filtered.length > 0 ? filtered : base;
}

function inferRoleCode(employeeType: string, designation: string): string {
  const d = designation.toLowerCase();
  if (d.includes("super admin")) return "SUPER_ADMIN";
  if (d.includes("hospital admin")) return "HOSPITAL_ADMIN";
  if (d.includes("hospital operation")) return "HOSPITAL_OPS_MANAGER";
  if (d.includes("medical operation")) return "MEDICAL_OPS_MANAGER";
  if (d.includes("department head")) return "DEPT_HEAD";
  if (d.includes("manager")) return "MANAGER";
  if (d.includes("team leader")) return "TEAM_LEADER";
  if (d.includes("supervisor")) return "SUPERVISOR";
  const byType: Record<string, string> = {
    Doctor: "DOCTOR",
    Nurse: "NURSE",
    Receptionist: "RECEPTIONIST",
    Biller: "BILLING_STAFF",
    Accountant: "ACCOUNTANT",
    HR: "HR",
    Watchman: "WATCHMAN",
    Admin: "HOSPITAL_ADMIN"
  };
  return byType[employeeType] ?? "NURSE";
}

function sortRolesByHierarchy(roles: RoleOption[]): RoleOption[] {
  return [...roles].sort(
    (a, b) => (ROLE_HIERARCHY_ORDER[a.code] ?? 99) - (ROLE_HIERARCHY_ORDER[b.code] ?? 99)
  );
}

interface RoleOption {
  id: string;
  code: string;
  name: string;
  permissions: Record<string, string[]>;
}

interface LeaveRow {
  id: string;
  start_date: string;
  end_date: string;
  total_days: string | number;
  status: string;
  employee: { first_name: string; last_name: string };
  leave_type: { name: string };
  approver?: { first_name: string; last_name: string } | null;
  next_approver?: { id: string; first_name: string; last_name: string; designation: string } | null;
  last_activity?: LastActivitySummary | null;
}

interface ShiftRow {
  id: string;
  shift_date: string;
  status: string;
  employee: { first_name: string; last_name: string };
  shift: { name: string };
  department: { name: string };
}

interface PayrollRunRow {
  id: string;
  payroll_month: number;
  payroll_year: number;
  status: string;
  payroll_items: Array<{
    id: string;
    basic_salary: string | number;
    allowances: string | number;
    overtime_pay: string | number;
    tax_deduction: string | number;
    net_salary: string | number;
    payment_status: string;
    employee: { employee_code: string; first_name: string; last_name: string };
  }>;
}

interface MySalarySlipRow {
  id: string;
  basic_salary: string | number;
  allowances: string | number;
  overtime_pay: string | number;
  deductions: string | number;
  tax_deduction: string | number;
  net_salary: string | number;
  payment_status: string;
  paid_at?: string | null;
  payroll_run: { payroll_month: number; payroll_year: number; status: string; processed_at?: string | null };
  employee: {
    employee_code: string;
    first_name: string;
    last_name: string;
    designation: string;
    employee_type: string;
    department: { name: string };
    hospital?: { name: string; code: string } | null;
  };
}

export function HrPage({ mode }: { mode: "staff" | "permissions" | "leaves" | "payroll" | "my-slips" }) {
  const { can, user } = useAuth();
  const { showToast } = useToast();
  const { auditState, openAuditHistory, closeAuditHistory } = useEntityAuditHistory();
  const canManage = can("hr", "manage");
  const canManagePerms = can("permissions", "manage") || can("hr", "manage") || can("all", "*");
  const canAdmin = can("all", "*") || user?.actorRole === "Admin";
  const isCrossDeptActor = ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"].includes(
    user?.hierarchy?.tier ?? ""
  );
  const scopedEmpType = isCrossDeptActor ? null : user?.employeeType ?? null;
  const allowedStaffTypes = scopedEmpType
    ? [scopedEmpType]
    : ["Doctor", "Nurse", "Receptionist", "Biller", "Accountant", "Watchman", "Admin"];

  const [search, setSearch] = useState("");
  const [empType, setEmpType] = useState("ALL");
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const [meta, setMeta] = useState<{
    departments: Array<{ id: string; name: string }>;
    roles: RoleOption[];
    shifts: Array<{ id: string; name: string }>;
    leaveTypes: Array<{ id: string; name: string }>;
    designations?: Array<{ id: string; employee_type: string; name: string; hierarchy_tier: string; is_active: boolean }>;
    departmentConfigs?: Array<{ department_id: string; is_enabled?: boolean; enabled_tiers: string[] }>;
    hospitalConfig?: { hospital_size: string; is_locked: boolean; version: number } | null;
    permissionModules: PermissionModuleDef[];
  }>({ departments: [], roles: [], shifts: [], leaveTypes: [], permissionModules: [] });
  const [employees, setEmployees] = useState<PaginatedResult<EmployeeRow>>({
    items: [], total: 0, page: 1, pageSize: 10, totalPages: 1
  });
  const [allStaffOptions, setAllStaffOptions] = useState<EmployeeRow[]>([]);
  const [accounts, setAccounts] = useState<UserAccountRow[]>([]);
  const [unlinkedEmployees, setUnlinkedEmployees] = useState<EmployeeRow[]>([]);
  const [acctSearch, setAcctSearch] = useState("");
  const [acctRoleFilter, setAcctRoleFilter] = useState("ALL");
  const [acctPage, setAcctPage] = useState(1);

  const [leaves, setLeaves] = useState<LeaveRow[]>([]);
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [leaveTab, setLeaveTab] = useState<"leaves" | "shifts">("leaves");
  const [leaveSearch, setLeaveSearch] = useState("");
  const [leaveStatusFilter, setLeaveStatusFilter] = useState("ALL");
  const [leavePage, setLeavePage] = useState(1);
  const [shiftSearch, setShiftSearch] = useState("");
  const [shiftFilter, setShiftFilter] = useState("ALL");
  const [shiftPage, setShiftPage] = useState(1);

  const [runs, setRuns] = useState<PayrollRunRow[]>([]);
  const [mySlips, setMySlips] = useState<MySalarySlipRow[]>([]);
  const [viewSlip, setViewSlip] = useState<MySalarySlipRow | null>(null);
  const [paySearch, setPaySearch] = useState("");
  const [payStatusFilter, setPayStatusFilter] = useState("ALL");
  const [payPage, setPayPage] = useState(1);

  const [addEmpOpen, setAddEmpOpen] = useState(false);
  const [createLoginToo, setCreateLoginToo] = useState(false);
  const [editingEmp, setEditingEmp] = useState<EmployeeRow | null>(null);
  const [viewEmp, setViewEmp] = useState<EmployeeRow | null>(null);
  const [editPermsUser, setEditPermsUser] = useState<UserAccountRow | null>(null);
  const [createLoginOpen, setCreateLoginOpen] = useState(false);
  const [loginTargetMode, setLoginTargetMode] = useState<"existing" | "new">("new");
  const [newLoginEmpType, setNewLoginEmpType] = useState("Doctor");
  const [newLoginDeptId, setNewLoginDeptId] = useState("");
  const [newLoginDesignation, setNewLoginDesignation] = useState("Junior Doctor");
  const [newLoginRoleId, setNewLoginRoleId] = useState("");
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [loginFormError, setLoginFormError] = useState<string | null>(null);
  const [staffModalType, setStaffModalType] = useState("Nurse");
  const [staffModalDesignation, setStaffModalDesignation] = useState("Staff Nurse");
  const [permRoleId, setPermRoleId] = useState("");
  const [permDesignation, setPermDesignation] = useState("");
  const [permActive, setPermActive] = useState(true);
  const [permMatrix, setPermMatrix] = useState<Record<string, Set<string>>>({});
  const [newPasswordReset, setNewPasswordReset] = useState("");
  const [applyLeaveOpen, setApplyLeaveOpen] = useState(false);
  const [assignShiftOpen, setAssignShiftOpen] = useState(false);

  const fetchMeta = useCallback(() => {
    api
      .get<{
        departments: Array<{ id: string; name: string }>;
        roles: RoleOption[];
        shifts: Array<{ id: string; name: string }>;
        leaveTypes: Array<{ id: string; name: string }>;
        designations?: Array<{ id: string; employee_type: string; name: string; hierarchy_tier: string; is_active: boolean }>;
        departmentConfigs?: Array<{ department_id: string; is_enabled?: boolean; enabled_tiers: string[] }>;
        hospitalConfig?: { hospital_size: string; is_locked: boolean; version: number } | null;
        permissionModules: PermissionModuleDef[];
      }>("/hr/meta")
      .then((res) =>
        setMeta({
          departments: res.departments ?? [],
          roles: sortRolesByHierarchy(res.roles ?? []),
          shifts: res.shifts ?? [],
          leaveTypes: res.leaveTypes ?? [],
          designations: res.designations ?? [],
          departmentConfigs: res.departmentConfigs ?? [],
          hospitalConfig: res.hospitalConfig ?? null,
          permissionModules: res.permissionModules ?? []
        })
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchMeta();
  }, [fetchMeta]);

  const activeHospitalTiers = React.useMemo(() => {
    const configs = meta.departmentConfigs ?? [];
    if (configs.length === 0) return null;
    const set = new Set<string>(["EMPLOYEE", "HOSPITAL_OPS_MANAGER", "HOSPITAL_ADMIN", "SUPER_ADMIN"]);
    for (const dc of configs) {
      for (const t of dc.enabled_tiers ?? []) set.add(t);
    }
    return set;
  }, [meta.departmentConfigs]);

  const disabledDesigSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const d of meta.designations ?? []) {
      if (!d.is_active) set.add(`${d.employee_type}::${d.name}`);
    }
    return set;
  }, [meta.designations]);

  const configuredDepartments = React.useMemo(() => {
    const configs = meta.departmentConfigs ?? [];
    if (configs.length === 0) return meta.departments;
    const enabledIds = new Set(configs.filter((c) => c.is_enabled !== false).map((c) => c.department_id));
    const filtered = meta.departments.filter((d) => enabledIds.has(d.id));
    return filtered.length > 0 ? filtered : meta.departments;
  }, [meta.departments, meta.departmentConfigs]);

  const getConfiguredDesignations = useCallback(
    (empType: string, deptId?: string, currentVal?: string): string[] => {
      const deptConfig = (meta.departmentConfigs ?? []).find((dc) => dc.department_id === deptId);
      const deptTiers =
        deptConfig && (deptConfig.enabled_tiers?.length ?? 0) > 0
          ? new Set<string>(["EMPLOYEE", "HOSPITAL_OPS_MANAGER", "HOSPITAL_ADMIN", "SUPER_ADMIN", ...deptConfig.enabled_tiers])
          : activeHospitalTiers;

      const allForType = (meta.designations ?? []).filter((d) => d.employee_type === empType);
      const configDesignations = allForType
        .filter((d) => d.is_active)
        .filter((d) => !deptTiers || deptTiers.has(d.hierarchy_tier))
        .map((d) => d.name);

      if (allForType.length > 0) {
        if (currentVal && configDesignations.includes(currentVal)) {
          return configDesignations;
        }
        return configDesignations;
      }
      return getDesignationOptions(empType, currentVal, deptTiers, disabledDesigSet);
    },
    [meta.departmentConfigs, meta.designations, activeHospitalTiers, disabledDesigSet]
  );

  useEffect(() => {
    if (!newLoginDeptId && configuredDepartments.length > 0) {
      setNewLoginDeptId(configuredDepartments[0].id);
    }
  }, [configuredDepartments, newLoginDeptId]);

  const activeRoles = React.useMemo(() => {
    const nonHrRoles = meta.roles.filter((r) => r.code !== "HR");
    if (!activeHospitalTiers) return nonHrRoles;
    const optionalTierCodes = new Set(["SUPERVISOR", "TEAM_LEADER", "MANAGER", "MEDICAL_OPS_MANAGER"]);
    return nonHrRoles.filter((r) => !optionalTierCodes.has(r.code) || activeHospitalTiers.has(r.code));
  }, [meta.roles, activeHospitalTiers]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (mode === "staff") {
        const qs = new URLSearchParams({ page: String(page), pageSize: "10", search, employee_type: empType });
        setEmployees(await api.get<PaginatedResult<EmployeeRow>>(`/hr/employees?${qs.toString()}`));
      } else if (mode === "permissions") {
        const res = await api.get<{ items: UserAccountRow[]; unlinkedEmployees?: EmployeeRow[] }>("/hr/user-accounts");
        setAccounts(res.items);
        setUnlinkedEmployees(res.unlinkedEmployees ?? []);
      } else if (mode === "leaves") {
        const [res, emps] = await Promise.all([
          api.get<{ leaves: LeaveRow[]; shifts: ShiftRow[] }>("/hr/leaves-shifts"),
          api.get<PaginatedResult<EmployeeRow>>("/hr/employees?pageSize=100")
        ]);
        setLeaves(res.leaves);
        setShifts(res.shifts);
        setAllStaffOptions(emps.items);
      } else if (mode === "my-slips") {
        const res = await api.get<{ items: MySalarySlipRow[] }>("/hr/my-salary-slips");
        setMySlips(res.items ?? []);
      } else {
        const res = await api.get<{ runs: PayrollRunRow[] }>("/hr/payroll");
        setRuns(res.runs);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to load HR data");
    } finally {
      setLoading(false);
    }
  }, [mode, page, search, empType, showToast]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveEmployee = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      if (editingEmp) {
        await api.put(`/hr/employees/${editingEmp.id}`, {
          department_id: f.get("department_id"),
          employee_type: f.get("employee_type"),
          designation: f.get("designation"),
          phone: f.get("phone"),
          basic_salary: Number(f.get("basic_salary")),
          status: f.get("status")
        });
        showToast("Staff member updated");
      } else {
        await api.post("/hr/employees", {
          first_name: f.get("first_name"),
          last_name: f.get("last_name"),
          department_id: f.get("department_id"),
          employee_type: f.get("employee_type"),
          designation: f.get("designation"),
          phone: f.get("phone"),
          basic_salary: Number(f.get("basic_salary")),
          ...(createLoginToo
            ? {
                create_login: true,
                role_id: f.get("login_role_id"),
                username: f.get("login_username"),
                password: f.get("login_password")
              }
            : {})
        });
        showToast(createLoginToo ? "Staff member & login created" : "Staff member added");
      }
      setAddEmpOpen(false);
      setCreateLoginToo(false);
      setEditingEmp(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save staff");
    }
  };

  const buildMatrixForAccount = (rolePerms: Record<string, string[]>, extra: Record<string, string[]>, revoked: Record<string, string[]>) => {
    const map: Record<string, Set<string>> = {};
    const isWildcard = Boolean(rolePerms.all?.includes("*"));
    for (const mod of meta.permissionModules) {
      const defaults = isWildcard ? mod.actions : (rolePerms[mod.key] ?? []);
      const set = new Set<string>([...defaults, ...(extra[mod.key] ?? [])]);
      for (const r of revoked[mod.key] ?? []) set.delete(r);
      map[mod.key] = set;
    }
    return map;
  };

  const openEditPerms = (acct: UserAccountRow) => {
    setEditPermsUser(acct);
    setPermRoleId(acct.role.id);
    setPermDesignation(acct.employee.designation);
    setPermActive(acct.is_active);
    setNewPasswordReset("");
    setPermMatrix(buildMatrixForAccount(acct.role.permissions ?? {}, acct.extra_permissions ?? {}, acct.revoked_permissions ?? {}));
  };

  const handleRoleChangeInPerms = (newRoleId: string) => {
    setPermRoleId(newRoleId);
    const chosen = meta.roles.find((r) => r.id === newRoleId);
    if (chosen) {
      setPermMatrix(buildMatrixForAccount(chosen.permissions ?? {}, {}, {}));
    }
  };

  const toggleMatrixAction = (moduleKey: string, action: string) => {
    setPermMatrix((prev) => {
      const next = { ...prev };
      const current = new Set(next[moduleKey] ?? []);
      if (current.has(action)) current.delete(action);
      else current.add(action);
      next[moduleKey] = current;
      return next;
    });
  };

  const handleSavePerms = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editPermsUser) return;
    try {
      const chosenRole = meta.roles.find((r) => r.id === permRoleId) ?? editPermsUser.role;
      const basePerms = chosenRole.permissions ?? {};
      const isWildcard = Boolean(basePerms.all?.includes("*"));
      const extra_permissions: Record<string, string[]> = {};
      const revoked_permissions: Record<string, string[]> = {};

      if (!isWildcard) {
        for (const mod of meta.permissionModules) {
          const selected = permMatrix[mod.key] ?? new Set<string>();
          const defaults = new Set<string>(basePerms[mod.key] ?? []);
          const extras = Array.from(selected).filter((a) => !defaults.has(a));
          const revs = Array.from(defaults).filter((a) => !selected.has(a));
          if (extras.length > 0) extra_permissions[mod.key] = extras;
          if (revs.length > 0) revoked_permissions[mod.key] = revs;
        }
      }

      await api.put(`/hr/user-accounts/${editPermsUser.id}/permissions`, {
        role_id: permRoleId,
        designation: permDesignation,
        is_active: permActive,
        extra_permissions,
        revoked_permissions
      });

      if (newPasswordReset.trim().length >= 6) {
        await api.post(`/hr/user-accounts/${editPermsUser.id}/reset-password`, {
          password: newPasswordReset.trim()
        });
      }

      showToast("Login access & page permissions saved");
      setEditPermsUser(null);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to save permissions");
    }
  };

  const handleCreateUserLogin = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoginFormError(null);
    const f = new FormData(e.currentTarget);
    const username = String(f.get("username") || "").trim();
    const password = String(f.get("password") || "");
    const roleId = String(f.get("role_id") || newLoginRoleId || "").trim();

    if (!roleId || !username || !password) {
      const msg = "Please fill all required fields (Role, Username, and Password).";
      setLoginFormError(msg);
      showToast(msg);
      return;
    }
    if (username.length < 3) {
      const msg = "Username must be at least 3 characters.";
      setLoginFormError(msg);
      showToast(msg);
      return;
    }
    if (password.length < 6) {
      const msg = "Password must be at least 6 characters.";
      setLoginFormError(msg);
      showToast(msg);
      return;
    }

    try {
      if (loginTargetMode === "existing" && unlinkedEmployees.length > 0) {
        const employeeId = String(f.get("employee_id") || "").trim();
        if (!employeeId) {
          const msg = "Please select a staff member.";
          setLoginFormError(msg);
          showToast(msg);
          return;
        }
        await api.post("/hr/user-accounts", {
          employee_id: employeeId,
          role_id: roleId,
          username,
          email: String(f.get("email") || "").trim(),
          password
        });
      } else {
        const firstName = String(f.get("first_name") || "").trim();
        const lastName = String(f.get("last_name") || "").trim();
        const departmentId = String(f.get("department_id") || newLoginDeptId || "").trim();
        const designation = String(f.get("designation") || newLoginDesignation || "").trim();
        const phone = String(f.get("phone") || "").trim();
        const salaryRaw = String(f.get("basic_salary") || "").trim();

        if (!firstName || !lastName || !departmentId || !designation || !phone || salaryRaw === "") {
          const msg = "Please fill all required fields before creating the login.";
          setLoginFormError(msg);
          showToast(msg);
          return;
        }
        if (!/^\d{10}$/.test(phone)) {
          const msg = "Mobile number must be exactly 10 digits (numbers only).";
          setLoginFormError(msg);
          showToast(msg);
          return;
        }
        await api.post("/hr/employees", {
          first_name: firstName,
          last_name: lastName,
          department_id: departmentId,
          employee_type: f.get("employee_type"),
          designation,
          phone,
          email: String(f.get("email") || "").trim(),
          basic_salary: Number(salaryRaw),
          create_login: true,
          role_id: roleId,
          username,
          password
        });
      }
      showToast("Staff login account created");
      setCreateLoginOpen(false);
      setLoginFormError(null);
      setShowLoginPassword(false);
      await load();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to create login";
      setLoginFormError(msg);
      showToast(msg);
    }
  };

  const handleCreateLeave = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/hr/leaves", {
        employee_id: f.get("employee_id"),
        leave_type_id: f.get("leave_type_id"),
        start_date: f.get("start_date"),
        end_date: f.get("end_date"),
        reason: f.get("reason")
      });
      showToast("Leave request submitted");
      setApplyLeaveOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to submit leave");
    }
  };

  const handleCreateShift = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try {
      await api.post("/hr/shifts", {
        employee_id: f.get("employee_id"),
        shift_id: f.get("shift_id"),
        department_id: f.get("department_id"),
        shift_date: f.get("shift_date")
      });
      showToast("Shift assigned");
      setAssignShiftOpen(false);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to assign shift");
    }
  };

  const updateLeave = async (id: string, status: string) => {
    try {
      await api.patch(`/hr/leaves/${id}`, { status });
      showToast(`Leave ${status}`);
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Leave update failed");
    }
  };

  const generatePayroll = async () => {
    const now = new Date();
    try {
      await api.post("/hr/payroll/runs", {
        payroll_month: now.getMonth() + 1,
        payroll_year: now.getFullYear()
      });
      showToast("Monthly payroll generated");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Payroll generation failed");
    }
  };

  const markPayrollPaid = async (itemId: string) => {
    try {
      await api.patch(`/hr/payroll/items/${itemId}/pay`);
      showToast("Salary marked Paid");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to mark salary paid");
    }
  };

  const deleteEmployee = async (emp: EmployeeRow) => {
    if (!window.confirm(`Mark ${emp.first_name} ${emp.last_name} (${emp.employee_code}) as Resigned and disable login?`)) return;
    try {
      await api.del(`/hr/employees/${emp.id}`);
      showToast("Staff member deactivated");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to remove staff");
    }
  };

  const deleteLeave = async (leave: LeaveRow) => {
    if (!window.confirm(`Delete leave request for ${leave.employee.first_name} ${leave.employee.last_name}?`)) return;
    try {
      await api.del(`/hr/leaves/${leave.id}`);
      showToast("Leave request deleted");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to delete leave");
    }
  };

  const deleteShift = async (shift: ShiftRow) => {
    if (!window.confirm(`Remove shift assignment for ${shift.employee.first_name} ${shift.employee.last_name}?`)) return;
    try {
      await api.del(`/hr/shifts/${shift.id}`);
      showToast("Shift assignment removed");
      await load();
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Failed to remove shift");
    }
  };

  if (mode === "permissions") {
    const filteredAccts = accounts.filter((a) => {
      if (acctRoleFilter !== "ALL" && a.role.name !== acctRoleFilter) return false;
      const q = acctSearch.trim().toLowerCase();
      if (!q) return true;
      return `${a.username} ${a.email} ${a.employee.first_name} ${a.employee.last_name} ${a.role.name}`
        .toLowerCase()
        .includes(q);
    });
    const pagedAccts = paginateList(filteredAccts, acctPage, 10);

    return (
      <>
        <DataTable
          rows={pagedAccts.items}
          rowKey={(a) => a.id}
          loading={loading}
          search={acctSearch}
          searchPlaceholder="Search username, staff name, role..."
          onSearchChange={(v) => { setAcctPage(1); setAcctSearch(v); }}
          filters={
            <select value={acctRoleFilter} onChange={(e) => { setAcctPage(1); setAcctRoleFilter(e.target.value); }}>
              <option value="ALL">All Roles</option>
              {meta.roles.map((r) => (
                <option key={r.id} value={r.name}>{r.name}</option>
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
                    "staff_and_login_access.csv",
                    ["Code", "Username", "Employee", "Type", "Designation", "Department", "Phone", "Basic Salary", "Base Role", "Tier", "Active"],
                    filteredAccts.map((a) => [
                      a.employee.employee_code ?? "",
                      a.username,
                      `${a.employee.first_name} ${a.employee.last_name}`,
                      a.employee.employee_type,
                      a.employee.designation,
                      a.employee.department.name,
                      a.employee.phone ?? "",
                      a.employee.basic_salary ?? "",
                      a.role.name,
                      a.hierarchy?.title ?? "",
                      a.is_active ? "Yes" : "No"
                    ])
                  )
                }
              >
                Download CSV
              </button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={!canManagePerms}
                onClick={() => {
                  fetchMeta();
                  setLoginTargetMode(unlinkedEmployees.length > 0 ? "existing" : "new");
                  const defaultType = allowedStaffTypes[0] ?? "Nurse";
                  setNewLoginEmpType(defaultType);
                  const firstDesig = getConfiguredDesignations(defaultType, newLoginDeptId)[0] ?? "";
                  setNewLoginDesignation(firstDesig);
                  const targetCode = inferRoleCode(defaultType, firstDesig);
                  const match = activeRoles.find((r) => r.code === targetCode) ?? activeRoles[0];
                  setNewLoginRoleId(match?.id ?? "");
                  setCreateLoginOpen(true);
                }}
              >
                + Create Staff Login
              </button>
            </>
          }
          page={pagedAccts.page}
          totalPages={pagedAccts.totalPages}
          total={pagedAccts.total}
          onPageChange={setAcctPage}
          columns={[
            {
              header: "Code",
              render: (a) => <span className="mono">{a.employee.employee_code ?? "—"}</span>
            },
            {
              header: "Staff & Department",
              render: (a) => (
                <div>
                  <strong>{a.employee.first_name} {a.employee.last_name}</strong>
                  <div style={{ fontSize: 11.5, color: "var(--muted)" }}>
                    {a.employee.designation} • {a.employee.department.name}
                  </div>
                </div>
              )
            },
            {
              header: "Login & Role",
              render: (a) => (
                <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                  <span className="mono" style={{ fontSize: 12 }}>{a.username}</span>
                  <StatusBadge status={a.role.name} tone="badge-primary" />
                  {a.hierarchy && <span style={{ fontSize: 11, color: "var(--muted)" }}>{a.hierarchy.title}</span>}
                </div>
              )
            },
            {
              header: "Contact & Salary",
              render: (a) => (
                <div style={{ fontSize: 12.5 }}>
                  <div className="mono">{a.employee.phone ?? "—"}</div>
                  <div style={{ color: "var(--muted)" }}>
                    {a.employee.basic_salary !== undefined ? formatCurrency(a.employee.basic_salary) : "—"}
                  </div>
                </div>
              )
            },
            {
              header: "Status",
              render: (a) => (
                <StatusBadge
                  status={a.is_active ? "Active Login" : "Disabled"}
                  tone={a.is_active ? "badge-green" : "badge-red"}
                />
              )
            },
            {
              header: "Page Overrides",
              render: (a) => {
                const extraCount = Object.values(a.extra_permissions ?? {}).reduce((s, l) => s + l.length, 0);
                const revCount = Object.values(a.revoked_permissions ?? {}).reduce((s, l) => s + l.length, 0);
                if (extraCount === 0 && revCount === 0) return <span style={{ color: "var(--muted)", fontSize: 12 }}>Role Default</span>;
                return (
                  <div className="action-group">
                    {extraCount > 0 && <StatusBadge status={`+${extraCount} Extra`} tone="badge-green" />}
                    {revCount > 0 && <StatusBadge status={`-${revCount} Revoked`} tone="badge-red" />}
                  </div>
                );
              }
            },
            {
              header: "Last Updated",
              render: (a) => (
                <LastUpdatedCell
                  activity={a.last_activity}
                  onClick={() => openAuditHistory("user_accounts", a.id, a.username)}
                />
              )
            },
            {
              header: "Action",
              render: (a) => (
                <div className="action-group">
                  <IconViewButton
                    title="View Change History"
                    onClick={() => openAuditHistory("user_accounts", a.id, a.username)}
                  />
                  <IconEditButton
                    title="Edit Login & Page Permissions"
                    disabled={!canAdmin && !canManagePerms}
                    onClick={() => openEditPerms(a)}
                  />
                  <IconDeleteButton
                    title="Deactivate Staff"
                    disabled={!canManage || a.employee.status === "Resigned"}
                    onClick={() =>
                      void deleteEmployee({
                        id: a.employee.id,
                        employee_code: a.employee.employee_code ?? a.username,
                        first_name: a.employee.first_name,
                        last_name: a.employee.last_name,
                        employee_type: a.employee.employee_type,
                        designation: a.employee.designation,
                        phone: a.employee.phone ?? "",
                        basic_salary: a.employee.basic_salary ?? 0,
                        status: a.employee.status ?? "Active",
                        department: { id: a.employee.department.id ?? "", name: a.employee.department.name }
                      })
                    }
                  />
                </div>
              )
            }
          ]}
        />

        {unlinkedEmployees.length > 0 && (
          <div className="card" style={{ marginTop: 16 }}>
            <div className="card-head">
              <h3 className="card-title">Staff Without Login Account ({unlinkedEmployees.length})</h3>
            </div>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Staff Member</th>
                    <th>Type &amp; Designation</th>
                    <th>Department</th>
                    <th>Phone</th>
                    <th>Salary</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {unlinkedEmployees.map((emp) => (
                    <tr key={emp.id}>
                      <td className="mono">{emp.employee_code}</td>
                      <td><strong>{emp.first_name} {emp.last_name}</strong></td>
                      <td>{emp.employee_type} • {emp.designation}</td>
                      <td>{emp.department.name}</td>
                      <td className="mono">{emp.phone}</td>
                      <td>{formatCurrency(emp.basic_salary)}</td>
                      <td>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={!canManagePerms}
                          onClick={() => {
                            setLoginTargetMode("existing");
                            setCreateLoginOpen(true);
                          }}
                        >
                          + Create Login
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <Modal
          open={Boolean(editPermsUser)}
          title={editPermsUser ? `Login Access & Page Permissions — ${editPermsUser.username}` : ""}
          onClose={() => setEditPermsUser(null)}
          size="wide"
        >
          {editPermsUser && (
            <form onSubmit={(e) => void handleSavePerms(e)}>
              <div className="form-grid" style={{ marginBottom: 14 }}>
                <div className="form-field">
                  <label>Assigned Role / Hierarchy</label>
                  <select value={permRoleId} onChange={(e) => handleRoleChangeInPerms(e.target.value)}>
                    {activeRoles.map((r) => (
                      <option key={r.id} value={r.id}>{r.name} ({r.code})</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>Designation / Grade</label>
                  <select value={permDesignation} onChange={(e) => setPermDesignation(e.target.value)} required>
                    {getDesignationOptions(editPermsUser.employee.employee_type, permDesignation, activeHospitalTiers, disabledDesigSet).map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </select>
                </div>
                <div className="form-field">
                  <label>Reset Password (Optional)</label>
                  <input
                    type="password"
                    minLength={6}
                    placeholder="Leave blank to keep current"
                    value={newPasswordReset}
                    onChange={(e) => setNewPasswordReset(e.target.value)}
                  />
                </div>
                <div className="form-field" style={{ justifyContent: "flex-end" }}>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="checkbox"
                      checked={permActive}
                      onChange={(e) => setPermActive(e.target.checked)}
                    />
                    Login Account Enabled (Active)
                  </label>
                </div>
              </div>

              <div className="table-wrap">
                {!user?.hierarchy?.canManageRoles && (
                  <p style={{ margin: "0 0 10px", fontSize: 12, color: "var(--clinic-800)", background: "var(--clinic-50)", padding: "8px 10px", borderRadius: 6, border: "1px solid var(--color-bubblegum)" }}>
                    <strong>Note:</strong> Hospital Administrator manages employee login accounts and approved designations. Modifying ERP page permissions is restricted to <strong>Super Admin</strong>.
                  </p>
                )}
                <table>
                  <thead>
                    <tr>
                      <th>Page / Module</th>
                      <th>Allowed Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {meta.permissionModules.map((mod) => {
                      const selectedRole = meta.roles.find((r) => r.id === permRoleId);
                      const isWildcard = Boolean(selectedRole?.permissions?.all?.includes("*"));
                      const checkedSet = permMatrix[mod.key] ?? new Set<string>();
                      const permsLocked = !user?.hierarchy?.canManageRoles;
                      return (
                        <tr key={mod.key}>
                          <td>
                            <strong>{mod.label}</strong>
                            <div style={{ fontSize: 11, color: "var(--muted)" }}>{mod.description}</div>
                          </td>
                          <td>
                            {isWildcard ? (
                              <StatusBadge status="Full Super Admin Access (Audited)" tone="badge-green" />
                            ) : (
                              <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
                                {mod.actions.map((act) => (
                                  <label
                                    key={act}
                                    style={{
                                      display: "inline-flex",
                                      alignItems: "center",
                                      gap: 5,
                                      fontSize: 12.5,
                                      cursor: permsLocked ? "not-allowed" : "pointer",
                                      opacity: permsLocked ? 0.65 : 1
                                    }}
                                  >
                                    <input
                                      type="checkbox"
                                      disabled={permsLocked}
                                      checked={checkedSet.has(act)}
                                      onChange={() => toggleMatrixAction(mod.key, act)}
                                    />
                                    <span>{act}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="form-actions">
                <button type="button" className="btn btn-outline" onClick={() => setEditPermsUser(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Save Login &amp; Page Access</button>
              </div>
            </form>
          )}
        </Modal>

        <Modal
          open={createLoginOpen}
          title="Create Staff Login Account"
          onClose={() => {
            setCreateLoginOpen(false);
            setLoginFormError(null);
            setShowLoginPassword(false);
          }}
        >
          <form noValidate onSubmit={(e) => void handleCreateUserLogin(e)}>
            {unlinkedEmployees.length > 0 ? (
              <div className="tabs" style={{ marginBottom: 12 }}>
                <button
                  type="button"
                  className={`tab-pill ${loginTargetMode === "existing" ? "active" : ""}`}
                  onClick={() => setLoginTargetMode("existing")}
                >
                  Existing Staff Without Login ({unlinkedEmployees.length})
                </button>
                <button
                  type="button"
                  className={`tab-pill ${loginTargetMode === "new" ? "active" : ""}`}
                  onClick={() => setLoginTargetMode("new")}
                >
                  New Staff + Login
                </button>
              </div>
            ) : (
              <p style={{ margin: "0 0 12px", fontSize: 12.5, color: "var(--muted)" }}>
                All existing staff already have login accounts. Create a new staff member &amp; login below:
              </p>
            )}

            <div className="form-grid">
              {loginTargetMode === "existing" && unlinkedEmployees.length > 0 ? (
                <div className="form-field">
                  <label>Staff Member *</label>
                  <select name="employee_id" required>
                    {unlinkedEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.first_name} {emp.last_name} ({emp.employee_code} • {emp.employee_type})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <>
                  <div className="form-field"><label>First Name *</label><input name="first_name" required /></div>
                  <div className="form-field"><label>Last Name *</label><input name="last_name" required /></div>
                  <div className="form-field">
                    <label>Staff Type *</label>
                    <select
                      name="employee_type"
                      value={newLoginEmpType}
                      onChange={(e) => {
                        const nextType = e.target.value;
                        setNewLoginEmpType(nextType);
                        const firstDesig = getConfiguredDesignations(nextType, newLoginDeptId)[0] ?? "";
                        setNewLoginDesignation(firstDesig);
                        const targetCode = inferRoleCode(nextType, firstDesig);
                        const match = activeRoles.find((r) => r.code === targetCode) ?? meta.roles.find((r) => r.code === targetCode);
                        if (match) setNewLoginRoleId(match.id);
                      }}
                    >
                      {allowedStaffTypes.map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Department (from Hospital Config) *</label>
                    <select
                      name="department_id"
                      value={newLoginDeptId}
                      onChange={(e) => {
                        const nextDeptId = e.target.value;
                        setNewLoginDeptId(nextDeptId);
                        const opts = getConfiguredDesignations(newLoginEmpType, nextDeptId);
                        if (opts.length > 0 && !opts.includes(newLoginDesignation)) {
                          const firstDesig = opts[0];
                          setNewLoginDesignation(firstDesig);
                          const targetCode = inferRoleCode(newLoginEmpType, firstDesig);
                          const match = activeRoles.find((r) => r.code === targetCode) ?? meta.roles.find((r) => r.code === targetCode);
                          if (match) setNewLoginRoleId(match.id);
                        }
                      }}
                      required
                    >
                      {configuredDepartments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Designation / Grade (from Hospital Config) *</label>
                    <select
                      name="designation"
                      value={newLoginDesignation}
                      onChange={(e) => {
                        const nextDesig = e.target.value;
                        setNewLoginDesignation(nextDesig);
                        const targetCode = inferRoleCode(newLoginEmpType, nextDesig);
                        const match = activeRoles.find((r) => r.code === targetCode) ?? meta.roles.find((r) => r.code === targetCode);
                        if (match) setNewLoginRoleId(match.id);
                      }}
                      required
                    >
                      {getConfiguredDesignations(newLoginEmpType, newLoginDeptId, newLoginDesignation).map((opt) => (
                        <option key={opt} value={opt}>{opt}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field">
                    <label>Mobile Number (10 digits) *</label>
                    <input
                      name="phone"
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      pattern="\d{10}"
                      required
                      placeholder="10-digit mobile e.g. 9840000000"
                    />
                  </div>
                  <div className="form-field"><label>Basic Salary (₹) *</label><input name="basic_salary" type="number" min={0} defaultValue={40000} required /></div>
                </>
              )}
              <div className="form-field">
                <label>Role / Hierarchy Tier *</label>
                <select
                  name="role_id"
                  value={newLoginRoleId}
                  onChange={(e) => setNewLoginRoleId(e.target.value)}
                  required
                >
                  {activeRoles.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field"><label>Username *</label><input name="username" minLength={3} required placeholder="e.g. recep.r1 (min 3 chars)" /></div>
              <div className="form-field">
                <label>Password *</label>
                <div style={{ position: "relative", display: "flex", alignItems: "center" }}>
                  <input
                    name="password"
                    type={showLoginPassword ? "text" : "password"}
                    minLength={6}
                    required
                    defaultValue="Clinic@2026"
                    style={{ paddingRight: 36, width: "100%" }}
                  />
                  <button
                    type="button"
                    title={showLoginPassword ? "Hide password" : "Show password"}
                    onClick={() => setShowLoginPassword((prev) => !prev)}
                    style={{
                      position: "absolute",
                      right: 8,
                      background: "transparent",
                      border: "none",
                      cursor: "pointer",
                      color: "var(--muted)",
                      display: "flex",
                      alignItems: "center",
                      padding: 2
                    }}
                  >
                    {showLoginPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
              <div className="form-field"><label>Email (Optional)</label><input name="email" type="email" placeholder="Auto-generated if empty" /></div>
            </div>
            {loginFormError && (
              <div
                style={{
                  marginTop: 10,
                  padding: "8px 12px",
                  borderRadius: 6,
                  background: "#fef2f2",
                  color: "#b91c1c",
                  border: "1px solid #fecaca",
                  fontSize: 12.5
                }}
              >
                {loginFormError}
              </div>
            )}
            <div className="form-actions">
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  setCreateLoginOpen(false);
                  setLoginFormError(null);
                  setShowLoginPassword(false);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="btn btn-primary">Create Login</button>
            </div>
          </form>
        </Modal>

        <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
      </>
    );
  }

  if (mode === "leaves") {
    const filteredLeaves = leaves.filter((l) => {
      if (leaveStatusFilter !== "ALL" && l.status !== leaveStatusFilter) return false;
      const q = leaveSearch.trim().toLowerCase();
      if (!q) return true;
      return `${l.employee.first_name} ${l.employee.last_name} ${l.leave_type.name}`.toLowerCase().includes(q);
    });
    const pagedLeaves = paginateList(filteredLeaves, leavePage, 10);

    const filteredShifts = shifts.filter((s) => {
      if (shiftFilter !== "ALL" && s.shift.name !== shiftFilter) return false;
      const q = shiftSearch.trim().toLowerCase();
      if (!q) return true;
      return `${s.employee.first_name} ${s.employee.last_name} ${s.shift.name} ${s.department.name}`.toLowerCase().includes(q);
    });
    const pagedShifts = paginateList(filteredShifts, shiftPage, 10);

    return (
      <>
        <div className="tabs" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className={`tab-pill ${leaveTab === "leaves" ? "active" : ""}`}
            onClick={() => setLeaveTab("leaves")}
          >
            Leave Requests ({leaves.length})
          </button>
          <button
            type="button"
            className={`tab-pill ${leaveTab === "shifts" ? "active" : ""}`}
            onClick={() => setLeaveTab("shifts")}
          >
            Daily Shift Schedules ({shifts.length})
          </button>
        </div>

        {leaveTab === "leaves" ? (
          <DataTable
            rows={pagedLeaves.items}
            rowKey={(l) => l.id}
            loading={loading}
            search={leaveSearch}
            searchPlaceholder="Search employee or leave type..."
            onSearchChange={(v) => { setLeavePage(1); setLeaveSearch(v); }}
            filters={
              <select value={leaveStatusFilter} onChange={(e) => { setLeavePage(1); setLeaveStatusFilter(e.target.value); }}>
                <option value="ALL">All Statuses</option>
                {["Pending", "Approved", "Rejected", "Cancelled"].map((s) => (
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
                      "leave_requests.csv",
                      ["Employee", "Type", "Start Date", "End Date", "Days", "Status"],
                      filteredLeaves.map((l) => [
                        `${l.employee.first_name} ${l.employee.last_name}`,
                        l.leave_type.name,
                        formatDateOnly(l.start_date),
                        formatDateOnly(l.end_date),
                        l.total_days,
                        l.status
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canManage}
                  onClick={() => setApplyLeaveOpen(true)}
                >
                  + Add Leave Request
                </button>
              </>
            }
            page={pagedLeaves.page}
            totalPages={pagedLeaves.totalPages}
            total={pagedLeaves.total}
            onPageChange={setLeavePage}
            columns={[
              { header: "Employee", render: (l) => <strong>{l.employee.first_name} {l.employee.last_name}</strong> },
              { header: "Type", render: (l) => l.leave_type.name },
              { header: "Dates", render: (l) => `${formatDateOnly(l.start_date)} → ${formatDateOnly(l.end_date)} (${l.total_days}d)` },
              {
                header: "Next Approver",
                render: (l) =>
                  l.status === "Pending"
                    ? l.next_approver
                      ? `${l.next_approver.first_name} ${l.next_approver.last_name} (${l.next_approver.designation})`
                      : "Next Authorized Authority"
                    : l.approver
                      ? `Actioned by ${l.approver.first_name} ${l.approver.last_name}`
                      : "—"
              },
              { header: "Status", render: (l) => <StatusBadge status={l.status} /> },
              {
                header: "Last Updated",
                render: (l) => (
                  <LastUpdatedCell
                    activity={l.last_activity}
                    onClick={() => openAuditHistory("leave_requests", l.id, `${l.employee.first_name} ${l.employee.last_name}`)}
                  />
                )
              },
              {
                header: "Action",
                render: (l) => (
                  <div className="action-group">
                    <IconViewButton
                      title="View Change History"
                      onClick={() => openAuditHistory("leave_requests", l.id, `${l.employee.first_name} ${l.employee.last_name}`)}
                    />
                    {l.status === "Pending" && (
                      <>
                        <button type="button" className="btn btn-primary btn-sm" disabled={!canManage} onClick={() => void updateLeave(l.id, "Approved")}>Approve</button>
                        <button type="button" className="btn btn-outline btn-sm" disabled={!canManage} onClick={() => void updateLeave(l.id, "Rejected")}>Reject</button>
                      </>
                    )}
                    <IconDeleteButton
                      title="Delete Leave Request"
                      disabled={!canManage}
                      onClick={() => void deleteLeave(l)}
                    />
                  </div>
                )
              }
            ]}
          />
        ) : (
          <DataTable
            rows={pagedShifts.items}
            rowKey={(s) => s.id}
            loading={loading}
            search={shiftSearch}
            searchPlaceholder="Search employee, shift, department..."
            onSearchChange={(v) => { setShiftPage(1); setShiftSearch(v); }}
            filters={
              <select value={shiftFilter} onChange={(e) => { setShiftPage(1); setShiftFilter(e.target.value); }}>
                <option value="ALL">All Shifts</option>
                {meta.shifts.map((sh) => (
                  <option key={sh.id} value={sh.name}>{sh.name}</option>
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
                      "daily_shift_schedules.csv",
                      ["Employee", "Shift", "Department", "Date", "Status"],
                      filteredShifts.map((s) => [
                        `${s.employee.first_name} ${s.employee.last_name}`,
                        s.shift.name,
                        s.department.name,
                        formatDateOnly(s.shift_date),
                        s.status
                      ])
                    )
                  }
                >
                  Download CSV
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={!canManage}
                  onClick={() => setAssignShiftOpen(true)}
                >
                  + Assign Shift
                </button>
              </>
            }
            page={pagedShifts.page}
            totalPages={pagedShifts.totalPages}
            total={pagedShifts.total}
            onPageChange={setShiftPage}
            columns={[
              { header: "Employee", render: (s) => <strong>{s.employee.first_name} {s.employee.last_name}</strong> },
              { header: "Shift", render: (s) => s.shift.name },
              { header: "Department", render: (s) => s.department.name },
              { header: "Date", render: (s) => formatDateOnly(s.shift_date) },
              { header: "Status", render: (s) => <StatusBadge status={s.status} tone="badge-primary" /> },
              {
                header: "Action",
                render: (s) => (
                  <IconDeleteButton
                    title="Remove Shift"
                    disabled={!canManage}
                    onClick={() => void deleteShift(s)}
                  />
                )
              }
            ]}
          />
        )}

        <Modal open={applyLeaveOpen} title="Add Leave Request" onClose={() => setApplyLeaveOpen(false)}>
          <form onSubmit={(e) => void handleCreateLeave(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Employee *</label>
                <select name="employee_id" required>
                  {allStaffOptions.map((e) => (
                    <option key={e.id} value={e.id}>{e.first_name} {e.last_name} ({e.employee_code})</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Leave Type *</label>
                <select name="leave_type_id" required>
                  {meta.leaveTypes.map((lt) => (
                    <option key={lt.id} value={lt.id}>{lt.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field"><label>Start Date *</label><input name="start_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
              <div className="form-field"><label>End Date *</label><input name="end_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
            </div>
            <div className="form-field" style={{ marginTop: 10 }}>
              <label>Reason *</label>
              <input name="reason" defaultValue="Personal leave" required />
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setApplyLeaveOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Submit Leave</button>
            </div>
          </form>
        </Modal>

        <Modal open={assignShiftOpen} title="Assign Daily Shift" onClose={() => setAssignShiftOpen(false)}>
          <form onSubmit={(e) => void handleCreateShift(e)}>
            <div className="form-grid">
              <div className="form-field">
                <label>Employee *</label>
                <select name="employee_id" required>
                  {allStaffOptions.map((e) => (
                    <option key={e.id} value={e.id}>{e.first_name} {e.last_name} ({e.employee_code})</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Shift *</label>
                <select name="shift_id" required>
                  {meta.shifts.map((sh) => (
                    <option key={sh.id} value={sh.id}>{sh.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field">
                <label>Department *</label>
                <select name="department_id" required>
                  {meta.departments.map((d) => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>
              <div className="form-field"><label>Shift Date *</label><input name="shift_date" type="date" defaultValue={new Date().toISOString().slice(0, 10)} required /></div>
            </div>
            <div className="form-actions">
              <button type="button" className="btn btn-outline" onClick={() => setAssignShiftOpen(false)}>Cancel</button>
              <button type="submit" className="btn btn-primary">Assign Shift</button>
            </div>
          </form>
        </Modal>

        <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
      </>
    );
  }

  if (mode === "my-slips") {
    const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    return (
      <>
        <DataTable
          rows={mySlips}
          rowKey={(s) => s.id}
          loading={loading}
          actions={
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "my_salary_slips.csv",
                  ["Month", "Basic", "Allowances", "Overtime", "Deductions", "Tax", "Net Salary", "Status"],
                  mySlips.map((s) => [
                    `${monthNames[(s.payroll_run.payroll_month - 1) % 12]} ${s.payroll_run.payroll_year}`,
                    s.basic_salary,
                    s.allowances,
                    s.overtime_pay,
                    s.deductions,
                    s.tax_deduction,
                    s.net_salary,
                    s.payment_status
                  ])
                )
              }
            >
              Download CSV
            </button>
          }
          columns={[
            {
              header: "Pay Period",
              render: (s) => (
                <strong>
                  {monthNames[(s.payroll_run.payroll_month - 1) % 12]} {s.payroll_run.payroll_year}
                </strong>
              )
            },
            { header: "Basic Salary", render: (s) => formatCurrency(s.basic_salary) },
            { header: "Allowances", render: (s) => formatCurrency(s.allowances) },
            { header: "Tax", render: (s) => formatCurrency(s.tax_deduction) },
            { header: "Net Salary", render: (s) => <strong>{formatCurrency(s.net_salary)}</strong> },
            { header: "Status", render: (s) => <StatusBadge status={s.payment_status} /> },
            { header: "Paid Date", render: (s) => (s.paid_at ? formatDateOnly(s.paid_at) : "—") },
            {
              header: "Salary Slip",
              render: (s) => (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setViewSlip(s)}>
                  View / Print Slip
                </button>
              )
            }
          ]}
        />

        <Modal
          open={Boolean(viewSlip)}
          title={
            viewSlip
              ? `Salary Slip — ${monthNames[(viewSlip.payroll_run.payroll_month - 1) % 12]} ${viewSlip.payroll_run.payroll_year}`
              : ""
          }
          onClose={() => setViewSlip(null)}
        >
          {viewSlip && (
            <div style={{ display: "grid", gap: 14 }}>
              <div className="card" style={{ padding: 14 }}>
                <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                  {viewSlip.employee.hospital?.name ?? "PhysioCare Hospital"}
                </div>
                <div className="form-grid" style={{ fontSize: 13 }}>
                  <div><strong>Employee:</strong> {viewSlip.employee.first_name} {viewSlip.employee.last_name}</div>
                  <div><strong>Code:</strong> <span className="mono">{viewSlip.employee.employee_code}</span></div>
                  <div><strong>Department:</strong> {viewSlip.employee.department.name}</div>
                  <div><strong>Designation:</strong> {viewSlip.employee.designation}</div>
                </div>
              </div>
              <div className="card" style={{ padding: 14 }}>
                <table className="table">
                  <tbody>
                    <tr><td>Basic Salary</td><td style={{ textAlign: "right" }}>{formatCurrency(viewSlip.basic_salary)}</td></tr>
                    <tr><td>Allowances</td><td style={{ textAlign: "right" }}>{formatCurrency(viewSlip.allowances)}</td></tr>
                    <tr><td>Overtime Pay</td><td style={{ textAlign: "right" }}>{formatCurrency(viewSlip.overtime_pay)}</td></tr>
                    <tr><td>Other Deductions</td><td style={{ textAlign: "right" }}>-{formatCurrency(viewSlip.deductions)}</td></tr>
                    <tr><td>Tax Deduction</td><td style={{ textAlign: "right" }}>-{formatCurrency(viewSlip.tax_deduction)}</td></tr>
                    <tr>
                      <td><strong>Net Payable Salary</strong></td>
                      <td style={{ textAlign: "right" }}><strong>{formatCurrency(viewSlip.net_salary)}</strong></td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="form-actions" style={{ marginTop: 0 }}>
                <button type="button" className="btn btn-outline" onClick={() => setViewSlip(null)}>Close</button>
                <button type="button" className="btn btn-primary" onClick={() => window.print()}>Print Salary Slip</button>
              </div>
            </div>
          )}
        </Modal>
      </>
    );
  }

  if (mode === "payroll") {
    const latest = runs[0];
    const items = latest?.payroll_items ?? [];
    const filteredPayroll = items.filter((p) => {
      if (payStatusFilter !== "ALL" && p.payment_status !== payStatusFilter) return false;
      const q = paySearch.trim().toLowerCase();
      if (!q) return true;
      return `${p.employee.employee_code} ${p.employee.first_name} ${p.employee.last_name}`.toLowerCase().includes(q);
    });
    const pagedPayroll = paginateList(filteredPayroll, payPage, 10);

    return (
      <DataTable
        rows={pagedPayroll.items}
        rowKey={(p) => p.id}
        loading={loading}
        search={paySearch}
        searchPlaceholder="Search staff code or name..."
        onSearchChange={(v) => { setPayPage(1); setPaySearch(v); }}
        filters={
          <select value={payStatusFilter} onChange={(e) => { setPayPage(1); setPayStatusFilter(e.target.value); }}>
            <option value="ALL">All Statuses</option>
            <option value="Pending">Pending</option>
            <option value="Paid">Paid</option>
          </select>
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "payroll_items.csv",
                  ["Code", "Employee", "Basic", "Allowances", "Overtime", "Tax", "Net Salary", "Status"],
                  filteredPayroll.map((p) => [
                    p.employee.employee_code,
                    `${p.employee.first_name} ${p.employee.last_name}`,
                    p.basic_salary,
                    p.allowances,
                    p.overtime_pay,
                    p.tax_deduction,
                    p.net_salary,
                    p.payment_status
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button type="button" className="btn btn-primary" disabled={!can("hr", "payroll")} onClick={() => void generatePayroll()}>
              + Run Current Month Payroll
            </button>
          </>
        }
        page={pagedPayroll.page}
        totalPages={pagedPayroll.totalPages}
        total={pagedPayroll.total}
        onPageChange={setPayPage}
        columns={[
          { header: "Code", render: (p) => <span className="mono">{p.employee.employee_code}</span> },
          { header: "Employee", render: (p) => <strong>{p.employee.first_name} {p.employee.last_name}</strong> },
          { header: "Basic", render: (p) => formatCurrency(p.basic_salary) },
          { header: "Allowances", render: (p) => formatCurrency(p.allowances) },
          { header: "Tax", render: (p) => formatCurrency(p.tax_deduction) },
          { header: "Net Salary", render: (p) => <strong>{formatCurrency(p.net_salary)}</strong> },
          { header: "Status", render: (p) => <StatusBadge status={p.payment_status} /> },
          {
            header: "Action",
            render: (p) =>
              p.payment_status === "Pending" ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={!can("hr", "payroll")}
                  onClick={() => void markPayrollPaid(p.id)}
                >
                  Mark Paid
                </button>
              ) : (
                "—"
              )
          }
        ]}
      />
    );
  }

  return (
    <>
      <DataTable
        rows={employees.items}
        rowKey={(e) => e.id}
        loading={loading}
        search={search}
        searchPlaceholder="Search code, name, designation..."
        onSearchChange={(v) => { setPage(1); setSearch(v); }}
        filters={
          ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"].includes(user?.hierarchy?.tier ?? "") ||
          user?.employeeType?.toLowerCase() === "hr" ||
          user?.departmentCode?.toUpperCase() === "HR" ? (
            <select value={empType} onChange={(e) => { setPage(1); setEmpType(e.target.value); }}>
              <option value="ALL">All Staff Types</option>
              {["Admin", "Doctor", "Nurse", "Biller", "Receptionist", "Accountant", "Watchman"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          ) : (
            <StatusBadge status={`Showing: ${user?.employeeType ?? "My Dept"} Only`} tone="badge-primary" />
          )
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                downloadCsv(
                  "staff_directory.csv",
                  ["Code", "Name", "Type", "Designation", "Department", "Phone", "Basic Salary", "Status"],
                  employees.items.map((e) => [
                    e.employee_code,
                    `${e.first_name} ${e.last_name}`,
                    e.employee_type,
                    e.designation,
                    e.department.name,
                    e.phone,
                    e.basic_salary,
                    e.status
                  ])
                )
              }
            >
              Download CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canManage}
              onClick={() => {
                setEditingEmp(null);
                setCreateLoginToo(false);
                const defaultType = allowedStaffTypes[0] ?? "Nurse";
                setStaffModalType(defaultType);
                setStaffModalDesignation(
                  getDesignationOptions(defaultType, undefined, activeHospitalTiers, disabledDesigSet)[0] ?? ""
                );
                setAddEmpOpen(true);
              }}
            >
              + Add Staff
            </button>
          </>
        }
        page={employees.page}
        totalPages={employees.totalPages}
        total={employees.total}
        onPageChange={setPage}
        columns={[
          { header: "Code", render: (e) => <span className="mono">{e.employee_code}</span> },
          {
            header: "Staff Member",
            render: (e) => (
              <div>
                <strong>{e.first_name} {e.last_name}</strong>
                <div style={{ fontSize: 11.5, color: "var(--muted)" }}>{e.designation}</div>
              </div>
            )
          },
          { header: "Type", render: (e) => <StatusBadge status={e.employee_type} tone="badge-purple" /> },
          { header: "Department", render: (e) => e.department.name },
          { header: "Phone", render: (e) => <span className="mono">{e.phone}</span> },
          { header: "Basic Salary", render: (e) => formatCurrency(e.basic_salary) },
          { header: "Status", render: (e) => <StatusBadge status={e.status} /> },
          {
            header: "Last Updated",
            render: (e) => (
              <LastUpdatedCell
                activity={e.last_activity}
                onClick={() => openAuditHistory("employees", e.id, `${e.first_name} ${e.last_name}`)}
              />
            )
          },
          {
            header: "Action",
            render: (e) => (
              <div className="action-group">
                <IconViewButton
                  title="View Staff Details"
                  onClick={() => setViewEmp(e)}
                />
                <IconEditButton
                  title="Edit Staff"
                  disabled={!canManage}
                  onClick={() => {
                    setEditingEmp(e);
                    setStaffModalType(e.employee_type);
                    setStaffModalDesignation(e.designation);
                    setAddEmpOpen(true);
                  }}
                />
                <IconDeleteButton
                  title="Deactivate Staff"
                  disabled={!canManage || e.status === "Resigned"}
                  onClick={() => void deleteEmployee(e)}
                />
              </div>
            )
          }
        ]}
      />

      <Modal
        open={addEmpOpen}
        title={editingEmp ? `Edit Staff — ${editingEmp.employee_code}` : "Add Clinic Staff Member"}
        onClose={() => { setAddEmpOpen(false); setEditingEmp(null); }}
      >
        <form key={editingEmp?.id ?? "new-emp"} onSubmit={(e) => void handleSaveEmployee(e)}>
          <div className="form-grid">
            {!editingEmp && (
              <>
                <div className="form-field"><label>First Name *</label><input name="first_name" required /></div>
                <div className="form-field"><label>Last Name *</label><input name="last_name" required /></div>
              </>
            )}
            <div className="form-field">
              <label>Staff Type *</label>
              <select
                name="employee_type"
                value={staffModalType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  setStaffModalType(nextType);
                  setStaffModalDesignation(getDesignationOptions(nextType, undefined, activeHospitalTiers, disabledDesigSet)[0] ?? "");
                }}
              >
                {allowedStaffTypes.map((t) => (
                  <option key={t}>{t}</option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Department *</label>
              <select name="department_id" defaultValue={editingEmp?.department.id}>
                {meta.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="form-field">
              <label>Designation / Grade *</label>
              <select
                name="designation"
                value={staffModalDesignation}
                onChange={(e) => setStaffModalDesignation(e.target.value)}
                required
              >
                {getDesignationOptions(staffModalType, staffModalDesignation, activeHospitalTiers, disabledDesigSet).map((opt) => (
                  <option key={opt} value={opt}>{opt}</option>
                ))}
              </select>
            </div>
            <div className="form-field"><label>Phone *</label><input name="phone" defaultValue={editingEmp?.phone ?? ""} required /></div>
            <div className="form-field"><label>Basic Salary (₹) *</label><input name="basic_salary" type="number" min={0} defaultValue={editingEmp ? Number(editingEmp.basic_salary) : 30000} required /></div>
            {editingEmp && (
              <div className="form-field">
                <label>Status</label>
                <select name="status" defaultValue={editingEmp.status}>
                  <option value="Active">Active</option>
                  <option value="On-Leave">On-Leave</option>
                  <option value="Resigned">Resigned</option>
                </select>
              </div>
            )}
          </div>
          {!editingEmp && (
            <div style={{ marginTop: 12, padding: 12, borderRadius: 8, background: "var(--clinic-50)", border: "1px solid var(--color-bubblegum)" }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={createLoginToo}
                  onChange={(e) => setCreateLoginToo(e.target.checked)}
                />
                Create ERP Login Account Immediately
              </label>
              {createLoginToo && (
                <div className="form-grid" style={{ marginTop: 10 }}>
                  <div className="form-field">
                    <label>Role / Hierarchy Tier *</label>
                    <select name="login_role_id" required>
                      {activeRoles.map((r) => (
                        <option key={r.id} value={r.id}>{r.name}</option>
                      ))}
                    </select>
                  </div>
                  <div className="form-field"><label>Username *</label><input name="login_username" required /></div>
                  <div className="form-field"><label>Password *</label><input name="login_password" type="password" minLength={6} defaultValue="Clinic@2026" required /></div>
                </div>
              )}
            </div>
          )}
          <div className="form-actions">
            <button type="button" className="btn btn-outline" onClick={() => { setAddEmpOpen(false); setEditingEmp(null); }}>Cancel</button>
            <button type="submit" className="btn btn-primary">{editingEmp ? "Update Employee" : "Create Employee"}</button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(viewEmp)}
        title={viewEmp ? `Staff Details — ${viewEmp.employee_code}` : ""}
        onClose={() => setViewEmp(null)}
      >
        {viewEmp && (
          <div style={{ display: "grid", gap: 10 }}>
            <div className="card" style={{ padding: 14 }}>
              <div className="form-grid">
                <div><strong>Name:</strong> {viewEmp.first_name} {viewEmp.last_name}</div>
                <div><strong>Code:</strong> <span className="mono">{viewEmp.employee_code}</span></div>
                <div><strong>Type:</strong> {viewEmp.employee_type}</div>
                <div><strong>Designation:</strong> {viewEmp.designation}</div>
                <div><strong>Department:</strong> {viewEmp.department.name}</div>
                <div><strong>Phone:</strong> <span className="mono">{viewEmp.phone}</span></div>
                <div><strong>Basic Salary:</strong> {formatCurrency(viewEmp.basic_salary)}</div>
                <div><strong>Status:</strong> <StatusBadge status={viewEmp.status} /></div>
              </div>
            </div>
            <div className="form-actions" style={{ marginTop: 4 }}>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  const target = viewEmp;
                  setViewEmp(null);
                  openAuditHistory("employees", target.id, `${target.first_name} ${target.last_name}`);
                }}
              >
                View Full Change History
              </button>
            </div>
          </div>
        )}
      </Modal>

      <AuditHistoryModal auditState={auditState} onClose={closeAuditHistory} />
    </>
  );
}
