import { supabase, isSupabaseConfigured } from './supabase/client';
import { getCurrentUser } from './firebase/auth';
import { IAM_ROLES } from '../constants/permissions';
import { recordActivityLog } from './auditLogService';

const LOCAL_APPROVALS_KEY = 'dr_abdul_approval_requests_v1';

export const APPROVAL_CATEGORIES = {
  STAFF_CREATION: 'staff_creation',
  CHANGE_ACTION: 'change_action',
};

export const APPROVAL_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
};

export const APPROVAL_REQUEST_TYPES = {
  ADD_STAFF: 'ADD_STAFF',
  REQUEST_DELETE: 'REQUEST_DELETE',
  REQUEST_EDIT: 'REQUEST_EDIT',
  REQUEST_STATUS_OVERRIDE: 'REQUEST_STATUS_OVERRIDE',
  REQUEST_OTHER: 'REQUEST_OTHER',
};

function readLocalRequests() {
  try {
    const raw = localStorage.getItem(LOCAL_APPROVALS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocalRequests(list) {
  try {
    localStorage.setItem(LOCAL_APPROVALS_KEY, JSON.stringify(list));
  } catch (err) {
    console.warn('Failed to store approval requests locally:', err);
  }
}

function generateRequestCode(existing = []) {
  let maxNum = 1000;
  for (const r of existing) {
    const m = String(r.requestCode || '').match(/^REQ-(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `REQ-${maxNum + 1}`;
}

function mapRequestRow(row) {
  return {
    id: row.id,
    requestCode: row.request_code,
    requestCategory: row.request_category,
    requestType: row.request_type,
    status: row.status,
    requestedBy: row.requested_by,
    requestedByEmail: row.requested_by_email,
    requestedByName: row.requested_by_name,
    requestedByRole: row.requested_by_role,
    targetEntityType: row.target_entity_type || '',
    targetEntityId: row.target_entity_id || '',
    targetCode: row.target_code || '',
    targetName: row.payload?.targetName || '',
    payload: row.payload || {},
    reason: row.reason || '',
    reviewedBy: row.reviewed_by || '',
    reviewedByEmail: row.reviewed_by_email || '',
    reviewedByName: row.reviewed_by_name || '',
    reviewNote: row.review_note || '',
    reviewedAt: row.reviewed_at || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/**
 * Fetch approval & change requests visible to the signed-in user:
 *  - super_admin -> ALL requests (staff_creation + change_action)
 *  - admin       -> change_action requests + their own submitted staff_creation requests
 *  - senior/jr   -> only their own submitted change_action requests
 */
export async function getApprovalRequests(currentUser) {
  const user = currentUser || getCurrentUser();
  if (!user) return [];

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('approval_requests')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data || []).map(mapRequestRow);
  }

  const all = readLocalRequests();
  const userEmail = String(user.email || '').toLowerCase();
  const filtered = all.filter((req) => {
    if (user.role === IAM_ROLES.SUPER_ADMIN) return true;
    if (user.role === IAM_ROLES.ADMIN) {
      return (
        req.requestCategory === 'change_action' ||
        req.requestedBy === user.uid ||
        String(req.requestedByEmail || '').toLowerCase() === userEmail
      );
    }
    return (
      req.requestedBy === user.uid ||
      String(req.requestedByEmail || '').toLowerCase() === userEmail
    );
  });

  return filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export async function getPendingApprovalsCount(currentUser) {
  const user = currentUser || getCurrentUser();
  if (!user) return 0;
  const list = await getApprovalRequests(user);
  if (user.role === IAM_ROLES.SUPER_ADMIN) {
    return list.filter((r) => r.status === 'PENDING').length;
  }
  if (user.role === IAM_ROLES.ADMIN) {
    return list.filter((r) => r.status === 'PENDING' && r.requestCategory === 'change_action').length;
  }
  return 0;
}

/**
 * Admin submits a Staff Account creation request for SuperAdmin approval
 */
export async function submitStaffApprovalRequest({ email, password, fullName, role, permissions = [] }) {
  const actor = getCurrentUser();
  if (!actor) throw new Error('Not authenticated.');

  const payload = {
    email: String(email || '').trim().toLowerCase(),
    password: String(password || ''),
    fullName: String(fullName || '').trim(),
    role,
    permissions,
  };
  const reason = `Admin ${actor.email} requested to add ${fullName} as ${role}.`;

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('approval_requests')
      .insert({
        request_category: 'staff_creation',
        request_type: `Create ${role}`,
        status: 'PENDING',
        requested_by: actor.uid,
        requested_by_email: actor.email,
        requested_by_name: actor.fullName || actor.displayName || actor.email,
        requested_by_role: actor.role,
        target_entity_type: 'staff_profile',
        target_code: payload.email,
        payload,
        reason,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    const mapped = mapRequestRow(data);
    await recordActivityLog({
      entityType: 'approval_request',
      entityId: mapped.id,
      entityCode: mapped.requestCode,
      action: 'Staff Requested',
      summary: reason,
      actor,
    });
    return mapped;
  }

  const existing = readLocalRequests();
  if (
    existing.some(
      (r) =>
        r.requestCategory === 'staff_creation' &&
        r.status === 'PENDING' &&
        String(r.payload?.email || '').toLowerCase() === payload.email
    )
  ) {
    throw new Error(`A pending request for "${payload.email}" already exists.`);
  }

  const now = new Date().toISOString();
  const requestCode = generateRequestCode(existing);
  const created = {
    id: `req-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    requestCode,
    requestCategory: 'staff_creation',
    requestType: `Create ${role}`,
    status: 'PENDING',
    requestedBy: actor.uid,
    requestedByEmail: actor.email,
    requestedByName: actor.fullName || actor.displayName || actor.email,
    requestedByRole: actor.role,
    targetEntityType: 'staff_profile',
    targetEntityId: '',
    targetCode: payload.email,
    payload,
    reason,
    reviewedBy: '',
    reviewedByEmail: '',
    reviewedByName: '',
    reviewNote: '',
    reviewedAt: '',
    createdAt: now,
    updatedAt: now,
  };
  writeLocalRequests([created, ...existing]);

  await recordActivityLog({
    entityType: 'approval_request',
    entityId: created.id,
    entityCode: requestCode,
    action: 'Staff Requested',
    summary: reason,
    actor,
  });

  return created;
}

/**
 * Senior / Junior staff submits a Change / Action request to Admin & SuperAdmin
 */
export async function submitChangeActionRequest({
  requestType,
  targetEntityType = 'patient_lead',
  targetEntityId = '',
  targetCode = '',
  targetName = '',
  reason,
}) {
  const actor = getCurrentUser();
  if (!actor) throw new Error('Not authenticated.');

  const cleanReason = String(reason || '').trim();
  if (cleanReason.length < 3) {
    throw new Error('Please describe what needs to be changed (at least 3 characters).');
  }

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('approval_requests')
      .insert({
        request_category: 'change_action',
        request_type: requestType || 'Change Request',
        status: 'PENDING',
        requested_by: actor.uid,
        requested_by_email: actor.email,
        requested_by_name: actor.fullName || actor.displayName || actor.email,
        requested_by_role: actor.role,
        target_entity_type: targetEntityType,
        target_entity_id: targetEntityId || null,
        target_code: String(targetCode || '').trim(),
        payload: {
          targetCode: String(targetCode || '').trim(),
          targetName: String(targetName || '').trim(),
        },
        reason: cleanReason,
      })
      .select()
      .single();
    if (error) throw new Error(error.message);
    const mapped = mapRequestRow(data);
    await recordActivityLog({
      entityType: 'approval_request',
      entityId: mapped.id,
      entityCode: mapped.requestCode,
      action: 'Change Requested',
      summary: `${requestType}${targetCode ? ` (${targetCode})` : ''}: ${cleanReason}`,
      actor,
    });
    return mapped;
  }

  const existing = readLocalRequests();
  const now = new Date().toISOString();
  const requestCode = generateRequestCode(existing);
  const created = {
    id: `req-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    requestCode,
    requestCategory: 'change_action',
    requestType: requestType || 'Change Request',
    status: 'PENDING',
    requestedBy: actor.uid,
    requestedByEmail: actor.email,
    requestedByName: actor.fullName || actor.displayName || actor.email,
    requestedByRole: actor.role,
    targetEntityType,
    targetEntityId,
    targetCode: String(targetCode || '').trim(),
    targetName: String(targetName || '').trim(),
    payload: {
      targetCode: String(targetCode || '').trim(),
      targetName: String(targetName || '').trim(),
    },
    reason: cleanReason,
    reviewedBy: '',
    reviewedByEmail: '',
    reviewedByName: '',
    reviewNote: '',
    reviewedAt: '',
    createdAt: now,
    updatedAt: now,
  };
  writeLocalRequests([created, ...existing]);

  await recordActivityLog({
    entityType: 'approval_request',
    entityId: created.id,
    entityCode: requestCode,
    action: 'Change Requested',
    summary: `${requestType}${targetCode ? ` (${targetCode})` : ''}: ${cleanReason}`,
    actor,
  });

  return created;
}

/**
 * Mark an approval/change request as APPROVED or REJECTED
 */
export async function updateApprovalRequestDecision(
  requestId,
  decision,
  reviewNote = ''
) {
  const actor = getCurrentUser();
  if (!actor) throw new Error('Not authenticated.');

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('approval_requests')
      .update({
        status: decision,
        reviewed_by: actor.uid,
        reviewed_by_email: actor.email,
        reviewed_by_name: actor.fullName || actor.displayName || actor.email,
        review_note: String(reviewNote || '').trim(),
        reviewed_at: new Date().toISOString(),
      })
      .eq('id', requestId)
      .select()
      .single();
    if (error) throw new Error(error.message);
    return mapRequestRow(data);
  }

  const existing = readLocalRequests();
  const now = new Date().toISOString();
  let updatedRow = null;

  const next = existing.map((r) => {
    if (r.id !== requestId) return r;
    updatedRow = {
      ...r,
      status: decision,
      reviewedBy: actor.uid,
      reviewedByEmail: actor.email,
      reviewedByName: actor.fullName || actor.displayName || actor.email,
      reviewNote: String(reviewNote || '').trim(),
      reviewedAt: now,
      updatedAt: now,
    };
    return updatedRow;
  });

  if (!updatedRow) throw new Error('Request not found.');
  writeLocalRequests(next);
  return updatedRow;
}
