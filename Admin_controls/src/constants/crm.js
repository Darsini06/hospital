// Centralized CRM Lead statuses, doctor options, channels, and consultation options

export const CRM_LEAD_STATUS = {
  NEW_LEAD: 'NEW_LEAD',
  FOLLOW_UP: 'FOLLOW_UP',
  RNR: 'RNR',
  INTERESTED: 'INTERESTED',
  CONSULTATION_BOOKED: 'CONSULTATION_BOOKED',
  CONVERTED: 'CONVERTED',
  DISCONTINUED: 'DISCONTINUED',
  NOT_INTERESTED: 'NOT_INTERESTED',
};

export const CRM_LEAD_STATUS_LIST = Object.values(CRM_LEAD_STATUS);

export const CRM_LEAD_STATUS_LABELS = {
  [CRM_LEAD_STATUS.NEW_LEAD]: 'New Lead',
  [CRM_LEAD_STATUS.FOLLOW_UP]: 'Follow-Up',
  [CRM_LEAD_STATUS.RNR]: 'RNR (Ringing Not Response)',
  [CRM_LEAD_STATUS.INTERESTED]: 'Interested',
  [CRM_LEAD_STATUS.CONSULTATION_BOOKED]: 'Consultation',
  [CRM_LEAD_STATUS.CONVERTED]: 'Converted',
  [CRM_LEAD_STATUS.DISCONTINUED]: 'Discontinued',
  [CRM_LEAD_STATUS.NOT_INTERESTED]: 'Not Interested',
};

export const CRM_STATUS_BADGE_MAP = {
  [CRM_LEAD_STATUS.NEW_LEAD]: 'crm-badge-new',
  [CRM_LEAD_STATUS.FOLLOW_UP]: 'crm-badge-followup',
  [CRM_LEAD_STATUS.RNR]: 'crm-badge-rnr',
  [CRM_LEAD_STATUS.INTERESTED]: 'crm-badge-interested',
  [CRM_LEAD_STATUS.CONSULTATION_BOOKED]: 'crm-badge-scheduled',
  [CRM_LEAD_STATUS.CONVERTED]: 'crm-badge-converted',
  [CRM_LEAD_STATUS.DISCONTINUED]: 'crm-badge-discontinued',
  [CRM_LEAD_STATUS.NOT_INTERESTED]: 'crm-badge-lost',
};

// Source channels through which the admin enters/fills the lead details
export const CRM_SOURCE_CHANNELS = [
  { value: 'Call', label: 'Call', badgeClass: 'source-call' },
  { value: 'WhatsApp', label: 'WhatsApp', badgeClass: 'source-whatsapp' },
  { value: 'Instagram', label: 'Instagram', badgeClass: 'source-instagram' },
];

export const CRM_DOCTOR_OPTIONS = [
  'Dr. Abdul Cader',
  'Associate Physiotherapist',
  'Home Visit Specialist',
  'Neuro Rehab Specialist',
];

export const CRM_GENDER_OPTIONS = ['Male', 'Female', 'Other'];

export const CRM_INQUIRY_TYPE_OPTIONS = [
  'Clinic Visit',
  'Home Visit',
  'Online Consultation',
  'Student / PTP Program',
  'General Inquiry',
];

// Assigned By options (Dr. Abdul removed as requested; selected separately under Doctor)
export const CRM_ASSIGNED_TO_OPTIONS = [
  'Front Desk',
  'Reception Team',
  'Patient Coordinator',
  'Student Coordinator',
];

export const CRM_SERVICE_INTEREST_OPTIONS = [
  'Class IV Laser Therapy',
  'Neurodynamic Physiotherapy',
  'Medical Acupuncture',
  'Electrophysiotherapy',
  'Back & Neck Pain Rehab',
  'Knee / Joint Physiotherapy',
  'Post-Surgery Rehabilitation',
  'Stroke / Neuro Rehab',
  'Home Visit Physiotherapy',
  'PTP Student Program',
  'General Consultation',
];

// Consultation status & options
export const CONSULTATION_STATUS = {
  SCHEDULED: 'SCHEDULED',
  ARRIVED: 'ARRIVED',
  COMPLETED: 'COMPLETED',
  NEEDS_FOLLOW_UP: 'NEEDS_FOLLOW_UP',
  RESCHEDULED: 'RESCHEDULED',
  CANCELLED: 'CANCELLED',
};

export const CONSULTATION_STATUS_LIST = Object.values(CONSULTATION_STATUS);

export const CONSULTATION_STATUS_LABELS = {
  [CONSULTATION_STATUS.SCHEDULED]: 'Scheduled',
  [CONSULTATION_STATUS.ARRIVED]: 'Arrived',
  [CONSULTATION_STATUS.COMPLETED]: 'Completed',
  [CONSULTATION_STATUS.NEEDS_FOLLOW_UP]: 'Needs Follow-Up',
  [CONSULTATION_STATUS.RESCHEDULED]: 'Rescheduled',
  [CONSULTATION_STATUS.CANCELLED]: 'Cancelled',
};

export const CONSULTATION_TYPE_OPTIONS = [
  'In-Clinic Consultation',
  'Home Visit / Bedside',
  'Online Consultation',
];

export const CONSULTATION_SLOT_OPTIONS = [
  'Morning (9:30 AM - 12:30 PM)',
  'Afternoon (2:00 PM - 4:30 PM)',
  'Evening (5:00 PM - 8:30 PM)',
];

export function getCrmStatusLabel(status) {
  return CRM_LEAD_STATUS_LABELS[status] || status || 'New Lead';
}

export function getCrmStatusBadgeClass(status) {
  return CRM_STATUS_BADGE_MAP[status] || 'crm-badge-new';
}

export function getCrmSourceBadgeClass(source) {
  const found = CRM_SOURCE_CHANNELS.find(
    (s) => s.value.toLowerCase() === (source || '').toLowerCase()
  );
  return found ? found.badgeClass : 'source-other';
}

export function getConsultationStatusLabel(status) {
  return CONSULTATION_STATUS_LABELS[status] || status || 'Scheduled';
}

/**
 * Determine whether changing a lead's status requires filling compulsory Follow-Up details first:
 * 1. Changing FROM New Lead -> anything (records first call outcome)
 * 2. Changing FROM Follow-Up or RNR -> anything (records callback outcome)
 * 3. Changing FROM anything -> Not Interested or Discontinued (records drop-off reason)
 */
export function requiresFollowUpForStatusChange(currentStatus, targetStatus) {
  if (!targetStatus || currentStatus === targetStatus) return false;
  // RNR has no conversation yet, so never ask for a follow-up summary/reason
  if (targetStatus === CRM_LEAD_STATUS.RNR) return false;
  if (
    currentStatus === CRM_LEAD_STATUS.NEW_LEAD ||
    currentStatus === CRM_LEAD_STATUS.FOLLOW_UP ||
    currentStatus === CRM_LEAD_STATUS.RNR
  ) {
    return true;
  }
  if (
    targetStatus === CRM_LEAD_STATUS.NOT_INTERESTED ||
    targetStatus === CRM_LEAD_STATUS.DISCONTINUED
  ) {
    return true;
  }
  return false;
}

export function getFollowUpRequirementHint(currentStatus, targetStatus) {
  if (currentStatus === CRM_LEAD_STATUS.NEW_LEAD) {
    return 'Please record the first call outcome before moving out of New Lead.';
  }
  if (currentStatus === CRM_LEAD_STATUS.FOLLOW_UP || currentStatus === CRM_LEAD_STATUS.RNR) {
    return 'Please record what happened on the callback before changing status.';
  }
  if (
    targetStatus === CRM_LEAD_STATUS.NOT_INTERESTED ||
    targetStatus === CRM_LEAD_STATUS.DISCONTINUED
  ) {
    return 'Please enter the drop-off reason (e.g., fee, distance, joined elsewhere) before marking as Not Interested / Discontinued.';
  }
  return '';
}
