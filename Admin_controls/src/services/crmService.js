import { getCurrentUser } from './firebase/auth';
import { supabase, isSupabaseConfigured } from './supabase/client';
import { recordActivityLog } from './auditLogService';
import { CRM_LEAD_STATUS, getCrmStatusLabel } from '../constants/crm';
import { getInitialCrmSampleData } from '../data/crmSampleData';
import { getTodayString } from '../utils/date';
import { validateCrmLeadForm } from '../utils/crmValidation';

const LOCAL_STORAGE_KEY = 'dr_abdul_crm_leads_v1';
const LOCAL_SEEDED_KEY = 'dr_abdul_crm_seeded_v1';
const LOCAL_TODAY_NEW_SEEDED_KEY = 'dr_abdul_crm_today_new_v3';

export function getCrmStorageMode() {
  return isSupabaseConfigured ? 'supabase' : 'local';
}

function mapAuditRow(a) {
  return {
    id: a.id,
    auditCode: a.audit_code,
    action: a.action,
    timestamp: a.created_at,
    actorName: a.actor_name,
    actorEmail: a.actor_email,
    changes: Array.isArray(a.changes) ? a.changes : [],
    summary: a.summary || '',
  };
}

function mapFollowUpRow(f) {
  return {
    id: f.id,
    followupCode: f.followup_code,
    date: f.follow_up_date,
    channel: f.contacted_channel,
    note: f.outcome_note,
    status: f.resulting_status,
    nextFollowUpDate: f.next_follow_up_date || '',
    nextFollowUpTime: f.next_follow_up_time || '',
    updatedBy: f.logged_by_name,
    updatedByEmail: f.logged_by_email,
    timestamp: f.created_at,
  };
}

function mapLeadRowFromDb(row, followUps = [], audits = []) {
  return {
    id: row.id,
    leadCode: row.lead_code,
    patientId: row.patient_id,
    patientCode: row.patient_code,
    name: row.name,
    dateOfBirth: row.date_of_birth || '',
    gender: row.gender || '',
    nativePlace: row.native_place || '',
    phone: row.phone,
    alternatePhone: row.alternate_phone || '',
    email: row.email || '',
    sourceChannel: row.source_channel,
    leadStatus: row.lead_status,
    priority: row.priority,
    leadDate: row.lead_date,
    followUpDate: row.follow_up_date || '',
    followUpTime: row.follow_up_time || '',
    followUpNotes: row.follow_up_notes || '',
    condition: row.condition || '',
    inquiryType: row.inquiry_type || 'Clinic Visit',
    doctor: row.doctor || 'Dr. Abdul Cader',
    assignedTo: row.assigned_to || 'Front Desk',
    estimatedValue: row.estimated_value || '',
    notes: row.notes || '',
    createdBy: row.created_by_name || row.created_by_email || 'Admin',
    createdByEmail: row.created_by_email || 'Admin',
    updatedBy: row.updated_by_name || row.updated_by_email || 'Admin',
    updatedByEmail: row.updated_by_email || row.created_by_email || 'Admin',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    followUpHistory: followUps.map(mapFollowUpRow),
    auditLog: audits.map(mapAuditRow),
  };
}

/**
 * Resolve the admin email & actor label for audit fields (createdBy / updatedBy)
 */
export function resolveActorInfo(explicitActor, explicitEmail) {
  const currentUser = getCurrentUser();
  const email =
    (explicitEmail && String(explicitEmail).trim()) ||
    currentUser?.email ||
    '';
  const name =
    (explicitActor && String(explicitActor).trim()) ||
    currentUser?.displayName ||
    email ||
    'Admin';

  return {
    name,
    email: email || name,
  };
}

export function formatActorDisplay(name, email) {
  const cleanEmail = (email || '').trim();
  const cleanName = (name || '').trim();
  if (cleanEmail && cleanName && cleanEmail.toLowerCase() !== cleanName.toLowerCase()) {
    return `${cleanEmail} (${cleanName})`;
  }
  return cleanEmail || cleanName || 'Admin';
}

function getTimeMs(val) {
  if (!val) return 0;
  if (val.toMillis) return val.toMillis();
  if (val.toDate) return val.toDate().getTime();
  const t = new Date(val).getTime();
  return isNaN(t) ? 0 : t;
}

function getLeadSortTier(lead, today) {
  const isNewStatus = lead.leadStatus === CRM_LEAD_STATUS.NEW_LEAD;
  const isToday = lead.leadDate === today;
  const isClosed =
    lead.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
    lead.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
    lead.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;

  if (isToday && isNewStatus) return 0;
  if (isNewStatus) return 1;
  if (isToday && !isClosed) return 2;
  if (!isClosed) return 3;
  return 4;
}

export function sortLeadsWithNewOnTop(list = []) {
  const today = getTodayString();
  return [...list].sort((a, b) => {
    const tierDiff = getLeadSortTier(a, today) - getLeadSortTier(b, today);
    if (tierDiff !== 0) return tierDiff;
    const tDiff = getTimeMs(b.createdAt) - getTimeMs(a.createdAt);
    if (tDiff !== 0) return tDiff;
    return (b.leadCode || '').localeCompare(a.leadCode || '');
  });
}

function sortLeadsDesc(list) {
  return sortLeadsWithNewOnTop(list);
}

function readAllLocalLeads() {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        // Normalize any legacy sample records that used removed channels, statuses, assignedTo, or age instead of DOB
        let changed = false;
        const sampleDobMap = new Map(
          getInitialCrmSampleData().map((s) => [s.id, s.dateOfBirth])
        );
        const normalized = parsed.map((item) => {
          let next = { ...item };
          if (!next.dateOfBirth && sampleDobMap.has(next.id)) {
            changed = true;
            next.dateOfBirth = sampleDobMap.get(next.id);
          }
          if (next.sourceChannel === 'Install' || next.sourceChannel === 'Website') {
            changed = true;
            next.sourceChannel = 'Instagram';
          }
          if (next.sourceChannel === 'Referral' || next.sourceChannel === 'Walk-In') {
            changed = true;
            next.sourceChannel = 'Call';
          }
          if (next.leadStatus === 'CONTACTED') {
            changed = true;
            next.leadStatus = CRM_LEAD_STATUS.RNR;
          }
          if (!next.doctor) {
            changed = true;
            next.doctor = 'Dr. Abdul Cader';
          }
          if (next.assignedTo === 'Dr. Abdul') {
            changed = true;
            next.assignedTo = 'Front Desk';
          }
          return next;
        });
        if (!localStorage.getItem(LOCAL_TODAY_NEW_SEEDED_KEY)) {
          const freshSamples = getInitialCrmSampleData().filter(
            (s) => s.id === 'crm-sample-11' || s.id === 'crm-sample-12' || s.id === 'crm-sample-13'
          );
          const existingIds = new Set(normalized.map((item) => item.id));
          const existingPhones = new Set(normalized.map((item) => (item.phone || '').trim()));
          const toAdd = freshSamples.filter(
            (s) => !existingIds.has(s.id) && !existingPhones.has((s.phone || '').trim())
          );
          if (toAdd.length > 0) {
            normalized.unshift(...toAdd);
            changed = true;
          }
          localStorage.setItem(LOCAL_TODAY_NEW_SEEDED_KEY, 'true');
        }
        if (changed) writeLocalLeads(normalized);
        return normalized;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local CRM leads:', err);
  }

  const seeded = localStorage.getItem(LOCAL_SEEDED_KEY);
  if (!seeded) {
    const initial = getInitialCrmSampleData();
    writeLocalLeads(initial);
    localStorage.setItem(LOCAL_SEEDED_KEY, 'true');
    localStorage.setItem(LOCAL_TODAY_NEW_SEEDED_KEY, 'true');
    return initial;
  }
  return [];
}

function readLocalLeads() {
  return readAllLocalLeads().filter((l) => !l.isDeleted);
}

function writeLocalLeads(leads) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(leads));
    localStorage.setItem(LOCAL_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Failed to save local CRM leads:', err);
  }
}

function generateSequentialCode(existingLeads = [], field, prefix, start = 1000) {
  let maxNum = start;
  const regex = new RegExp(`^${prefix}(\\d+)$`);
  for (const l of existingLeads) {
    const match = String(l[field] || '').match(regex);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}${maxNum + 1}`;
}

function generateLeadCode(existingLeads = []) {
  return generateSequentialCode(existingLeads, 'leadCode', 'CRM-', 1000);
}

function sanitizeLeadPayload(formData) {
  const today = getTodayString();

  return {
    name: (formData.name || '').trim(),
    dateOfBirth: (formData.dateOfBirth || '').trim(),
    gender: formData.gender || '',
    nativePlace: (formData.nativePlace || '').trim(),
    phone: (formData.phone || '').trim(),
    alternatePhone: (formData.alternatePhone || '').trim(),
    email: (formData.email || '').trim(),
    sourceChannel: formData.sourceChannel || 'Call',
    leadStatus: formData.leadStatus || CRM_LEAD_STATUS.NEW_LEAD,
    leadDate: formData.leadDate || today,
    followUpDate: formData.followUpDate || '',
    followUpTime: (formData.followUpTime || '').trim(),
    followUpNotes: (formData.followUpNotes || '').trim(),
    condition: (formData.condition || '').trim(),
    inquiryType: formData.inquiryType || 'Clinic Visit',
    doctor: (formData.doctor || 'Dr. Abdul Cader').trim(),
    assignedTo: formData.assignedTo || 'Front Desk',
    estimatedValue: (formData.estimatedValue || '').trim(),
    notes: (formData.notes || '').trim(),
  };
}

/**
 * Fetch all CRM leads from static/localStorage storage
 */
const TRACKED_AUDIT_FIELDS = [
  { key: 'name', label: 'Full Name' },
  { key: 'dateOfBirth', label: 'Date of Birth' },
  { key: 'gender', label: 'Gender' },
  { key: 'nativePlace', label: 'Native Place' },
  { key: 'phone', label: 'Phone' },
  { key: 'alternatePhone', label: 'Alternate Phone' },
  { key: 'email', label: 'Email' },
  { key: 'sourceChannel', label: 'Filled Via' },
  { key: 'leadStatus', label: 'Lead Status' },
  { key: 'leadDate', label: 'Lead Date' },
  { key: 'followUpDate', label: 'Follow-Up Date' },
  { key: 'followUpTime', label: 'Follow-Up Time' },
  { key: 'followUpNotes', label: 'Follow-Up Note' },
  { key: 'condition', label: 'Condition / Service' },
  { key: 'inquiryType', label: 'Inquiry Type' },
  { key: 'doctor', label: 'Doctor' },
  { key: 'assignedTo', label: 'Assigned By' },
  { key: 'estimatedValue', label: 'Estimated Value' },
  { key: 'notes', label: 'Admin Notes' },
];

function formatAuditValue(key, value) {
  if (value === undefined || value === null || String(value).trim() === '') return 'Empty';
  if (key === 'leadStatus') return getCrmStatusLabel(value);
  return String(value).trim();
}

function computeFieldChanges(before = {}, after = {}) {
  const changes = [];
  for (const { key, label } of TRACKED_AUDIT_FIELDS) {
    if (!(key in after)) continue;
    const prevRaw = before[key] ?? '';
    const nextRaw = after[key] ?? '';
    const prevStr = String(prevRaw).trim();
    const nextStr = String(nextRaw).trim();
    if (prevStr !== nextStr) {
      changes.push({
        field: key,
        label,
        from: formatAuditValue(key, prevRaw),
        to: formatAuditValue(key, nextRaw),
      });
    }
  }
  return changes;
}

function createAuditEntry({ action, actor, timestamp, changes = [], summary = '' }) {
  return {
    id: `audit-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    action,
    timestamp: timestamp || new Date().toISOString(),
    actorName: actor?.name || 'Admin',
    actorEmail: actor?.email || actor?.name || 'Admin',
    changes,
    summary,
  };
}

/**
 * Return chronological (newest-first) audit entries for a lead,
 * synthesizing baseline created/follow-up entries for pre-existing sample leads.
 */
export function buildEffectiveAuditLog(lead) {
  if (!lead) return [];
  const stored = Array.isArray(lead.auditLog) ? [...lead.auditLog] : [];
  if (stored.length > 0) {
    return stored.sort((a, b) => getTimeMs(b.timestamp) - getTimeMs(a.timestamp));
  }

  const fallback = [];
  const hasDifferentUpdater =
    lead.updatedAt &&
    lead.createdAt &&
    Math.abs(getTimeMs(lead.updatedAt) - getTimeMs(lead.createdAt)) > 1000;

  if (hasDifferentUpdater || (lead.updatedByEmail && lead.updatedByEmail !== lead.createdByEmail)) {
    fallback.push({
      id: `audit-upd-${lead.id}`,
      action: 'Record Updated',
      timestamp: lead.updatedAt || lead.createdAt,
      actorName: lead.updatedBy || lead.createdBy || 'Admin',
      actorEmail: lead.updatedByEmail || lead.createdByEmail || lead.updatedBy || 'Admin',
      changes: [
        {
          field: 'leadStatus',
          label: 'Current Status',
          from: '—',
          to: getCrmStatusLabel(lead.leadStatus),
        },
      ],
      summary: lead.followUpNotes || 'Updated lead record',
    });
  }

  if (Array.isArray(lead.followUpHistory)) {
    lead.followUpHistory.forEach((h, idx) => {
      fallback.push({
        id: `audit-fu-${lead.id}-${idx}`,
        action: 'Follow-Up / Activity',
        timestamp: h.timestamp || h.date || lead.updatedAt || lead.createdAt,
        actorName: h.updatedBy || lead.updatedBy || lead.createdBy || 'Admin',
        actorEmail: h.updatedByEmail || lead.updatedByEmail || lead.createdByEmail || 'Admin',
        changes: [
          {
            field: 'leadStatus',
            label: 'Status',
            from: '—',
            to: getCrmStatusLabel(h.status),
          },
        ],
        summary: `${h.channel || 'Call'}: ${h.note || ''}`,
      });
    });
  }

  fallback.push({
    id: `audit-create-${lead.id}`,
    action: 'Lead Created',
    timestamp: lead.createdAt || lead.leadDate,
    actorName: lead.createdBy || 'Admin',
    actorEmail: lead.createdByEmail || lead.createdBy || 'Admin',
    changes: [],
    summary: `Lead ${lead.leadCode || ''} added via ${lead.sourceChannel || 'Call'}.`,
  });

  return fallback.sort((a, b) => getTimeMs(b.timestamp) - getTimeMs(a.timestamp));
}

export async function getCrmLeads() {
  if (isSupabaseConfigured && supabase) {
    const { data: rows, error } = await supabase
      .from('v_patient_leads_full')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);

    const leadIds = (rows || []).map((r) => r.id);
    if (leadIds.length === 0) return [];

    const [{ data: fuRows }, { data: auditRows }] = await Promise.all([
      supabase
        .from('lead_follow_ups')
        .select('*')
        .in('lead_id', leadIds)
        .order('created_at', { ascending: false }),
      supabase
        .from('record_audit_logs')
        .select('*')
        .eq('entity_type', 'patient_lead')
        .in('entity_id', leadIds)
        .order('created_at', { ascending: false }),
    ]);

    const fuByLead = new Map();
    for (const f of fuRows || []) {
      if (!fuByLead.has(f.lead_id)) fuByLead.set(f.lead_id, []);
      fuByLead.get(f.lead_id).push(f);
    }

    const auditByLead = new Map();
    for (const a of auditRows || []) {
      if (!auditByLead.has(a.entity_id)) auditByLead.set(a.entity_id, []);
      auditByLead.get(a.entity_id).push(a);
    }

    const mapped = (rows || []).map((row) =>
      mapLeadRowFromDb(row, fuByLead.get(row.id) || [], auditByLead.get(row.id) || [])
    );
    return sortLeadsDesc(mapped);
  }
  return sortLeadsDesc(readLocalLeads());
}

/**
 * Get a single lead by ID
 */
export async function getCrmLeadById(id) {
  if (!id) return null;
  if (isSupabaseConfigured && supabase) {
    const { data: row, error } = await supabase
      .from('v_patient_leads_full')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!row) return null;
    const [{ data: fuRows }, { data: auditRows }] = await Promise.all([
      supabase.from('lead_follow_ups').select('*').eq('lead_id', id).order('created_at', { ascending: false }),
      supabase
        .from('record_audit_logs')
        .select('*')
        .eq('entity_type', 'patient_lead')
        .eq('entity_id', id)
        .order('created_at', { ascending: false }),
    ]);
    return mapLeadRowFromDb(row, fuRows || [], auditRows || []);
  }
  const local = readLocalLeads();
  return local.find((l) => l.id === id) || null;
}

/**
 * Create a new CRM lead with createdBy/createdByEmail & updatedBy/updatedByEmail audit tracking
 */
export async function createCrmLead(formData, actorName, actorEmail) {
  const clean = sanitizeLeadPayload(formData);
  if (isSupabaseConfigured && supabase) {
    const errs = validateCrmLeadForm(clean, { existingLeads: [], today: getTodayString() });
    const firstErrKey = Object.keys(errs)[0];
    if (firstErrKey) throw new Error(errs[firstErrKey]);

    const { data, error } = await supabase.rpc('create_patient_lead_tx', {
      p_payload: { ...clean, actorName: actorName || formData.actorName || '' },
    });
    if (error) throw new Error(error.message);
    return getCrmLeadById(data.id);
  }

  const existingAll = readAllLocalLeads();
  const existing = existingAll.filter((l) => !l.isDeleted);
  const errs = validateCrmLeadForm(clean, {
    existingLeads: existing,
    today: getTodayString(),
  });
  const firstErrKey = Object.keys(errs)[0];
  if (firstErrKey) throw new Error(errs[firstErrKey]);

  const actor = resolveActorInfo(actorName || formData.actorName, actorEmail || formData.actorEmail);
  const leadCode = formData.leadCode || generateLeadCode(existingAll);
  const patientCode = generateSequentialCode(existingAll, 'patientCode', 'PAT-', 1000);
  const followupCode = `FUP-${1001 + existingAll.length}`;
  const nowIso = new Date().toISOString();

  const initialHistory = Array.isArray(formData.followUpHistory)
    ? formData.followUpHistory
    : [
        {
          followupCode,
          date: clean.leadDate,
          channel: clean.sourceChannel,
          note:
            clean.followUpNotes ||
            clean.notes ||
            `Lead added via ${clean.sourceChannel}`,
          status: clean.leadStatus,
          updatedBy: actor.name,
          updatedByEmail: actor.email,
        },
      ];

  const baseRecord = {
    ...clean,
    leadCode,
    patientCode,
    createdBy: actor.name,
    createdByEmail: actor.email,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    followUpHistory: initialHistory,
    auditLog: [
      createAuditEntry({
        action: 'Lead Created',
        actor,
        timestamp: nowIso,
        summary: `Lead ${leadCode} (${patientCode}) created via ${clean.sourceChannel} (Status: ${getCrmStatusLabel(clean.leadStatus)}).`,
      }),
    ],
  };

  const localCreated = {
    id: `crm-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ...baseRecord,
    isDeleted: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  writeLocalLeads([localCreated, ...existingAll]);
  return localCreated;
}

/**
 * Update an existing CRM lead and record updatedBy & updatedByEmail
 */
export async function updateCrmLead(id, formData, actorName, actorEmail) {
  if (!id) throw new Error('Lead ID is required.');
  const clean = sanitizeLeadPayload(formData);
  if (isSupabaseConfigured && supabase) {
    const errs = validateCrmLeadForm(clean, {
      existingLeads: [],
      excludeLeadId: id,
      today: getTodayString(),
    });
    const firstErrKey = Object.keys(errs)[0];
    if (firstErrKey) throw new Error(errs[firstErrKey]);

    const { error } = await supabase.rpc('update_patient_lead_tx', {
      p_lead_id: id,
      p_payload: { ...clean, actorName: actorName || formData.actorName || '' },
    });
    if (error) throw new Error(error.message);
    return getCrmLeadById(id);
  }

  const existingAll = readAllLocalLeads();
  const existing = existingAll.filter((l) => !l.isDeleted);
  const errs = validateCrmLeadForm(clean, {
    existingLeads: existing,
    excludeLeadId: id,
    today: getTodayString(),
  });
  const firstErrKey = Object.keys(errs)[0];
  if (firstErrKey) throw new Error(errs[firstErrKey]);

  const actor = resolveActorInfo(actorName || formData.actorName, actorEmail || formData.actorEmail);
  const nowIso = new Date().toISOString();
  const current = existingAll.find((l) => l.id === id) || {};

  const updatedFields = {
    ...clean,
    leadCode: formData.leadCode || current.leadCode || 'CRM-1000',
    patientCode: current.patientCode || formData.patientCode || 'PAT-1000',
    createdBy: current.createdBy || formData.createdBy || actor.name,
    createdByEmail: current.createdByEmail || formData.createdByEmail || actor.email,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    followUpHistory: Array.isArray(formData.followUpHistory)
      ? formData.followUpHistory
      : current.followUpHistory || [],
  };

  const changes = computeFieldChanges(current, updatedFields);
  const previousAudit = buildEffectiveAuditLog(current);
  const newAudit = createAuditEntry({
    action:
      changes.length === 1 && changes[0].field === 'leadStatus'
        ? 'Status Changed'
        : 'Lead Edited',
    actor,
    timestamp: nowIso,
    changes,
    summary:
      changes.length > 0
        ? `Updated ${changes.length} field(s)`
        : 'Saved lead record',
  });

  const merged = {
    ...current,
    ...updatedFields,
    id,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };
  writeLocalLeads(existingAll.map((l) => (l.id === id ? merged : l)));
  return merged;
}

export function computeAutoFollowUpAfterHours(hours = 2) {
  const target = new Date(Date.now() + hours * 60 * 60 * 1000);
  const y = target.getFullYear();
  const m = String(target.getMonth() + 1).padStart(2, '0');
  const d = String(target.getDate()).padStart(2, '0');
  const followUpDate = `${y}-${m}-${d}`;
  const followUpTime = target.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return { followUpDate, followUpTime };
}

/**
 * Quick inline status update with updatedBy & updatedByEmail tracking
 */
export async function updateCrmLeadStatus(id, newStatus, actorName, actorEmail) {
  if (!id) throw new Error('Lead ID is required.');
  const actor = resolveActorInfo(actorName, actorEmail);

  // RNR ("Ringing No Response") skips reason entry & auto-schedules follow-up +2 hours
  if (newStatus === CRM_LEAD_STATUS.RNR) {
    const { followUpDate, followUpTime } = computeAutoFollowUpAfterHours(2);
    const rnrNote = `RNR (Ringing No Response) — Auto follow-up scheduled after 2 hours (${followUpTime})`;
    return logCrmFollowUp(id, {
      channel: 'Call',
      note: rnrNote,
      nextFollowUpDate: followUpDate,
      nextFollowUpTime: followUpTime,
      newStatus: CRM_LEAD_STATUS.RNR,
      actorName: actor.name,
      actorEmail: actor.email,
    });
  }

  if (isSupabaseConfigured && supabase) {
    const { data: before } = await supabase
      .from('patient_leads')
      .select('id, lead_code, lead_status')
      .eq('id', id)
      .single();

    const { error } = await supabase
      .from('patient_leads')
      .update({
        lead_status: newStatus,
        updated_by_email: actor.email,
        updated_by_name: actor.name,
      })
      .eq('id', id);
    if (error) throw new Error(error.message);

    if (before) {
      await supabase.from('record_audit_logs').insert({
        entity_type: 'patient_lead',
        entity_id: id,
        entity_code: before.lead_code,
        action: 'Status Changed',
        summary: `Lead status updated to ${getCrmStatusLabel(newStatus)}.`,
        changes: [
          {
            field: 'leadStatus',
            label: 'Lead Status',
            from: getCrmStatusLabel(before.lead_status),
            to: getCrmStatusLabel(newStatus),
          },
        ],
        actor_email: actor.email,
        actor_name: actor.name,
      });
    }
    return getCrmLeadById(id);
  }

  const nowIso = new Date().toISOString();
  const existing = readAllLocalLeads();
  const current = existing.find((l) => l.id === id) || {};

  const statusChanges = computeFieldChanges(current, { leadStatus: newStatus });
  const previousAudit = buildEffectiveAuditLog(current);
  const newAudit = createAuditEntry({
    action: 'Status Changed',
    actor,
    timestamp: nowIso,
    changes: statusChanges,
    summary: `Lead status updated to ${getCrmStatusLabel(newStatus)}.`,
  });

  const updated = {
    ...current,
    leadStatus: newStatus,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    id,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };
  writeLocalLeads(existing.map((l) => (l.id === id ? updated : l)));
  return updated;
}

/**
 * Log a follow-up entry & update next follow-up schedule with updatedBy & updatedByEmail tracking
 */
export async function logCrmFollowUp(
  id,
  { channel, note, nextFollowUpDate, nextFollowUpTime, newStatus, actorName, actorEmail }
) {
  if (!id) throw new Error('Lead ID is required.');
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('log_lead_followup_tx', {
      p_lead_id: id,
      p_payload: {
        channel,
        note,
        nextFollowUpDate,
        nextFollowUpTime,
        newStatus,
        actorName: actorName || '',
      },
    });
    if (error) throw new Error(error.message);
    return getCrmLeadById(id);
  }

  const actor = resolveActorInfo(actorName, actorEmail);
  const today = getTodayString();
  const nowIso = new Date().toISOString();
  const existing = readAllLocalLeads();
  const current = existing.find((l) => l.id === id);
  if (!current) throw new Error('Lead record not found.');

  const resolvedStatus = newStatus || current.leadStatus;
  const fallbackNote =
    resolvedStatus === CRM_LEAD_STATUS.RNR
      ? `RNR (Ringing No Response) — Auto follow-up scheduled after 2 hours${nextFollowUpTime ? ` (${nextFollowUpTime})` : ''}`
      : 'Follow-up completed';
  const entry = {
    date: today,
    channel: channel || current.sourceChannel || 'Call',
    note: (note || '').trim() || fallbackNote,
    status: resolvedStatus,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
  };

  const nextHistory = [entry, ...(current.followUpHistory || [])];
  const patch = {
    leadStatus: resolvedStatus,
    followUpDate: nextFollowUpDate !== undefined ? nextFollowUpDate : current.followUpDate,
    followUpTime: nextFollowUpTime !== undefined ? nextFollowUpTime : current.followUpTime,
    followUpNotes: entry.note,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    followUpHistory: nextHistory,
  };

  const changes = computeFieldChanges(current, patch);
  const previousAudit = buildEffectiveAuditLog(current);
  const newAudit = createAuditEntry({
    action: 'Follow-Up Logged',
    actor,
    timestamp: nowIso,
    changes,
    summary: `${entry.channel}: ${entry.note}`,
  });

  const updated = {
    ...current,
    ...patch,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };
  writeLocalLeads(existing.map((l) => (l.id === id ? updated : l)));
  return updated;
}

/**
 * Soft-delete a CRM lead (keeps record in DB with isDeleted = true)
 */
export async function deleteCrmLead(id) {
  if (!id) throw new Error('Lead ID is required.');
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('soft_delete_patient_lead_tx', {
      p_lead_id: id,
    });
    if (error) throw new Error(error.message);
    return true;
  }

  const actor = resolveActorInfo();
  const nowIso = new Date().toISOString();
  const existingAll = readAllLocalLeads();
  const target = existingAll.find((l) => l.id === id);
  if (!target) throw new Error('Lead record not found.');

  const softAudit = createAuditEntry({
    action: 'Lead Deleted',
    actor,
    timestamp: nowIso,
    changes: [
      { field: 'isDeleted', label: 'Record State', from: 'Active', to: 'Soft Deleted' },
    ],
    summary: `Soft-deleted lead ${target.leadCode || ''} (${target.name}).`,
  });

  const updatedAll = existingAll.map((l) =>
    l.id === id
      ? {
          ...l,
          isDeleted: true,
          deletedAt: nowIso,
          deletedBy: actor.name,
          deletedByEmail: actor.email,
          updatedBy: actor.name,
          updatedByEmail: actor.email,
          updatedAt: nowIso,
          auditLog: [softAudit, ...buildEffectiveAuditLog(l)],
        }
      : l
  );
  writeLocalLeads(updatedAll);

  await recordActivityLog({
    entityType: 'patient_lead',
    entityId: target.id,
    entityCode: target.leadCode || '',
    action: 'Lead Deleted',
    summary: `Soft-deleted lead ${target.leadCode || ''} (${target.name}).`,
    changes: softAudit.changes,
  });

  return true;
}

/**
 * Restore static sample dataset (useful for testing/demo)
 */
export async function resetCrmSampleData() {
  const samples = getInitialCrmSampleData();
  writeLocalLeads(samples);
  return sortLeadsDesc(samples);
}

export function isTodayNewLead(lead, today = getTodayString()) {
  return lead?.leadDate === today && lead?.leadStatus === CRM_LEAD_STATUS.NEW_LEAD;
}

export function isTodayFollowUpLead(lead, today = getTodayString()) {
  return (
    lead?.followUpDate === today &&
    (lead?.leadStatus === CRM_LEAD_STATUS.FOLLOW_UP ||
      lead?.leadStatus === CRM_LEAD_STATUS.RNR)
  );
}

/**
 * Compute CRM summary counts & today's intimations from leads array
 */
export function computeCrmSummary(leads = []) {
  const today = getTodayString();

  const summary = {
    total: leads.length,
    allLeadsCount: 0,
    todayNewLeads: 0,
    todayFollowUps: 0,
    overdueFollowUps: 0,
    newLead: 0,
    followUp: 0,
    rnr: 0,
    interested: 0,
    consultationBooked: 0,
    converted: 0,
    discontinued: 0,
    notInterested: 0,
    todayBySource: {},
  };

  for (const lead of leads) {
    const isConsultation = lead.leadStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED;
    if (!isConsultation) {
      summary.allLeadsCount++;
    }

    const isClosed =
      isConsultation ||
      lead.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
      lead.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
      lead.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;

    if (isTodayNewLead(lead, today)) {
      summary.todayNewLeads++;
      const src = lead.sourceChannel || 'Other';
      summary.todayBySource[src] = (summary.todayBySource[src] || 0) + 1;
    }

    if (isTodayFollowUpLead(lead, today)) {
      summary.todayFollowUps++;
    } else if (lead.followUpDate && lead.followUpDate < today && !isClosed) {
      summary.overdueFollowUps++;
    }

    switch (lead.leadStatus) {
      case CRM_LEAD_STATUS.NEW_LEAD:
        summary.newLead++;
        break;
      case CRM_LEAD_STATUS.FOLLOW_UP:
        summary.followUp++;
        break;
      case CRM_LEAD_STATUS.RNR:
        summary.rnr++;
        break;
      case CRM_LEAD_STATUS.INTERESTED:
        summary.interested++;
        break;
      case CRM_LEAD_STATUS.CONSULTATION_BOOKED:
        summary.consultationBooked++;
        break;
      case CRM_LEAD_STATUS.CONVERTED:
        summary.converted++;
        break;
      case CRM_LEAD_STATUS.DISCONTINUED:
        summary.discontinued++;
        break;
      case CRM_LEAD_STATUS.NOT_INTERESTED:
        summary.notInterested++;
        break;
      default:
        break;
    }
  }

  return summary;
}
