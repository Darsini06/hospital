import {
  createCrmLead,
  getCrmLeads,
  logCrmFollowUp,
  resolveActorInfo,
} from './crmService';
import { supabase, isSupabaseConfigured } from './supabase/client';
import { recordActivityLog } from './auditLogService';
import {
  CRM_LEAD_STATUS,
  CONSULTATION_STATUS,
  CONSULTATION_SLOT_OPTIONS,
  CONSULTATION_TYPE_OPTIONS,
  CRM_DOCTOR_OPTIONS,
  getConsultationStatusLabel,
} from '../constants/crm';
import { getOffsetDateString, getTodayString } from '../utils/date';
import {
  computeAuditFieldChanges,
  createAuditEntry,
  getAuditTimeMs,
} from '../utils/audit';
import {
  normalizePhoneDigits,
  validateDirectConsultationForm,
} from '../utils/crmValidation';

const LOCAL_CONSULT_KEY = 'dr_abdul_consultations_v1';
const LOCAL_CONSULT_SEEDED_KEY = 'dr_abdul_consultations_seeded_v1';
const LOCAL_CONSULT_PHOTOS_KEY = 'dr_abdul_consult_photos_v1';

function readPhotoCache() {
  try {
    return JSON.parse(localStorage.getItem(LOCAL_CONSULT_PHOTOS_KEY) || '{}');
  } catch {
    return {};
  }
}

function writePhotoCache(map) {
  try {
    localStorage.setItem(LOCAL_CONSULT_PHOTOS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}
const ERP_SYNC_URL =
  import.meta.env?.VITE_HOSPITAL_ERP_SYNC_URL ||
  'http://localhost:4000/api/consultations/webhook-sync';
const ERP_SYNC_KEY =
  import.meta.env?.VITE_HOSPITAL_ERP_SYNC_KEY || 'physiocare-erp-sync-2026';

async function pushConsultationsToHospitalErp(list = []) {
  if (!Array.isArray(list) || list.length === 0) return;
  try {
    await fetch(ERP_SYNC_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-erp-sync-key': ERP_SYNC_KEY,
      },
      body: JSON.stringify({ hospital_code: 'HOSP-001', consultations: list }),
    });
  } catch {
    // Non-blocking sync when Hospital ERP backend is offline
  }
}

function getInitialSampleConsultations() {
  const tomorrow = getOffsetDateString(1);

  return [
    {
      id: 'consult-sample-1',
      consultationCode: 'CON-2001',
      leadId: 'crm-sample-7',
      leadCode: 'CRM-1007',
      name: 'Muthu Selvam',
      dateOfBirth: '1963-09-05',
      gender: 'Male',
      nativePlace: 'Ambasamudram',
      phone: '9944123987',
      alternatePhone: '9486223311',
      email: '',
      sourceChannel: 'Call',
      doctor: 'Dr. Abdul Cader',
      consultationType: 'In-Clinic Consultation',
      consultationDate: tomorrow,
      timeSlot: 'Morning (9:30 AM - 12:30 PM)',
      condition: 'Post-Surgery Rehabilitation',
      treatmentsPlanned: 'Post-op Knee Mobility & Electrophysiotherapy',
      consultationFee: '₹7,500',
      notes: 'Total knee replacement 4 weeks post-op; daughter called for initial enquiry.',
      status: CONSULTATION_STATUS.SCHEDULED,
      createdBy: 'Karthik (Reception)',
      createdByEmail: 'reception@drabdul.com',
      updatedBy: 'Karthik (Reception)',
      updatedByEmail: 'reception@drabdul.com',
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      updatedAt: new Date().toISOString(),
    },
  ];
}

function readAllLocalConsultations() {
  try {
    const raw = localStorage.getItem(LOCAL_CONSULT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        let changed = false;
        const normalized = parsed
          // Remove stale sample-2 if it belonged to Converted sample-9
          .filter((c) => c.id !== 'consult-sample-2')
          .map((c) => {
            let next = { ...c };
            if (!next.dateOfBirth && next.id === 'consult-sample-1') {
              changed = true;
              next.dateOfBirth = '1963-09-05';
            }
            if (next.sourceChannel === 'Walk-In' || next.sourceChannel === 'Referral') {
              changed = true;
              next.sourceChannel = 'Call';
            }
            return next;
          });
        if (normalized.length !== parsed.length) changed = true;
        if (changed) writeLocalConsultations(normalized);
        return normalized;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local consultations:', err);
  }

  const seeded = localStorage.getItem(LOCAL_CONSULT_SEEDED_KEY);
  if (!seeded) {
    const initial = getInitialSampleConsultations();
    writeLocalConsultations(initial);
    localStorage.setItem(LOCAL_CONSULT_SEEDED_KEY, 'true');
    return initial;
  }
  return [];
}

function readLocalConsultations() {
  return readAllLocalConsultations().filter((c) => !c.isDeleted);
}

function writeLocalConsultations(list) {
  try {
    localStorage.setItem(LOCAL_CONSULT_KEY, JSON.stringify(list));
    localStorage.setItem(LOCAL_CONSULT_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Failed to save local consultations:', err);
  }
}

function generateConsultationCode(existing = []) {
  let maxNum = 2000;
  for (const c of existing) {
    const match = (c.consultationCode || '').match(/CON-(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > maxNum) maxNum = n;
    }
  }
  return `CON-${maxNum + 1}`;
}

function sortConsultations(list = []) {
  return [...list].sort((a, b) => {
    const dA = a.consultationDate || '';
    const dB = b.consultationDate || '';
    if (dA !== dB) return dB.localeCompare(dA);
    return (b.consultationCode || '').localeCompare(a.consultationCode || '');
  });
}

function buildConsultationFromLeadRecord(lead, existing = []) {
  const today = getOffsetDateString(0);
  const consultationCode = generateConsultationCode(existing);
  return {
    id: `consult-sync-${lead.id}`,
    consultationCode,
    leadId: lead.id || '',
    leadCode: lead.leadCode || 'CRM',
    name: lead.name || '',
    dateOfBirth: lead.dateOfBirth || '',
    gender: lead.gender || '',
    nativePlace: lead.nativePlace || '',
    phone: lead.phone || '',
    alternatePhone: lead.alternatePhone || '',
    email: lead.email || '',
    sourceChannel:
      lead.sourceChannel === 'Walk-In' || lead.sourceChannel === 'Referral'
        ? 'Call'
        : lead.sourceChannel || 'Call',
    doctor: lead.doctor || CRM_DOCTOR_OPTIONS[0],
    consultationType:
      lead.inquiryType === 'Home Visit'
        ? 'Home Visit / Bedside'
        : lead.inquiryType === 'Online Consultation'
          ? 'Online Consultation'
          : CONSULTATION_TYPE_OPTIONS[0],
    consultationDate: lead.followUpDate || lead.leadDate || today,
    timeSlot: lead.followUpTime || CONSULTATION_SLOT_OPTIONS[0],
    condition: lead.condition || 'Doctor Consultation',
    treatmentsPlanned: lead.condition || '',
    consultationFee: lead.estimatedValue || '',
    notes: lead.notes || lead.followUpNotes || '',
    status: CONSULTATION_STATUS.SCHEDULED,
    createdBy: lead.createdBy || 'Admin',
    createdByEmail: lead.createdByEmail || lead.createdBy || 'Admin',
    updatedBy: lead.updatedBy || lead.createdBy || 'Admin',
    updatedByEmail: lead.updatedByEmail || lead.createdByEmail || 'Admin',
    createdAt: lead.createdAt || new Date().toISOString(),
    updatedAt: lead.updatedAt || new Date().toISOString(),
  };
}

/**
 * Sync any Patient Lead that has status = CONSULTATION_BOOKED into consultations list
 * so every Consultation lead in Patient Leads always shows up on the Consultation page.
 */
async function ensureConsultationLeadsSynced(currentList = []) {
  let leads = [];
  try {
    leads = await getCrmLeads();
  } catch (err) {
    console.warn('Could not read leads for consultation sync:', err);
    return currentList;
  }

  const consultationLeads = leads.filter(
    (l) => l.leadStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED
  );

  if (consultationLeads.length === 0) return currentList;

  const allStored = readAllLocalConsultations();
  const mergedAll = [...allStored];
  let addedAny = false;

  for (const lead of consultationLeads) {
    const alreadyExists = mergedAll.some(
      (c) =>
        (c.leadId && lead.id && c.leadId === lead.id) ||
        (c.leadCode && lead.leadCode && c.leadCode === lead.leadCode)
    );
    if (!alreadyExists) {
      const synced = buildConsultationFromLeadRecord(lead, mergedAll);
      mergedAll.unshift(synced);
      addedAny = true;
    }
  }

  if (addedAny) {
    writeLocalConsultations(mergedAll);
  }
  return mergedAll.filter((c) => !c.isDeleted);
}

const TRACKED_CONSULTATION_FIELDS = [
  { key: 'name', label: 'Patient Name' },
  { key: 'dateOfBirth', label: 'Date of Birth' },
  { key: 'gender', label: 'Gender' },
  { key: 'nativePlace', label: 'Native Place' },
  { key: 'phone', label: 'Phone' },
  { key: 'alternatePhone', label: 'Alternate Phone' },
  { key: 'email', label: 'Email' },
  { key: 'sourceChannel', label: 'Source Channel' },
  { key: 'doctor', label: 'Consulting Doctor' },
  { key: 'consultationType', label: 'Consultation Type' },
  { key: 'consultationDate', label: 'Consultation Date' },
  { key: 'timeSlot', label: 'Preferred Time Slot' },
  { key: 'condition', label: 'Chief Complaint / Condition' },
  { key: 'status', label: 'Consultation Status' },
  { key: 'notes', label: 'Consultation Notes' },
];

const CONSULTATION_FIELD_FORMATTERS = {
  status: (val) => getConsultationStatusLabel(val),
};

function sanitizeConsultationPayload(formData) {
  return {
    name: (formData.name || '').trim(),
    dateOfBirth: (formData.dateOfBirth || '').trim(),
    gender: formData.gender || '',
    nativePlace: (formData.nativePlace || '').trim(),
    phone: (formData.phone || '').trim(),
    alternatePhone: (formData.alternatePhone || '').trim(),
    email: (formData.email || '').trim(),
    sourceChannel: formData.sourceChannel || 'Call',
    doctor: (formData.doctor || CRM_DOCTOR_OPTIONS[0]).trim(),
    consultationType: (formData.consultationType || CONSULTATION_TYPE_OPTIONS[0]).trim(),
    consultationDate: formData.consultationDate || getTodayString(),
    timeSlot: (formData.timeSlot || CONSULTATION_SLOT_OPTIONS[0]).trim(),
    condition: (formData.condition || '').trim(),
    notes: (formData.notes || '').trim(),
    status: formData.status || CONSULTATION_STATUS.SCHEDULED,
  };
}

export function buildEffectiveConsultationAuditLog(item) {
  if (!item) return [];
  const stored = Array.isArray(item.auditLog) ? [...item.auditLog] : [];
  if (stored.length > 0) {
    return stored.sort((a, b) => getAuditTimeMs(b.timestamp) - getAuditTimeMs(a.timestamp));
  }

  const fallback = [];
  const hasDifferentUpdater =
    item.updatedAt &&
    item.createdAt &&
    Math.abs(getAuditTimeMs(item.updatedAt) - getAuditTimeMs(item.createdAt)) > 1000;

  if (hasDifferentUpdater || (item.updatedByEmail && item.updatedByEmail !== item.createdByEmail)) {
    fallback.push({
      id: `audit-con-upd-${item.id}`,
      action: 'Record Updated',
      timestamp: item.updatedAt || item.createdAt,
      actorName: item.updatedBy || item.createdBy || 'Admin',
      actorEmail: item.updatedByEmail || item.createdByEmail || item.updatedBy || 'Admin',
      changes: [
        {
          field: 'status',
          label: 'Current Status',
          from: '—',
          to: getConsultationStatusLabel(item.status),
        },
      ],
      summary: item.notes || 'Updated consultation record',
    });
  }

  fallback.push({
    id: `audit-con-create-${item.id}`,
    action: 'Consultation Created',
    timestamp: item.createdAt || item.consultationDate,
    actorName: item.createdBy || 'Admin',
    actorEmail: item.createdByEmail || item.createdBy || 'Admin',
    changes: [],
    summary: `Consultation ${item.consultationCode || ''} scheduled with ${item.doctor || CRM_DOCTOR_OPTIONS[0]} (${getConsultationStatusLabel(item.status)}).`,
  });

  return fallback.sort((a, b) => getAuditTimeMs(b.timestamp) - getAuditTimeMs(a.timestamp));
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

function mapConsultationRowFromDb(row, audits = []) {
  return {
    id: row.id,
    consultationCode: row.consultation_code,
    patientId: row.patient_id,
    patientCode: row.patient_code,
    leadId: row.lead_id || '',
    leadCode: row.lead_code || 'Direct',
    name: row.name,
    dateOfBirth: row.date_of_birth || '',
    gender: row.gender || '',
    nativePlace: row.native_place || '',
    phone: row.phone,
    alternatePhone: row.alternate_phone || '',
    email: row.email || '',
    sourceChannel: row.source_channel || 'Call',
    doctor: row.doctor,
    consultationType: row.consultation_type,
    consultationDate: row.consultation_date,
    timeSlot: row.time_slot,
    condition: row.condition,
    status: row.status,
    notes: row.notes || '',
    createdBy: row.created_by_name || row.created_by_email || 'Admin',
    createdByEmail: row.created_by_email || 'Admin',
    updatedBy: row.updated_by_name || row.updated_by_email || 'Admin',
    updatedByEmail: row.updated_by_email || row.created_by_email || 'Admin',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    auditLog: audits.map(mapAuditRow),
  };
}

export async function getConsultations() {
  if (isSupabaseConfigured && supabase) {
    const { data: rows, error } = await supabase
      .from('v_consultations_full')
      .select('*')
      .order('consultation_date', { ascending: false });
    if (error) throw new Error(error.message);

    const ids = (rows || []).map((r) => r.id);
    if (ids.length === 0) return [];

    const { data: auditRows } = await supabase
      .from('record_audit_logs')
      .select('*')
      .eq('entity_type', 'consultation')
      .in('entity_id', ids)
      .order('created_at', { ascending: false });

    const auditById = new Map();
    for (const a of auditRows || []) {
      if (!auditById.has(a.entity_id)) auditById.set(a.entity_id, []);
      auditById.get(a.entity_id).push(a);
    }

    const photoCache = readPhotoCache();
    const finalRows = sortConsultations(
      (rows || []).map((r) => {
        const mapped = mapConsultationRowFromDb(r, auditById.get(r.id) || []);
        const cachedPhoto = photoCache[mapped.consultationCode] || photoCache[mapped.id];
        if (!cachedPhoto) return mapped;
        const cachedList = Array.isArray(cachedPhoto.photos)
          ? cachedPhoto.photos
          : cachedPhoto.photo
            ? [{ id: 'legacy-0', photo: cachedPhoto.photo, name: cachedPhoto.name || 'treatment-history.jpg', uploadedAt: cachedPhoto.uploadedAt }]
            : [];
        return {
          ...mapped,
          treatmentHistoryPhotos: cachedList,
          treatmentHistoryPhoto: cachedList[0]?.photo || cachedPhoto.photo || null,
          treatmentHistoryPhotoName: cachedList[0]?.name || cachedPhoto.name || null,
          treatmentHistoryPhotoUploadedAt: cachedList[0]?.uploadedAt || cachedPhoto.uploadedAt || null,
        };
      })
    );
    void pushConsultationsToHospitalErp(finalRows);
    return finalRows;
  }
  const localExisting = readLocalConsultations();
  const synced = await ensureConsultationLeadsSynced(localExisting);
  const sorted = sortConsultations(synced);
  void pushConsultationsToHospitalErp(sorted);
  return sorted;
}

export async function createConsultationFromLead(lead, consultationData, actorName, actorEmail) {
  const inputPhotos = Array.isArray(consultationData?.treatmentHistoryPhotos)
    ? consultationData.treatmentHistoryPhotos
        .filter((p) => p && (p.photo || p.photo_data))
        .map((p, idx) => ({
          id: p.id || `photo-${Date.now()}-${idx}`,
          photo: p.photo || p.photo_data,
          name: p.name || p.file_name || `treatment-${idx + 1}.jpg`,
          uploadedAt: p.uploadedAt || new Date().toISOString(),
        }))
    : [];

  if (isSupabaseConfigured && supabase && lead?.id) {
    const { data, error } = await supabase.rpc('book_consultation_from_lead_tx', {
      p_lead_id: lead.id,
      p_payload: {
        ...consultationData,
        actorName: actorName || '',
      },
    });
    if (error) throw new Error(error.message);
    const mapped = mapConsultationRowFromDb(data, []);
    if (inputPhotos.length > 0) {
      const photoCache = readPhotoCache();
      photoCache[mapped.consultationCode || mapped.id] = {
        photos: inputPhotos,
        photo: inputPhotos[0].photo,
        name: inputPhotos[0].name,
        uploadedAt: inputPhotos[0].uploadedAt,
      };
      writePhotoCache(photoCache);
      mapped.treatmentHistoryPhotos = inputPhotos;
      mapped.treatmentHistoryPhoto = inputPhotos[0].photo;
      mapped.treatmentHistoryPhotoName = inputPhotos[0].name;
      mapped.treatmentHistoryPhotoUploadedAt = inputPhotos[0].uploadedAt;
    }
    void pushConsultationsToHospitalErp([mapped]);
    return mapped;
  }
  const actor = resolveActorInfo(actorName, actorEmail);
  const existing = readAllLocalConsultations();
  const nowIso = new Date().toISOString();

  const existingForLead = existing.find(
    (c) =>
      !c.isDeleted &&
      ((c.leadId && lead.id && c.leadId === lead.id) ||
        (c.leadCode && lead.leadCode && c.leadCode === lead.leadCode))
  );

  const payload = {
    leadId: lead.id || '',
    leadCode: lead.leadCode || 'CRM',
    name: lead.name || '',
    dateOfBirth: lead.dateOfBirth || '',
    gender: lead.gender || '',
    nativePlace: lead.nativePlace || '',
    phone: lead.phone || '',
    alternatePhone: lead.alternatePhone || '',
    email: lead.email || '',
    sourceChannel: lead.sourceChannel || 'Call',
    doctor: (consultationData.doctor || lead.doctor || 'Dr. Abdul Cader').trim(),
    consultationType: (consultationData.consultationType || 'In-Clinic Consultation').trim(),
    consultationDate: consultationData.consultationDate || '',
    timeSlot: (consultationData.timeSlot || '').trim(),
    condition: (consultationData.condition || lead.condition || '').trim(),
    treatmentsPlanned: (consultationData.treatmentsPlanned || '').trim(),
    consultationFee: (consultationData.consultationFee || lead.estimatedValue || '').trim(),
    notes: (consultationData.notes || lead.notes || '').trim(),
    ...(inputPhotos.length > 0
      ? {
          treatmentHistoryPhotos: inputPhotos,
          treatmentHistoryPhoto: inputPhotos[0].photo,
          treatmentHistoryPhotoName: inputPhotos[0].name,
          treatmentHistoryPhotoUploadedAt: inputPhotos[0].uploadedAt,
        }
      : {}),
    status:
      existingForLead?.status &&
      existingForLead.status !== CONSULTATION_STATUS.NEEDS_FOLLOW_UP &&
      existingForLead.status !== CONSULTATION_STATUS.CANCELLED
        ? existingForLead.status
        : CONSULTATION_STATUS.SCHEDULED,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
  };

  if (existingForLead) {
    const changes = computeAuditFieldChanges(
      existingForLead,
      payload,
      TRACKED_CONSULTATION_FIELDS,
      CONSULTATION_FIELD_FORMATTERS
    );
    const previousAudit = buildEffectiveConsultationAuditLog(existingForLead);
    const newAudit = createAuditEntry({
      action: 'Consultation Edited',
      actor,
      timestamp: nowIso,
      changes,
      summary: changes.length > 0 ? `Updated ${changes.length} field(s)` : 'Updated consultation details',
    });

    const updatedRecord = {
      ...existingForLead,
      ...payload,
      updatedAt: nowIso,
      auditLog: [newAudit, ...previousAudit],
    };

    writeLocalConsultations(
      existing.map((c) => (c.id === existingForLead.id ? updatedRecord : c))
    );
    return updatedRecord;
  }

  const consultationCode = generateConsultationCode(existing);
  const newBase = {
    ...payload,
    consultationCode,
    createdBy: actor.name,
    createdByEmail: actor.email,
    auditLog: [
      createAuditEntry({
        action: 'Consultation Created',
        actor,
        timestamp: nowIso,
        summary: `Consultation ${consultationCode} created from lead ${payload.leadCode} with ${payload.doctor}.`,
      }),
    ],
  };

  const localCreated = {
    id: `consult-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ...newBase,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  writeLocalConsultations([localCreated, ...existing]);
  return localCreated;
}

/**
 * Create a new consultation directly from the Consultation page
 */
export async function createConsultation(formData, actorName, actorEmail) {
  const clean = sanitizeConsultationPayload(formData);
  const errs = validateDirectConsultationForm(clean, {
    today: getTodayString(),
    isCreate: true,
  });
  const firstErrKey = Object.keys(errs)[0];
  if (firstErrKey) throw new Error(errs[firstErrKey]);

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('create_direct_consultation_tx', {
      p_payload: { ...clean, actorName: actorName || formData.actorName || '' },
    });
    if (error) throw new Error(error.message);
    const mapped = mapConsultationRowFromDb(data, []);
    void pushConsultationsToHospitalErp([mapped]);
    return mapped;
  }

  const actor = resolveActorInfo(
    actorName || formData.actorName,
    actorEmail || formData.actorEmail
  );
  const existing = readAllLocalConsultations();
  const consultationCode = generateConsultationCode(existing);
  const patientCode = `PAT-${1001 + existing.length}`;
  const nowIso = new Date().toISOString();

  const created = {
    id: `consult-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    consultationCode,
    patientCode,
    leadId: '',
    leadCode: 'Direct',
    ...clean,
    treatmentsPlanned: '',
    consultationFee: '',
    createdBy: actor.name,
    createdByEmail: actor.email,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    createdAt: nowIso,
    updatedAt: nowIso,
    auditLog: [
      createAuditEntry({
        action: 'Consultation Created',
        actor,
        timestamp: nowIso,
        summary: `Consultation ${consultationCode} added directly (${clean.doctor}, ${clean.consultationDate}).`,
      }),
    ],
  };

  writeLocalConsultations([created, ...existing]);
  void pushConsultationsToHospitalErp([created]);
  return created;
}

/**
 * Update an existing consultation record and track field-level audit history
 */
export async function updateConsultation(id, formData, actorName, actorEmail) {
  if (!id) throw new Error('Consultation ID is required.');
  const clean = sanitizeConsultationPayload(formData);
  const errs = validateDirectConsultationForm(clean, {
    today: getTodayString(),
    isCreate: false,
  });
  const firstErrKey = Object.keys(errs)[0];
  if (firstErrKey) throw new Error(errs[firstErrKey]);

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.rpc('update_consultation_tx', {
      p_consultation_id: id,
      p_payload: { ...clean, actorName: actorName || formData.actorName || '' },
    });
    if (error) throw new Error(error.message);
    const mapped = mapConsultationRowFromDb(data, []);
    void pushConsultationsToHospitalErp([mapped]);
    return mapped;
  }

  const actor = resolveActorInfo(
    actorName || formData.actorName,
    actorEmail || formData.actorEmail
  );
  const existing = readAllLocalConsultations();
  const current = existing.find((c) => c.id === id && !c.isDeleted);
  if (!current) throw new Error('Consultation record not found.');

  const nowIso = new Date().toISOString();
  const updatedFields = {
    ...clean,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
  };

  const changes = computeAuditFieldChanges(
    current,
    updatedFields,
    TRACKED_CONSULTATION_FIELDS,
    CONSULTATION_FIELD_FORMATTERS
  );
  const previousAudit = buildEffectiveConsultationAuditLog(current);
  const newAudit = createAuditEntry({
    action:
      changes.length === 1 && changes[0].field === 'status'
        ? 'Status Changed'
        : 'Consultation Edited',
    actor,
    timestamp: nowIso,
    changes,
    summary:
      changes.length > 0 ? `Updated ${changes.length} field(s)` : 'Saved consultation record',
  });

  const merged = {
    ...current,
    ...updatedFields,
    id,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };

  writeLocalConsultations(existing.map((c) => (c.id === id ? merged : c)));
  void pushConsultationsToHospitalErp([merged]);
  return merged;
}

export async function updateConsultationStatus(id, newStatus, actorName, actorEmail) {
  if (!id) throw new Error('Consultation ID is required.');
  const actor = resolveActorInfo(actorName, actorEmail);

  if (isSupabaseConfigured && supabase) {
    const { data: before } = await supabase
      .from('consultations')
      .select('id, consultation_code, status')
      .eq('id', id)
      .single();

    const { error } = await supabase
      .from('consultations')
      .update({
        status: newStatus,
        updated_by_email: actor.email,
        updated_by_name: actor.name,
      })
      .eq('id', id);
    if (error) throw new Error(error.message);

    if (before) {
      await supabase.from('record_audit_logs').insert({
        entity_type: 'consultation',
        entity_id: id,
        entity_code: before.consultation_code,
        action: 'Status Changed',
        summary: `Consultation status updated to ${getConsultationStatusLabel(newStatus)}.`,
        changes: [
          {
            field: 'status',
            label: 'Consultation Status',
            from: getConsultationStatusLabel(before.status),
            to: getConsultationStatusLabel(newStatus),
          },
        ],
        actor_email: actor.email,
        actor_name: actor.name,
      });
    }

    const { data: refreshed } = await supabase
      .from('v_consultations_full')
      .select('*')
      .eq('id', id)
      .single();
    return mapConsultationRowFromDb(refreshed, []);
  }

  const nowIso = new Date().toISOString();
  const existing = readAllLocalConsultations();
  const current = existing.find((c) => c.id === id) || {};

  const statusChanges = computeAuditFieldChanges(
    current,
    { status: newStatus },
    TRACKED_CONSULTATION_FIELDS,
    CONSULTATION_FIELD_FORMATTERS
  );
  const previousAudit = buildEffectiveConsultationAuditLog(current);
  const newAudit = createAuditEntry({
    action: 'Status Changed',
    actor,
    timestamp: nowIso,
    changes: statusChanges,
    summary: `Consultation status updated to ${getConsultationStatusLabel(newStatus)}.`,
  });

  const updated = {
    ...current,
    status: newStatus,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    id,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };
  writeLocalConsultations(existing.map((c) => (c.id === id ? updated : c)));
  return updated;
}

/**
 * Mark a consultation as Needs Follow-Up and hand it back to Patient Leads (Follow-Up)
 * with the consultation follow-up reason and schedule so telecallers can follow up.
 */
export async function sendConsultationToLeadFollowUp(
  id,
  { note, nextFollowUpDate = '', nextFollowUpTime = '', channel = 'Consultation' } = {},
  actorName,
  actorEmail
) {
  if (!id) throw new Error('Consultation ID is required.');
  const cleanNote = String(note || '').trim();
  if (cleanNote.length < 3) {
    throw new Error('Please enter a follow-up reason / note (at least 3 characters).');
  }

  const actor = resolveActorInfo(actorName, actorEmail);
  const today = getTodayString();
  const nowIso = new Date().toISOString();

  // 1. Resolve target consultation record
  let current = null;
  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase
      .from('v_consultations_full')
      .select('*')
      .eq('id', id)
      .single();
    if (error || !data) throw new Error(error?.message || 'Consultation record not found.');
    current = mapConsultationRowFromDb(data, []);
  } else {
    const existing = readAllLocalConsultations();
    current = existing.find((c) => c.id === id && !c.isDeleted);
    if (!current) throw new Error('Consultation record not found.');
  }

  // 2. Find matching Patient Lead (by leadId, leadCode, or normalized phone)
  const leads = await getCrmLeads();
  const normConsultPhone = normalizePhoneDigits(current.phone);
  const matchedLead = leads.find((l) => {
    if (current.leadId && l.id === current.leadId) return true;
    if (current.leadCode && current.leadCode !== 'Direct' && l.leadCode === current.leadCode) {
      return true;
    }
    if (normConsultPhone) {
      const lp = normalizePhoneDigits(l.phone);
      const la = normalizePhoneDigits(l.alternatePhone);
      if ((lp && lp === normConsultPhone) || (la && la === normConsultPhone)) return true;
    }
    return false;
  });

  const leadReasonNote = `[From Consultation ${current.consultationCode || ''}] ${cleanNote}`.trim();
  const resolvedChannel = channel || current.sourceChannel || 'Call';
  const resolvedNextDate = nextFollowUpDate || today;

  let syncedLead = null;
  let createdNewLead = false;

  if (matchedLead) {
    syncedLead = await logCrmFollowUp(matchedLead.id, {
      channel: resolvedChannel,
      note: leadReasonNote,
      nextFollowUpDate: resolvedNextDate,
      nextFollowUpTime: nextFollowUpTime || '',
      newStatus: CRM_LEAD_STATUS.FOLLOW_UP,
      actorName: actor.name,
      actorEmail: actor.email,
    });
  } else {
    createdNewLead = true;
    syncedLead = await createCrmLead(
      {
        name: current.name,
        dateOfBirth: current.dateOfBirth || '',
        gender: current.gender || '',
        nativePlace: current.nativePlace || '',
        phone: current.phone,
        alternatePhone: current.alternatePhone || '',
        email: current.email || '',
        sourceChannel: current.sourceChannel || 'Call',
        leadStatus: CRM_LEAD_STATUS.FOLLOW_UP,
        priority: 'High',
        leadDate: today,
        followUpDate: resolvedNextDate,
        followUpTime: nextFollowUpTime || '',
        followUpNotes: leadReasonNote,
        condition: current.condition || '',
        inquiryType: current.consultationType || 'Clinic Visit',
        doctor: current.doctor || CRM_DOCTOR_OPTIONS[0],
        assignedTo: 'Front Desk',
        notes: current.notes || '',
      },
      actor.name,
      actor.email
    );
  }

  // 3. Update Consultation status -> NEEDS_FOLLOW_UP & record audit entry
  const resolvedLeadId = syncedLead?.id || current.leadId || '';
  const resolvedLeadCode = syncedLead?.leadCode || current.leadCode || '';

  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase
      .from('consultations')
      .update({
        status: CONSULTATION_STATUS.NEEDS_FOLLOW_UP,
        updated_by_email: actor.email,
        updated_by_name: actor.name,
      })
      .eq('id', id);
    if (error) throw new Error(error.message);

    await supabase.from('record_audit_logs').insert({
      entity_type: 'consultation',
      entity_id: id,
      entity_code: current.consultationCode,
      action: 'Sent to Patient Lead Follow-Up',
      summary: `Moved to Patient Lead Follow-Up (${resolvedLeadCode || 'CRM'}): ${cleanNote}`,
      changes: [
        {
          field: 'status',
          label: 'Consultation Status',
          from: getConsultationStatusLabel(current.status),
          to: getConsultationStatusLabel(CONSULTATION_STATUS.NEEDS_FOLLOW_UP),
        },
        {
          field: 'followUpReason',
          label: 'Follow-Up Reason',
          from: current.followUpReason || '—',
          to: cleanNote,
        },
      ],
      actor_email: actor.email,
      actor_name: actor.name,
    });

    const { data: refreshed } = await supabase
      .from('v_consultations_full')
      .select('*')
      .eq('id', id)
      .single();
    return {
      consultation: mapConsultationRowFromDb(refreshed, []),
      lead: syncedLead,
      createdNewLead,
    };
  }

  const existingAll = readAllLocalConsultations();
  const statusChanges = computeAuditFieldChanges(
    current,
    { status: CONSULTATION_STATUS.NEEDS_FOLLOW_UP },
    TRACKED_CONSULTATION_FIELDS,
    CONSULTATION_FIELD_FORMATTERS
  );
  const auditChanges = [
    ...statusChanges,
    {
      field: 'followUpReason',
      label: 'Sent to Lead Follow-Up',
      from: '—',
      to: `${resolvedLeadCode ? `${resolvedLeadCode}: ` : ''}${cleanNote}`,
    },
  ];
  const previousAudit = buildEffectiveConsultationAuditLog(current);
  const newAudit = createAuditEntry({
    action: 'Sent to Patient Lead Follow-Up',
    actor,
    timestamp: nowIso,
    changes: auditChanges,
    summary: `Moved to Patient Lead Follow-Up (${resolvedLeadCode || 'CRM'}): ${cleanNote}`,
  });

  const updatedConsultation = {
    ...current,
    status: CONSULTATION_STATUS.NEEDS_FOLLOW_UP,
    leadId: resolvedLeadId,
    leadCode: resolvedLeadCode || current.leadCode,
    followUpReason: cleanNote,
    nextFollowUpDate: resolvedNextDate,
    nextFollowUpTime: nextFollowUpTime || '',
    returnedToLeadAt: nowIso,
    updatedBy: actor.name,
    updatedByEmail: actor.email,
    id,
    updatedAt: nowIso,
    auditLog: [newAudit, ...previousAudit],
  };

  writeLocalConsultations(
    existingAll.map((c) => (c.id === id ? updatedConsultation : c))
  );

  return {
    consultation: updatedConsultation,
    lead: syncedLead,
    createdNewLead,
  };
}

export async function deleteConsultation(id) {
  if (!id) throw new Error('Consultation ID is required.');
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.rpc('soft_delete_consultation_tx', {
      p_consultation_id: id,
    });
    if (error) throw new Error(error.message);
    return true;
  }

  const actor = resolveActorInfo();
  const nowIso = new Date().toISOString();
  const existingAll = readAllLocalConsultations();
  const target = existingAll.find((c) => c.id === id);
  if (!target) throw new Error('Consultation record not found.');

  const softAudit = createAuditEntry({
    action: 'Consultation Deleted',
    actor,
    timestamp: nowIso,
    changes: [
      { field: 'isDeleted', label: 'Record State', from: 'Active', to: 'Soft Deleted' },
    ],
    summary: `Soft-deleted consultation ${target.consultationCode || ''} (${target.name}).`,
  });

  writeLocalConsultations(
    existingAll.map((c) =>
      c.id === id
        ? {
            ...c,
            isDeleted: true,
            deletedAt: nowIso,
            deletedBy: actor.name,
            deletedByEmail: actor.email,
            updatedBy: actor.name,
            updatedByEmail: actor.email,
            updatedAt: nowIso,
            auditLog: [softAudit, ...buildEffectiveConsultationAuditLog(c)],
          }
        : c
    )
  );

  await recordActivityLog({
    entityType: 'consultation',
    entityId: target.id,
    entityCode: target.consultationCode || '',
    action: 'Consultation Deleted',
    summary: `Soft-deleted consultation ${target.consultationCode || ''} (${target.name}).`,
    changes: softAudit.changes,
  });

  void pushConsultationsToHospitalErp([{ ...target, isDeleted: true }]);
  return true;
}

export async function updateConsultationPhoto(
  consultation,
  photoDataUrlOrArray,
  photoName,
  actorName,
  actorEmail
) {
  const id = typeof consultation === 'string' ? consultation : consultation?.id;
  if (!id) throw new Error('Consultation ID is required.');
  const actor = resolveActorInfo(actorName, actorEmail);
  const nowIso = new Date().toISOString();

  const photoCache = readPhotoCache();
  const cacheKey =
    (typeof consultation === 'object' && consultation?.consultationCode) || id;

  let nextPhotos = [];
  if (Array.isArray(photoDataUrlOrArray)) {
    nextPhotos = photoDataUrlOrArray
      .filter((p) => p && (p.photo || p.photo_data))
      .map((p, idx) => ({
        id: p.id || `photo-${Date.now()}-${idx}`,
        photo: p.photo || p.photo_data,
        name: p.name || p.file_name || `treatment-${idx + 1}.jpg`,
        uploadedAt: p.uploadedAt || nowIso,
      }));
  } else if (photoDataUrlOrArray) {
    const existingCache = photoCache[cacheKey] || photoCache[id];
    const prevPhotos = Array.isArray(existingCache?.photos)
      ? existingCache.photos
      : existingCache?.photo
        ? [{ id: 'legacy-0', photo: existingCache.photo, name: existingCache.name || 'treatment-history.jpg', uploadedAt: existingCache.uploadedAt || nowIso }]
        : [];
    nextPhotos = [
      ...prevPhotos,
      {
        id: `photo-${Date.now()}`,
        photo: photoDataUrlOrArray,
        name: photoName || 'treatment-history.jpg',
        uploadedAt: nowIso,
      },
    ];
  }

  if (nextPhotos.length > 0) {
    photoCache[cacheKey] = {
      photos: nextPhotos,
      photo: nextPhotos[0].photo,
      name: nextPhotos[0].name,
      uploadedAt: nextPhotos[0].uploadedAt,
    };
  } else {
    delete photoCache[cacheKey];
    delete photoCache[id];
  }
  writePhotoCache(photoCache);

  const first = nextPhotos[0] || null;
  const existing = readAllLocalConsultations();
  const current = existing.find((c) => c.id === id && !c.isDeleted);
  if (current) {
    const updated = {
      ...current,
      treatmentHistoryPhotos: nextPhotos,
      treatmentHistoryPhoto: first ? first.photo : null,
      treatmentHistoryPhotoName: first ? first.name : null,
      treatmentHistoryPhotoUploadedAt: first ? first.uploadedAt : null,
      updatedBy: actor.name,
      updatedByEmail: actor.email,
      updatedAt: nowIso,
    };
    writeLocalConsultations(existing.map((c) => (c.id === id ? updated : c)));
    void pushConsultationsToHospitalErp([updated]);
    return updated;
  }

  const baseObj = typeof consultation === 'object' && consultation ? consultation : { id };
  const updatedPayload = {
    ...baseObj,
    treatmentHistoryPhotos: nextPhotos,
    treatmentHistoryPhoto: first ? first.photo : null,
    treatmentHistoryPhotoName: first ? first.name : null,
    treatmentHistoryPhotoUploadedAt: first ? first.uploadedAt : null,
    updatedBy: actor.name,
  };
  void pushConsultationsToHospitalErp([updatedPayload]);
  return updatedPayload;
}
