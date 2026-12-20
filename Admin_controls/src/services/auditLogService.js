import { supabase, isSupabaseConfigured } from './supabase/client';
import { getCurrentUser } from './firebase/auth';
import { IAM_ROLES } from '../constants/permissions';
import { getAuditTimeMs } from '../utils/audit';

const GLOBAL_AUDIT_KEY = 'dr_abdul_global_audit_logs_v1';
const LOCAL_CRM_KEY = 'dr_abdul_crm_leads_v1';
const LOCAL_CONSULT_KEY = 'dr_abdul_consultations_v1';

function readJsonArray(key) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function generateNextAuditCode(list = []) {
  let maxNum = 1000;
  for (const item of list) {
    const m = String(item.auditCode || '').match(/^AUD-(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `AUD-${maxNum + 1}`;
}

/**
 * Record an audit log event (Login, Staff IAM, Lead, or Consultation)
 */
export async function recordActivityLog({
  entityType = 'auth_session',
  entityId = 'session',
  entityCode = '',
  action = 'Admin Login',
  summary = '',
  changes = [],
  actor = null,
}) {
  const current = actor || getCurrentUser();
  const actorId = current?.uid || current?.id || null;
  const actorEmail = current?.email || 'system';
  const actorName = current?.displayName || current?.fullName || actorEmail;
  const actorRole = current?.role || '';

  if (isSupabaseConfigured && supabase && actorId) {
    try {
      await supabase.from('record_audit_logs').insert({
        entity_type: entityType,
        entity_id: entityId,
        entity_code: entityCode,
        action,
        summary,
        changes,
        actor_id: actorId,
        actor_email: actorEmail,
        actor_name: actorName,
        actor_role: actorRole,
      });
    } catch (err) {
      console.warn('Supabase audit insert skipped:', err?.message || err);
    }
  }

  const existing = readJsonArray(GLOBAL_AUDIT_KEY);
  const entry = {
    id: `audit-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    auditCode: generateNextAuditCode(existing),
    entityType,
    entityId,
    entityCode,
    action,
    summary,
    changes,
    actorId,
    actorEmail,
    actorName,
    actorRole,
    timestamp: new Date().toISOString(),
  };
  try {
    localStorage.setItem(GLOBAL_AUDIT_KEY, JSON.stringify([entry, ...existing].slice(0, 500)));
  } catch (err) {
    console.warn('Failed to store audit entry locally:', err);
  }
  return entry;
}

/**
 * Role-scoped Log visibility:
 *  - super_admin -> ALL logs across super_admin, admin, senior, junior
 *  - admin       -> ALL logs except super_admin logs
 *  - senior_* / junior_* -> ONLY their own logs
 */
export async function getScopedActivityLogs(currentUser) {
  const user = currentUser || getCurrentUser();
  if (!user) return [];

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('record_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(500);
    if (error) throw new Error(error.message);
    return (data || []).map((a) => ({
      id: a.id,
      auditCode: a.audit_code,
      entityType: a.entity_type,
      entityId: a.entity_id,
      entityCode: a.entity_code || '',
      action: a.action,
      summary: a.summary || '',
      changes: Array.isArray(a.changes) ? a.changes : [],
      actorId: a.actor_id,
      actorEmail: a.actor_email,
      actorName: a.actor_name,
      actorRole: a.actor_role || '',
      timestamp: a.created_at,
    }));
  }

  const staffAccounts = readJsonArray('dr_abdul_iam_staff_v1');
  const roleByEmail = new Map(
    staffAccounts.map((s) => [String(s.email || '').toLowerCase(), s.role])
  );

  const resolveActorRole = (entry) => {
    if (entry.actorRole) return entry.actorRole;
    const em = String(entry.actorEmail || '').toLowerCase();
    return roleByEmail.get(em) || '';
  };

  const globalLogs = readJsonArray(GLOBAL_AUDIT_KEY).map((g) => ({
    ...g,
    actorRole: resolveActorRole(g),
  }));

  const leads = readJsonArray(LOCAL_CRM_KEY);
  const leadLogs = leads.flatMap((l) =>
    (Array.isArray(l.auditLog) ? l.auditLog : []).map((a) => ({
      ...a,
      entityType: 'patient_lead',
      entityId: l.id,
      entityCode: l.leadCode || '',
      entityName: l.name || '',
      actorRole: resolveActorRole(a),
    }))
  );

  const consultations = readJsonArray(LOCAL_CONSULT_KEY);
  const consultLogs = consultations.flatMap((c) =>
    (Array.isArray(c.auditLog) ? c.auditLog : []).map((a) => ({
      ...a,
      entityType: 'consultation',
      entityId: c.id,
      entityCode: c.consultationCode || '',
      entityName: c.name || '',
      actorRole: resolveActorRole(a),
    }))
  );

  // Merge and deduplicate by id/timestamp+action+code
  const combined = [...globalLogs, ...leadLogs, ...consultLogs];
  const seen = new Set();
  const deduped = [];
  for (const item of combined) {
    const key = item.id || `${item.entityCode}-${item.action}-${item.timestamp}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }

  const userEmailLower = String(user.email || '').toLowerCase();
  const filtered = deduped.filter((entry) => {
    if (user.role === IAM_ROLES.SUPER_ADMIN) {
      return true;
    }
    if (user.role === IAM_ROLES.ADMIN) {
      return entry.actorRole !== IAM_ROLES.SUPER_ADMIN;
    }
    // Senior & Junior roles see ONLY their own logs
    const entryEmail = String(entry.actorEmail || '').toLowerCase();
    return entry.actorId === user.uid || (userEmailLower && entryEmail === userEmailLower);
  });

  return filtered.sort((a, b) => getAuditTimeMs(b.timestamp) - getAuditTimeMs(a.timestamp));
}
