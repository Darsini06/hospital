import { sanitizeStudentData, validateStudentForm } from '../utils/studentValidation';
import { markInvitationUsed } from './invitationService';

const LOCAL_STUDENTS_KEY = 'dr_abdul_students_v1';
const LOCAL_STUDENTS_SEEDED_KEY = 'dr_abdul_students_seeded_v1';

function getInitialSampleStudents() {
  const now = Date.now();
  return [
    {
      id: 'stu-sample-1',
      fullName: 'Aarav Sundaram',
      dateOfBirth: '2002-05-14',
      gender: 'Male',
      mobileNumber: '9876543210',
      email: 'aarav.sundaram@example.com',
      collegeName: 'Government College of Physiotherapy, Trichy',
      universityName: 'The Tamil Nadu Dr. M.G.R. Medical University',
      course: 'BPT',
      academicYear: 'Internship',
      semester: 'Course Completed',
      registerNumber: 'BPT2022014',
      completedCourses: ['Dry Needling & Cupping Workshop', 'Kinesio Taping Basics'],
      isWorking: false,
      workplaceName: '',
      workType: '',
      interestedInPTP: true,
      batch: 'Batch 1',
      invitationId: 'inv-sample-used-1',
      createdAt: new Date(now - 5 * 86400000).toISOString(),
      updatedAt: new Date(now - 5 * 86400000).toISOString(),
    },
    {
      id: 'stu-sample-2',
      fullName: 'Divya Bharathi R',
      dateOfBirth: '1999-11-22',
      gender: 'Female',
      mobileNumber: '9840112233',
      email: 'divya.bharathi@example.com',
      collegeName: 'SRM College of Physiotherapy, Chennai',
      universityName: 'SRM Institute of Science and Technology',
      course: 'MPT',
      specialization: 'Orthopaedics',
      academicYear: '2nd Year',
      semester: 'Semester 4',
      registerNumber: 'MPT2024089',
      completedCourses: ['Manual Therapy Mulligan Concept', 'Sports Injury Rehab'],
      isWorking: true,
      workplaceName: 'OrthoCare Physiotherapy Clinic, Madurai',
      workType: 'Part-time',
      interestedInPTP: true,
      batch: 'Batch 1',
      invitationId: 'admin-created',
      createdAt: new Date(now - 10 * 86400000).toISOString(),
      updatedAt: new Date(now - 3 * 86400000).toISOString(),
    },
    {
      id: 'stu-sample-3',
      fullName: 'Praveen Kumar M',
      dateOfBirth: '2001-03-08',
      gender: 'Male',
      mobileNumber: '9789001122',
      email: 'praveen.km@example.com',
      collegeName: 'PSG College of Physiotherapy, Coimbatore',
      universityName: 'The Tamil Nadu Dr. M.G.R. Medical University',
      course: 'BPT',
      academicYear: '4th Year',
      semester: 'Semester 8',
      registerNumber: 'BPT2023102',
      completedCourses: ['Electrotherapy Clinical Practice'],
      isWorking: false,
      workplaceName: '',
      workType: '',
      interestedInPTP: true,
      batch: 'Batch 2',
      invitationId: 'admin-created',
      createdAt: new Date(now - 14 * 86400000).toISOString(),
      updatedAt: new Date(now - 14 * 86400000).toISOString(),
    },
    {
      id: 'stu-sample-4',
      fullName: 'Nandhini Selvakumar',
      dateOfBirth: '1998-08-19',
      gender: 'Female',
      mobileNumber: '9443225566',
      email: 'nandhini.physio@example.com',
      collegeName: 'KMCH College of Physiotherapy, Coimbatore',
      universityName: 'The Tamil Nadu Dr. M.G.R. Medical University',
      course: 'MPT',
      specialization: 'Neurology / Neurosciences',
      academicYear: 'Course Completed',
      semester: 'Course Completed',
      registerNumber: 'MPT2022041',
      completedCourses: ['NDT / Bobath Neuro Rehab', 'Stroke Gait Training'],
      isWorking: true,
      workplaceName: 'Surya Neuro Rehab Center, Tirunelveli',
      workType: 'Full-time',
      interestedInPTP: false,
      batch: 'Batch 2',
      invitationId: 'admin-created',
      createdAt: new Date(now - 20 * 86400000).toISOString(),
      updatedAt: new Date(now - 7 * 86400000).toISOString(),
    },
  ];
}

function readLocalStudents() {
  try {
    const raw = localStorage.getItem(LOCAL_STUDENTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local students:', err);
  }

  const seeded = localStorage.getItem(LOCAL_STUDENTS_SEEDED_KEY);
  if (!seeded) {
    const initial = getInitialSampleStudents();
    writeLocalStudents(initial);
    localStorage.setItem(LOCAL_STUDENTS_SEEDED_KEY, 'true');
    return initial;
  }
  return [];
}

function writeLocalStudents(list) {
  try {
    localStorage.setItem(LOCAL_STUDENTS_KEY, JSON.stringify(list));
    localStorage.setItem(LOCAL_STUDENTS_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Failed to save local students:', err);
  }
}

function getTimeMs(val) {
  if (!val) return 0;
  if (val.toMillis) return val.toMillis();
  if (val.toDate) return val.toDate().getTime();
  const t = new Date(val).getTime();
  return isNaN(t) ? 0 : t;
}

/**
 * Check if a student with the given registerNumber already exists.
 * @param {string} registerNumber
 * @param {string} [excludeId]
 * @returns {Promise<boolean>}
 */
export async function checkDuplicateRegisterNumber(registerNumber, excludeId = null) {
  if (!registerNumber) return false;
  const cleanReg = registerNumber.trim().toUpperCase();
  const existing = readLocalStudents();

  return existing.some(
    (s) =>
      (s.registerNumber || '').trim().toUpperCase() === cleanReg &&
      (!excludeId || s.id !== excludeId)
  );
}

/**
 * Register a student using a valid invitation.
 * Validates, inserts record with batch and completed courses, and marks invitation as used.
 *
 * @param {Object} formData
 * @param {Object} invitation
 * @returns {Promise<{ success: boolean, student: Object, error?: string }>}
 */
export async function registerStudent(formData, invitation) {
  const errors = validateStudentForm(formData);
  if (Object.keys(errors).length > 0) {
    const firstKey = Object.keys(errors)[0];
    throw new Error(errors[firstKey]);
  }

  if (formData.registerNumber && formData.registerNumber.trim()) {
    const isDuplicate = await checkDuplicateRegisterNumber(formData.registerNumber);
    if (isDuplicate) {
      throw new Error(
        `A student with Register Number "${formData.registerNumber.toUpperCase()}" is already registered.`
      );
    }
  }

  const isDirect = !invitation || !invitation.id || invitation.id === 'direct-registration';
  const invitationId = isDirect ? 'direct-registration' : invitation.id;
  const batch = invitation?.batch || formData.batch || 'Batch 1';
  const cleanData = sanitizeStudentData(formData, invitationId, batch);
  const nowIso = new Date().toISOString();

  const newStudent = {
    id: `stu-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ...cleanData,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const existing = readLocalStudents();
  writeLocalStudents([newStudent, ...existing]);

  if (!isDirect && invitation?.id) {
    try {
      await markInvitationUsed(invitation.id, newStudent.id, cleanData.email);
    } catch (invErr) {
      console.warn('Could not mark invitation as used:', invErr);
    }
  }

  return {
    success: true,
    student: newStudent,
  };
}

/**
 * Admin creates a student record directly.
 *
 * @param {Object} formData
 * @returns {Promise<{ success: boolean, student: Object }>}
 */
export async function createStudent(formData) {
  const errors = validateStudentForm(formData);
  if (Object.keys(errors).length > 0) {
    const firstKey = Object.keys(errors)[0];
    throw new Error(errors[firstKey]);
  }

  if (formData.registerNumber && formData.registerNumber.trim()) {
    const isDuplicate = await checkDuplicateRegisterNumber(formData.registerNumber);
    if (isDuplicate) {
      throw new Error(
        `A student with Register Number "${formData.registerNumber.toUpperCase()}" already exists.`
      );
    }
  }

  const cleanData = sanitizeStudentData(formData, 'admin-created', formData.batch || '');
  const nowIso = new Date().toISOString();

  const newStudent = {
    id: `stu-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    ...cleanData,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const existing = readLocalStudents();
  writeLocalStudents([newStudent, ...existing]);

  return {
    success: true,
    student: newStudent,
  };
}

/**
 * Get all students with robust filtering and search.
 * Filters: search, course, collegeName, academicYear, batch.
 *
 * @param {Object} [filters={}]
 * @returns {Promise<Array>}
 */
export async function getStudents(filters = {}) {
  let list = [...readLocalStudents()].sort(
    (a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt)
  );

  const { search, course, collegeName, academicYear, batch } = filters;

  if (course && course !== 'ALL') {
    list = list.filter((s) => s.course === course);
  }

  if (collegeName && collegeName !== 'ALL') {
    list = list.filter((s) => (s.collegeName || '').toLowerCase() === collegeName.toLowerCase());
  }

  if (academicYear && academicYear !== 'ALL') {
    list = list.filter((s) => (s.academicYear || '').toLowerCase() === academicYear.toLowerCase());
  }

  if (batch && batch !== 'ALL') {
    list = list.filter((s) => (s.batch || '').toLowerCase() === batch.toLowerCase());
  }

  if (search && search.trim()) {
    const queryTerm = search.trim().toLowerCase();
    list = list.filter((s) => {
      const nameMatch = (s.fullName || '').toLowerCase().includes(queryTerm);
      const regMatch = (s.registerNumber || '').toLowerCase().includes(queryTerm);
      const emailMatch = (s.email || '').toLowerCase().includes(queryTerm);
      const collegeMatch = (s.collegeName || '').toLowerCase().includes(queryTerm);
      const workMatch = (s.workplaceName || '').toLowerCase().includes(queryTerm);
      const batchMatch = (s.batch || '').toLowerCase().includes(queryTerm);
      return nameMatch || regMatch || emailMatch || collegeMatch || workMatch || batchMatch;
    });
  }

  return list;
}

/**
 * Get a single student by ID.
 *
 * @param {string} id
 * @returns {Promise<Object|null>}
 */
export async function getStudentById(id) {
  if (!id) return null;
  const existing = readLocalStudents();
  return existing.find((s) => s.id === id) || null;
}

/**
 * Update a student record.
 * Sanitizes fields to ensure no unused fields remain.
 *
 * @param {string} id
 * @param {Object} formData
 * @returns {Promise<boolean>}
 */
export async function updateStudent(id, formData) {
  const errors = validateStudentForm(formData);
  if (Object.keys(errors).length > 0) {
    const firstKey = Object.keys(errors)[0];
    throw new Error(errors[firstKey]);
  }

  if (formData.registerNumber && formData.registerNumber.trim()) {
    const isDuplicate = await checkDuplicateRegisterNumber(formData.registerNumber, id);
    if (isDuplicate) {
      throw new Error(
        `Another student with Register Number "${formData.registerNumber.toUpperCase()}" already exists.`
      );
    }
  }

  const existing = readLocalStudents();
  const current = existing.find((s) => s.id === id);
  if (!current) {
    throw new Error('Student record not found.');
  }

  const cleanData = sanitizeStudentData(
    formData,
    formData.invitationId || current.invitationId || 'admin-updated',
    formData.batch || ''
  );

  const updatedRecord = {
    ...current,
    fullName: cleanData.fullName,
    dateOfBirth: cleanData.dateOfBirth,
    gender: cleanData.gender,
    mobileNumber: cleanData.mobileNumber,
    email: cleanData.email,
    collegeName: cleanData.collegeName,
    universityName: cleanData.universityName,
    course: cleanData.course,
    academicYear: cleanData.academicYear,
    semester: cleanData.semester,
    registerNumber: cleanData.registerNumber || '',
    completedCourses: cleanData.completedCourses || [],
    isWorking: cleanData.isWorking,
    workplaceName: cleanData.workplaceName,
    workType: cleanData.workType,
    interestedInPTP: cleanData.interestedInPTP,
    batch: cleanData.batch || '',
    updatedAt: new Date().toISOString(),
  };

  if (cleanData.course === 'MPT' && cleanData.specialization) {
    updatedRecord.specialization = cleanData.specialization;
  } else {
    delete updatedRecord.specialization;
  }

  writeLocalStudents(existing.map((s) => (s.id === id ? updatedRecord : s)));
  return true;
}

/**
 * Delete a student record permanently.
 *
 * @param {string} id
 * @returns {Promise<boolean>}
 */
export async function deleteStudent(id) {
  const existing = readLocalStudents();
  writeLocalStudents(existing.filter((s) => s.id !== id));
  return true;
}
