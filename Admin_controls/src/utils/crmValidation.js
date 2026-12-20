/**
 * Comprehensive validation & normalization helpers for CRM Lead Add / Edit / Follow-Up forms.
 */

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
export const PHONE_FLEX_REGEX = /^(\+?\d{1,3}[-.\s]?)?[6-9]\d{9}$/;
export const TEN_DIGIT_REGEX = /^\d{10}$/;

/**
 * Strip non-digits and extract the trailing 10 digits for comparison/normalization
 * (e.g. "+91 98421-56789" -> "9842156789")
 */
export function normalizePhoneDigits(value) {
  const digits = String(value || '').replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) {
    return digits.slice(-10);
  }
  if (digits.length > 10 && digits.startsWith('0')) {
    return digits.slice(-10);
  }
  return digits;
}

/**
 * Check if a phone string is a valid 10-digit phone number (optional +91 prefix)
 * and not a dummy repeated-digit string like 0000000000 or 9999999999.
 */
export function isValidPhoneNumber(value) {
  const raw = String(value || '').trim();
  if (!raw) return false;
  // Disallow letters or unexpected symbols
  if (/[^0-9+\-\s()]/.test(raw)) return false;

  const normalized = normalizePhoneDigits(raw);
  if (!TEN_DIGIT_REGEX.test(normalized)) return false;

  // Reject all-same-digit dummy numbers (e.g. 0000000000, 1111111111)
  if (/^(\d)\1{9}$/.test(normalized)) return false;

  // Standard Indian mobile starts with 6-9 (allow +91 or 10-digit)
  return PHONE_FLEX_REGEX.test(raw.replace(/[\s\-()]/g, '')) || /^[6-9]\d{9}$/.test(normalized);
}

/**
 * Sanitize live phone input to digits, +, -, space, parentheses
 */
export function sanitizePhoneInput(value) {
  return String(value || '').replace(/[^0-9+\-\s()]/g, '').slice(0, 16);
}

/**
 * Validate all CRM Lead Add / Edit fields.
 * Checks required fields, phone & alternate phone format, same-number conflict,
 * duplicate phone across existing leads, age, native place, email, and dates.
 *
 * @param {Object} data - formData
 * @param {Object} options - { existingLeads, excludeLeadId, today }
 * @returns {Record<string, string>} map of field errors
 */
export function validateCrmLeadForm(data, { existingLeads = [], excludeLeadId = null, today = '' } = {}) {
  const errors = {};

  // 1. Entry Channel (Filled Via)
  if (!data.sourceChannel || !String(data.sourceChannel).trim()) {
    errors.sourceChannel = 'Select the channel through which you are filling details.';
  }

  // 2. Lead Status & Doctor
  if (!data.leadStatus || !String(data.leadStatus).trim()) {
    errors.leadStatus = 'Select a lead status.';
  }
  if (!data.doctor || !String(data.doctor).trim()) {
    errors.doctor = 'Select a consulting doctor.';
  }

  // 3. Lead Date
  if (!data.leadDate || !String(data.leadDate).trim()) {
    errors.leadDate = 'Lead date is required.';
  } else if (today && data.leadDate > today) {
    errors.leadDate = 'Lead date cannot be in the future.';
  }

  // 4. Full Name
  const trimmedName = String(data.name || '').trim();
  if (!trimmedName) {
    errors.name = 'Lead / Patient full name is required.';
  } else if (trimmedName.length < 2) {
    errors.name = 'Full name must be at least 2 characters.';
  } else if (/^\d+$/.test(trimmedName)) {
    errors.name = 'Full name cannot contain only numbers.';
  }

  // 5. Native Place (optional, but if entered must be meaningful)
  const trimmedPlace = String(data.nativePlace || '').trim();
  if (trimmedPlace && trimmedPlace.length < 2) {
    errors.nativePlace = 'Native place must be at least 2 characters.';
  } else if (trimmedPlace && /^\d+$/.test(trimmedPlace)) {
    errors.nativePlace = 'Enter a valid native place name.';
  }

  // 6. Date of Birth (optional, valid date, cannot be in the future)
  if (data.dateOfBirth) {
    const dob = new Date(data.dateOfBirth);
    if (isNaN(dob.getTime())) {
      errors.dateOfBirth = 'Enter a valid Date of Birth.';
    } else if (today && data.dateOfBirth > today) {
      errors.dateOfBirth = 'Date of Birth cannot be in the future.';
    }
  }

  // 7. Primary Phone Number (required + 10-digit valid mobile + duplicate check)
  const trimmedPhone = String(data.phone || '').trim();
  const normPrimary = normalizePhoneDigits(trimmedPhone);

  if (!trimmedPhone) {
    errors.phone = 'Primary phone number is required.';
  } else if (!isValidPhoneNumber(trimmedPhone)) {
    errors.phone = 'Enter a valid 10-digit mobile number (starting with 6–9).';
  } else if (Array.isArray(existingLeads) && existingLeads.length > 0) {
    const duplicate = existingLeads.find((l) => {
      if (excludeLeadId && l.id === excludeLeadId) return false;
      const existingPrimary = normalizePhoneDigits(l.phone);
      const existingAlt = normalizePhoneDigits(l.alternatePhone);
      return (
        (existingPrimary && existingPrimary === normPrimary) ||
        (existingAlt && existingAlt === normPrimary)
      );
    });
    if (duplicate) {
      errors.phone = `Phone already exists in ${duplicate.leadCode || 'CRM'} (${duplicate.name}).`;
    }
  }

  // 8. Alternate Phone Number (optional, but if provided must be valid, distinct from primary, & not duplicate)
  const trimmedAlt = String(data.alternatePhone || '').trim();
  const normAlt = normalizePhoneDigits(trimmedAlt);

  if (trimmedAlt) {
    if (!isValidPhoneNumber(trimmedAlt)) {
      errors.alternatePhone = 'Enter a valid 10-digit alternate mobile number (starting with 6–9).';
    } else if (normPrimary && normAlt === normPrimary) {
      errors.alternatePhone = 'Alternate phone cannot be the same as primary phone number.';
    } else if (Array.isArray(existingLeads) && existingLeads.length > 0) {
      const dupAlt = existingLeads.find((l) => {
        if (excludeLeadId && l.id === excludeLeadId) return false;
        const existingPrimary = normalizePhoneDigits(l.phone);
        const existingAlt = normalizePhoneDigits(l.alternatePhone);
        return (
          (existingPrimary && existingPrimary === normAlt) ||
          (existingAlt && existingAlt === normAlt)
        );
      });
      if (dupAlt) {
        errors.alternatePhone = `Alternate phone already exists in ${dupAlt.leadCode || 'CRM'} (${dupAlt.name}).`;
      }
    }
  }

  // 9. Email (optional, valid format if entered)
  const trimmedEmail = String(data.email || '').trim();
  if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address (e.g. name@example.com).';
  }

  // 10. Follow-Up Date & Time consistency
  if (data.followUpDate && data.leadDate && data.followUpDate < data.leadDate) {
    errors.followUpDate = 'Follow-Up date cannot be earlier than the Lead date.';
  }
  if (String(data.followUpTime || '').trim() && !data.followUpDate) {
    errors.followUpDate = 'Select a Follow-Up date when specifying a Follow-Up time.';
  }

  return errors;
}

/**
 * Validate Quick Log Follow-Up modal form
 */
export function validateFollowUpForm(data, leadDate = '') {
  const errors = {};
  if (!String(data.channel || '').trim()) {
    errors.channel = 'Select how you contacted the patient.';
  }
  if (!String(data.newStatus || '').trim()) {
    errors.newStatus = 'Select a target lead status.';
  }
  if (data.newStatus !== 'RNR') {
    if (!String(data.note || '').trim()) {
      errors.note = 'Follow-up summary / outcome is compulsory before saving.';
    } else if (String(data.note).trim().length < 3) {
      errors.note = 'Please enter at least 3 characters for the follow-up note.';
    }
  }
  if (data.nextFollowUpDate && leadDate && data.nextFollowUpDate < leadDate) {
    errors.nextFollowUpDate = 'Next follow-up date cannot be before the lead date.';
  }
  if (String(data.nextFollowUpTime || '').trim() && !data.nextFollowUpDate) {
    errors.nextFollowUpDate = 'Select a next follow-up date when specifying a time.';
  }
  return errors;
}

/**
 * Validate Consultation booking popup required fields
 */
export function validateConsultationForm(data, today = '') {
  const errors = {};
  if (!String(data.doctor || '').trim()) {
    errors.doctor = 'Please select the consulting doctor.';
  }
  if (!String(data.consultationType || '').trim()) {
    errors.consultationType = 'Please select consultation type.';
  }
  if (!String(data.consultationDate || '').trim()) {
    errors.consultationDate = 'Consultation date is required.';
  } else if (today && data.consultationDate < today) {
    errors.consultationDate = 'Consultation date cannot be in the past.';
  }
  if (!String(data.timeSlot || '').trim()) {
    errors.timeSlot = 'Preferred time slot is required.';
  }
  if (!String(data.condition || '').trim()) {
    errors.condition = 'Chief complaint / condition is required for consultation.';
  }
  return errors;
}

/**
 * Validate full Consultation Create / Edit modal form (patient details + appointment details)
 */
export function validateDirectConsultationForm(data, { today = '', isCreate = false } = {}) {
  const errors = {
    ...validateConsultationForm(data, isCreate ? today : ''),
  };

  const trimmedName = String(data.name || '').trim();
  if (!trimmedName) {
    errors.name = 'Patient full name is required.';
  } else if (trimmedName.length < 2) {
    errors.name = 'Full name must be at least 2 characters.';
  } else if (/^\d+$/.test(trimmedName)) {
    errors.name = 'Full name cannot contain only numbers.';
  }

  const trimmedPlace = String(data.nativePlace || '').trim();
  if (trimmedPlace && trimmedPlace.length < 2) {
    errors.nativePlace = 'Native place must be at least 2 characters.';
  } else if (trimmedPlace && /^\d+$/.test(trimmedPlace)) {
    errors.nativePlace = 'Enter a valid native place name.';
  }

  if (data.dateOfBirth) {
    const dob = new Date(data.dateOfBirth);
    if (isNaN(dob.getTime())) {
      errors.dateOfBirth = 'Enter a valid Date of Birth.';
    } else if (today && data.dateOfBirth > today) {
      errors.dateOfBirth = 'Date of Birth cannot be in the future.';
    }
  }

  const trimmedPhone = String(data.phone || '').trim();
  const normPrimary = normalizePhoneDigits(trimmedPhone);
  if (!trimmedPhone) {
    errors.phone = 'Primary phone number is required.';
  } else if (!isValidPhoneNumber(trimmedPhone)) {
    errors.phone = 'Enter a valid 10-digit mobile number (starting with 6–9).';
  }

  const trimmedAlt = String(data.alternatePhone || '').trim();
  if (trimmedAlt) {
    if (!isValidPhoneNumber(trimmedAlt)) {
      errors.alternatePhone = 'Enter a valid 10-digit alternate mobile number.';
    } else if (normalizePhoneDigits(trimmedAlt) === normPrimary) {
      errors.alternatePhone = 'Alternate phone cannot be the same as primary phone.';
    }
  }

  const trimmedEmail = String(data.email || '').trim();
  if (trimmedEmail && !EMAIL_REGEX.test(trimmedEmail)) {
    errors.email = 'Please enter a valid email address.';
  }

  return errors;
}
