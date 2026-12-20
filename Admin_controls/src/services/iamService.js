import { supabase, isSupabaseConfigured } from './supabase/client';
import {
  ALL_PERMISSION_CODES,
  getAllowedCatalogForRole,
  getCreatableRolesForActor,
  IAM_ROLES,
  PERMISSION_CATALOG,
} from '../constants/permissions';
import { getCurrentUser } from './firebase/auth';
import { recordActivityLog } from './auditLogService';
import {
  submitStaffApprovalRequest,
  updateApprovalRequestDecision,
} from './approvalService';

const LOCAL_STAFF_KEY = 'dr_abdul_iam_staff_v1';
const LOCAL_STAFF_SEEDED_KEY = 'dr_abdul_iam_staff_seeded_v1';

function getInitialStaffAccounts() {
  const now = new Date().toISOString();
  return [
    {
      id: 'staff-super-1',
      staffCode: 'ADM-1001',
      email: 'admin@gmail.com',
      password: 'admin777',
      fullName: 'Dr. Abdul Cader (SuperAdmin)',
      role: IAM_ROLES.SUPER_ADMIN,
      isActive: true,
      createdBy: null,
      createdByCode: 'SYSTEM',
      createdByEmail: 'system',
      permissions: ALL_PERMISSION_CODES,
      grantRecords: [],
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    },
  ];
}

export function readLocalStaffAccounts() {
  try {
    const raw = localStorage.getItem(LOCAL_STAFF_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local IAM staff:', err);
  }

  if (!localStorage.getItem(LOCAL_STAFF_SEEDED_KEY)) {
    const initial = getInitialStaffAccounts();
    writeLocalStaffAccounts(initial);
    return initial;
  }
  return getInitialStaffAccounts();
}

function writeLocalStaffAccounts(list) {
  try {
    localStorage.setItem(LOCAL_STAFF_KEY, JSON.stringify(list));
    localStorage.setItem(LOCAL_STAFF_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Failed to save local IAM staff:', err);
  }
}

function generateNextCode(list = [], field = 'staffCode', prefix = 'ADM-', start = 1000) {
  let maxNum = start;
  const regex = new RegExp(`^${prefix}(\\d+)$`);
  for (const item of list) {
    const match = String(item[field] || '').match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${maxNum + 1}`;
}

export function getStaffMode() {
  return isSupabaseConfigured ? 'supabase' : 'local';
}

export async function getPermissionCatalog() {
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('permissions')
      .select('code, perm_code, module, action, label, description, is_super_admin_only')
      .order('perm_code', { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      return data.map((row) => ({
        code: row.code,
        permCode: row.perm_code,
        module: row.module,
        action: row.action,
        label: row.label,
        description: row.description,
        isSuperAdminOnly: row.is_super_admin_only,
      }));
    }
  }
  return PERMISSION_CATALOG;
}

/**
 * SuperAdmin -> sees ALL staff details (SuperAdmins, Admins, Seniors, Juniors)
 * Admin      -> sees all EXCEPT SuperAdmin accounts
 * Senior/Jr  -> sees only self
 */
export async function getStaffDirectory() {
  const actor = getCurrentUser();
  if (!actor) return [];

  if (isSupabaseConfigured && supabase) {
    const { data: profiles, error } = await supabase
      .from('staff_profiles')
      .select('id, staff_code, email, full_name, role, is_active, created_by, last_login_at, created_at, updated_at')
      .order('staff_code', { ascending: true });
    if (error) throw new Error(error.message);

    const { data: grants, error: grantsErr } = await supabase
      .from('staff_permissions')
      .select('staff_id, permission_code, grant_code, granted_by, created_at');
    if (grantsErr) throw new Error(grantsErr.message);

    const byId = new Map((profiles || []).map((p) => [p.id, p]));
    return (profiles || [])
      .filter((p) => actor.role === IAM_ROLES.SUPER_ADMIN || p.role !== IAM_ROLES.SUPER_ADMIN)
      .map((p) => {
        const userGrants = (grants || []).filter((g) => g.staff_id === p.id);
        const creator = p.created_by ? byId.get(p.created_by) : null;
        return {
          id: p.id,
          staffCode: p.staff_code,
          email: p.email,
          fullName: p.full_name,
          role: p.role,
          isActive: p.is_active,
          createdBy: p.created_by,
          createdByCode: creator?.staff_code || (p.created_by ? 'Staff' : 'SYSTEM'),
          createdByEmail: creator?.email || '',
          permissions:
            p.role === IAM_ROLES.SUPER_ADMIN
              ? ALL_PERMISSION_CODES
              : userGrants.map((g) => g.permission_code),
          grantRecords: userGrants,
          lastLoginAt: p.last_login_at,
          createdAt: p.created_at,
          updatedAt: p.updated_at,
        };
      });
  }

  const all = readLocalStaffAccounts();
  if (actor.role === IAM_ROLES.SUPER_ADMIN) {
    return all;
  }
  if (actor.role === IAM_ROLES.ADMIN) {
    return all.filter((s) => s.role !== IAM_ROLES.SUPER_ADMIN);
  }
  return all.filter((s) => s.id === actor.uid);
}

/**
 * Provision a staff account directly (called by SuperAdmin directly OR after SuperAdmin approves an Admin's request)
 */
export async function activateApprovedStaffAccount(
  { email, password, fullName, role, permissions = [] },
  creatorOverride = null
) {
  const actor = getCurrentUser();
  if (!actor || actor.role !== IAM_ROLES.SUPER_ADMIN) {
    throw new Error('Only SuperAdmin can approve and activate new staff accounts.');
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  const cleanPassword = String(password || '');

  const allowedForTarget = new Set(
    getAllowedCatalogForRole(role, PERMISSION_CATALOG).map((p) => p.code)
  );
  const cleanPerms =
    role === IAM_ROLES.SUPER_ADMIN
      ? ALL_PERMISSION_CODES
      : permissions.filter((code) => allowedForTarget.has(code));

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.functions.invoke('manage-staff-user', {
      body: {
        email: cleanEmail,
        password: cleanPassword,
        fullName: cleanName,
        role,
        permissions: role === IAM_ROLES.SUPER_ADMIN ? [] : cleanPerms,
      },
    });
    if (error) throw new Error(error.message || 'Failed to create Supabase staff user.');
    if (data?.error) throw new Error(data.error);
    return data;
  }

  const existing = readLocalStaffAccounts();
  if (existing.some((s) => s.email.toLowerCase() === cleanEmail)) {
    throw new Error(`An account with email "${cleanEmail}" already exists.`);
  }

  const now = new Date().toISOString();
  const staffCode = generateNextCode(existing, 'staffCode', 'ADM-', 1000);

  const existingGrants = existing.flatMap((s) => s.grantRecords || []);
  let grantSeq = 1000;
  for (const g of existingGrants) {
    const m = String(g.grantCode || '').match(/^GRN-(\d+)$/);
    if (m) grantSeq = Math.max(grantSeq, parseInt(m[1], 10));
  }
  const grantRecords =
    role === IAM_ROLES.SUPER_ADMIN
      ? []
      : cleanPerms.map((code) => ({
          grantCode: `GRN-${++grantSeq}`,
          permissionCode: code,
          grantedBy: actor.uid,
          createdAt: now,
        }));

  const newStaff = {
    id: `staff-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    staffCode,
    email: cleanEmail,
    password: cleanPassword,
    fullName: cleanName,
    role,
    isActive: true,
    createdBy: creatorOverride?.uid || actor.uid,
    createdByCode: creatorOverride?.staffCode || actor.staffCode || 'ADM-1001',
    createdByEmail: creatorOverride?.email || actor.email,
    permissions: cleanPerms,
    grantRecords,
    lastLoginAt: null,
    createdAt: now,
    updatedAt: now,
  };

  writeLocalStaffAccounts([...existing, newStaff]);

  await recordActivityLog({
    entityType: 'staff_profile',
    entityId: newStaff.id,
    entityCode: staffCode,
    action: 'Staff Created',
    summary: `Created ${role} "${cleanName}" (${staffCode}) with ${cleanPerms.length} permission(s).`,
    actor,
  });

  return { profile: newStaff, permissions: cleanPerms };
}

/**
 * Create a staff account:
 *  - SuperAdmin -> activates immediately
 *  - Admin      -> submits PENDING approval request to SuperAdmin
 */
export async function createStaffAccount({ email, password, fullName, role, permissions = [] }) {
  const actor = getCurrentUser();
  if (!actor) throw new Error('You must be signed in.');

  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanName = String(fullName || '').trim();
  const cleanPassword = String(password || '');

  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (cleanName.length < 2) {
    throw new Error('Full name must be at least 2 characters.');
  }
  if (cleanPassword.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const creatable = getCreatableRolesForActor(actor.role);
  if (!creatable.includes(role)) {
    throw new Error(`Your role (${actor.role}) is not allowed to create "${role}".`);
  }

  const allowedForTarget = new Set(
    getAllowedCatalogForRole(role, PERMISSION_CATALOG).map((p) => p.code)
  );
  const cleanPerms =
    role === IAM_ROLES.SUPER_ADMIN
      ? ALL_PERMISSION_CODES
      : permissions.filter((code) => allowedForTarget.has(code));

  if (actor.role === IAM_ROLES.ADMIN) {
    const existingLocal = readLocalStaffAccounts();
    if (!isSupabaseConfigured && existingLocal.some((s) => s.email.toLowerCase() === cleanEmail)) {
      throw new Error(`An account with email "${cleanEmail}" already exists.`);
    }
    const req = await submitStaffApprovalRequest({
      email: cleanEmail,
      password: cleanPassword,
      fullName: cleanName,
      role,
      permissions: cleanPerms,
    });
    return { pendingApproval: true, request: req };
  }

  return activateApprovedStaffAccount({
    email: cleanEmail,
    password: cleanPassword,
    fullName: cleanName,
    role,
    permissions: cleanPerms,
  });
}

export async function approveOrRejectStaffRequest(request, decision, reviewNote = '') {
  const actor = getCurrentUser();
  if (!actor || actor.role !== IAM_ROLES.SUPER_ADMIN) {
    throw new Error('Only SuperAdmin can approve or reject staff requests.');
  }

  if (decision === 'APPROVED') {
    const created = await activateApprovedStaffAccount(request.payload, {
      uid: request.requestedBy,
      email: request.requestedByEmail,
      staffCode: request.requestedByEmail,
    });
    const updatedReq = await updateApprovalRequestDecision(
      request.id,
      'APPROVED',
      reviewNote || `Approved and activated as ${created?.profile?.staffCode || 'Staff'}`
    );
    await recordActivityLog({
      entityType: 'approval_request',
      entityId: request.id,
      entityCode: request.requestCode,
      action: 'Staff Approved',
      summary: `Approved ${request.payload?.fullName} (${request.payload?.role}) requested by ${request.requestedByEmail}.`,
      actor,
    });
    return { request: updatedReq, created };
  }

  const rejectedReq = await updateApprovalRequestDecision(request.id, 'REJECTED', reviewNote);
  await recordActivityLog({
    entityType: 'approval_request',
    entityId: request.id,
    entityCode: request.requestCode,
    action: 'Staff Rejected',
    summary: `Rejected ${request.payload?.fullName} (${request.payload?.role}) requested by ${request.requestedByEmail}.`,
    actor,
  });
  return { request: rejectedReq };
}

export async function updateStaffPermissionsAndStatus(targetId, { isActive, permissions }) {
  const actor = getCurrentUser();
  if (!actor) throw new Error('Not authenticated.');

  if (actor.role !== IAM_ROLES.SUPER_ADMIN && actor.role !== IAM_ROLES.ADMIN) {
    throw new Error('Permission denied.');
  }

  if (isSupabaseConfigured && supabase) {
    const { data: target, error: fetchErr } = await supabase
      .from('staff_profiles')
      .select('id, staff_code, full_name, role, is_active')
      .eq('id', targetId)
      .single();
    if (fetchErr || !target) throw new Error('Staff account not found.');

    if (actor.role === IAM_ROLES.ADMIN && target.role === IAM_ROLES.SUPER_ADMIN) {
      throw new Error('Admin cannot modify a SuperAdmin account.');
    }

    if (typeof isActive === 'boolean') {
      const { error: updErr } = await supabase
        .from('staff_profiles')
        .update({ is_active: isActive, updated_by: actor.uid })
        .eq('id', targetId);
      if (updErr) throw new Error(updErr.message);

      await recordActivityLog({
        entityType: 'staff_profile',
        entityId: targetId,
        entityCode: target.staff_code,
        action: 'Staff Updated',
        summary: `${target.full_name} marked ${isActive ? 'Active' : 'Inactive'}.`,
        actor,
      });
    }

    if (Array.isArray(permissions) && target.role !== IAM_ROLES.SUPER_ADMIN) {
      const allowedSet = new Set(
        getAllowedCatalogForRole(target.role, PERMISSION_CATALOG).map((p) => p.code)
      );
      const filteredPerms = permissions.filter((c) => allowedSet.has(c));

      const { error: delErr } = await supabase
        .from('staff_permissions')
        .delete()
        .eq('staff_id', targetId);
      if (delErr) throw new Error(delErr.message);

      if (filteredPerms.length > 0) {
        const rows = filteredPerms.map((code) => ({
          staff_id: targetId,
          permission_code: code,
          granted_by: actor.uid,
        }));
        const { error: insErr } = await supabase.from('staff_permissions').insert(rows);
        if (insErr) throw new Error(insErr.message);
      }

      await recordActivityLog({
        entityType: 'staff_profile',
        entityId: targetId,
        entityCode: target.staff_code,
        action: 'Permissions Updated',
        summary: `Updated ${filteredPerms.length} permission(s) for ${target.full_name} (${target.staff_code}).`,
        actor,
      });
    }
    return true;
  }

  const all = readLocalStaffAccounts();
  const target = all.find((s) => s.id === targetId);
  if (!target) throw new Error('Staff account not found.');

  if (actor.role === IAM_ROLES.ADMIN && target.role === IAM_ROLES.SUPER_ADMIN) {
    throw new Error('Admin cannot modify a SuperAdmin account.');
  }

  if (target.id === actor.uid && isActive === false) {
    throw new Error('You cannot deactivate your own active account.');
  }

  const allowedSet = new Set(
    getAllowedCatalogForRole(target.role, PERMISSION_CATALOG).map((p) => p.code)
  );
  const now = new Date().toISOString();

  const nextAll = all.map((s) => {
    if (s.id !== targetId) return s;
    const nextPerms =
      s.role === IAM_ROLES.SUPER_ADMIN
        ? ALL_PERMISSION_CODES
        : Array.isArray(permissions)
          ? permissions.filter((c) => allowedSet.has(c))
          : s.permissions;
    return {
      ...s,
      isActive: typeof isActive === 'boolean' ? isActive : s.isActive,
      permissions: nextPerms,
      updatedAt: now,
    };
  });

  writeLocalStaffAccounts(nextAll);

  await recordActivityLog({
    entityType: 'staff_profile',
    entityId: target.id,
    entityCode: target.staffCode,
    action: typeof isActive === 'boolean' ? 'Staff Updated' : 'Permissions Updated',
    summary:
      typeof isActive === 'boolean'
        ? `${target.fullName} (${target.staffCode}) marked ${isActive ? 'Active' : 'Inactive'}.`
        : `Updated permissions for ${target.fullName} (${target.staffCode}).`,
    actor,
  });

  return true;
}
