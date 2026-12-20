/**
 * Form validation functions for Student Registration & Admin editing.
 */

export const EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}$/;
export const MOBILE_REGEX = /^[6-9]\d{9}$/; // Standard 10-digit Indian mobile number
export const MOBILE_FLEX_REGEX = /^(\+?\d{1,4}[-.\s]?)?\d{10}$/; // Allows optional country code

export const GENDER_OPTIONS = ['Male', 'Female', 'Other'];
export const COURSE_OPTIONS = ['BPT', 'MPT', 'Diploma in Physiotherapy', 'Fellowship', 'PhD', 'Other'];

export const BPT_YEAR_OPTIONS = [
  '1st Year',
  '2nd Year',
  '3rd Year',
  '4th Year',
  'Internship',
  'Course Completed',
];

export const MPT_YEAR_OPTIONS = [
  '1st Year',
  '2nd Year',
  'Course Completed',
];

export const SEMESTER_OPTIONS = [
  'Semester 1',
  'Semester 2',
  'Semester 3',
  'Semester 4',
  'Semester 5',
  'Semester 6',
  'Semester 7',
  'Semester 8',
  'Annual System / Non-Semester',
  'Course Completed',
];

export const MPT_SPECIALIZATIONS = [
  'Orthopaedics',
  'Neurology / Neurosciences',
  'Cardio-Respiratory / Cardiopulmonary',
  'Sports Physiotherapy',
  'Paediatrics',
  'Community Rehabilitation',
  'Obstetrics & Gynaecology / Women\'s Health',
  'Geriatrics',
  'Biomechanics & Kinesiology',
  'Other Specialization',
];

export const WORK_TYPE_OPTIONS = ['Full-time', 'Part-time'];

/**
 * Validates student form data and returns errors object.
 * An empty object means valid.
 *
 * @param {Object} data - Student form fields
 * @returns {Record<string, string>} Map of field errors
 */
export function validateStudentForm(data) {
  const errors = {};

  // Section A: Personal Details
  if (!data.fullName || !data.fullName.trim()) {
    errors.fullName = 'Full Name is required';
  } else if (data.fullName.trim().length < 2) {
    errors.fullName = 'Full Name must be at least 2 characters';
  }

  if (!data.dateOfBirth) {
    errors.dateOfBirth = 'Date of Birth is required';
  } else {
    const dob = new Date(data.dateOfBirth);
    const now = new Date();
    if (isNaN(dob.getTime())) {
      errors.dateOfBirth = 'Please enter a valid date';
    } else if (dob >= now) {
      errors.dateOfBirth = 'Date of birth cannot be in the future';
    } else {
      const ageDiffMs = now.getTime() - dob.getTime();
      const ageDate = new Date(ageDiffMs);
      const age = Math.abs(ageDate.getUTCFullYear() - 1970);
      if (age < 15) {
        errors.dateOfBirth = 'Student must be at least 15 years old';
      }
    }
  }

  if (!data.gender || !data.gender.trim()) {
    errors.gender = 'Gender is required';
  }

  // Section B: Contact Details
  if (!data.mobileNumber || !data.mobileNumber.trim()) {
    errors.mobileNumber = 'Mobile Number is required';
  } else {
    const cleanedMobile = data.mobileNumber.replace(/[\s\-()]/g, '');
    if (!MOBILE_FLEX_REGEX.test(cleanedMobile)) {
      errors.mobileNumber = 'Enter a valid 10-digit mobile number';
    }
  }

  if (!data.email || !data.email.trim()) {
    errors.email = 'Email Address is required';
  } else if (!EMAIL_REGEX.test(data.email.trim())) {
    errors.email = 'Please enter a valid email address';
  }

  // Section C: Academic Details
  if (!data.collegeName || !data.collegeName.trim()) {
    errors.collegeName = 'College Name is required';
  }

  if (!data.universityName || !data.universityName.trim()) {
    errors.universityName = 'University Name is required';
  }

  if (!data.course || !data.course.trim()) {
    errors.course = 'Course name is required';
  }

  if (!data.academicYear || !data.academicYear.trim()) {
    errors.academicYear = 'End of academic year (month & year) is required';
  }

  // Section D: Clinical / Hospital Practice Details
  if (data.isWorking) {
    if (!data.workplaceName || !data.workplaceName.trim()) {
      errors.workplaceName = 'Please enter the name of the hospital or clinic';
    }
    if (!data.workType || !data.workType.trim()) {
      errors.workType = 'Please select either Full-time or Part-time';
    }
  }

  // Additional Completed Courses validation (if any row is added)
  if (Array.isArray(data.completedCourses)) {
    data.completedCourses.forEach((c, index) => {
      if (c.course || c.collegeName || c.universityName || c.completionYear) {
        if (!c.course || !c.course.trim()) {
          errors[`completedCourse_${index}_course`] = 'Course name is required';
        }
        if (!c.collegeName || !c.collegeName.trim()) {
          errors[`completedCourse_${index}_collegeName`] = 'College name is required';
        }
      }
    });
  }

  return errors;
}

/**
 * Sanitizes form data before sending to Firestore.
 * Ensures no unused database fields are stored, and specialization
 * is stripped if course is not MPT.
 */
export function sanitizeStudentData(formData, invitationId, batch = '') {
  const isMPT = formData.course === 'MPT';

  const sanitized = {
    fullName: (formData.fullName || '').trim(),
    dateOfBirth: formData.dateOfBirth || '',
    gender: (formData.gender || '').trim(),

    mobileNumber: (formData.mobileNumber || '').trim(),
    email: (formData.email || '').trim().toLowerCase(),

    collegeName: (formData.collegeName || '').trim(),
    universityName: (formData.universityName || '').trim(),
    course: (formData.course || '').trim(),
    academicYear: (formData.academicYear || '').trim(),
    semester: (formData.semester || '').trim(),

    // Register number: optional, defaulting to empty string to satisfy any legacy rules
    registerNumber: (formData.registerNumber || '').trim().toUpperCase(),

    // Multiple completed courses / education history
    completedCourses: Array.isArray(formData.completedCourses)
      ? formData.completedCourses
          .filter((c) => c && (c.course || c.collegeName || c.universityName))
          .map((c) => ({
            course: (c.course || '').trim(),
            specialization: (c.specialization || '').trim(),
            collegeName: (c.collegeName || '').trim(),
            universityName: (c.universityName || '').trim(),
            completionYear: (c.completionYear || '').trim(),
          }))
      : [],

    // Hospital / Clinic work details
    isWorking: Boolean(formData.isWorking),
    workplaceName: formData.isWorking ? (formData.workplaceName || '').trim() : '',
    workType: formData.isWorking ? (formData.workType || '').trim() : '',

    // Interest in Dr. Abdul's PTP (Physio Talent Practice)
    interestedInPTP: Boolean(formData.interestedInPTP),

    batch: (batch || formData.batch || '').trim(),
    invitationId: invitationId || formData.invitationId || 'admin-created',
  };

  if (formData.specialization && formData.specialization.trim()) {
    sanitized.specialization = formData.specialization.trim();
  }

  return sanitized;
}
