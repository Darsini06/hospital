import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import {
  ArrowLeft,
  GraduationCap,
  User,
  Phone,
  Mail,
  Calendar,
  Building2,
  BookOpen,
  Award,
  Clock,
  Edit2,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  X,
  ShieldCheck,
  Stethoscope,
  Briefcase,
  CheckSquare,
  Layers,
  Plus,
} from 'lucide-react';
import {
  getStudentById,
  updateStudent,
  deleteStudent,
} from '../../services/studentService';
import {
  validateStudentForm,
  GENDER_OPTIONS,
  BPT_YEAR_OPTIONS,
  MPT_YEAR_OPTIONS,
  SEMESTER_OPTIONS,
  MPT_SPECIALIZATIONS,
  WORK_TYPE_OPTIONS,
} from '../../utils/studentValidation';
import '../../styles/adminStudents.css';

export default function StudentDetails() {
  const { id } = useParams();
  const navigate = useNavigate();

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Edit modal
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [formData, setFormData] = useState({});
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Delete modal
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Notification
  const [notification, setNotification] = useState(null);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const loadStudent = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getStudentById(id);
      if (!data) {
        setError('Student record not found.');
      } else {
        setStudent(data);
      }
    } catch (err) {
      console.error('Failed to load student details:', err);
      setError('Unable to load student record.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStudent();
  }, [id]);

  const handleOpenEdit = () => {
    if (!student) return;
    setFormData({
      fullName: student.fullName || '',
      dateOfBirth: student.dateOfBirth || '',
      gender: student.gender || '',
      mobileNumber: student.mobileNumber || '',
      email: student.email || '',
      collegeName: student.collegeName || '',
      universityName: student.universityName || '',
      course: student.course || 'BPT',
      specialization: student.specialization || '',
      academicYear: student.academicYear || '',
      semester: student.semester || '',
      batch: student.batch || 'Batch 1',
      isWorking: Boolean(student.isWorking),
      workplaceName: student.workplaceName || '',
      workType: student.workType || 'Full-time',
      interestedInPTP: Boolean(student.interestedInPTP),
      completedCourses: Array.isArray(student.completedCourses) ? [...student.completedCourses] : [],
      invitationId: student.invitationId || 'admin-updated',
    });
    setFormErrors({});
    setModalError('');
    setIsEditModalOpen(true);
  };

  const handleFormFieldChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => {
      const updated = {
        ...prev,
        [name]: type === 'checkbox' ? checked : value,
      };
      if (name === 'course' && value === 'BPT') {
        updated.specialization = '';
      }
      return updated;
    });

    if (formErrors[name]) {
      setFormErrors((prev) => {
        const next = { ...prev };
        delete next[name];
        return next;
      });
    }
  };

  const handleFormSubmit = async (e) => {
    e.preventDefault();
    setModalError('');

    const validationErrors = validateStudentForm(formData);
    if (Object.keys(validationErrors).length > 0) {
      setFormErrors(validationErrors);
      return;
    }

    setFormSubmitting(true);
    try {
      await updateStudent(id, formData);
      showNotification('Student details updated successfully.');
      setIsEditModalOpen(false);
      loadStudent();
    } catch (err) {
      console.error('Failed to update student:', err);
      setModalError(err.message || 'Failed to update student record.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleDeleteStudent = async () => {
    setDeleteLoading(true);
    try {
      await deleteStudent(id);
      showNotification('Student record permanently deleted.');
      setIsDeleteModalOpen(false);
      navigate('/admin/students');
    } catch (err) {
      console.error('Failed to delete student:', err);
      alert('Failed to delete student record.');
    } finally {
      setDeleteLoading(false);
    }
  };

  const formatTimestamp = (ts) => {
    if (!ts) return '—';
    try {
      const date = ts.toDate ? ts.toDate() : new Date(ts);
      return date.toLocaleString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return '—';
    }
  };

  if (loading) {
    return (
      <div className="admin-page admin-page-wide">
        <div className="admin-loading-state">
          <RefreshCw size={32} className="admin-spinner-icon" />
          <p>Loading student profile...</p>
        </div>
      </div>
    );
  }

  if (error || !student) {
    return (
      <div className="admin-page admin-page-wide">
        <div className="admin-alert admin-alert-error" style={{ margin: '2rem 0' }}>
          <AlertCircle size={18} />
          <span>{error || 'Student not found.'}</span>
        </div>
        <Link to="/admin/students" className="admin-btn admin-btn-primary">
          <ArrowLeft size={16} /> Back to Students
        </Link>
      </div>
    );
  }

  return (
    <div className="admin-page admin-page-wide">
      {/* Toast Alert */}
      {notification && (
        <div
          className={`admin-toast-alert ${
            notification.type === 'error' ? 'admin-toast-error' : 'admin-toast-success'
          }`}
        >
          {notification.type === 'error' ? (
            <AlertCircle size={17} />
          ) : (
            <CheckCircle2 size={17} />
          )}
          <span>{notification.msg}</span>
        </div>
      )}

      {/* Breadcrumb Navigation */}
      <div className="admin-breadcrumbs">
        <Link
          to="/admin/students"
          className="admin-breadcrumb-link"
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
        >
          <ArrowLeft size={14} /> Back to Students Directory
        </Link>
      </div>

      <div className="student-details-wrapper">
        {/* Profile Hero Header */}
        <div className="student-details-hero">
          <div className="student-details-hero-left">
            <div className="student-avatar">
              {student.fullName ? student.fullName.charAt(0).toUpperCase() : 'S'}
            </div>
            <div>
              <h1 className="student-details-name">{student.fullName}</h1>
              <div className="student-details-reg">
                <span className="status-badge badge-confirmed" style={{ fontWeight: 600 }}>
                  <Layers size={13} style={{ marginRight: '4px' }} />
                  {student.batch || 'Batch 1'}
                </span>
                {' • '}
                <span
                  className={`course-badge ${
                    student.course === 'MPT' ? 'course-badge-mpt' : 'course-badge-bpt'
                  }`}
                  style={{ marginLeft: '0.35rem' }}
                >
                  {student.course}
                  {student.specialization ? ` (${student.specialization})` : ''}
                </span>
              </div>
            </div>
          </div>

          <div className="admin-students-actions">
            <button className="admin-btn admin-btn-outline" onClick={handleOpenEdit}>
              <Edit2 size={15} /> Edit Details
            </button>
            <button
              className="admin-btn admin-btn-danger"
              onClick={() => setIsDeleteModalOpen(true)}
            >
              <Trash2 size={15} /> Delete Record
            </button>
          </div>
        </div>

        {/* 3 Main Sections: Personal, Contact, Academic */}
        <div className="student-details-sections">
          {/* Section A: Personal Details */}
          <div className="student-detail-box">
            <div className="student-detail-box-title">
              <User size={16} /> Section A: Personal Details
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Full Name</span>
              <span className="student-detail-val">{student.fullName}</span>
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Date of Birth</span>
              <span className="student-detail-val">{student.dateOfBirth}</span>
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Gender</span>
              <span className="student-detail-val">{student.gender}</span>
            </div>
          </div>

          {/* Section B: Contact Details */}
          <div className="student-detail-box">
            <div className="student-detail-box-title">
              <Phone size={16} /> Section B: Contact Details
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Mobile Number</span>
              <span className="student-detail-val">
                <a
                  href={`tel:${student.mobileNumber}`}
                  style={{ color: 'var(--admin-accent)', textDecoration: 'none' }}
                >
                  {student.mobileNumber}
                </a>
              </span>
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Email Address</span>
              <span className="student-detail-val">
                <a
                  href={`mailto:${student.email}`}
                  style={{ color: 'var(--admin-accent)', textDecoration: 'none' }}
                >
                  {student.email}
                </a>
              </span>
            </div>
          </div>

          {/* Section C: Academic Details */}
          <div className="student-detail-box">
            <div className="student-detail-box-title">
              <BookOpen size={16} /> Section C: Academic Details
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">Course</span>
              <span className="student-detail-val">
                {student.course || '—'}
              </span>
            </div>
            {student.specialization && (
              <div className="student-detail-row">
                <span className="student-detail-lbl">Specialization</span>
                <span className="student-detail-val" style={{ color: 'var(--admin-accent)' }}>
                  {student.specialization}
                </span>
              </div>
            )}
            <div className="student-detail-row">
              <span className="student-detail-lbl">College Name</span>
              <span className="student-detail-val">{student.collegeName}</span>
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">University Name</span>
              <span className="student-detail-val">{student.universityName}</span>
            </div>
            <div className="student-detail-row">
              <span className="student-detail-lbl">End of Academic Year</span>
              <span className="student-detail-val">{student.academicYear || '—'}</span>
            </div>
            {student.semester && (
              <div className="student-detail-row">
                <span className="student-detail-lbl">Semester</span>
                <span className="student-detail-val">{student.semester}</span>
              </div>
            )}
            <div className="student-detail-row">
              <span className="student-detail-lbl">Assigned Batch</span>
              <span className="student-detail-val" style={{ fontWeight: 600 }}>{student.batch || 'Batch 1'}</span>
            </div>
          </div>
        </div>

        {/* Section D: Clinical Practice & PTP Interest */}
        <div style={{ marginTop: '1.25rem' }}>
          <div className="student-detail-box">
            <div className="student-detail-box-title">
              <Stethoscope size={16} /> Section D: Clinical Practice & PTP Career Program
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
              <div className="student-detail-row" style={{ borderBottom: 'none' }}>
                <span className="student-detail-lbl">Currently Working in Clinic/Hospital:</span>
                <span className="student-detail-val" style={{ fontWeight: 600 }}>
                  {student.isWorking ? 'Yes' : 'No'}
                </span>
              </div>
              {student.isWorking && (
                <>
                  <div className="student-detail-row" style={{ borderBottom: 'none' }}>
                    <span className="student-detail-lbl">Hospital / Clinic Name:</span>
                    <span className="student-detail-val" style={{ fontWeight: 600 }}>
                      {student.workplaceName || '—'}
                    </span>
                  </div>
                  <div className="student-detail-row" style={{ borderBottom: 'none' }}>
                    <span className="student-detail-lbl">Employment Type:</span>
                    <span className="student-detail-val">
                      {student.workType || '—'}
                    </span>
                  </div>
                </>
              )}
              <div className="student-detail-row" style={{ borderBottom: 'none' }}>
                <span className="student-detail-lbl">Dr. Abdul's PTP (Physio Talent Practice):</span>
                <span
                  className="student-detail-val"
                  style={{
                    fontWeight: 700,
                    color: student.interestedInPTP ? '#059669' : '#64748b',
                  }}
                >
                  {student.interestedInPTP ? 'Interested to Join' : 'Not Opted'}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Section E: Additional Completed Courses in Different Colleges */}
        {student.completedCourses && student.completedCourses.length > 0 && (
          <div style={{ marginTop: '1.25rem' }}>
            <div className="student-detail-box">
              <div className="student-detail-box-title">
                <Award size={16} /> Completed Courses & Degrees ({student.completedCourses.length})
              </div>
              <div className="bookings-table-wrap" style={{ marginTop: '0.75rem', border: '1px solid #e2e8f0' }}>
                <table className="bookings-table">
                  <thead>
                    <tr>
                      <th>#</th>
                      <th>Course</th>
                      <th>Specialization</th>
                      <th>College Name</th>
                      <th>University</th>
                      <th>Passing Year</th>
                    </tr>
                  </thead>
                  <tbody>
                    {student.completedCourses.map((c, idx) => (
                      <tr key={idx}>
                        <td>{idx + 1}</td>
                        <td style={{ fontWeight: 600 }}>{c.course || '—'}</td>
                        <td>{c.specialization || '—'}</td>
                        <td>{c.collegeName || '—'}</td>
                        <td>{c.universityName || '—'}</td>
                        <td>{c.completionYear || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Registry & Audit Metadata */}
        <div
          style={{
            marginTop: '1.75rem',
            padding: '1rem 1.25rem',
            background: 'var(--admin-surface-2)',
            borderRadius: 'var(--admin-radius)',
            border: '1px solid var(--admin-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '1rem',
            fontSize: '0.85rem',
            color: 'var(--admin-text-muted)',
          }}
        >
          <div style={{ display: 'flex', gap: '1.5rem', flexWrap: 'wrap' }}>
            <span>
              <strong>Registered:</strong> {formatTimestamp(student.createdAt)}
            </span>
            <span>
              <strong>Last Updated:</strong> {formatTimestamp(student.updatedAt)}
            </span>
            <span>
              <strong>Invitation ID:</strong>{' '}
              <code style={{ background: '#e2e8f0', padding: '2px 6px', borderRadius: '4px' }}>
                {student.invitationId || 'N/A'}
              </code>
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: '#16a34a', fontWeight: 600 }}>
            <ShieldCheck size={16} /> Verified Database Record
          </div>
        </div>
      </div>

      {/* Edit Modal */}
      {isEditModalOpen && (
        <div className="admin-modal-overlay">
          <div className="admin-modal admin-modal-wide">
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Edit Student Profile</h2>
              <button
                className="admin-modal-close"
                onClick={() => setIsEditModalOpen(false)}
                aria-label="Close modal"
              >
                <X size={18} />
              </button>
            </div>

            {modalError && (
              <div className="admin-alert admin-alert-error" style={{ margin: '1rem 1.5rem 0' }}>
                <AlertCircle size={16} />
                <span>{modalError}</span>
              </div>
            )}

            <form onSubmit={handleFormSubmit} noValidate>
              <div className="admin-modal-body">
                {/* Personal Section */}
                <h4 style={{ margin: '0 0 0.75rem 0', color: 'var(--admin-accent)' }}>
                  Personal & Contact Details
                </h4>
                <div className="admin-form-grid" style={{ marginBottom: '1.25rem' }}>
                  <div className="admin-field-group">
                    <label className="admin-field-label">Full Name *</label>
                    <input
                      type="text"
                      name="fullName"
                      className={`admin-field-input ${formErrors.fullName ? 'has-error' : ''}`}
                      value={formData.fullName}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.fullName && (
                      <span className="admin-field-error">{formErrors.fullName}</span>
                    )}
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">Date of Birth *</label>
                    <input
                      type="date"
                      name="dateOfBirth"
                      className={`admin-field-input ${formErrors.dateOfBirth ? 'has-error' : ''}`}
                      value={formData.dateOfBirth}
                      onChange={handleFormFieldChange}
                      max={new Date().toISOString().split('T')[0]}
                      required
                    />
                    {formErrors.dateOfBirth && (
                      <span className="admin-field-error">{formErrors.dateOfBirth}</span>
                    )}
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">Gender *</label>
                    <select
                      name="gender"
                      className={`admin-field-select ${formErrors.gender ? 'has-error' : ''}`}
                      value={formData.gender}
                      onChange={handleFormFieldChange}
                      required
                    >
                      <option value="">Select Gender</option>
                      {GENDER_OPTIONS.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">Mobile Number *</label>
                    <input
                      type="tel"
                      name="mobileNumber"
                      className={`admin-field-input ${formErrors.mobileNumber ? 'has-error' : ''}`}
                      value={formData.mobileNumber}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.mobileNumber && (
                      <span className="admin-field-error">{formErrors.mobileNumber}</span>
                    )}
                  </div>

                  <div className="admin-field-group" style={{ gridColumn: 'span 2' }}>
                    <label className="admin-field-label">Email Address *</label>
                    <input
                      type="email"
                      name="email"
                      className={`admin-field-input ${formErrors.email ? 'has-error' : ''}`}
                      value={formData.email}
                      onChange={handleFormFieldChange}
                      required
                    />
                  </div>
                </div>

                {/* Academic Section */}
                <h4 style={{ margin: '1.25rem 0 0.75rem 0', color: 'var(--admin-accent)' }}>
                  Academic & Enrollment Details
                </h4>
                <div className="admin-form-grid" style={{ marginBottom: '1.25rem' }}>
                  <div className="admin-field-group">
                    <label className="admin-field-label">Course Name *</label>
                    <input
                      type="text"
                      name="course"
                      className={`admin-field-input ${formErrors.course ? 'has-error' : ''}`}
                      placeholder="E.g., BPT, MPT, Diploma"
                      value={formData.course || ''}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.course && (
                      <span className="admin-field-error">{formErrors.course}</span>
                    )}
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">End of Academic Year (Month & Year) *</label>
                    <input
                      type="month"
                      name="academicYear"
                      className={`admin-field-input ${formErrors.academicYear ? 'has-error' : ''}`}
                      value={formData.academicYear || ''}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.academicYear && (
                      <span className="admin-field-error">{formErrors.academicYear}</span>
                    )}
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">Assigned Batch</label>
                    <input
                      type="text"
                      name="batch"
                      className="admin-field-input"
                      placeholder="E.g., Batch 1, Batch 2"
                      value={formData.batch || ''}
                      onChange={handleFormFieldChange}
                    />
                  </div>

                  <div className="admin-field-group">
                    <label className="admin-field-label">College Name *</label>
                    <input
                      type="text"
                      name="collegeName"
                      className={`admin-field-input ${formErrors.collegeName ? 'has-error' : ''}`}
                      value={formData.collegeName}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.collegeName && (
                      <span className="admin-field-error">{formErrors.collegeName}</span>
                    )}
                  </div>

                  <div className="admin-field-group admin-form-grid-full">
                    <label className="admin-field-label">University Name *</label>
                    <input
                      type="text"
                      name="universityName"
                      className={`admin-field-input ${formErrors.universityName ? 'has-error' : ''}`}
                      value={formData.universityName}
                      onChange={handleFormFieldChange}
                      required
                    />
                    {formErrors.universityName && (
                      <span className="admin-field-error">{formErrors.universityName}</span>
                    )}
                  </div>
                </div>

                {/* Professional Practice Details */}
                <h4 style={{ margin: '1.25rem 0 0.75rem 0', color: 'var(--admin-accent)' }}>
                  Clinical Employment & PTP Program
                </h4>
                <div style={{ background: '#f8fafc', padding: '1rem', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '1rem' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, cursor: 'pointer', marginBottom: '0.75rem' }}>
                    <input
                      type="checkbox"
                      name="isWorking"
                      checked={formData.isWorking}
                      onChange={handleFormFieldChange}
                      style={{ width: '18px', height: '18px' }}
                    />
                    <span>Currently working in a hospital or clinic</span>
                  </label>

                  {formData.isWorking && (
                    <div className="admin-form-grid" style={{ marginTop: '0.75rem' }}>
                      <div className="admin-field-group">
                        <label className="admin-field-label">Hospital / Clinic Name</label>
                        <input
                          type="text"
                          name="workplaceName"
                          className="admin-field-input"
                          value={formData.workplaceName || ''}
                          onChange={handleFormFieldChange}
                        />
                      </div>
                      <div className="admin-field-group">
                        <label className="admin-field-label">Employment Type</label>
                        <select
                          name="workType"
                          className="admin-field-select"
                          value={formData.workType || 'Full-time'}
                          onChange={handleFormFieldChange}
                        >
                          {WORK_TYPE_OPTIONS.map((wt) => (
                            <option key={wt} value={wt}>
                              {wt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontWeight: 600, cursor: 'pointer', marginTop: '0.75rem' }}>
                    <input
                      type="checkbox"
                      name="interestedInPTP"
                      checked={formData.interestedInPTP}
                      onChange={handleFormFieldChange}
                      style={{ width: '18px', height: '18px' }}
                    />
                    <span>Interested in joining Dr. Abdul's PTP (Physio Talent Practice)</span>
                  </label>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setIsEditModalOpen(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={formSubmitting}
                >
                  {formSubmitting ? 'Saving Changes...' : 'Save Student Details'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {isDeleteModalOpen && (
        <div className="admin-modal-overlay">
          <div className="admin-modal">
            <div className="admin-modal-header">
              <h2 className="admin-modal-title">Delete Student Record</h2>
              <button
                className="admin-modal-close"
                onClick={() => setIsDeleteModalOpen(false)}
              >
                <X size={18} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ color: 'var(--admin-text)', lineHeight: 1.6 }}>
                Are you sure you want to permanently delete the student record for{' '}
                <strong>{student.fullName}</strong>?
              </p>
              <p style={{ color: '#ef4444', fontSize: '0.875rem', marginTop: '0.5rem' }}>
                Warning: This action cannot be undone and will permanently remove this student from
                the database.
              </p>
            </div>
            <div className="admin-modal-footer">
              <button
                className="admin-btn admin-btn-outline"
                onClick={() => setIsDeleteModalOpen(false)}
                disabled={deleteLoading}
              >
                Cancel
              </button>
              <button
                className="admin-btn admin-btn-danger"
                onClick={handleDeleteStudent}
                disabled={deleteLoading}
              >
                {deleteLoading ? 'Deleting...' : 'Yes, Delete Record'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
