import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Edit2,
  Eye,
  History,
  Inbox,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquarePlus,
  PhoneCall,
  PhoneForwarded,
  Plus,
  RefreshCw,
  Search,
  Send,
  Stethoscope,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  getConsultations,
  createConsultation,
  updateConsultation,
  updateConsultationStatus,
  sendConsultationToLeadFollowUp,
  deleteConsultation,
  updateConsultationPhoto,
  buildEffectiveConsultationAuditLog,
} from '../../services/consultationService';
import { formatActorDisplay } from '../../services/crmService';
import {
  CONSULTATION_STATUS,
  CONSULTATION_STATUS_LIST,
  CONSULTATION_SLOT_OPTIONS,
  CONSULTATION_TYPE_OPTIONS,
  CRM_DOCTOR_OPTIONS,
  CRM_GENDER_OPTIONS,
  CRM_SERVICE_INTEREST_OPTIONS,
  CRM_SOURCE_CHANNELS,
  getConsultationStatusLabel,
  getCrmSourceBadgeClass,
} from '../../constants/crm';
import { formatBookingDate, formatDateTime, getTodayString } from '../../utils/date';
import { downloadCsv } from '../../utils/csv';
import {
  sanitizePhoneInput,
  validateDirectConsultationForm,
} from '../../utils/crmValidation';
import { useAuth } from '../../hooks/useAuth';
import LeadAuditHistoryModal from '../../components/crm/LeadAuditHistoryModal';
import RequestChangeModal from '../../components/crm/RequestChangeModal';
import FollowUpDatePresets from '../../components/crm/FollowUpDatePresets';
import { IAM_ROLES } from '../../constants/permissions';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ITEMS_PER_PAGE = 10;

function formatWhatsAppUrl(phone, name) {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hello ${name || ''}, reminder regarding your consultation at Dr. Abdul Physiotherapy Clinic.`
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

export default function Consultations() {
  const { user, hasPermission } = useAuth();
  const canCreateConsult = hasPermission('consultations.create');
  const canEditConsult = hasPermission('consultations.edit');
  const canChangeConsultStatus = hasPermission('consultations.change_status');
  const canDeleteConsult = hasPermission('consultations.delete');
  const canExportConsultCsv = hasPermission('consultations.export_csv');
  const canRequestChange = [
    IAM_ROLES.SENIOR_PATIENT_LEAD,
    IAM_ROLES.JUNIOR_PATIENT_LEAD,
    IAM_ROLES.SENIOR_CONSULTATION,
    IAM_ROLES.JUNIOR_CONSULTATION,
  ].includes(user?.role);
  const adminEmail = user?.email || '';
  const defaultActor = user?.displayName || adminEmail || 'Admin';
  const today = getTodayString();

  const [consultations, setConsultations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [quickFilter, setQuickFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [doctorFilter, setDoctorFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [updatingId, setUpdatingId] = useState(null);

  const [viewingItem, setViewingItem] = useState(null);
  const [auditItem, setAuditItem] = useState(null);
  const [itemToDelete, setItemToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [notification, setNotification] = useState(null);
  const [requestChangeOpen, setRequestChangeOpen] = useState(false);
  const [requestChangeTarget, setRequestChangeTarget] = useState(null);
  const [photoTarget, setPhotoTarget] = useState(null);
  const [photoSaving, setPhotoSaving] = useState(false);

  const getItemPhotos = (item) => {
    if (Array.isArray(item?.treatmentHistoryPhotos) && item.treatmentHistoryPhotos.length > 0) {
      return item.treatmentHistoryPhotos;
    }
    if (item?.treatmentHistoryPhoto) {
      return [
        {
          id: 'legacy-0',
          photo: item.treatmentHistoryPhoto,
          name: item.treatmentHistoryPhotoName || 'treatment-history.jpg',
          uploadedAt: item.treatmentHistoryPhotoUploadedAt,
        },
      ];
    }
    return [];
  };

  const handlePhotoFileChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !photoTarget) return;
    setPhotoSaving(true);
    try {
      const added = await Promise.all(
        files.map(
          (file, idx) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  id: `photo-${Date.now()}-${idx}`,
                  photo: String(reader.result || ''),
                  name: file.name,
                  uploadedAt: new Date().toISOString(),
                });
              reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      const merged = [...getItemPhotos(photoTarget), ...added];
      const updated = await updateConsultationPhoto(
        photoTarget,
        merged,
        merged[0]?.name || null,
        defaultActor,
        adminEmail
      );
      setConsultations((prev) =>
        prev.map((item) =>
          item.id === photoTarget.id
            ? {
                ...item,
                treatmentHistoryPhotos: updated.treatmentHistoryPhotos,
                treatmentHistoryPhoto: updated.treatmentHistoryPhoto,
                treatmentHistoryPhotoName: updated.treatmentHistoryPhotoName,
                treatmentHistoryPhotoUploadedAt: updated.treatmentHistoryPhotoUploadedAt,
              }
            : item
        )
      );
      setPhotoTarget((prev) =>
        prev
          ? {
              ...prev,
              treatmentHistoryPhotos: updated.treatmentHistoryPhotos,
              treatmentHistoryPhoto: updated.treatmentHistoryPhoto,
              treatmentHistoryPhotoName: updated.treatmentHistoryPhotoName,
            }
          : null
      );
      setNotification({ type: 'success', text: `${added.length} treatment photo(s) uploaded for ${photoTarget.name}` });
    } catch (err) {
      setNotification({ type: 'error', text: err.message || 'Photo upload failed' });
    } finally {
      setPhotoSaving(false);
      e.target.value = '';
    }
  };

  const handleRemoveSinglePhoto = async (photoId) => {
    if (!photoTarget) return;
    setPhotoSaving(true);
    try {
      const remaining = getItemPhotos(photoTarget).filter((p) => p.id !== photoId);
      const updated = await updateConsultationPhoto(
        photoTarget,
        remaining,
        remaining[0]?.name || null,
        defaultActor,
        adminEmail
      );
      setConsultations((prev) =>
        prev.map((item) =>
          item.id === photoTarget.id
            ? {
                ...item,
                treatmentHistoryPhotos: updated.treatmentHistoryPhotos,
                treatmentHistoryPhoto: updated.treatmentHistoryPhoto,
                treatmentHistoryPhotoName: updated.treatmentHistoryPhotoName,
                treatmentHistoryPhotoUploadedAt: updated.treatmentHistoryPhotoUploadedAt,
              }
            : item
        )
      );
      setPhotoTarget((prev) =>
        prev
          ? {
              ...prev,
              treatmentHistoryPhotos: updated.treatmentHistoryPhotos,
              treatmentHistoryPhoto: updated.treatmentHistoryPhoto,
              treatmentHistoryPhotoName: updated.treatmentHistoryPhotoName,
            }
          : null
      );
      setNotification({ type: 'success', text: 'Treatment photo removed' });
    } catch (err) {
      setNotification({ type: 'error', text: err.message || 'Failed to remove photo' });
    } finally {
      setPhotoSaving(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!photoTarget) return;
    setPhotoSaving(true);
    try {
      await updateConsultationPhoto(photoTarget, [], null, defaultActor, adminEmail);
      setConsultations((prev) =>
        prev.map((item) =>
          item.id === photoTarget.id
            ? {
                ...item,
                treatmentHistoryPhotos: [],
                treatmentHistoryPhoto: null,
                treatmentHistoryPhotoName: null,
                treatmentHistoryPhotoUploadedAt: null,
              }
            : item
        )
      );
      setPhotoTarget(null);
      setNotification({ type: 'success', text: 'All treatment history photos removed' });
    } finally {
      setPhotoSaving(false);
    }
  };

  // Needs Follow-Up -> Return to Patient Leads Modal
  const [followUpTarget, setFollowUpTarget] = useState(null);
  const [followUpReason, setFollowUpReason] = useState('');
  const [followUpNextDate, setFollowUpNextDate] = useState('');
  const [followUpNextTime, setFollowUpNextTime] = useState('');
  const [followUpError, setFollowUpError] = useState('');
  const [followUpSaving, setFollowUpSaving] = useState(false);

  // Create / Edit Consultation Modal
  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit' | null
  const [editingItem, setEditingItem] = useState(null);
  const [formData, setFormData] = useState(() => ({
    name: '',
    dateOfBirth: '',
    gender: '',
    nativePlace: '',
    phone: '',
    alternatePhone: '',
    email: '',
    sourceChannel: 'Call',
    doctor: CRM_DOCTOR_OPTIONS[0],
    consultationType: CONSULTATION_TYPE_OPTIONS[0],
    consultationDate: getTodayString(),
    timeSlot: CONSULTATION_SLOT_OPTIONS[0],
    condition: '',
    status: CONSULTATION_STATUS.SCHEDULED,
    notes: '',
    actorName: '',
  }));
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchConsultations = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getConsultations();
      setConsultations(data);
    } catch (err) {
      console.error('Failed to load consultations:', err);
      setError('Unable to load consultations. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchConsultations();
  }, []);

  const stats = useMemo(() => {
    const activeConsultations = consultations.filter(
      (c) => c.status !== CONSULTATION_STATUS.NEEDS_FOLLOW_UP
    );
    return {
      total: activeConsultations.length,
      today: activeConsultations.filter((c) => c.consultationDate === today).length,
      scheduled: consultations.filter((c) => c.status === CONSULTATION_STATUS.SCHEDULED).length,
      arrived: consultations.filter((c) => c.status === CONSULTATION_STATUS.ARRIVED).length,
      completed: consultations.filter((c) => c.status === CONSULTATION_STATUS.COMPLETED).length,
      needsFollowUp: consultations.filter(
        (c) => c.status === CONSULTATION_STATUS.NEEDS_FOLLOW_UP
      ).length,
    };
  }, [consultations, today]);

  const filteredList = useMemo(() => {
    return consultations.filter((c) => {
      if (quickFilter === 'TODAY') {
        if (c.consultationDate !== today || c.status === CONSULTATION_STATUS.NEEDS_FOLLOW_UP) {
          return false;
        }
      } else if (quickFilter !== 'ALL') {
        if (c.status !== quickFilter) return false;
      } else if (
        statusFilter === 'ALL' &&
        c.status === CONSULTATION_STATUS.NEEDS_FOLLOW_UP
      ) {
        // Hide Needs Follow-Up records from "All"; show only under the Needs Follow-Up tab/filter
        return false;
      }

      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (doctorFilter !== 'ALL' && c.doctor !== doctorFilter) return false;

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const fields = [
          c.consultationCode,
          c.leadCode,
          c.name,
          c.phone,
          c.alternatePhone,
          c.nativePlace,
          c.doctor,
          c.condition,
          c.treatmentsPlanned,
          c.consultationType,
          c.createdByEmail,
          c.updatedByEmail,
        ];
        if (!fields.some((val) => String(val || '').toLowerCase().includes(q))) {
          return false;
        }
      }
      return true;
    });
  }, [consultations, quickFilter, statusFilter, doctorFilter, search, today]);

  useEffect(() => {
    setCurrentPage(1);
  }, [quickFilter, statusFilter, doctorFilter, search]);

  const totalItems = filteredList.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedItems = filteredList.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  const handleOpenCreate = () => {
    setEditingItem(null);
    setFormData({
      name: '',
      dateOfBirth: '',
      gender: '',
      nativePlace: '',
      phone: '',
      alternatePhone: '',
      email: '',
      sourceChannel: 'Call',
      doctor: CRM_DOCTOR_OPTIONS[0],
      consultationType: CONSULTATION_TYPE_OPTIONS[0],
      consultationDate: today,
      timeSlot: CONSULTATION_SLOT_OPTIONS[0],
      condition: '',
      status: CONSULTATION_STATUS.SCHEDULED,
      notes: '',
      actorName: '',
      treatmentHistoryPhotos: [],
    });
    setFormErrors({});
    setModalError('');
    setModalMode('create');
  };

  const handleOpenEdit = (item, e) => {
    if (e) e.stopPropagation();
    setEditingItem(item);
    setFormData({
      name: item.name || '',
      dateOfBirth: item.dateOfBirth || '',
      gender: item.gender || '',
      nativePlace: item.nativePlace || '',
      phone: item.phone || '',
      alternatePhone: item.alternatePhone || '',
      email: item.email || '',
      sourceChannel: item.sourceChannel || 'Call',
      doctor: item.doctor || CRM_DOCTOR_OPTIONS[0],
      consultationType: item.consultationType || CONSULTATION_TYPE_OPTIONS[0],
      consultationDate: item.consultationDate || today,
      timeSlot: item.timeSlot || CONSULTATION_SLOT_OPTIONS[0],
      condition: item.condition || '',
      status: item.status || CONSULTATION_STATUS.SCHEDULED,
      notes: item.notes || '',
      actorName: '',
      treatmentHistoryPhotos: getItemPhotos(item),
    });
    setFormErrors({});
    setModalError('');
    setModalMode('edit');
  };

  const handleFormPhotosChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    try {
      const added = await Promise.all(
        files.map(
          (file, idx) =>
            new Promise((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () =>
                resolve({
                  id: `form-photo-${Date.now()}-${idx}`,
                  photo: String(reader.result || ''),
                  name: file.name,
                  uploadedAt: new Date().toISOString(),
                });
              reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      setFormData((prev) => ({
        ...prev,
        treatmentHistoryPhotos: [...(prev.treatmentHistoryPhotos || []), ...added],
      }));
    } catch {
      // ignore read failure
    } finally {
      e.target.value = '';
    }
  };

  const handleFormChange = (e) => {
    const { name, value } = e.target;
    const nextValue =
      name === 'phone' || name === 'alternatePhone' ? sanitizePhoneInput(value) : value;
    setFormData((prev) => ({ ...prev, [name]: nextValue }));
    if (modalError) setModalError('');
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
    const errs = validateDirectConsultationForm(formData, {
      today,
      isCreate: modalMode === 'create',
    });
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      setModalError('Please fix the highlighted fields before saving.');
      return;
    }

    setFormSubmitting(true);
    try {
      if (modalMode === 'create') {
        let created = await createConsultation(
          formData,
          formData.actorName || defaultActor,
          adminEmail
        );
        if ((formData.treatmentHistoryPhotos?.length || 0) > 0) {
          const withPhotos = await updateConsultationPhoto(
            created,
            formData.treatmentHistoryPhotos,
            formData.treatmentHistoryPhotos[0]?.name || null,
            formData.actorName || defaultActor,
            adminEmail
          );
          created = { ...created, ...withPhotos };
        }
        setConsultations((prev) => [created, ...prev]);
        showNotification(`Consultation "${created.name}" (${created.consultationCode}) added.`);
      } else if (modalMode === 'edit' && editingItem) {
        const switchedToFollowUp =
          formData.status === CONSULTATION_STATUS.NEEDS_FOLLOW_UP &&
          editingItem.status !== CONSULTATION_STATUS.NEEDS_FOLLOW_UP;
        const payloadToSave = switchedToFollowUp
          ? { ...formData, status: editingItem.status }
          : formData;
        let updated = await updateConsultation(
          editingItem.id,
          payloadToSave,
          formData.actorName || defaultActor,
          adminEmail
        );
        const withPhotos = await updateConsultationPhoto(
          updated,
          formData.treatmentHistoryPhotos || [],
          formData.treatmentHistoryPhotos?.[0]?.name || null,
          formData.actorName || defaultActor,
          adminEmail
        );
        updated = { ...updated, ...withPhotos };
        setConsultations((prev) => prev.map((c) => (c.id === editingItem.id ? updated : c)));
        if (viewingItem?.id === editingItem.id) setViewingItem(updated);
        if (switchedToFollowUp) {
          openFollowUpReturnModal(updated);
        } else {
          showNotification(`Consultation "${updated.name}" updated.`);
        }
      }
      setModalMode(null);
      setEditingItem(null);
    } catch (err) {
      console.error('Failed to save consultation:', err);
      setModalError(err.message || 'Failed to save consultation.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const openFollowUpReturnModal = (consultationItem) => {
    if (!consultationItem) return;
    setFollowUpTarget(consultationItem);
    setFollowUpReason(consultationItem.followUpReason || '');
    setFollowUpNextDate(consultationItem.nextFollowUpDate || today);
    setFollowUpNextTime(consultationItem.nextFollowUpTime || '');
    setFollowUpError('');
  };

  const handleSubmitFollowUpReturn = async (e) => {
    e.preventDefault();
    if (!followUpTarget) return;
    if (!followUpReason.trim() || followUpReason.trim().length < 3) {
      setFollowUpError('Please type the follow-up reason before sending to Patient Leads.');
      return;
    }

    setFollowUpSaving(true);
    setFollowUpError('');
    try {
      const result = await sendConsultationToLeadFollowUp(
        followUpTarget.id,
        {
          note: followUpReason.trim(),
          nextFollowUpDate: followUpNextDate || today,
          nextFollowUpTime: followUpNextTime.trim(),
          channel: followUpTarget.sourceChannel || 'Call',
        },
        defaultActor,
        adminEmail
      );
      const updated = result.consultation;
      setConsultations((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
      if (viewingItem?.id === updated.id) setViewingItem(updated);
      setFollowUpTarget(null);
      showNotification(
        result.createdNewLead
          ? `Sent "${updated.name}" to Patient Leads (new lead ${result.lead?.leadCode || ''} created in Follow-Up).`
          : `Sent "${updated.name}" back to Patient Leads (${result.lead?.leadCode || 'Lead'} moved to Follow-Up).`
      );
    } catch (err) {
      setFollowUpError(err.message || 'Unable to send follow-up to Patient Leads.');
    } finally {
      setFollowUpSaving(false);
    }
  };

  const handleStatusChange = async (itemId, newStatus) => {
    if (!newStatus) return;
    const targetItem = consultations.find((c) => c.id === itemId);
    if (
      newStatus === CONSULTATION_STATUS.NEEDS_FOLLOW_UP &&
      targetItem?.status !== CONSULTATION_STATUS.NEEDS_FOLLOW_UP
    ) {
      openFollowUpReturnModal(targetItem);
      return;
    }
    setUpdatingId(itemId);
    setConsultations((prev) =>
      prev.map((c) => (c.id === itemId ? { ...c, status: newStatus } : c))
    );
    try {
      const updated = await updateConsultationStatus(itemId, newStatus, defaultActor, adminEmail);
      setConsultations((prev) => prev.map((c) => (c.id === itemId ? updated : c)));
      if (viewingItem?.id === itemId) setViewingItem(updated);
      showNotification(
        `Consultation status updated to "${getConsultationStatusLabel(newStatus)}".`
      );
    } catch (err) {
      console.error('Failed to update consultation status:', err);
      showNotification('Failed to update consultation status.', 'error');
      fetchConsultations();
    } finally {
      setUpdatingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!itemToDelete) return;
    setDeleteLoading(true);
    try {
      await deleteConsultation(itemToDelete.id);
      setConsultations((prev) => prev.filter((c) => c.id !== itemToDelete.id));
      if (viewingItem?.id === itemToDelete.id) setViewingItem(null);
      showNotification(`Consultation "${itemToDelete.name}" removed.`);
      setItemToDelete(null);
    } catch (err) {
      console.error('Failed to delete consultation:', err);
      showNotification('Failed to remove consultation.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredList.length === 0) {
      showNotification('No consultations to export.', 'error');
      return;
    }

    const headers = [
      'Consult ID',
      'Lead ID',
      'Patient Name',
      'Date of Birth',
      'Gender',
      'Native Place',
      'Phone',
      'Alternate Phone',
      'Source Channel',
      'Doctor',
      'Consultation Type',
      'Consultation Date',
      'Time Slot',
      'Chief Complaint / Condition',
      'Consultation Notes',
      'Status',
      'Added By (Admin Email)',
      'Last Updated By (Admin Email)',
    ];

    const rows = filteredList.map((c) => [
      c.consultationCode,
      c.leadCode,
      c.name,
      c.dateOfBirth,
      c.gender,
      c.nativePlace,
      c.phone,
      c.alternatePhone,
      c.sourceChannel,
      c.doctor || CRM_DOCTOR_OPTIONS[0],
      c.consultationType,
      c.consultationDate,
      c.timeSlot,
      c.condition,
      c.notes,
      getConsultationStatusLabel(c.status),
      formatActorDisplay(c.createdBy, c.createdByEmail),
      formatActorDisplay(c.updatedBy || c.createdBy, c.updatedByEmail || c.createdByEmail),
    ]);

    downloadCsv(headers, rows, `dr-abdul-consultations-${today}.csv`);
    showNotification(`Exported ${filteredList.length} consultation(s) to CSV.`);
  };

  const STAT_CARDS = [
    { key: 'total', filter: 'ALL', label: 'Total Consultations', icon: Stethoscope, color: 'stat-blue', count: stats.total },
    { key: 'today', filter: 'TODAY', label: "Today's", icon: CalendarCheck, color: 'stat-teal', count: stats.today },
    { key: 'scheduled', filter: CONSULTATION_STATUS.SCHEDULED, label: 'Scheduled', icon: Clock, color: 'stat-indigo', count: stats.scheduled },
    { key: 'arrived', filter: CONSULTATION_STATUS.ARRIVED, label: 'Arrived', icon: Users, color: 'stat-violet', count: stats.arrived },
    { key: 'completed', filter: CONSULTATION_STATUS.COMPLETED, label: 'Completed', icon: CheckCircle2, color: 'stat-green', count: stats.completed },
    { key: 'needsFollowUp', filter: CONSULTATION_STATUS.NEEDS_FOLLOW_UP, label: 'Needs Follow-Up', icon: PhoneForwarded, color: 'stat-orange', count: stats.needsFollowUp },
  ];

  return (
    <div className="admin-page admin-page-wide">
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

      {/* Header */}
      <div className="admin-page-header" style={{ marginBottom: '1.15rem' }}>
        <div>
          <h1 className="admin-page-title">Consultation</h1>
          <p className="admin-page-subtitle">
            Patients scheduled for Doctor Consultation · {consultations.length} total records
          </p>
        </div>

        <div className="crm-header-actions">
          <Link to="/admin/crm" className="admin-btn admin-btn-outline admin-btn-sm">
            <span>Back to Patient Leads</span>
          </Link>
          <button
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={fetchConsultations}
            title="Refresh consultations"
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          {canExportConsultCsv && (
            <button
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={handleExportCsv}
              title="Export filtered consultations to CSV"
            >
              <Download size={14} />
              <span>CSV</span>
            </button>
          )}
          {canRequestChange && (
            <button
              type="button"
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={() => {
                setRequestChangeTarget(null);
                setRequestChangeOpen(true);
              }}
              title="Request edit, deletion, or override from Admin / SuperAdmin"
            >
              <MessageSquarePlus size={14} />
              <span>Request Change</span>
            </button>
          )}
          {canCreateConsult && (
            <button
              className="admin-btn admin-btn-primary"
              onClick={handleOpenCreate}
            >
              <Plus size={16} />
              <span>Add Consultation</span>
            </button>
          )}
        </div>
      </div>

      {/* Stat Cards */}
      <div className="crm-stats-grid">
        {STAT_CARDS.map(({ key, filter, label, icon: Icon, color, count }) => {
          const isActive = quickFilter === filter;
          return (
            <button
              type="button"
              key={key}
              className={`dashboard-stat-card ${color} ${isActive ? 'stat-card-active' : ''}`}
              onClick={() => setQuickFilter(filter)}
            >
              <div className="stat-card-icon">
                <Icon size={18} />
              </div>
              <div className="stat-card-body">
                <div className="stat-card-value">{count}</div>
                <div className="stat-card-label">{label}</div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Filter & Search Toolbar */}
      <div className="crm-toolbar-card">
        <div className="bookings-quick-tabs">
          <button
            className={`quick-tab-btn ${quickFilter === 'ALL' ? 'quick-tab-active' : ''}`}
            onClick={() => setQuickFilter('ALL')}
          >
            All ({stats.total})
          </button>
          <button
            className={`quick-tab-btn ${quickFilter === 'TODAY' ? 'quick-tab-active' : ''}`}
            onClick={() => setQuickFilter('TODAY')}
          >
            Today's ({stats.today})
          </button>
          {CONSULTATION_STATUS_LIST.map((s) => (
            <button
              key={s}
              className={`quick-tab-btn ${quickFilter === s ? 'quick-tab-active' : ''}`}
              onClick={() => setQuickFilter(s)}
            >
              {getConsultationStatusLabel(s)}
            </button>
          ))}
        </div>

        <div className="crm-filter-grid">
          <div className="bookings-search-wrap">
            <Search size={15} className="bookings-search-icon" />
            <input
              type="text"
              className="bookings-search-input"
              placeholder="Search patient name, phone, native place, doctor, condition..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            {search && (
              <button
                type="button"
                className="search-clear-btn"
                onClick={() => setSearch('')}
              >
                ×
              </button>
            )}
          </div>

          <select
            className="bookings-filter-select"
            value={doctorFilter}
            onChange={(e) => setDoctorFilter(e.target.value)}
          >
            <option value="ALL">Doctor: All</option>
            {CRM_DOCTOR_OPTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            className="bookings-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="ALL">Status: All</option>
            {CONSULTATION_STATUS_LIST.map((s) => (
              <option key={s} value={s}>
                {getConsultationStatusLabel(s)}
              </option>
            ))}
          </select>

          {(quickFilter !== 'ALL' || search || doctorFilter !== 'ALL' || statusFilter !== 'ALL') && (
            <button
              type="button"
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={() => {
                setQuickFilter('ALL');
                setSearch('');
                setDoctorFilter('ALL');
                setStatusFilter('ALL');
              }}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={30} className="admin-spinner-icon" />
          <p>Loading consultation list...</p>
        </div>
      )}

      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={fetchConsultations}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filteredList.length === 0 && (
        <div className="admin-empty-state">
          <Inbox size={40} />
          <h3>No consultations found</h3>
          <p>
            When you change a lead's status to <strong>Consultation</strong> in Patient Leads and
            submit the consultation form, it appears here automatically.
          </p>
          <Link to="/admin/crm" className="admin-btn admin-btn-primary admin-btn-sm">
            Go to Patient Leads
          </Link>
        </div>
      )}

      {!loading && !error && filteredList.length > 0 && (
        <>
          {/* Desktop Table */}
          <div className="crm-desktop-table-wrap">
            <table className="bookings-table crm-table">
              <thead>
                <tr>
                  <th>Consult ID & Lead</th>
                  <th>Patient Details</th>
                  <th>Phone & Alt. Phone</th>
                  <th>Doctor & Type</th>
                  <th>Date & Slot</th>
                  <th>Condition & Notes</th>
                  <th>Treatment Photo</th>
                  <th>Added / Updated By</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedItems.map((c) => (
                  <tr
                    key={c.id}
                    className="bookings-table-row bookings-table-row--clickable"
                    onClick={() => setViewingItem(c)}
                    title="Click to view consultation details"
                  >
                    <td>
                      <div className="cell-stack">
                        <span className="booking-ref-badge">{c.consultationCode || 'CON'}</span>
                        <span className="cell-secondary">Lead: {c.leadCode || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{c.name}</span>
                        <span className="cell-secondary">
                          {c.dateOfBirth ? `DOB: ${formatBookingDate(c.dateOfBirth)}` : 'DOB N/A'}
                          {c.gender ? ` · ${c.gender}` : ''} ·{' '}
                          <MapPin size={10} style={{ verticalAlign: '-1px' }} />{' '}
                          {c.nativePlace || '—'}
                        </span>
                      </div>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <div className="cell-stack">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <a href={`tel:${c.phone}`} className="crm-phone-link">
                            {c.phone}
                          </a>
                          <a
                            href={formatWhatsAppUrl(c.phone, c.name)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="crm-mini-action crm-mini-action--wa"
                            style={{ padding: '1px 6px' }}
                          >
                            WA
                          </a>
                        </div>
                        <span className="cell-secondary">Alt: {c.alternatePhone || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{c.doctor}</span>
                        <span className="cell-secondary">{c.consultationType}</span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                          <span className="cell-primary">
                            {c.consultationDate ? formatBookingDate(c.consultationDate) : '—'}
                          </span>
                          {c.consultationDate === today && (
                            <span className="crm-date-pill crm-date-pill-today">Today</span>
                          )}
                        </div>
                        <span className="cell-secondary">{c.timeSlot || '—'}</span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{c.condition || '—'}</span>
                        <span className="cell-secondary">
                          {c.notes || c.treatmentsPlanned || '—'}
                        </span>
                      </div>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        onClick={() => setPhotoTarget(c)}
                        style={{
                          padding: '4px 10px',
                          borderRadius: '999px',
                          fontSize: '0.75rem',
                          fontWeight: 600,
                          border: '1px solid',
                          cursor: 'pointer',
                          background: c.treatmentHistoryPhoto ? '#dcfce7' : '#fef3c7',
                          color: c.treatmentHistoryPhoto ? '#166534' : '#92400e',
                          borderColor: c.treatmentHistoryPhoto ? '#86efac' : '#fde68a',
                        }}
                      >
                        {c.treatmentHistoryPhoto ? 'Uploaded • View' : 'Not Uploaded • Upload'}
                      </button>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="cell-stack"
                        onClick={() => setAuditItem(c)}
                        title="Click to see who added/edited, what changed, and date & time"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: '2px 4px',
                          margin: '-2px -4px',
                          borderRadius: '6px',
                          textAlign: 'left',
                          cursor: 'pointer',
                          width: '100%',
                        }}
                      >
                        <span
                          className="cell-primary"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                            color: 'var(--admin-accent)',
                          }}
                          title={formatActorDisplay(
                            c.updatedBy || c.createdBy,
                            c.updatedByEmail || c.createdByEmail
                          )}
                        >
                          <History size={11} />
                          Upd: {c.updatedByEmail || c.updatedBy || c.createdByEmail || 'Admin'}
                        </span>
                        <span
                          className="cell-secondary"
                          title={formatActorDisplay(c.createdBy, c.createdByEmail)}
                        >
                          Add: {c.createdByEmail || c.createdBy || 'Admin'}
                        </span>
                      </button>
                    </td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <select
                        className={`crm-status-select opt-${(
                          c.status || CONSULTATION_STATUS.SCHEDULED
                        ).toLowerCase()}`}
                        value={c.status || CONSULTATION_STATUS.SCHEDULED}
                        onChange={(e) => handleStatusChange(c.id, e.target.value)}
                        disabled={updatingId === c.id || !canChangeConsultStatus}
                      >
                        {CONSULTATION_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getConsultationStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div className="cell-actions">
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="View Details"
                          onClick={() => setViewingItem(c)}
                        >
                          <Eye size={14} />
                        </button>
                        {canEditConsult && (
                          <button
                            type="button"
                            className="admin-icon-btn"
                            title="Edit Consultation"
                            onClick={(e) => handleOpenEdit(c, e)}
                          >
                            <Edit2 size={14} />
                          </button>
                        )}
                        {canDeleteConsult && (
                          <button
                            type="button"
                            className="admin-icon-btn btn-delete"
                            title="Soft Delete Consultation"
                            onClick={() => setItemToDelete(c)}
                          >
                            <Trash2 size={14} />
                          </button>
                        )}
                        {canRequestChange && (
                          <button
                            type="button"
                            className="admin-icon-btn"
                            title="Request Change / Delete to Admin"
                            onClick={() => {
                              setRequestChangeTarget({
                                entityType: 'consultation',
                                id: c.id,
                                code: c.consultationCode,
                                name: c.name,
                              });
                              setRequestChangeOpen(true);
                            }}
                          >
                            <MessageSquarePlus size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Cards */}
          <div className="crm-mobile-cards">
            {paginatedItems.map((c) => (
              <div key={`con-mob-${c.id}`} className="crm-lead-card">
                <div className="crm-lead-card-header">
                  <div>
                    <h3 className="crm-lead-card-title" onClick={() => setViewingItem(c)}>
                      {c.name} {c.dateOfBirth ? `(${formatBookingDate(c.dateOfBirth)})` : ''}
                    </h3>
                    <div className="crm-lead-card-sub">
                      <span className="booking-ref-badge">{c.consultationCode}</span>
                      <span>{c.nativePlace || '—'}</span>
                    </div>
                  </div>
                  <span className={`source-badge ${getCrmSourceBadgeClass(c.sourceChannel)}`}>
                    {c.sourceChannel}
                  </span>
                </div>

                <div className="crm-lead-card-grid">
                  <div className="crm-lead-card-field">
                    <span className="crm-lead-card-lbl">Doctor</span>
                    <span className="crm-lead-card-val">{c.doctor}</span>
                  </div>
                  <div className="crm-lead-card-field">
                    <span className="crm-lead-card-lbl">Date & Slot</span>
                    <span className="crm-lead-card-val">
                      {c.consultationDate ? formatBookingDate(c.consultationDate) : '—'} ·{' '}
                      {c.timeSlot}
                    </span>
                  </div>
                  <div className="crm-lead-card-field">
                    <span className="crm-lead-card-lbl">Phone</span>
                    <a href={`tel:${c.phone}`} className="crm-phone-link">
                      {c.phone}
                    </a>
                  </div>
                  <div className="crm-lead-card-field">
                    <span className="crm-lead-card-lbl">Condition</span>
                    <span className="crm-lead-card-val">{c.condition || '—'}</span>
                  </div>
                  <div
                    className="crm-lead-card-field"
                    onClick={(e) => {
                      e.stopPropagation();
                      setAuditItem(c);
                    }}
                    style={{ cursor: 'pointer' }}
                    title="Tap to see added & edit history"
                  >
                    <span className="crm-lead-card-lbl">Added / Updated By (History)</span>
                    <span className="crm-lead-card-val" style={{ color: 'var(--admin-accent)' }}>
                      Upd: {c.updatedByEmail || c.updatedBy || c.createdByEmail || 'Admin'}
                      {' · '}
                      Add: {c.createdByEmail || c.createdBy || 'Admin'}
                    </span>
                  </div>
                </div>

                <div className="crm-lead-card-footer">
                  <select
                    className={`crm-status-select opt-${(
                      c.status || CONSULTATION_STATUS.SCHEDULED
                    ).toLowerCase()}`}
                    value={c.status || CONSULTATION_STATUS.SCHEDULED}
                    onChange={(e) => handleStatusChange(c.id, e.target.value)}
                    disabled={updatingId === c.id || !canChangeConsultStatus}
                  >
                    {CONSULTATION_STATUS_LIST.map((s) => (
                      <option key={s} value={s}>
                        {getConsultationStatusLabel(s)}
                      </option>
                    ))}
                  </select>
                  <div className="cell-actions">
                    <button
                      type="button"
                      className="admin-icon-btn"
                      title="View"
                      onClick={() => setViewingItem(c)}
                    >
                      <Eye size={14} />
                    </button>
                    {canEditConsult && (
                      <button
                        type="button"
                        className="admin-icon-btn"
                        title="Edit"
                        onClick={(e) => handleOpenEdit(c, e)}
                      >
                        <Edit2 size={14} />
                      </button>
                    )}
                    {canDeleteConsult && (
                      <button
                        type="button"
                        className="admin-icon-btn btn-delete"
                        title="Soft Delete"
                        onClick={() => setItemToDelete(c)}
                      >
                        <Trash2 size={14} />
                      </button>
                    )}
                    {canRequestChange && (
                      <button
                        type="button"
                        className="admin-icon-btn"
                        title="Request Change / Delete"
                        onClick={() => {
                          setRequestChangeTarget({
                            entityType: 'consultation',
                            id: c.id,
                            code: c.consultationCode,
                            name: c.name,
                          });
                          setRequestChangeOpen(true);
                        }}
                      >
                        <MessageSquarePlus size={14} />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {totalPages > 1 && (
            <div className="pagination-container">
              <div className="pagination-info">
                Showing <strong>{startIndex + 1}</strong> to{' '}
                <strong>{Math.min(startIndex + ITEMS_PER_PAGE, totalItems)}</strong> of{' '}
                <strong>{totalItems}</strong> consultations
              </div>
              <div className="pagination-controls">
                <button
                  className="pagination-btn"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft size={15} />
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    className={`pagination-btn ${p === currentPage ? 'pagination-active' : ''}`}
                    onClick={() => setCurrentPage(p)}
                  >
                    {p}
                  </button>
                ))}
                <button
                  className="pagination-btn"
                  onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                >
                  <ChevronRight size={15} />
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* View Consultation Details Modal */}
      {viewingItem && (
        <div className="admin-modal-overlay" onClick={() => setViewingItem(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                <span>{viewingItem.name}</span>
                <span className="booking-ref-badge">{viewingItem.consultationCode}</span>
              </h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setViewingItem(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="crm-modal-body">
              <div className="crm-detail-grid">
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Consulting Doctor</div>
                  <div className="crm-detail-box-value">{viewingItem.doctor}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Consultation Type</div>
                  <div className="crm-detail-box-value">{viewingItem.consultationType}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Date & Time Slot</div>
                  <div className="crm-detail-box-value">
                    {viewingItem.consultationDate
                      ? formatBookingDate(viewingItem.consultationDate)
                      : '—'}{' '}
                    · {viewingItem.timeSlot}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">DOB, Gender & Native Place</div>
                  <div className="crm-detail-box-value">
                    {viewingItem.dateOfBirth ? formatBookingDate(viewingItem.dateOfBirth) : '—'}
                    {viewingItem.gender ? ` · ${viewingItem.gender}` : ''} ·{' '}
                    {viewingItem.nativePlace || '—'}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Phone & Alternate Phone</div>
                  <div className="crm-detail-box-value">
                    {viewingItem.phone}
                    {viewingItem.alternatePhone ? ` / Alt: ${viewingItem.alternatePhone}` : ''}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Chief Complaint / Condition</div>
                  <div className="crm-detail-box-value">{viewingItem.condition || '—'}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Added / Updated By (Admin)</div>
                  <div className="crm-detail-box-value">
                    {formatActorDisplay(viewingItem.updatedBy, viewingItem.updatedByEmail)}
                    {viewingItem.updatedAt ? (
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 2 }}>
                        {formatDateTime(viewingItem.updatedAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>
              {viewingItem.notes && (
                <div className="crm-detail-box" style={{ marginBottom: viewingItem.followUpReason ? '0.75rem' : 0 }}>
                  <div className="crm-detail-box-label">Consultation Notes</div>
                  <div className="crm-detail-box-value" style={{ fontWeight: 500 }}>
                    {viewingItem.notes}
                  </div>
                </div>
              )}
              {viewingItem.followUpReason && (
                <div
                  className="crm-detail-box"
                  style={{ background: '#fff7ed', borderColor: '#fdba74' }}
                >
                  <div className="crm-detail-box-label" style={{ color: '#9a3412' }}>
                    Sent to Patient Lead Follow-Up Reason
                  </div>
                  <div className="crm-detail-box-value" style={{ fontWeight: 600, color: '#7c2d12' }}>
                    {viewingItem.followUpReason}
                  </div>
                </div>
              )}
            </div>
            <div className="admin-modal-footer">
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => {
                  const target = viewingItem;
                  setViewingItem(null);
                  setAuditItem(target);
                }}
              >
                <History size={14} /> Edit History
              </button>
              {canEditConsult && (
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    const target = viewingItem;
                    setViewingItem(null);
                    handleOpenEdit(target);
                  }}
                >
                  <Edit2 size={14} /> Edit Details
                </button>
              )}
              {canRequestChange && (
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    const target = viewingItem;
                    setViewingItem(null);
                    setRequestChangeTarget({
                      entityType: 'consultation',
                      id: target.id,
                      code: target.consultationCode,
                      name: target.name,
                    });
                    setRequestChangeOpen(true);
                  }}
                >
                  <MessageSquarePlus size={14} /> Request Change
                </button>
              )}
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => setViewingItem(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Consultation Modal */}
      {modalMode && (
        <div
          className="admin-modal-overlay"
          onClick={() => {
            setModalMode(null);
            setEditingItem(null);
          }}
        >
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <div>
                <h2>
                  {modalMode === 'create'
                    ? 'Add New Consultation'
                    : `Edit Consultation — ${editingItem?.name}`}
                </h2>
                <p style={{ fontSize: '0.74rem', color: '#64748b', margin: '0.18rem 0 0' }}>
                  {modalMode === 'create'
                    ? 'Schedule a new doctor consultation directly'
                    : `${editingItem?.consultationCode || ''} · Updates are tracked in Added & Edit History`}
                </p>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => {
                  setModalMode(null);
                  setEditingItem(null);
                }}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} noValidate>
              <div className="crm-modal-body">
                {modalError && (
                  <div className="admin-alert admin-alert-error" style={{ marginBottom: '1rem' }}>
                    <AlertCircle size={16} />
                    <span>{modalError}</span>
                  </div>
                )}

                <div className="admin-form-section">
                  <div className="admin-form-section-title">Patient Details</div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Patient Full Name *</label>
                      <input
                        type="text"
                        name="name"
                        className="admin-field-input"
                        placeholder="e.g. Karthik Subramanian"
                        value={formData.name}
                        onChange={handleFormChange}
                      />
                      {formErrors.name && (
                        <span className="admin-field-error">{formErrors.name}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Primary Phone *</label>
                      <input
                        type="tel"
                        name="phone"
                        className="admin-field-input"
                        placeholder="10-digit mobile number"
                        value={formData.phone}
                        onChange={handleFormChange}
                      />
                      {formErrors.phone && (
                        <span className="admin-field-error">{formErrors.phone}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Alternate Phone</label>
                      <input
                        type="tel"
                        name="alternatePhone"
                        className="admin-field-input"
                        placeholder="Optional 10-digit number"
                        value={formData.alternatePhone}
                        onChange={handleFormChange}
                      />
                      {formErrors.alternatePhone && (
                        <span className="admin-field-error">{formErrors.alternatePhone}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Native Place</label>
                      <input
                        type="text"
                        name="nativePlace"
                        className="admin-field-input"
                        placeholder="e.g. Tirunelveli"
                        value={formData.nativePlace}
                        onChange={handleFormChange}
                      />
                      {formErrors.nativePlace && (
                        <span className="admin-field-error">{formErrors.nativePlace}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Date of Birth</label>
                      <input
                        type="date"
                        max={today}
                        name="dateOfBirth"
                        className="admin-field-input"
                        value={formData.dateOfBirth}
                        onChange={handleFormChange}
                      />
                      {formErrors.dateOfBirth && (
                        <span className="admin-field-error">{formErrors.dateOfBirth}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Gender</label>
                      <select
                        name="gender"
                        className={`admin-field-select ${!formData.gender ? 'is-placeholder' : ''}`}
                        value={formData.gender}
                        onChange={handleFormChange}
                      >
                        <option value="">Select gender</option>
                        {CRM_GENDER_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Email</label>
                      <input
                        type="email"
                        name="email"
                        className="admin-field-input"
                        placeholder="Optional email address"
                        value={formData.email}
                        onChange={handleFormChange}
                      />
                      {formErrors.email && (
                        <span className="admin-field-error">{formErrors.email}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Source Channel</label>
                      <select
                        name="sourceChannel"
                        className="admin-field-select"
                        value={formData.sourceChannel}
                        onChange={handleFormChange}
                      >
                        {CRM_SOURCE_CHANNELS.map((c) => (
                          <option key={c.value} value={c.value}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                </div>

                <div className="admin-form-section">
                  <div className="admin-form-section-title">Consultation Appointment Details</div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Consulting Doctor *</label>
                      <select
                        name="doctor"
                        className="admin-field-select"
                        value={formData.doctor}
                        onChange={handleFormChange}
                      >
                        {CRM_DOCTOR_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      {formErrors.doctor && (
                        <span className="admin-field-error">{formErrors.doctor}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Consultation Type *</label>
                      <select
                        name="consultationType"
                        className="admin-field-select"
                        value={formData.consultationType}
                        onChange={handleFormChange}
                      >
                        {CONSULTATION_TYPE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      {formErrors.consultationType && (
                        <span className="admin-field-error">{formErrors.consultationType}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Consultation Date *</label>
                      <input
                        type="date"
                        name="consultationDate"
                        min={modalMode === 'create' ? today : undefined}
                        className="admin-field-input"
                        value={formData.consultationDate}
                        onChange={handleFormChange}
                      />
                      {formErrors.consultationDate && (
                        <span className="admin-field-error">{formErrors.consultationDate}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Preferred Time Slot *</label>
                      <select
                        name="timeSlot"
                        className="admin-field-select"
                        value={formData.timeSlot}
                        onChange={handleFormChange}
                      >
                        {CONSULTATION_SLOT_OPTIONS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                      {formErrors.timeSlot && (
                        <span className="admin-field-error">{formErrors.timeSlot}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Chief Complaint / Condition *</label>
                      <input
                        type="text"
                        name="condition"
                        list="consult-service-suggestions"
                        className="admin-field-input"
                        placeholder="e.g. Back & Neck Pain Rehab"
                        value={formData.condition}
                        onChange={handleFormChange}
                      />
                      <datalist id="consult-service-suggestions">
                        {CRM_SERVICE_INTEREST_OPTIONS.map((s) => (
                          <option key={s} value={s} />
                        ))}
                      </datalist>
                      {formErrors.condition && (
                        <span className="admin-field-error">{formErrors.condition}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Consultation Status</label>
                      <select
                        name="status"
                        className="admin-field-select"
                        value={formData.status}
                        onChange={handleFormChange}
                      >
                        {CONSULTATION_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getConsultationStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Consultation Notes</label>
                      <textarea
                        rows="2"
                        name="notes"
                        className="admin-field-input"
                        placeholder="Medical history, pain duration, or special instructions..."
                        value={formData.notes}
                        onChange={handleFormChange}
                      />
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">
                        Treatment History Photos (Optional — Multiple Allowed)
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        className="admin-field-input"
                        onChange={handleFormPhotosChange}
                      />
                      {(formData.treatmentHistoryPhotos?.length || 0) > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
                          {formData.treatmentHistoryPhotos.map((img, idx) => (
                            <div
                              key={img.id || idx}
                              style={{
                                position: 'relative',
                                border: '1px solid #cbd5e1',
                                borderRadius: '6px',
                                padding: '4px',
                                width: '92px',
                                background: '#fff',
                              }}
                            >
                              <img
                                src={img.photo}
                                alt={img.name || 'Treatment Photo'}
                                style={{ width: '100%', height: '58px', objectFit: 'cover', borderRadius: '4px' }}
                              />
                              <div style={{ fontSize: '0.68rem', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {img.name || 'Photo'}
                              </div>
                              <button
                                type="button"
                                title="Remove photo"
                                onClick={() =>
                                  setFormData((prev) => ({
                                    ...prev,
                                    treatmentHistoryPhotos: (prev.treatmentHistoryPhotos || []).filter((_, i) => i !== idx),
                                  }))
                                }
                                style={{
                                  position: 'absolute',
                                  top: '2px',
                                  right: '2px',
                                  width: '18px',
                                  height: '18px',
                                  borderRadius: '50%',
                                  border: 'none',
                                  background: 'rgba(0,0,0,0.65)',
                                  color: '#fff',
                                  cursor: 'pointer',
                                  fontSize: '11px',
                                  lineHeight: '18px',
                                }}
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">
                        {modalMode === 'create' ? 'Added By (Admin Email)' : 'Updated By (Admin Email)'}
                      </label>
                      <input
                        type="text"
                        className="admin-field-input"
                        value={adminEmail || 'Signed-in Admin'}
                        readOnly
                        style={{ background: '#f1f5f9', color: '#334155', cursor: 'not-allowed' }}
                      />
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Staff Note / Name (Optional)</label>
                      <input
                        type="text"
                        name="actorName"
                        className="admin-field-input"
                        placeholder="e.g. Karthik (Reception)"
                        value={formData.actorName || ''}
                        onChange={handleFormChange}
                      />
                    </div>
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    setModalMode(null);
                    setEditingItem(null);
                  }}
                  disabled={formSubmitting}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={formSubmitting}
                >
                  {formSubmitting
                    ? 'Saving...'
                    : modalMode === 'create'
                      ? 'Save Consultation'
                      : 'Update Consultation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Audit History Modal (Added / Updated By click) */}
      <LeadAuditHistoryModal
        item={auditItem}
        auditEntries={auditItem ? buildEffectiveConsultationAuditLog(auditItem) : []}
        entityLabel="consultation"
        onClose={() => setAuditItem(null)}
      />

      <RequestChangeModal
        isOpen={requestChangeOpen}
        target={requestChangeTarget}
        defaultEntityType="consultation"
        onClose={() => {
          setRequestChangeOpen(false);
          setRequestChangeTarget(null);
        }}
        onSubmitted={(req) => {
          showNotification(`Request ${req.requestCode} submitted to Admin / SuperAdmin for review.`);
        }}
      />

      {/* Needs Follow-Up -> Return to Patient Leads Modal */}
      {followUpTarget && (
        <div
          className="admin-modal-overlay"
          onClick={() => !followUpSaving && setFollowUpTarget(null)}
        >
          <div
            className="crm-modal-card"
            style={{ maxWidth: '520px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <PhoneForwarded size={18} style={{ color: '#ea580c' }} />
                  <span>Send to Patient Lead Follow-Up</span>
                </h2>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.76rem', color: '#64748b' }}>
                  Enter follow-up details. This moves <strong>{followUpTarget.name}</strong> to
                  Patient Leads → <strong>Follow-Up</strong> for telecalling.
                </p>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setFollowUpTarget(null)}
                disabled={followUpSaving}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmitFollowUpReturn} noValidate>
              <div className="crm-modal-body">
                {followUpError && (
                  <div className="admin-alert admin-alert-error" style={{ marginBottom: '0.9rem' }}>
                    <AlertCircle size={16} />
                    <span>{followUpError}</span>
                  </div>
                )}

                <div
                  style={{
                    background: '#fff7ed',
                    border: '1px solid #fed7aa',
                    borderRadius: '8px',
                    padding: '0.75rem 0.9rem',
                    marginBottom: '1rem',
                    fontSize: '0.8rem',
                    color: '#9a3412',
                  }}
                >
                  <strong>{followUpTarget.name}</strong> · {followUpTarget.consultationCode}
                  {followUpTarget.leadCode && followUpTarget.leadCode !== 'Direct'
                    ? ` · Linked Lead: ${followUpTarget.leadCode}`
                    : ' · Will add to Patient Leads'}
                </div>

                <div className="admin-field-group" style={{ marginBottom: '0.9rem' }}>
                  <label className="admin-field-label">Follow-Up Reason / What Patient Said *</label>
                  <textarea
                    rows={3}
                    className="admin-field-textarea"
                    placeholder="e.g., Patient asked to think for 2 days after consultation and call back..."
                    value={followUpReason}
                    onChange={(e) => {
                      setFollowUpReason(e.target.value);
                      if (followUpError) setFollowUpError('');
                    }}
                    required
                  />
                </div>

                <div className="admin-form-grid">
                  <div className="admin-field-group">
                    <label className="admin-field-label">Next Follow-Up Date</label>
                    <input
                      type="date"
                      className="admin-field-input"
                      min={today}
                      value={followUpNextDate}
                      onChange={(e) => setFollowUpNextDate(e.target.value)}
                    />
                    <FollowUpDatePresets
                      value={followUpNextDate}
                      onSelect={setFollowUpNextDate}
                    />
                  </div>
                  <div className="admin-field-group">
                    <label className="admin-field-label">Next Follow-Up Time (Optional)</label>
                    <input
                      type="text"
                      className="admin-field-input"
                      placeholder="e.g. 11:00 AM"
                      value={followUpNextTime}
                      onChange={(e) => setFollowUpNextTime(e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setFollowUpTarget(null)}
                  disabled={followUpSaving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={followUpSaving}
                >
                  {followUpSaving ? (
                    <>
                      <Loader2 size={14} className="admin-spinner-icon" /> Sending...
                    </>
                  ) : (
                    <>
                      <Send size={14} /> Send to Patient Lead Follow-Up
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Treatment History Photo Upload & Monitor Modal */}
      {photoTarget && (
        <div className="admin-modal-overlay" onClick={() => setPhotoTarget(null)}>
          <div className="crm-modal-card" style={{ maxWidth: '520px' }} onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2>Treatment History Photos — {photoTarget.name}</h2>
              <button type="button" className="admin-icon-btn" onClick={() => setPhotoTarget(null)}>
                <X size={15} />
              </button>
            </div>
            <div className="crm-modal-body" style={{ display: 'grid', gap: '0.85rem' }}>
              {(() => {
                const photos = getItemPhotos(photoTarget);
                return (
                  <>
                    <div style={{ fontSize: '0.84rem', color: '#475569' }}>
                      Status:{' '}
                      <strong style={{ color: photos.length > 0 ? '#166534' : '#92400e' }}>
                        {photos.length > 0 ? `Uploaded (${photos.length})` : 'Not Uploaded'}
                      </strong>
                    </div>
                    {photos.length > 0 && (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.6rem' }}>
                        {photos.map((p) => (
                          <div
                            key={p.id}
                            style={{
                              position: 'relative',
                              border: '1px solid #cbd5e1',
                              borderRadius: '8px',
                              padding: '5px',
                              width: '132px',
                              background: '#fff',
                            }}
                          >
                            <img
                              src={p.photo}
                              alt={p.name || 'Treatment History'}
                              style={{ width: '100%', height: '86px', objectFit: 'cover', borderRadius: '6px' }}
                            />
                            <div style={{ fontSize: '0.7rem', marginTop: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {p.name || 'Photo'}
                            </div>
                            <button
                              type="button"
                              title="Remove photo"
                              disabled={photoSaving}
                              onClick={() => handleRemoveSinglePhoto(p.id)}
                              style={{
                                position: 'absolute',
                                top: '3px',
                                right: '3px',
                                width: '20px',
                                height: '20px',
                                borderRadius: '50%',
                                border: 'none',
                                background: 'rgba(0,0,0,0.65)',
                                color: '#fff',
                                cursor: 'pointer',
                                fontSize: '12px',
                                lineHeight: '20px',
                              }}
                            >
                              ×
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div>
                      <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: '0.35rem' }}>
                        Upload Treatment History Photos (Multiple Allowed)
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        multiple
                        disabled={photoSaving}
                        onChange={handlePhotoFileChange}
                      />
                    </div>
                  </>
                );
              })()}
            </div>
            <div className="admin-modal-footer">
              {getItemPhotos(photoTarget).length > 0 && (
                <button type="button" className="admin-btn admin-btn-danger" disabled={photoSaving} onClick={handleRemovePhoto}>
                  Remove All
                </button>
              )}
              <button type="button" className="admin-btn admin-btn-outline" onClick={() => setPhotoTarget(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Confirmation */}
      {itemToDelete && (
        <div className="admin-modal-overlay" onClick={() => setItemToDelete(null)}>
          <div
            className="crm-modal-card"
            style={{ maxWidth: '420px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <h2>Confirm Soft Delete</h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setItemToDelete(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="crm-modal-body">
              <p style={{ margin: '0 0 0.5rem', fontSize: '0.86rem', color: '#475569' }}>
                Archive (soft-delete) <strong>{itemToDelete.name}</strong> ({itemToDelete.consultationCode}) from
                active Consultation views?
              </p>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#64748b', fontWeight: 600 }}>
                Record will remain preserved in the database audit archive.
              </p>
            </div>
            <div className="admin-modal-footer">
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setItemToDelete(null)}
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
                {deleteLoading ? 'Archiving...' : 'Soft Delete'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
