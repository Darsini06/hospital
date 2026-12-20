import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  GraduationCap,
  Search,
  Plus,
  Eye,
  Edit2,
  Trash2,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Users,
  Building2,
  Award,
  ChevronLeft,
  ChevronRight,
  X,
  Send,
  Loader2,
  Inbox,
  Layers,
  Stethoscope,
  Briefcase,
} from 'lucide-react';
import {
  getStudents,
  createStudent,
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
  COURSE_OPTIONS,
} from '../../utils/studentValidation';
import '../../styles/adminStudents.css';

const ITEMS_PER_PAGE = 10;

const INITIAL_FORM_STATE = {
  fullName: '',
  dateOfBirth: '',
  gender: '',

  mobileNumber: '',
  email: '',

  collegeName: '',
  universityName: '',
  course: '',
  specialization: '',
  academicYear: '',
  semester: '',
  batch: 'Batch 1',

  isWorking: false,
  workplaceName: '',
  workType: 'Full-time',
  interestedInPTP: false,
  completedCourses: [],
};

export default function Students() {
  const navigate = useNavigate();

  // Data state
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters & Search
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('ALL');
  const [collegeFilter, setCollegeFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  // Modal states: Create / Edit
  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit' | null
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [formData, setFormData] = useState(INITIAL_FORM_STATE);
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // Delete modal state
  const [studentToDelete, setStudentToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Toast / Alert notification
  const [notification, setNotification] = useState(null);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  // Fetch students from Firestore
  const fetchStudents = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getStudents();
      setStudents(data);
    } catch (err) {
      console.error('Failed to fetch students:', err);
      setError('Unable to load student records. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStudents();
  }, []);

  // Compute filter options dynamically from student records
  const availableColleges = useMemo(() => {
    const set = new Set();
    students.forEach((s) => {
      if (s.collegeName && s.collegeName.trim()) set.add(s.collegeName.trim());
    });
    return Array.from(set).sort();
  }, [students]);

  const availableYears = useMemo(() => {
    const set = new Set();
    students.forEach((s) => {
      if (s.academicYear && s.academicYear.trim()) set.add(s.academicYear.trim());
    });
    return Array.from(set).sort();
  }, [students]);

  const availableBatches = useMemo(() => {
    const set = new Set();
    students.forEach((s) => {
      if (s.batch && s.batch.trim()) set.add(s.batch.trim());
    });
    return Array.from(set).sort();
  }, [students]);

  const availableCourses = useMemo(() => {
    const set = new Set();
    students.forEach((s) => {
      if (s.course && s.course.trim()) set.add(s.course.trim());
    });
    return Array.from(set).sort();
  }, [students]);

  // Client-side filtered list
  const filteredStudents = useMemo(() => {
    return students.filter((s) => {
      // Course filter
      if (courseFilter !== 'ALL' && s.course !== courseFilter) return false;

      // College filter
      if (collegeFilter !== 'ALL' && s.collegeName !== collegeFilter) return false;

      // Academic year filter
      if (yearFilter !== 'ALL' && s.academicYear !== yearFilter) return false;

      // Batch filter
      if (batchFilter !== 'ALL' && (s.batch || 'Batch 1') !== batchFilter) return false;

      // Search query (name, email, college, batch, workplace)
      if (search.trim()) {
        const query = search.trim().toLowerCase();
        const nameMatch = (s.fullName || '').toLowerCase().includes(query);
        const emailMatch = (s.email || '').toLowerCase().includes(query);
        const collegeMatch = (s.collegeName || '').toLowerCase().includes(query);
        const batchMatch = (s.batch || '').toLowerCase().includes(query);
        const workplaceMatch = (s.workplaceName || '').toLowerCase().includes(query);
        if (!nameMatch && !emailMatch && !collegeMatch && !batchMatch && !workplaceMatch) return false;
      }

      return true;
    });
  }, [students, courseFilter, collegeFilter, yearFilter, batchFilter, search]);

  // Reset pagination when filters change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, courseFilter, collegeFilter, yearFilter, batchFilter]);

  // Pagination slice
  const totalPages = Math.ceil(filteredStudents.length / ITEMS_PER_PAGE) || 1;
  const paginatedStudents = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredStudents.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredStudents, currentPage]);

  // Statistics (Batch counter instead of fixed course counter)
  const stats = useMemo(() => {
    const total = students.length;
    const batchesCount = availableBatches.length || (total > 0 ? 1 : 0);
    const collegesCount = availableColleges.length;
    const workingCount = students.filter((s) => s.isWorking).length;
    return { total, batchesCount, collegesCount, workingCount };
  }, [students, availableBatches, availableColleges]);

  const handleClearFilters = () => {
    setSearch('');
    setCourseFilter('ALL');
    setCollegeFilter('ALL');
    setYearFilter('ALL');
    setBatchFilter('ALL');
    setCurrentPage(1);
  };

  // Modal Open Handlers
  const handleOpenCreate = () => {
    setSelectedStudent(null);
    setFormData(INITIAL_FORM_STATE);
    setFormErrors({});
    setModalError('');
    setModalMode('create');
  };

  const handleOpenEdit = (student, e) => {
    if (e) e.stopPropagation();
    setSelectedStudent(student);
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
    setModalMode('edit');
  };

  const handleCloseModal = () => {
    setModalMode(null);
    setSelectedStudent(null);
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

  const handleAddCompletedCourse = () => {
    setFormData((prev) => ({
      ...prev,
      completedCourses: [
        ...(prev.completedCourses || []),
        { course: '', collegeName: '', universityName: '', completionYear: '' },
      ],
    }));
  };

  const handleRemoveCompletedCourse = (index) => {
    setFormData((prev) => ({
      ...prev,
      completedCourses: prev.completedCourses.filter((_, i) => i !== index),
    }));
  };

  const handleCompletedCourseChange = (index, field, value) => {
    setFormData((prev) => {
      const updated = [...(prev.completedCourses || [])];
      updated[index] = { ...updated[index], [field]: value };
      return { ...prev, completedCourses: updated };
    });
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
      if (modalMode === 'create') {
        await createStudent(formData);
        showNotification('Student record created successfully.');
      } else if (modalMode === 'edit' && selectedStudent) {
        await updateStudent(selectedStudent.id, formData);
        showNotification('Student record updated successfully.');
      }
      handleCloseModal();
      fetchStudents();
    } catch (err) {
      console.error('Form save failed:', err);
      setModalError(err.message || 'Operation failed. Please verify the information.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleDeleteClick = (student, e) => {
    if (e) e.stopPropagation();
    setStudentToDelete(student);
  };

  const handleConfirmDelete = async () => {
    if (!studentToDelete) return;
    setDeleteLoading(true);
    try {
      await deleteStudent(studentToDelete.id);
      showNotification(
        `Student record for "${studentToDelete.fullName}" has been deleted.`
      );
      setStudentToDelete(null);
      fetchStudents();
    } catch (err) {
      console.error('Delete failed:', err);
      alert('Failed to delete student record. Please try again.');
    } finally {
      setDeleteLoading(false);
    }
  };

  return (
    <div className="admin-page admin-page-wide">
      {/* Toast Notification */}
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

      {/* Page Header */}
      <div className="admin-page-header">
        <div>
          <h1 className="admin-page-title">Students Registry</h1>
          <p className="admin-page-subtitle">
            {filteredStudents.length} student{filteredStudents.length !== 1 ? 's' : ''} recorded in physiotherapy directory
          </p>
        </div>
        <div className="admin-header-actions-group">
          <button
            className="admin-btn admin-btn-outline admin-btn-icon"
            onClick={fetchStudents}
            title="Refresh student records"
          >
            <RefreshCw size={15} className={loading ? 'student-reg-spinner' : ''} />
            <span>Refresh</span>
          </button>
          <Link
            to="/admin/invitations"
            className="admin-btn admin-btn-outline admin-btn-icon"
            title="Manage invitations"
          >
            <Send size={15} />
            <span>Invitations</span>
          </Link>
          <button
            className="admin-btn admin-btn-primary admin-btn-icon"
            onClick={handleOpenCreate}
            title="Add student record"
          >
            <Plus size={15} />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      {/* Unified Stats Cards */}
      <div className="admin-students-stats">
        <div className="admin-student-stat-card">
          <div className="admin-student-stat-icon">
            <Users size={20} />
          </div>
          <div>
            <div className="admin-student-stat-val">{stats.total}</div>
            <div className="admin-student-stat-lbl">Total Students</div>
          </div>
        </div>

        <div className="admin-student-stat-card">
          <div className="admin-student-stat-icon">
            <Layers size={20} />
          </div>
          <div>
            <div className="admin-student-stat-val">{stats.batchesCount}</div>
            <div className="admin-student-stat-lbl">Total Batches</div>
          </div>
        </div>

        <div className="admin-student-stat-card">
          <div className="admin-student-stat-icon">
            <Stethoscope size={20} />
          </div>
          <div>
            <div className="admin-student-stat-val">{stats.workingCount}</div>
            <div className="admin-student-stat-lbl">Clinical Practitioners</div>
          </div>
        </div>

        <div className="admin-student-stat-card">
          <div className="admin-student-stat-icon">
            <Building2 size={20} />
          </div>
          <div>
            <div className="admin-student-stat-val">{stats.collegesCount}</div>
            <div className="admin-student-stat-lbl">Affiliated Colleges</div>
          </div>
        </div>
      </div>

      {/* Quick Filter Tabs by Batch */}
      <div className="bookings-quick-tabs">
        <button
          className={`quick-tab-btn ${batchFilter === 'ALL' ? 'quick-tab-active' : ''}`}
          onClick={() => setBatchFilter('ALL')}
        >
          All Batches ({stats.total})
        </button>
        {availableBatches.map((b) => {
          const count = students.filter((s) => (s.batch || 'Batch 1') === b).length;
          return (
            <button
              key={b}
              className={`quick-tab-btn ${batchFilter === b ? 'quick-tab-active' : ''}`}
              onClick={() => setBatchFilter(b)}
            >
              {b} ({count})
            </button>
          );
        })}
      </div>

      {/* Filters Bar */}
      <div className="bookings-filters">
        <div className="bookings-search-wrap">
          <Search size={15} className="bookings-search-icon" />
          <input
            type="text"
            className="bookings-search-input"
            placeholder="Search student name, batch, course, email, or college..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button
              type="button"
              className="search-clear-btn"
              onClick={() => setSearch('')}
              title="Clear search"
            >
              ×
            </button>
          )}
        </div>

        <select
          className="bookings-filter-select"
          value={batchFilter}
          onChange={(e) => setBatchFilter(e.target.value)}
        >
          <option value="ALL">All Batches</option>
          {availableBatches.map((b) => (
            <option key={b} value={b}>
              {b}
            </option>
          ))}
        </select>

        <select
          className="bookings-filter-select"
          value={courseFilter}
          onChange={(e) => setCourseFilter(e.target.value)}
        >
          <option value="ALL">All Courses</option>
          {availableCourses.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <select
          className="bookings-filter-select"
          value={collegeFilter}
          onChange={(e) => setCollegeFilter(e.target.value)}
        >
          <option value="ALL">All Colleges</option>
          {availableColleges.map((col) => (
            <option key={col} value={col}>
              {col}
            </option>
          ))}
        </select>

        <select
          className="bookings-filter-select"
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
        >
          <option value="ALL">All Academic Years</option>
          {availableYears.map((yr) => (
            <option key={yr} value={yr}>
              {yr}
            </option>
          ))}
        </select>

        {(search || courseFilter !== 'ALL' || collegeFilter !== 'ALL' || yearFilter !== 'ALL' || batchFilter !== 'ALL') && (
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={handleClearFilters}>
            Clear Filters
          </button>
        )}
      </div>

      {/* Loading State */}
      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={30} className="admin-spinner-icon" />
          <p>Loading physiotherapy students...</p>
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={fetchStudents}>
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && filteredStudents.length === 0 && (
        <div className="admin-empty-state">
          <Inbox size={40} />
          <h3>No students found</h3>
          <p>
            {search || courseFilter !== 'ALL' || collegeFilter !== 'ALL' || yearFilter !== 'ALL' || batchFilter !== 'ALL'
              ? 'No student records match the active search criteria or filters.'
              : 'No students have been registered in the database yet.'}
          </p>
          {(search || courseFilter !== 'ALL' || collegeFilter !== 'ALL' || yearFilter !== 'ALL' || batchFilter !== 'ALL') ? (
            <button className="admin-btn admin-btn-outline admin-btn-sm" onClick={handleClearFilters}>
              Reset All Filters
            </button>
          ) : (
            <button className="admin-btn admin-btn-primary admin-btn-sm" onClick={handleOpenCreate}>
              <Plus size={14} /> Add First Student
            </button>
          )}
        </div>
      )}

      {/* Data Table */}
      {!loading && !error && filteredStudents.length > 0 && (
        <>
          <div className="bookings-table-wrap">
            <table className="bookings-table students-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Student Profile</th>
                  <th>Course & Track</th>
                  <th>Academic Term</th>
                  <th>Institution</th>
                  <th>Contact Details</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedStudents.map((student) => (
                  <tr
                    key={student.id}
                    className="bookings-table-row bookings-table-row--clickable"
                    onClick={() => navigate(`/admin/students/${student.id}`)}
                    title="View student profile"
                  >
                    {/* Batch */}
                    <td>
                      <span className="booking-ref-badge" title={student.batch || 'Batch 1'}>
                        {student.batch || 'Batch 1'}
                      </span>
                    </td>

                    {/* Student Profile */}
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{student.fullName}</span>
                        <span className="cell-secondary">
                          {student.gender} • {student.dateOfBirth}
                        </span>
                        {student.isWorking && student.workplaceName && (
                          <span style={{ fontSize: '0.72rem', color: '#0d9488', fontWeight: 500 }}>
                            🏥 {student.workplaceName} ({student.workType || 'Full-time'})
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Course & Specialization */}
                    <td>
                      <div className="cell-stack">
                        <div>
                          <span className="course-badge course-badge-mpt" style={{ textTransform: 'none' }}>
                            {student.course || '—'}
                          </span>
                        </div>
                        {student.specialization && (
                          <span className="specialization-tag" title={student.specialization}>
                            {student.specialization}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Academic Term */}
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{student.academicYear || '—'}</span>
                        <span className="cell-secondary">{student.semester ? student.semester : 'End of Academic Year'}</span>
                      </div>
                    </td>

                    {/* Institution */}
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary" title={student.collegeName}>
                          {student.collegeName}
                        </span>
                        <span className="cell-secondary" title={student.universityName}>
                          {student.universityName}
                        </span>
                      </div>
                    </td>

                    {/* Contact Details */}
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{student.mobileNumber}</span>
                        <span className="cell-secondary" title={student.email}>
                          {student.email}
                        </span>
                      </div>
                    </td>

                    {/* Actions */}
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div className="cell-actions">
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="View student profile"
                          onClick={() => navigate(`/admin/students/${student.id}`)}
                        >
                          <Eye size={14} />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="Edit student"
                          onClick={(e) => handleOpenEdit(student, e)}
                        >
                          <Edit2 size={14} />
                        </button>
                        <button
                          type="button"
                          className="admin-icon-btn btn-delete"
                          title="Delete student"
                          onClick={(e) => handleDeleteClick(student, e)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Unified Pagination matching Bookings */}
          {totalPages > 1 && (
            <div className="pagination-container">
              <div className="pagination-info">
                Showing <strong>{(currentPage - 1) * ITEMS_PER_PAGE + 1}</strong> to{' '}
                <strong>{Math.min(currentPage * ITEMS_PER_PAGE, filteredStudents.length)}</strong> of{' '}
                <strong>{filteredStudents.length}</strong> students
              </div>

              <div className="pagination-controls">
                <button
                  type="button"
                  className="pagination-btn"
                  disabled={currentPage <= 1}
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  aria-label="Previous page"
                >
                  <ChevronLeft size={15} />
                </button>

                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter((page) => {
                    return (
                      page === 1 ||
                      page === totalPages ||
                      (page >= currentPage - 1 && page <= currentPage + 1)
                    );
                  })
                  .map((page, idx, arr) => (
                    <React.Fragment key={page}>
                      {idx > 0 && arr[idx - 1] !== page - 1 && (
                        <span className="pagination-ellipsis">…</span>
                      )}
                      <button
                        type="button"
                        className={`pagination-btn ${
                          currentPage === page ? 'pagination-active' : ''
                        }`}
                        onClick={() => setCurrentPage(page)}
                      >
                        {page}
                      </button>
                    </React.Fragment>
                  ))}

                <button
                  type="button"
                  className="pagination-btn"
                  disabled={currentPage >= totalPages}
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  aria-label="Next page"
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* ── CREATE / EDIT MODAL ──────────────────────────────────────────────── */}
      {modalMode && (
        <div className="admin-modal-overlay" onClick={handleCloseModal}>
          <div className="admin-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2>{modalMode === 'create' ? 'Add Student Record' : 'Edit Student Details'}</h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={handleCloseModal}
                aria-label="Close modal"
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleFormSubmit}>
              <div className="admin-modal-body">
                {modalError && (
                  <div
                    className="admin-alert admin-alert-error"
                    style={{ marginBottom: '1.25rem' }}
                  >
                    <AlertCircle size={15} />
                    <span>{modalError}</span>
                  </div>
                )}

                {/* Section A: Personal Details */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">Section A: Personal Details</div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Full Name *</label>
                      <input
                        type="text"
                        name="fullName"
                        className="admin-field-input"
                        placeholder="Student's official name"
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
                        className="admin-field-input"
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
                        className="admin-field-select"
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
                      {formErrors.gender && (
                        <span className="admin-field-error">{formErrors.gender}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section B: Contact Details */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">Section B: Contact Details</div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Mobile Number *</label>
                      <input
                        type="tel"
                        name="mobileNumber"
                        className="admin-field-input"
                        placeholder="10-digit mobile number"
                        value={formData.mobileNumber}
                        onChange={handleFormFieldChange}
                        required
                      />
                      {formErrors.mobileNumber && (
                        <span className="admin-field-error">{formErrors.mobileNumber}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Email Address *</label>
                      <input
                        type="email"
                        name="email"
                        className="admin-field-input"
                        placeholder="student@example.com"
                        value={formData.email}
                        onChange={handleFormFieldChange}
                        required
                      />
                      {formErrors.email && (
                        <span className="admin-field-error">{formErrors.email}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section C: Academic Details */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">Section C: Academic Details</div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">College Name *</label>
                      <input
                        type="text"
                        name="collegeName"
                        className="admin-field-input"
                        placeholder="Official college name"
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
                        className="admin-field-input"
                        placeholder="Affiliating university name"
                        value={formData.universityName}
                        onChange={handleFormFieldChange}
                        required
                      />
                      {formErrors.universityName && (
                        <span className="admin-field-error">{formErrors.universityName}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Course Name *</label>
                      <input
                        type="text"
                        name="course"
                        className="admin-field-input"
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
                        className="admin-field-input"
                        value={formData.academicYear || ''}
                        onChange={handleFormFieldChange}
                        required
                      />
                      {formErrors.academicYear && (
                        <span className="admin-field-error">{formErrors.academicYear}</span>
                      )}
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Assigned Batch</label>
                      <input
                        type="text"
                        name="batch"
                        className="admin-field-input"
                        placeholder="e.g. Batch 1"
                        value={formData.batch}
                        onChange={handleFormFieldChange}
                      />
                    </div>
                  </div>
                </div>

                {/* Section: Completed Courses / Qualifications */}
                <div className="admin-form-section">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: '0.85rem',
                    }}
                  >
                    <div className="admin-form-section-title" style={{ margin: 0 }}>
                      Completed Courses / Previous Qualifications
                    </div>
                    <button
                      type="button"
                      className="admin-btn admin-btn-outline admin-btn-sm"
                      onClick={handleAddCompletedCourse}
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}
                    >
                      <Plus size={14} /> Add Course
                    </button>
                  </div>

                  {(!formData.completedCourses || formData.completedCourses.length === 0) ? (
                    <div
                      style={{
                        padding: '0.85rem',
                        background: 'var(--admin-surface-2)',
                        borderRadius: 'var(--admin-radius-sm)',
                        fontSize: '0.82rem',
                        color: 'var(--admin-text-faint)',
                        textAlign: 'center',
                        border: '1px dashed var(--admin-border)',
                      }}
                    >
                      No completed courses added. Click "+ Add Course" to record completed degrees or diplomas.
                    </div>
                  ) : (
                    formData.completedCourses.map((cc, idx) => (
                      <div
                        key={idx}
                        style={{
                          background: 'var(--admin-surface-2)',
                          border: '1px solid var(--admin-border)',
                          borderRadius: 'var(--admin-radius-sm)',
                          padding: '0.85rem',
                          marginBottom: '0.75rem',
                          position: 'relative',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginBottom: '0.65rem',
                          }}
                        >
                          <span style={{ fontSize: '0.82rem', fontWeight: 600, color: '#0d9488' }}>
                            Completed Qualification #{idx + 1}
                          </span>
                          <button
                            type="button"
                            className="admin-icon-btn btn-delete"
                            title="Remove Course"
                            onClick={() => handleRemoveCompletedCourse(idx)}
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                        <div className="admin-form-grid">
                          <div className="admin-field-group">
                            <label className="admin-field-label">Completed Course</label>
                            <input
                              type="text"
                              className="admin-field-input"
                              placeholder="e.g. BPT, Diploma"
                              value={cc.course || ''}
                              onChange={(e) => handleCompletedCourseChange(idx, 'course', e.target.value)}
                            />
                          </div>
                          <div className="admin-field-group">
                            <label className="admin-field-label">Completion Year</label>
                            <input
                              type="text"
                              className="admin-field-input"
                              placeholder="e.g. 2023"
                              value={cc.completionYear || ''}
                              onChange={(e) => handleCompletedCourseChange(idx, 'completionYear', e.target.value)}
                            />
                          </div>
                          <div className="admin-field-group">
                            <label className="admin-field-label">College Name</label>
                            <input
                              type="text"
                              className="admin-field-input"
                              placeholder="College attended"
                              value={cc.collegeName || ''}
                              onChange={(e) => handleCompletedCourseChange(idx, 'collegeName', e.target.value)}
                            />
                          </div>
                          <div className="admin-field-group">
                            <label className="admin-field-label">University Name</label>
                            <input
                              type="text"
                              className="admin-field-input"
                              placeholder="University affiliated"
                              value={cc.universityName || ''}
                              onChange={(e) => handleCompletedCourseChange(idx, 'universityName', e.target.value)}
                            />
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Section D: Clinical Practice & Interests */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">Section D: Clinical Practice & Interests</div>

                  <div style={{ marginBottom: '1rem' }}>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.6rem',
                        cursor: 'pointer',
                        fontSize: '0.88rem',
                        fontWeight: 600,
                      }}
                    >
                      <input
                        type="checkbox"
                        name="isWorking"
                        checked={formData.isWorking}
                        onChange={handleFormFieldChange}
                        style={{ width: '18px', height: '18px', accentColor: '#0d9488' }}
                      />
                      Are you working in a hospital or clinic?
                    </label>
                  </div>

                  {formData.isWorking && (
                    <div className="admin-form-grid" style={{ marginBottom: '1rem' }}>
                      <div className="admin-field-group">
                        <label className="admin-field-label">Hospital / Clinic Name *</label>
                        <input
                          type="text"
                          name="workplaceName"
                          className="admin-field-input"
                          placeholder="Enter hospital or clinic name"
                          value={formData.workplaceName}
                          onChange={handleFormFieldChange}
                          required={formData.isWorking}
                        />
                        {formErrors.workplaceName && (
                          <span className="admin-field-error">{formErrors.workplaceName}</span>
                        )}
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label">Employment Type *</label>
                        <select
                          name="workType"
                          className="admin-field-select"
                          value={formData.workType}
                          onChange={handleFormFieldChange}
                        >
                          {WORK_TYPE_OPTIONS.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  )}

                  <div style={{ marginTop: '0.5rem' }}>
                    <label
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.6rem',
                        cursor: 'pointer',
                        fontSize: '0.88rem',
                        fontWeight: 600,
                      }}
                    >
                      <input
                        type="checkbox"
                        name="interestedInPTP"
                        checked={formData.interestedInPTP}
                        onChange={handleFormFieldChange}
                        style={{ width: '18px', height: '18px', accentColor: '#0d9488' }}
                      />
                      Interested in joining Dr. Abdul's PTP (Physio Talent Practice)
                    </label>
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={handleCloseModal}
                  disabled={formSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={formSubmitting}
                >
                  {formSubmitting ? (
                    <>
                      <Loader2 size={14} className="admin-spinner-icon" /> Saving...
                    </>
                  ) : modalMode === 'create' ? (
                    'Create Student'
                  ) : (
                    'Save Changes'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── DELETE CONFIRMATION MODAL ────────────────────────────────────────── */}
      {studentToDelete && (
        <div className="admin-modal-overlay" onClick={() => setStudentToDelete(null)}>
          <div
            className="admin-modal-card"
            style={{ maxWidth: '440px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <h2>Confirm Deletion</h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setStudentToDelete(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="admin-modal-body">
              <p style={{ margin: '0 0 1rem 0', color: 'var(--admin-text-muted)', fontSize: '0.85rem', lineHeight: 1.5 }}>
                Are you sure you want to permanently delete the student profile for:
              </p>
              <div
                style={{
                  background: 'var(--admin-surface-2)',
                  border: '1px solid var(--admin-border)',
                  borderRadius: 'var(--admin-radius-sm)',
                  padding: '0.85rem 1rem',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ fontWeight: 700, color: 'var(--admin-text)', fontSize: '0.9rem' }}>
                  {studentToDelete.fullName}
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--admin-text-faint)', marginTop: '0.2rem' }}>
                  Batch: <strong>{studentToDelete.batch || 'Batch 1'}</strong>
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--admin-text-faint)' }}>
                  Course: {studentToDelete.course} • {studentToDelete.collegeName}
                </div>
              </div>
              <p style={{ color: '#ef4444', fontSize: '0.78rem', margin: 0, fontWeight: 500 }}>
                This record will be permanently deleted from local storage.
              </p>
            </div>
            <div className="admin-modal-footer">
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setStudentToDelete(null)}
                disabled={deleteLoading}
              >
                Cancel
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-danger"
                onClick={handleConfirmDelete}
                disabled={deleteLoading}
              >
                {deleteLoading ? 'Deleting...' : 'Delete Student'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
