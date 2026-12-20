import type { ActorRole, PermissionMap } from "../types/auth.types";
import type { HierarchyTier } from "./hierarchy";

export interface PermissionModuleDef {
  key: string;
  label: string;
  actions: string[];
  description: string;
}

export const PERMISSION_MODULES: PermissionModuleDef[] = [
  { key: "dashboard", label: "Role Dashboard", actions: ["view"], description: "Access role-specific dashboard & summary widgets" },
  { key: "patients", label: "Patient Directory", actions: ["view", "create", "edit", "delete"], description: "UHID registration, profiles & medical history" },
  { key: "doctors", label: "Doctors & Schedules", actions: ["view", "manage"], description: "Doctor directory, fees & weekly OPD hours" },
  { key: "appointments", label: "Appointments & Tokens", actions: ["view", "create", "edit", "delete"], description: "Walk-in/online queue, check-in & tokens" },
  { key: "physio", label: "Physiotherapy Clinic", actions: ["view", "create", "edit", "session"], description: "Treatment catalog, plans & session notes" },
  { key: "opd", label: "OPD Visits & Consults", actions: ["view", "create", "vitals", "consult"], description: "OPD visits, vitals & clinical diagnosis" },
  { key: "ipd", label: "IPD Ward & Care Logs", actions: ["view", "admit", "discharge", "vitals", "care_log"], description: "Admissions, beds & 10-day nursing logs" },
  { key: "billing", label: "Billing & Payments", actions: ["view", "create", "discount", "refund"], description: "Invoices, A4/A5 PDF, payments & refunds" },
  { key: "finance", label: "Finance & Accounts", actions: ["view", "manage"], description: "Transactions ledger & chart of accounts" },
  { key: "hr", label: "Staff, HR & Leaves", actions: ["view", "manage", "payroll"], description: "Staff directory, shifts, leave approvals & payroll" },
  { key: "permissions", label: "Login & Page Permissions", actions: ["view", "manage"], description: "User logins, roles & page permission matrix" },
  { key: "audit", label: "Audit & Activity Logs", actions: ["view"], description: "Read-only audit trail, notes & user activity" }
];

function normalizeMap(raw: unknown): PermissionMap {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: PermissionMap = {};
  for (const [mod, actions] of Object.entries(raw as Record<string, unknown>)) {
    if (Array.isArray(actions)) {
      result[mod] = actions.filter((a): a is string => typeof a === "string");
    }
  }
  return result;
}

/**
 * Computes effective permissions using the approved RBAC formula:
 * Effective = (role.permissions + user.extra_permissions) - user.revoked_permissions
 */
export function computeEffectivePermissions(
  rolePerms: unknown,
  extraPerms: unknown,
  revokedPerms: unknown
): PermissionMap {
  const base = normalizeMap(rolePerms);
  const extra = normalizeMap(extraPerms);
  const revoked = normalizeMap(revokedPerms);

  const effective: PermissionMap = {};
  const modules = new Set([...Object.keys(base), ...Object.keys(extra)]);

  for (const mod of modules) {
    const allowed = new Set([...(base[mod] ?? []), ...(extra[mod] ?? [])]);
    for (const rev of revoked[mod] ?? []) {
      allowed.delete(rev);
    }
    if (allowed.size > 0) {
      effective[mod] = Array.from(allowed);
    }
  }
  return effective;
}

export function hasPermission(
  permissions: PermissionMap,
  moduleName: string,
  action = "view"
): boolean {
  if (permissions.all?.includes("*")) return true;
  const actions = permissions[moduleName] ?? [];
  return actions.includes("*") || actions.includes(action);
}

/**
 * Applies PDF hierarchy defaults when checking special pages like Audit Logs or Permissions,
 * while preserving explicit user-level revocations (`revoked_permissions`).
 */
export function hasEffectivePagePermission(
  permissions: PermissionMap,
  revokedPermissions: PermissionMap,
  tier: HierarchyTier,
  moduleName: string,
  action = "view"
): boolean {
  if (permissions.all?.includes("*")) return true;
  if (revokedPermissions[moduleName]?.includes(action) || revokedPermissions[moduleName]?.includes("*")) {
    return false;
  }
  if (hasPermission(permissions, moduleName, action)) return true;

  if (moduleName === "audit" && action === "view") {
    return tier !== "EMPLOYEE" && tier !== "DOCTOR_JUNIOR" && tier !== "DOCTOR_SENIOR" && tier !== "DOCTOR_CHIEF";
  }
  if (moduleName === "permissions") {
    if (action === "view" && (tier === "HOSPITAL_ADMIN" || tier === "HOSPITAL_OPS_MANAGER" || tier === "DEPT_HEAD" || tier === "MANAGER")) {
      return true;
    }
    // Only Super Admin manages ERP role/page permission overrides; Hospital Admin manages login accounts/designations via HR
  }
  return false;
}

const ROLE_CODE_TO_ACTOR: Record<string, ActorRole> = {
  SUPER_ADMIN: "Admin",
  HOSPITAL_ADMIN: "Admin",
  HOSPITAL_OPS_MANAGER: "Admin",
  MEDICAL_OPS_MANAGER: "Doctor",
  DEPT_HEAD: "Admin",
  MANAGER: "Admin",
  TEAM_LEADER: "Admin",
  SUPERVISOR: "Watchman",
  DOCTOR: "Doctor",
  NURSE: "Nurse",
  BILLING_STAFF: "Biller",
  RECEPTIONIST: "Receptionist",
  WATCHMAN: "Watchman",
  HR: "HR",
  ACCOUNTANT: "Accountant"
};

export function mapRoleCodeToActor(roleCode: string): ActorRole {
  return ROLE_CODE_TO_ACTOR[roleCode] ?? "System";
}
