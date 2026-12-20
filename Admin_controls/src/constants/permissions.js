// Centralized 6-Tier IAM Roles & Granular Page/Action Permissions
// Matches PostgreSQL `public.permissions` table (PRM-1001 .. PRM-1022)

export const IAM_ROLES = {
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  SENIOR_PATIENT_LEAD: 'senior_patient_lead',
  JUNIOR_PATIENT_LEAD: 'junior_patient_lead',
  SENIOR_CONSULTATION: 'senior_consultation',
  JUNIOR_CONSULTATION: 'junior_consultation',
};

export const IAM_ROLE_LIST = [
  IAM_ROLES.SUPER_ADMIN,
  IAM_ROLES.ADMIN,
  IAM_ROLES.SENIOR_PATIENT_LEAD,
  IAM_ROLES.JUNIOR_PATIENT_LEAD,
  IAM_ROLES.SENIOR_CONSULTATION,
  IAM_ROLES.JUNIOR_CONSULTATION,
];

export const IAM_ROLE_LABELS = {
  [IAM_ROLES.SUPER_ADMIN]: 'SuperAdmin',
  [IAM_ROLES.ADMIN]: 'Admin',
  [IAM_ROLES.SENIOR_PATIENT_LEAD]: 'Senior Patient Lead',
  [IAM_ROLES.JUNIOR_PATIENT_LEAD]: 'Junior Patient Lead',
  [IAM_ROLES.SENIOR_CONSULTATION]: 'Senior Consultation',
  [IAM_ROLES.JUNIOR_CONSULTATION]: 'Junior Consultation',
};

export const PERMISSION_CATALOG = [
  { code: 'dashboard.view', permCode: 'PRM-1001', module: 'dashboard', action: 'view', label: 'View Dashboard', isSuperAdminOnly: false },
  { code: 'patient_leads.view', permCode: 'PRM-1002', module: 'patient_leads', action: 'view', label: 'View Patient Leads', isSuperAdminOnly: false },
  { code: 'patient_leads.create', permCode: 'PRM-1003', module: 'patient_leads', action: 'create', label: 'Add Patient Leads', isSuperAdminOnly: false },
  { code: 'patient_leads.edit', permCode: 'PRM-1004', module: 'patient_leads', action: 'edit', label: 'Edit Patient Leads', isSuperAdminOnly: false },
  { code: 'patient_leads.change_status', permCode: 'PRM-1005', module: 'patient_leads', action: 'change_status', label: 'Change Lead Status', isSuperAdminOnly: false },
  { code: 'patient_leads.log_followup', permCode: 'PRM-1006', module: 'patient_leads', action: 'log_followup', label: 'Log Follow-Ups', isSuperAdminOnly: false },
  { code: 'patient_leads.delete', permCode: 'PRM-1007', module: 'patient_leads', action: 'delete', label: 'Delete Patient Leads', isSuperAdminOnly: false },
  { code: 'patient_leads.export_csv', permCode: 'PRM-1008', module: 'patient_leads', action: 'export_csv', label: 'Export Leads CSV', isSuperAdminOnly: false },
  { code: 'patient_leads.view_audit', permCode: 'PRM-1009', module: 'patient_leads', action: 'view_audit', label: 'View Lead Edit History', isSuperAdminOnly: false },
  { code: 'consultations.view', permCode: 'PRM-1010', module: 'consultations', action: 'view', label: 'View Consultations', isSuperAdminOnly: false },
  { code: 'consultations.create', permCode: 'PRM-1011', module: 'consultations', action: 'create', label: 'Add Consultations', isSuperAdminOnly: false },
  { code: 'consultations.edit', permCode: 'PRM-1012', module: 'consultations', action: 'edit', label: 'Edit Consultations', isSuperAdminOnly: false },
  { code: 'consultations.change_status', permCode: 'PRM-1013', module: 'consultations', action: 'change_status', label: 'Change Consultation Status', isSuperAdminOnly: false },
  { code: 'consultations.delete', permCode: 'PRM-1014', module: 'consultations', action: 'delete', label: 'Delete Consultations', isSuperAdminOnly: false },
  { code: 'consultations.export_csv', permCode: 'PRM-1015', module: 'consultations', action: 'export_csv', label: 'Export Consultations CSV', isSuperAdminOnly: false },
  { code: 'consultations.view_audit', permCode: 'PRM-1016', module: 'consultations', action: 'view_audit', label: 'View Consultation Edit History', isSuperAdminOnly: false },
  { code: 'staff_iam.view', permCode: 'PRM-1017', module: 'staff_iam', action: 'view', label: 'View Staff Directory', isSuperAdminOnly: true },
  { code: 'staff_iam.create_junior_admin', permCode: 'PRM-1018', module: 'staff_iam', action: 'create_junior_admin', label: 'Create Senior / Junior Staff', isSuperAdminOnly: true },
  { code: 'staff_iam.manage_junior_perms', permCode: 'PRM-1019', module: 'staff_iam', action: 'manage_junior_perms', label: 'Manage Staff Permissions', isSuperAdminOnly: true },
  { code: 'staff_iam.create_admin', permCode: 'PRM-1020', module: 'staff_iam', action: 'create_admin', label: 'Create Admin', isSuperAdminOnly: true },
  { code: 'staff_iam.create_super_admin', permCode: 'PRM-1021', module: 'staff_iam', action: 'create_super_admin', label: 'Create SuperAdmin', isSuperAdminOnly: true },
  { code: 'staff_iam.manage_all_staff', permCode: 'PRM-1022', module: 'staff_iam', action: 'manage_all_staff', label: 'Manage All Staff & Roles', isSuperAdminOnly: true },
];

export const MODULE_LABELS = {
  dashboard: 'Dashboard',
  patient_leads: 'Patient Leads',
  consultations: 'Consultation',
  staff_iam: 'Staff & IAM Roles',
};

export const ALL_PERMISSION_CODES = PERMISSION_CATALOG.map((p) => p.code);

const JUNIOR_PATIENT_LEAD_CODES = new Set([
  'patient_leads.view',
  'patient_leads.create',
  'patient_leads.log_followup',
  'patient_leads.export_csv',
]);

const JUNIOR_CONSULTATION_CODES = new Set([
  'consultations.view',
  'consultations.create',
  'consultations.change_status',
  'consultations.export_csv',
]);

/**
 * Return ONLY the permission items applicable to the chosen IAM role
 * so the Staff & IAM modal displays role-specific actions instead of all actions.
 */
export function getAllowedCatalogForRole(targetRole, catalog = PERMISSION_CATALOG) {
  switch (targetRole) {
    case IAM_ROLES.SUPER_ADMIN:
      return catalog;
    case IAM_ROLES.ADMIN:
      return catalog.filter((p) => p.module !== 'staff_iam' && !p.isSuperAdminOnly);
    case IAM_ROLES.SENIOR_PATIENT_LEAD:
      return catalog.filter(
        (p) => p.module === 'patient_leads' && p.code !== 'patient_leads.delete'
      );
    case IAM_ROLES.JUNIOR_PATIENT_LEAD:
      return catalog.filter((p) => JUNIOR_PATIENT_LEAD_CODES.has(p.code));
    case IAM_ROLES.SENIOR_CONSULTATION:
      return catalog.filter(
        (p) => p.module === 'consultations' && p.code !== 'consultations.delete'
      );
    case IAM_ROLES.JUNIOR_CONSULTATION:
      return catalog.filter((p) => JUNIOR_CONSULTATION_CODES.has(p.code));
    default:
      return [];
  }
}

/**
 * Return the default pre-selected permission codes for the chosen IAM role.
 */
export function getDefaultPermissionsForRole(targetRole, catalog = PERMISSION_CATALOG) {
  return getAllowedCatalogForRole(targetRole, catalog).map((p) => p.code);
}

export function canAccessStaffIam(role) {
  return role === IAM_ROLES.SUPER_ADMIN || role === IAM_ROLES.ADMIN;
}

export function getCreatableRolesForActor(actorRole) {
  if (actorRole === IAM_ROLES.SUPER_ADMIN) {
    return IAM_ROLE_LIST;
  }
  if (actorRole === IAM_ROLES.ADMIN) {
    return IAM_ROLE_LIST.filter((r) => r !== IAM_ROLES.SUPER_ADMIN);
  }
  return [];
}

export function hasIamPermission(user, permCode) {
  if (!user) return false;
  if (user.role === IAM_ROLES.SUPER_ADMIN) return true;
  if (
    (user.role === IAM_ROLES.SENIOR_PATIENT_LEAD ||
      user.role === IAM_ROLES.JUNIOR_PATIENT_LEAD ||
      user.role === IAM_ROLES.SENIOR_CONSULTATION ||
      user.role === IAM_ROLES.JUNIOR_CONSULTATION) &&
    permCode?.endsWith('.delete')
  ) {
    return false;
  }
  if (user.role === IAM_ROLES.ADMIN && permCode?.startsWith('staff_iam.')) {
    return true;
  }
  const list = Array.isArray(user.permissions) ? user.permissions : [];
  return list.includes(permCode);
}

export function getRoleLabel(role) {
  return IAM_ROLE_LABELS[role] || role || 'Staff';
}

export function getDefaultHomeRouteForUser(user) {
  if (!user) return '/admin/login';
  return '/admin';
}
