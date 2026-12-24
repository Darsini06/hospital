import React, { useState, useEffect, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Bell,
  Briefcase,
  CalendarCheck,
  CalendarClock,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  Edit2,
  Eye,
  History,
  Inbox,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquare,
  MessageSquarePlus,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  Share2,
  Sparkles,
  Stethoscope,
  Trash2,
  UserCheck,
  Users,
  X,
  AlertCircle,
  AlertTriangle,
} from 'lucide-react';
import {
  getCrmLeads,
  createCrmLead,
  updateCrmLead,
  updateCrmLeadStatus,
  logCrmFollowUp,
  deleteCrmLead,
  computeCrmSummary,
  formatActorDisplay,
  isTodayFollowUpLead,
  isTodayNewLead,
  sortLeadsWithNewOnTop,
} from '../../services/crmService';
import { createConsultationFromLead } from '../../services/consultationService';
import {
  CRM_LEAD_STATUS,
  CRM_LEAD_STATUS_LIST,
  CRM_SOURCE_CHANNELS,
  CRM_DOCTOR_OPTIONS,
  CRM_GENDER_OPTIONS,
  CRM_INQUIRY_TYPE_OPTIONS,
  CRM_ASSIGNED_TO_OPTIONS,
  CRM_SERVICE_INTEREST_OPTIONS,
  CONSULTATION_TYPE_OPTIONS,
  CONSULTATION_SLOT_OPTIONS,
  getCrmStatusLabel,
  getCrmStatusBadgeClass,
  getCrmSourceBadgeClass,
  requiresFollowUpForStatusChange,
} from '../../constants/crm';
import { formatBookingDate, formatDateTime, getTodayString } from '../../utils/date';
import { downloadCsv } from '../../utils/csv';
import {
  validateCrmLeadForm,
  validateFollowUpForm,
  validateConsultationForm,
  sanitizePhoneInput,
} from '../../utils/crmValidation';
import { useAuth } from '../../hooks/useAuth';
import { IAM_ROLES } from '../../constants/permissions';
import FollowUpWithDetailsModal from '../../components/crm/FollowUpWithDetailsModal';
import FollowUpDatePresets from '../../components/crm/FollowUpDatePresets';
import LeadAuditHistoryModal from '../../components/crm/LeadAuditHistoryModal';
import RequestChangeModal from '../../components/crm/RequestChangeModal';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ITEMS_PER_PAGE = 10;

function getSourceIcon(source) {
  switch ((source || '').toLowerCase()) {
    case 'whatsapp':
      return MessageCircle;
    case 'call':
      return PhoneCall;
    case 'instagram':
      return Share2;
    default:
      return MessageSquare;
  }
}

function formatWhatsAppUrl(phone, name) {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hello ${name || ''}, greetings from Dr. Abdul Physiotherapy Clinic, Tirunelveli.`
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

function getInitialFormState() {
  return {
    name: '',
    dateOfBirth: '',
    gender: '',
    nativePlace: '',
    phone: '',
    alternatePhone: '',
    email: '',
    sourceChannel: 'Call',
    leadStatus: CRM_LEAD_STATUS.NEW_LEAD,
    leadDate: getTodayString(),
    followUpDate: '',
    followUpTime: '',
    followUpNotes: '',
    condition: '',
    inquiryType: 'Clinic Visit',
    doctor: CRM_DOCTOR_OPTIONS[0],
    assignedTo: CRM_ASSIGNED_TO_OPTIONS[0],
    notes: '',
    actorName: '',
  };
}

export default function CrmTool() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const { user, hasPermission } = useAuth();
  const canCreateLead = hasPermission('patient_leads.create');
  const canEditLead = hasPermission('patient_leads.edit');
  const canChangeStatus = hasPermission('patient_leads.change_status');
  const canLogFollowUp = hasPermission('patient_leads.log_followup');
  const canDeleteLead = hasPermission('patient_leads.delete');
  const canRequestChange = [
    IAM_ROLES.SENIOR_PATIENT_LEAD,
    IAM_ROLES.JUNIOR_PATIENT_LEAD,
    IAM_ROLES.SENIOR_CONSULTATION,
    IAM_ROLES.JUNIOR_CONSULTATION,
  ].includes(user?.role);
  const canExportCsv = hasPermission('patient_leads.export_csv');
  const adminEmail = user?.email || '';
  const defaultActor = user?.displayName || adminEmail || 'Admin';
  const today = getTodayString();

  // Data state
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filter & Search state
  const [quickFilter, setQuickFilter] = useState(searchParams.get('filter') || 'ALL');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);
  const [updatingId, setUpdatingId] = useState(null);

  // Create / Edit Modal
  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit' | null
  const [editingLead, setEditingLead] = useState(null);
  const [formData, setFormData] = useState(getInitialFormState);
  const [formErrors, setFormErrors] = useState({});
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [modalError, setModalError] = useState('');

  // View Details Modal
  const [viewingLead, setViewingLead] = useState(null);

  // Added / Edit Audit History Modal
  const [auditLead, setAuditLead] = useState(null);

  // Quick Log Follow-Up Modal (also used when changing status inside Today's New Leads / Today's Follow-Ups)
  const [followUpLead, setFollowUpLead] = useState(null);
  const [followUpRequiredPrompt, setFollowUpRequiredPrompt] = useState(false);
  const [followUpForm, setFollowUpForm] = useState({
    channel: 'Call',
    note: '',
    nextFollowUpDate: getTodayString(),
    nextFollowUpTime: '',
    newStatus: CRM_LEAD_STATUS.FOLLOW_UP,
    actorName: '',
  });
  const [followUpSaving, setFollowUpSaving] = useState(false);
  const [followUpErrors, setFollowUpErrors] = useState({});

  // Consultation Popup Modal (triggered when status is changed to Consultation)
  const [consultationLead, setConsultationLead] = useState(null);
  const [consultationForm, setConsultationForm] = useState({
    doctor: CRM_DOCTOR_OPTIONS[0],
    consultationType: CONSULTATION_TYPE_OPTIONS[0],
    consultationDate: getTodayString(),
    timeSlot: CONSULTATION_SLOT_OPTIONS[0],
    condition: '',
    treatmentsPlanned: '',
    consultationFee: '',
    notes: '',
  });
  const [consultationErrors, setConsultationErrors] = useState({});
  const [consultationSaving, setConsultationSaving] = useState(false);

  // Delete Confirmation Modal
  const [leadToDelete, setLeadToDelete] = useState(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  // Request Change / Action Modal (for Senior / Junior roles)
  const [requestChangeOpen, setRequestChangeOpen] = useState(false);
  const [requestChangeTarget, setRequestChangeTarget] = useState(null);

  // Toast Notification
  const [notification, setNotification] = useState(null);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchLeads = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getCrmLeads();
      setLeads(data);
    } catch (err) {
      console.error('Failed to load patient leads:', err);
      setError('Unable to load leads. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchLeads();
  }, []);

  useEffect(() => {
    const f = searchParams.get('filter');
    if (f) {
      setQuickFilter(f);
    }
  }, [searchParams]);

  const summary = useMemo(() => computeCrmSummary(leads), [leads]);

  const todaysNewLeadsList = useMemo(
    () => leads.filter((l) => isTodayNewLead(l, today)),
    [leads, today]
  );

  const todaysFollowUpsList = useMemo(
    () => leads.filter((l) => isTodayFollowUpLead(l, today)),
    [leads, today]
  );

  const filteredLeads = useMemo(() => {
    const list = leads.filter((l) => {
      const isConsultation = l.leadStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED;
      const isClosed =
        isConsultation ||
        l.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
        l.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
        l.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;

      if (quickFilter === 'TODAY_NEW') {
        if (!isTodayNewLead(l, today)) return false;
      } else if (quickFilter === 'TODAY_FOLLOWUP') {
        if (!isTodayFollowUpLead(l, today)) return false;
      } else if (quickFilter === 'OVERDUE_FOLLOWUP') {
        if (!l.followUpDate || l.followUpDate >= today || isClosed) return false;
      } else if (quickFilter !== 'ALL') {
        if (l.leadStatus !== quickFilter) return false;
      } else if (statusFilter === 'ALL' && isConsultation) {
        // Do not display Consultation leads in the "All" option
        return false;
      }

      if (statusFilter !== 'ALL' && l.leadStatus !== statusFilter) return false;

      if (
        sourceFilter !== 'ALL' &&
        (l.sourceChannel || '').toLowerCase() !== sourceFilter.toLowerCase()
      ) {
        return false;
      }

      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const fields = [
          l.leadCode,
          l.name,
          l.nativePlace,
          l.phone,
          l.alternatePhone,
          l.sourceChannel,
          l.condition,
          l.inquiryType,
          l.doctor,
          l.assignedTo,
          l.notes,
          l.followUpNotes,
          l.email,
          l.createdBy,
          l.createdByEmail,
          l.updatedBy,
          l.updatedByEmail,
        ];
        if (!fields.some((val) => String(val || '').toLowerCase().includes(q))) {
          return false;
        }
      }

      return true;
    });
    return sortLeadsWithNewOnTop(list);
  }, [leads, quickFilter, statusFilter, sourceFilter, search, today]);

  useEffect(() => {
    setCurrentPage(1);
  }, [quickFilter, statusFilter, sourceFilter, search]);

  const totalItems = filteredLeads.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedLeads = filteredLeads.slice(startIndex, startIndex + ITEMS_PER_PAGE);

  const handleQuickFilterSelect = (val) => {
    setQuickFilter(val);
    if (val === 'ALL') setSearchParams({});
    else setSearchParams({ filter: val });
  };

  const handleClearFilters = () => {
    setQuickFilter('ALL');
    setSearch('');
    setSourceFilter('ALL');
    setStatusFilter('ALL');
    setSearchParams({});
    setCurrentPage(1);
  };

  // Open Consultation Popup pre-filled with all patient details
  const openConsultationPopup = (lead) => {
    setConsultationLead(lead);
    setConsultationErrors({});
    setConsultationForm({
      doctor: lead.doctor || CRM_DOCTOR_OPTIONS[0],
      consultationType:
        lead.inquiryType === 'Home Visit'
          ? 'Home Visit / Bedside'
          : lead.inquiryType === 'Online Consultation'
            ? 'Online Consultation'
            : CONSULTATION_TYPE_OPTIONS[0],
      consultationDate: lead.followUpDate && lead.followUpDate >= today ? lead.followUpDate : today,
      timeSlot: CONSULTATION_SLOT_OPTIONS[0],
      condition: lead.condition || '',
      notes: lead.notes || '',
      treatmentHistoryPhotos: [],
    });
  };

  const handleConsultationPhotosChange = async (e) => {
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
                  id: `lead-photo-${Date.now()}-${idx}`,
                  photo: String(reader.result || ''),
                  name: file.name,
                  uploadedAt: new Date().toISOString(),
                });
              reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
              reader.readAsDataURL(file);
            })
        )
      );
      setConsultationForm((p) => ({
        ...p,
        treatmentHistoryPhotos: [...(p.treatmentHistoryPhotos || []), ...added],
      }));
    } catch {
      // ignore read failure
    } finally {
      e.target.value = '';
    }
  };

  // Instant RNR status update: no reason prompt, auto-schedules follow-up in 2 hours
  const handleQuickRnrStatus = async (lead) => {
    if (!lead || lead.leadStatus === CRM_LEAD_STATUS.RNR) return;
    setUpdatingId(lead.id);
    try {
      const updated = await updateCrmLeadStatus(
        lead.id,
        CRM_LEAD_STATUS.RNR,
        defaultActor,
        adminEmail
      );
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
      if (viewingLead?.id === lead.id) setViewingLead(updated);
      showNotification(
        `Marked "${lead.name}" as RNR — follow-up auto-scheduled for ${updated.followUpTime || '2 hours later'}.`
      );
    } catch (err) {
      console.error('Failed to mark RNR:', err);
      showNotification('Failed to mark lead as RNR.', 'error');
      fetchLeads();
    } finally {
      setUpdatingId(null);
    }
  };

  // Main table / mobile card inline status change
  const handleInlineStatusChange = async (lead, newStatus) => {
    const currentStatus = lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD;
    if (!newStatus || newStatus === currentStatus) return;

    // RNR has no conversation yet: skip follow-up reason prompt and auto-schedule +2h follow-up
    if (newStatus === CRM_LEAD_STATUS.RNR) {
      await handleQuickRnrStatus(lead);
      return;
    }

    // Require follow-up details inside Today's sections OR for transitions from New Lead / Follow-Up / RNR or to Not Interested / Discontinued
    if (
      quickFilter === 'TODAY_NEW' ||
      quickFilter === 'TODAY_FOLLOWUP' ||
      requiresFollowUpForStatusChange(currentStatus, newStatus)
    ) {
      handleSpotlightStatusAttempt(lead, newStatus);
      return;
    }

    // If changing to Consultation (from e.g. Interested), open the Consultation Popup directly
    if (newStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED) {
      openConsultationPopup(lead);
      return;
    }

    setUpdatingId(lead.id);
    setLeads((prev) =>
      prev.map((l) => (l.id === lead.id ? { ...l, leadStatus: newStatus } : l))
    );
    try {
      const updated = await updateCrmLeadStatus(lead.id, newStatus, defaultActor, adminEmail);
      setLeads((prev) => prev.map((l) => (l.id === lead.id ? updated : l)));
      if (viewingLead?.id === lead.id) setViewingLead(updated);
      showNotification(`Status updated to "${getCrmStatusLabel(newStatus)}".`);
    } catch (err) {
      console.error('Status update failed:', err);
      showNotification('Failed to update lead status.', 'error');
      fetchLeads();
    } finally {
      setUpdatingId(null);
    }
  };

  // Today's New Leads Intimation & Today's Follow-Ups:
  // No edit option; clicking status change first requires filling follow-up details (except RNR)!
  const handleSpotlightStatusAttempt = (lead, targetStatus) => {
    if (!targetStatus || targetStatus === lead.leadStatus) return;
    if (targetStatus === CRM_LEAD_STATUS.RNR) {
      handleQuickRnrStatus(lead);
      return;
    }
    setFollowUpLead(lead);
    setFollowUpRequiredPrompt(true);
    setFollowUpErrors({});
    setFollowUpForm({
      channel: lead.sourceChannel || 'Call',
      note: '',
      nextFollowUpDate: lead.followUpDate || today,
      nextFollowUpTime: lead.followUpTime || '',
      newStatus: targetStatus,
      actorName: '',
    });
  };

  const handleOpenCreate = (presetSource = 'Call') => {
    setEditingLead(null);
    setFormData({
      ...getInitialFormState(),
      sourceChannel: typeof presetSource === 'string' ? presetSource : 'Call',
      leadStatus: CRM_LEAD_STATUS.NEW_LEAD,
      actorName: '',
    });
    setFormErrors({});
    setModalError('');
    setModalMode('create');
  };

  const handleOpenEdit = (lead, e) => {
    if (e) e.stopPropagation();
    setEditingLead(lead);
    setFormData({
      name: lead.name || '',
      dateOfBirth: lead.dateOfBirth || '',
      gender: lead.gender || '',
      nativePlace: lead.nativePlace || '',
      phone: lead.phone || '',
      alternatePhone: lead.alternatePhone || '',
      email: lead.email || '',
      sourceChannel: lead.sourceChannel || 'Call',
      leadStatus: lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD,
      leadDate: lead.leadDate || today,
      followUpDate: lead.followUpDate || '',
      followUpTime: lead.followUpTime || '',
      followUpNotes: lead.followUpNotes || '',
      condition: lead.condition || '',
      inquiryType: lead.inquiryType || 'Clinic Visit',
      doctor: lead.doctor || CRM_DOCTOR_OPTIONS[0],
      assignedTo:
        lead.assignedTo && CRM_ASSIGNED_TO_OPTIONS.includes(lead.assignedTo)
          ? lead.assignedTo
          : CRM_ASSIGNED_TO_OPTIONS[0],
      notes: lead.notes || '',
      actorName: '',
    });
    setFormErrors({});
    setModalError('');
    setModalMode('edit');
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
    const payloadToValidate =
      modalMode === 'create'
        ? {
            ...formData,
            leadStatus: CRM_LEAD_STATUS.NEW_LEAD,
            leadDate: today,
            followUpDate: '',
            followUpTime: '',
            followUpNotes: '',
          }
        : formData;

    const errs = validateCrmLeadForm(payloadToValidate, {
      existingLeads: leads,
      excludeLeadId: editingLead?.id || null,
      today,
    });
    if (Object.keys(errs).length > 0) {
      setFormErrors(errs);
      setModalError('Please fix the highlighted fields before saving.');
      return;
    }

    // If editing and changing status to Consultation, save the non-status details then open Consultation popup
    if (
      modalMode === 'edit' &&
      editingLead &&
      formData.leadStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED &&
      editingLead.leadStatus !== CRM_LEAD_STATUS.CONSULTATION_BOOKED
    ) {
      setFormSubmitting(true);
      try {
        const updatedLead = await updateCrmLead(
          editingLead.id,
          { ...formData, leadStatus: editingLead.leadStatus },
          formData.actorName || defaultActor,
          adminEmail
        );
        setLeads((prev) => prev.map((l) => (l.id === editingLead.id ? updatedLead : l)));
        setModalMode(null);
        setEditingLead(null);
        openConsultationPopup(updatedLead);
      } catch (err) {
        setModalError(err.message || 'Failed to update lead.');
      } finally {
        setFormSubmitting(false);
      }
      return;
    }

    setFormSubmitting(true);
    try {
      if (modalMode === 'create') {
        const created = await createCrmLead(
          {
            ...formData,
            leadStatus: CRM_LEAD_STATUS.NEW_LEAD,
            leadDate: today,
            followUpDate: '',
            followUpTime: '',
            followUpNotes: '',
          },
          formData.actorName || defaultActor,
          adminEmail
        );
        setLeads((prev) => [created, ...prev]);
        showNotification(`New lead "${created.name}" (${created.sourceChannel}) added.`);
      } else if (modalMode === 'edit' && editingLead) {
        const switchedToRnr =
          formData.leadStatus === CRM_LEAD_STATUS.RNR &&
          editingLead.leadStatus !== CRM_LEAD_STATUS.RNR;
        let updated = await updateCrmLead(
          editingLead.id,
          switchedToRnr ? { ...formData, leadStatus: editingLead.leadStatus } : formData,
          formData.actorName || defaultActor,
          adminEmail
        );
        if (switchedToRnr) {
          updated = await updateCrmLeadStatus(
            editingLead.id,
            CRM_LEAD_STATUS.RNR,
            formData.actorName || defaultActor,
            adminEmail
          );
        }
        setLeads((prev) => prev.map((l) => (l.id === editingLead.id ? updated : l)));
        if (viewingLead?.id === editingLead.id) setViewingLead(updated);
        showNotification(
          switchedToRnr
            ? `Lead "${updated.name}" marked RNR — follow-up auto-scheduled for ${updated.followUpTime || '2 hours later'}.`
            : `Lead "${updated.name}" updated.`
        );
      }
      setModalMode(null);
      setEditingLead(null);
    } catch (err) {
      console.error('Failed to save lead:', err);
      setModalError(err.message || 'Failed to save lead. Please check inputs.');
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleOpenFollowUp = (lead, e) => {
    if (e) e.stopPropagation();
    setFollowUpLead(lead);
    setFollowUpRequiredPrompt(false);
    setFollowUpErrors({});
    setFollowUpForm({
      channel: lead.sourceChannel || 'Call',
      note: '',
      nextFollowUpDate: lead.followUpDate || today,
      nextFollowUpTime: lead.followUpTime || '',
      newStatus:
        lead.leadStatus === CRM_LEAD_STATUS.NEW_LEAD
          ? CRM_LEAD_STATUS.FOLLOW_UP
          : lead.leadStatus,
      actorName: '',
    });
  };

  const handleFollowUpSubmit = async (e) => {
    e.preventDefault();
    if (!followUpLead) return;
    const errs = validateFollowUpForm(followUpForm, followUpLead.leadDate);
    if (Object.keys(errs).length > 0) {
      setFollowUpErrors(errs);
      return;
    }

    const wantsConsultation =
      followUpForm.newStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED &&
      followUpLead.leadStatus !== CRM_LEAD_STATUS.CONSULTATION_BOOKED;

    setFollowUpSaving(true);
    try {
      const updated = await logCrmFollowUp(followUpLead.id, {
        ...followUpForm,
        // If target is Consultation, hold status until Consultation popup is submitted
        newStatus: wantsConsultation ? followUpLead.leadStatus : followUpForm.newStatus,
        actorName: followUpForm.actorName || defaultActor,
        actorEmail: adminEmail,
      });
      setLeads((prev) => prev.map((l) => (l.id === followUpLead.id ? updated : l)));
      if (viewingLead?.id === followUpLead.id) setViewingLead(updated);

      const savedLead = updated;
      setFollowUpLead(null);
      setFollowUpRequiredPrompt(false);

      if (wantsConsultation) {
        showNotification('Follow-up saved. Now complete Consultation details to add to Consultation list.');
        openConsultationPopup(savedLead);
      } else {
        showNotification(
          `Follow-up saved and status updated to "${getCrmStatusLabel(updated.leadStatus)}".`
        );
      }
    } catch (err) {
      console.error('Failed to log follow-up:', err);
      showNotification('Failed to log follow-up.', 'error');
    } finally {
      setFollowUpSaving(false);
    }
  };

  const handleConsultationSubmit = async (e) => {
    e.preventDefault();
    if (!consultationLead) return;
    const errs = validateConsultationForm(consultationForm, today);
    if (Object.keys(errs).length > 0) {
      setConsultationErrors(errs);
      return;
    }

    setConsultationSaving(true);
    try {
      // 1. Create consultation record for the Consultation sidebar page
      await createConsultationFromLead(
        consultationLead,
        consultationForm,
        defaultActor,
        adminEmail
      );

      // 2. Update lead status to CONSULTATION_BOOKED & sync doctor/condition
      const updatedLead = await updateCrmLead(
        consultationLead.id,
        {
          ...consultationLead,
          doctor: consultationForm.doctor,
          condition: consultationForm.condition || consultationLead.condition,
          leadStatus: CRM_LEAD_STATUS.CONSULTATION_BOOKED,
        },
        defaultActor,
        adminEmail
      );

      setLeads((prev) => prev.map((l) => (l.id === consultationLead.id ? updatedLead : l)));
      if (viewingLead?.id === consultationLead.id) setViewingLead(updatedLead);

      setConsultationLead(null);
      showNotification(
        `"${updatedLead.name}" added to Consultation list under ${consultationForm.doctor}.`
      );
    } catch (err) {
      console.error('Failed to schedule consultation:', err);
      showNotification(err.message || 'Failed to add to Consultation list.', 'error');
    } finally {
      setConsultationSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!leadToDelete) return;
    setDeleteLoading(true);
    try {
      await deleteCrmLead(leadToDelete.id);
      setLeads((prev) => prev.filter((l) => l.id !== leadToDelete.id));
      if (viewingLead?.id === leadToDelete.id) setViewingLead(null);
      showNotification(`Lead "${leadToDelete.name}" deleted.`);
      setLeadToDelete(null);
    } catch (err) {
      console.error('Delete failed:', err);
      showNotification('Failed to delete lead.', 'error');
    } finally {
      setDeleteLoading(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredLeads.length === 0) {
      showNotification('No leads to export.', 'error');
      return;
    }
    const headers = [
      'Lead ID',
      'Lead Date',
      'Name',
      'Date of Birth',
      'Gender',
      'Native Place',
      'Phone',
      'Alternate Phone',
      'Filled Via (Source)',
      'Lead Status',
      'Condition / Service',
      'Inquiry Type',
      'Doctor',
      'Assigned By',
      'Follow-Up Date',
      'Follow-Up Time',
      'Follow-Up Notes',
      'Admin Notes',
      'Added By (Admin Email)',
      'Last Updated By (Admin Email)',
    ];
    const rows = filteredLeads.map((l) => [
      l.leadCode,
      l.leadDate,
      l.name,
      l.dateOfBirth,
      l.gender,
      l.nativePlace,
      l.phone,
      l.alternatePhone,
      l.sourceChannel,
      getCrmStatusLabel(l.leadStatus),
      l.condition,
      l.inquiryType,
      l.doctor || CRM_DOCTOR_OPTIONS[0],
      l.assignedTo,
      l.followUpDate,
      l.followUpTime,
      l.followUpNotes,
      l.notes,
      formatActorDisplay(l.createdBy, l.createdByEmail),
      formatActorDisplay(l.updatedBy || l.createdBy, l.updatedByEmail || l.createdByEmail),
    ]);
    downloadCsv(headers, rows, `dr-abdul-patient-leads-${today}.csv`);
    showNotification(`Exported ${filteredLeads.length} lead(s) to CSV.`);
  };

  const STAT_CARDS = [
    { key: 'total', filter: 'ALL', label: 'Total Leads', icon: Users, color: 'stat-blue', count: summary.allLeadsCount },
    { key: 'todayNew', filter: 'TODAY_NEW', label: "Today's New", icon: Sparkles, color: 'stat-indigo', count: summary.todayNewLeads },
    { key: 'todayFollow', filter: 'TODAY_FOLLOWUP', label: "Today's Follow-Ups", icon: CalendarCheck, color: 'stat-teal', count: summary.todayFollowUps },
    { key: 'overdue', filter: 'OVERDUE_FOLLOWUP', label: 'Overdue', icon: AlertTriangle, color: 'stat-red', count: summary.overdueFollowUps },
    { key: 'consultation', filter: CRM_LEAD_STATUS.CONSULTATION_BOOKED, label: 'Consultation', icon: Stethoscope, color: 'stat-violet', count: summary.consultationBooked },
    { key: 'converted', filter: CRM_LEAD_STATUS.CONVERTED, label: 'Converted', icon: CheckCircle2, color: 'stat-green', count: summary.converted },
  ];

  const sourceBreakdownText = Object.entries(summary.todayBySource || {})
    .map(([src, cnt]) => `${cnt} ${src}`)
    .join(' · ');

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

      {/* Clean Header */}
      <div className="admin-page-header" style={{ marginBottom: '1.15rem' }}>
        <div>
          <h1 className="admin-page-title">Patient Leads</h1>
          <p className="admin-page-subtitle">
            Enquiries & Follow-Ups · {leads.length} total records ·{' '}
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              year: 'numeric',
            })}
          </p>
        </div>

        <div className="crm-header-actions">
          <button
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={() => navigate('/admin/consultation')}
            title="Open Consultation List"
          >
            <Stethoscope size={14} />
            <span>Consultation List</span>
          </button>
          <button
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={fetchLeads}
            title="Refresh leads"
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          {canExportCsv && (
            <button
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={handleExportCsv}
              title="Export filtered leads to CSV"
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
          {canCreateLead && (
            <button
              className="admin-btn admin-btn-primary"
              onClick={() => handleOpenCreate('Call')}
            >
              <Plus size={16} />
              <span>Add New Lead</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="crm-stats-grid">
        {STAT_CARDS.map(({ key, filter, label, icon: Icon, color, count }) => {
          const isActive = quickFilter === filter;
          return (
            <button
              type="button"
              key={key}
              className={`dashboard-stat-card ${color} ${isActive ? 'stat-card-active' : ''}`}
              onClick={() => handleQuickFilterSelect(filter)}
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

      {/* Two-Column Today's Spotlight:
          NO Edit option here — only Call, WA, and Status Change (which requires filling Follow-Up first) */}
      <div className="crm-today-grid">
        {/* Left: Today's New Leads Intimation */}
        <div
          className={`crm-intimation-card ${
            todaysNewLeadsList.length === 0 ? 'crm-intimation-card--calm' : ''
          }`}
        >
          <div className="crm-intimation-top">
            <div className="crm-intimation-title-wrap">
              <div className="crm-intimation-icon">
                <Bell size={18} />
                {todaysNewLeadsList.length > 0 && <span className="crm-intimation-pulse" />}
              </div>
              <div>
                <h2 className="crm-intimation-heading">
                  <span>Today's New Leads Intimation</span>
                  <span
                    className="badge-count-pill"
                    style={{
                      marginLeft: 0,
                      background: todaysNewLeadsList.length > 0 ? 'var(--admin-accent)' : undefined,
                      color: todaysNewLeadsList.length > 0 ? '#ffffff' : undefined,
                      borderColor:
                        todaysNewLeadsList.length > 0 ? 'var(--admin-accent)' : undefined,
                    }}
                  >
                    {todaysNewLeadsList.length}
                  </span>
                </h2>
                <p className="crm-intimation-sub">
                  {todaysNewLeadsList.length > 0
                    ? `Pending New Leads today: ${sourceBreakdownText}`
                    : 'No pending new leads for today.'}
                </p>
              </div>
            </div>

            {todaysNewLeadsList.length > 0 && (
              <button
                type="button"
                className="admin-btn admin-btn-outline admin-btn-sm"
                onClick={() => handleQuickFilterSelect('TODAY_NEW')}
              >
                <Sparkles size={13} />
                <span>Filter Today's New</span>
              </button>
            )}
          </div>

          {todaysNewLeadsList.length > 0 && (
            <div className="crm-intimation-list">
              {todaysNewLeadsList.map((lead) => {
                const SrcIcon = getSourceIcon(lead.sourceChannel);
                return (
                  <div key={`new-row-${lead.id}`} className="crm-intimation-row">
                    <div className="crm-followup-row-info">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <strong style={{ fontSize: '0.84rem', color: 'var(--admin-text)' }}>
                          {lead.name}
                        </strong>
                        <span className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}>
                          <SrcIcon size={10} />
                          {lead.sourceChannel}
                        </span>
                      </div>
                      <div className="crm-followup-meta">
                        {lead.phone} {lead.nativePlace ? `· ${lead.nativePlace}` : ''} ·{' '}
                        {lead.doctor || CRM_DOCTOR_OPTIONS[0]}
                      </div>
                    </div>

                    <div className="crm-followup-row-actions">
                      <a
                        href={`tel:${lead.phone}`}
                        className="crm-mini-action crm-mini-action--call"
                        title="Call"
                      >
                        <PhoneCall size={11} /> Call
                      </a>
                      <a
                        href={formatWhatsAppUrl(lead.phone, lead.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="crm-mini-action crm-mini-action--wa"
                        title="WhatsApp"
                      >
                        <MessageCircle size={11} /> WA
                      </a>
                      <select
                        className={`crm-status-select opt-${(
                          lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                        ).toLowerCase()}`}
                        value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                        onChange={(e) => handleSpotlightStatusAttempt(lead, e.target.value)}
                        title="Fill follow-up first to change status"
                      >
                        {CRM_LEAD_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getCrmStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Today's Follow-Ups (Status change only, requires follow-up first) */}
        <div className="crm-today-followup-card">
          <div className="crm-today-followup-header">
            <div className="today-queue-title" style={{ fontSize: '0.95rem' }}>
              <span className="today-pulse-dot" />
              <CalendarCheck size={17} />
              <span>Today's Follow-Ups</span>
              <span
                className="badge-count-pill"
                style={{
                  marginLeft: 0,
                  background: '#0d9488',
                  color: '#ffffff',
                  borderColor: '#0f766e',
                }}
              >
                {todaysFollowUpsList.length}
              </span>
              {summary.overdueFollowUps > 0 && (
                <button
                  type="button"
                  className="crm-date-pill crm-date-pill-overdue"
                  style={{ border: 'none', cursor: 'pointer', padding: '2px 8px' }}
                  onClick={() => handleQuickFilterSelect('OVERDUE_FOLLOWUP')}
                >
                  {summary.overdueFollowUps} Overdue
                </button>
              )}
            </div>

            <button
              type="button"
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={() => handleQuickFilterSelect('TODAY_FOLLOWUP')}
            >
              View in Table
            </button>
          </div>

          {todaysFollowUpsList.length === 0 ? (
            <div
              style={{
                padding: '1.25rem',
                textAlign: 'center',
                color: '#64748b',
                fontSize: '0.82rem',
              }}
            >
              No pending follow-ups scheduled for today.
            </div>
          ) : (
            <div className="crm-today-followup-list">
              {todaysFollowUpsList.map((lead) => {
                const SrcIcon = getSourceIcon(lead.sourceChannel);
                return (
                  <div key={`fu-${lead.id}`} className="crm-followup-row-card">
                    <div className="crm-followup-row-info">
                      <div
                        style={{
                          fontSize: '0.85rem',
                          fontWeight: 700,
                          color: 'var(--admin-text)',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '0.4rem',
                          flexWrap: 'wrap',
                        }}
                      >
                        <span>{lead.name}</span>
                        <span className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}>
                          <SrcIcon size={10} />
                          {lead.sourceChannel}
                        </span>
                      </div>
                      <div className="crm-followup-meta">
                        {lead.phone} · {lead.nativePlace || '—'} ·{' '}
                        <strong>{lead.followUpTime || 'Anytime'}</strong>
                        {lead.followUpNotes ? ` — ${lead.followUpNotes}` : ''}
                      </div>
                    </div>

                    <div className="crm-followup-row-actions">
                      <a
                        href={`tel:${lead.phone}`}
                        className="crm-mini-action crm-mini-action--call"
                        title="Call"
                      >
                        <PhoneCall size={11} /> Call
                      </a>
                      <a
                        href={formatWhatsAppUrl(lead.phone, lead.name)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="crm-mini-action crm-mini-action--wa"
                        title="WhatsApp"
                      >
                        <MessageCircle size={11} /> WA
                      </a>
                      <select
                        className={`crm-status-select opt-${(
                          lead.leadStatus || CRM_LEAD_STATUS.FOLLOW_UP
                        ).toLowerCase()}`}
                        value={lead.leadStatus || CRM_LEAD_STATUS.FOLLOW_UP}
                        onChange={(e) => handleSpotlightStatusAttempt(lead, e.target.value)}
                        title="Fill follow-up first to change status"
                      >
                        {CRM_LEAD_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getCrmStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Unified Filter & Search Toolbar Card */}
      <div className="crm-toolbar-card">
        <div className="bookings-quick-tabs">
          <button
            className={`quick-tab-btn ${quickFilter === 'ALL' ? 'quick-tab-active' : ''}`}
            onClick={() => handleQuickFilterSelect('ALL')}
          >
            All ({summary.allLeadsCount})
          </button>
          <button
            className={`quick-tab-btn ${quickFilter === 'TODAY_NEW' ? 'quick-tab-active' : ''}`}
            onClick={() => handleQuickFilterSelect('TODAY_NEW')}
          >
            Today's New ({summary.todayNewLeads})
          </button>
          <button
            className={`quick-tab-btn ${quickFilter === 'TODAY_FOLLOWUP' ? 'quick-tab-active' : ''}`}
            onClick={() => handleQuickFilterSelect('TODAY_FOLLOWUP')}
          >
            Today's Follow-Ups ({summary.todayFollowUps})
          </button>
          <button
            className={`quick-tab-btn ${quickFilter === 'OVERDUE_FOLLOWUP' ? 'quick-tab-active' : ''}`}
            onClick={() => handleQuickFilterSelect('OVERDUE_FOLLOWUP')}
          >
            Overdue ({summary.overdueFollowUps})
          </button>
          {CRM_LEAD_STATUS_LIST.map((s) => (
            <button
              key={s}
              className={`quick-tab-btn ${quickFilter === s ? 'quick-tab-active' : ''}`}
              onClick={() => handleQuickFilterSelect(s)}
            >
              {getCrmStatusLabel(s)}
            </button>
          ))}
        </div>

        <div className="crm-filter-grid">
          <div className="bookings-search-wrap">
            <Search size={15} className="bookings-search-icon" />
            <input
              type="text"
              className="bookings-search-input"
              placeholder="Search name, phone, alt phone, native place, doctor, condition..."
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
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            title="Filter by entry channel"
          >
            <option value="ALL">Channel: All (Filled Via)</option>
            {CRM_SOURCE_CHANNELS.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>

          <select
            className="bookings-filter-select"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            title="Filter by lead status"
          >
            <option value="ALL">Status: All</option>
            {CRM_LEAD_STATUS_LIST.map((s) => (
              <option key={s} value={s}>
                {getCrmStatusLabel(s)}
              </option>
            ))}
          </select>

          {(quickFilter !== 'ALL' ||
            search ||
            sourceFilter !== 'ALL' ||
            statusFilter !== 'ALL') && (
            <button
              type="button"
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={handleClearFilters}
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Loading / Error / Empty / Responsive Data Views */}
      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={30} className="admin-spinner-icon" />
          <p>Loading patient leads...</p>
        </div>
      )}

      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={fetchLeads}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && filteredLeads.length === 0 && (
        <div className="admin-empty-state">
          <Inbox size={40} />
          <h3>No leads found</h3>
          <p>
            {search ||
            quickFilter !== 'ALL' ||
            sourceFilter !== 'ALL' ||
            statusFilter !== 'ALL'
              ? 'No leads match your current search or filter criteria.'
              : 'Click "+ Add New Lead" to add an inquiry from Call, WhatsApp, or Instagram.'}
          </p>
          {quickFilter !== 'ALL' ||
          search ||
          sourceFilter !== 'ALL' ||
          statusFilter !== 'ALL' ? (
            <button
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={handleClearFilters}
            >
              Reset Filters
            </button>
          ) : (
            <button
              className="admin-btn admin-btn-primary admin-btn-sm"
              onClick={() => handleOpenCreate('Call')}
            >
              <Plus size={14} /> Add First Lead
            </button>
          )}
        </div>
      )}

      {!loading && !error && filteredLeads.length > 0 && (
        <>
          {/* DESKTOP TABLE (>= 960px) */}
          <div className="crm-desktop-table-wrap">
            <table className="bookings-table crm-table">
              <thead>
                <tr>
                  <th>Lead & Date</th>
                  <th>Name, DOB & Native Place</th>
                  <th>Phone & Alt. Phone</th>
                  <th>Filled Via</th>
                  <th>Doctor, Condition & Assigned</th>
                  <th>Follow-Up</th>
                  <th>Added / Updated By</th>
                  <th>Lead Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedLeads.map((lead) => {
                  const SrcIcon = getSourceIcon(lead.sourceChannel);
                  const isClosed =
                    lead.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
                    lead.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
                    lead.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;
                  const isTodayNew = lead.leadDate === today;
                  const isFollowUpToday = lead.followUpDate === today && !isClosed;
                  const isFollowUpOverdue =
                    lead.followUpDate && lead.followUpDate < today && !isClosed;

                  return (
                    <tr
                      key={lead.id}
                      className="bookings-table-row bookings-table-row--clickable"
                      onClick={() => setViewingLead(lead)}
                      title="Click to view full details"
                    >
                      <td>
                        <div className="cell-stack">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                            <span className="booking-ref-badge">{lead.leadCode || 'CRM'}</span>
                            {isTodayNew && (
                              <span className="crm-date-pill crm-date-pill-new">New</span>
                            )}
                          </div>
                          <span className="cell-secondary">
                            {lead.leadDate ? formatBookingDate(lead.leadDate) : '—'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary">{lead.name || '—'}</span>
                          <span className="cell-secondary">
                            {lead.dateOfBirth ? `DOB: ${formatBookingDate(lead.dateOfBirth)}` : 'DOB N/A'}
                            {lead.gender ? ` · ${lead.gender}` : ''} ·{' '}
                            <MapPin size={10} style={{ verticalAlign: '-1px' }} />{' '}
                            {lead.nativePlace || '—'}
                          </span>
                        </div>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="cell-stack">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                            <a href={`tel:${lead.phone}`} className="crm-phone-link">
                              {lead.phone || '—'}
                            </a>
                            <a
                              href={formatWhatsAppUrl(lead.phone, lead.name)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="crm-mini-action crm-mini-action--wa"
                              style={{ padding: '1px 6px' }}
                              title="Message on WhatsApp"
                            >
                              WA
                            </a>
                          </div>
                          <span className="cell-secondary">
                            Alt: {lead.alternatePhone || '—'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <span
                          className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}
                        >
                          <SrcIcon size={12} />
                          <span>{lead.sourceChannel || 'Call'}</span>
                        </span>
                      </td>

                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary" title={lead.condition}>
                            {lead.condition || 'General Inquiry'}
                          </span>
                          <span className="cell-secondary">
                            {lead.doctor || CRM_DOCTOR_OPTIONS[0]} · By {lead.assignedTo || 'Front Desk'}
                          </span>
                        </div>
                      </td>

                      <td>
                        <div className="cell-stack">
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <span className="cell-primary">
                              {lead.followUpDate ? formatBookingDate(lead.followUpDate) : 'Not set'}
                            </span>
                            {isFollowUpToday && (
                              <span className="crm-date-pill crm-date-pill-today">Today</span>
                            )}
                            {isFollowUpOverdue && (
                              <span className="crm-date-pill crm-date-pill-overdue">Overdue</span>
                            )}
                          </div>
                          <span className="cell-secondary">
                            {lead.followUpTime || lead.followUpNotes || '—'}
                          </span>
                        </div>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="cell-stack"
                          onClick={() => setAuditLead(lead)}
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
                            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, color: 'var(--admin-accent)' }}
                            title={formatActorDisplay(
                              lead.updatedBy || lead.createdBy,
                              lead.updatedByEmail || lead.createdByEmail
                            )}
                          >
                            <History size={11} />
                            Upd:{' '}
                            {lead.updatedByEmail ||
                              lead.updatedBy ||
                              lead.createdByEmail ||
                              lead.createdBy ||
                              'Admin'}
                          </span>
                          <span
                            className="cell-secondary"
                            title={formatActorDisplay(lead.createdBy, lead.createdByEmail)}
                          >
                            Add: {lead.createdByEmail || lead.createdBy || 'Admin'}
                          </span>
                        </button>
                      </td>

                      <td onClick={(e) => e.stopPropagation()}>
                        <select
                          className={`crm-status-select opt-${(
                            lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                          ).toLowerCase()}`}
                          value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                          onChange={(e) => handleInlineStatusChange(lead, e.target.value)}
                          disabled={updatingId === lead.id || !canChangeStatus}
                          title={canChangeStatus ? 'Change lead status' : 'Status change permission required'}
                        >
                          {CRM_LEAD_STATUS_LIST.map((s) => (
                            <option key={s} value={s}>
                              {getCrmStatusLabel(s)}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td style={{ textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                        <div className="cell-actions">
                          {canLogFollowUp && (
                            <button
                              type="button"
                              className="admin-icon-btn"
                              title="Log Follow-Up"
                              onClick={(e) => handleOpenFollowUp(lead, e)}
                            >
                              <CalendarClock size={14} />
                            </button>
                          )}
                          <button
                            type="button"
                            className="admin-icon-btn"
                            title="View Details"
                            onClick={() => setViewingLead(lead)}
                          >
                            <Eye size={14} />
                          </button>
                          {canEditLead && quickFilter !== 'TODAY_NEW' && quickFilter !== 'TODAY_FOLLOWUP' && (
                            <button
                              type="button"
                              className="admin-icon-btn"
                              title="Edit Lead"
                              onClick={(e) => handleOpenEdit(lead, e)}
                            >
                              <Edit2 size={14} />
                            </button>
                          )}
                          {canDeleteLead && (
                            <button
                              type="button"
                              className="admin-icon-btn btn-delete"
                              title="Soft Delete Lead"
                              onClick={() => setLeadToDelete(lead)}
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
                                  entityType: 'patient_lead',
                                  id: lead.id,
                                  code: lead.leadCode,
                                  name: lead.name,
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
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* RESPONSIVE MOBILE / TABLET CARDS (< 960px) */}
          <div className="crm-mobile-cards">
            {paginatedLeads.map((lead) => {
              const SrcIcon = getSourceIcon(lead.sourceChannel);
              const isClosed =
                lead.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
                lead.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
                lead.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;
              const isTodayNew = lead.leadDate === today;
              const isFollowUpToday = lead.followUpDate === today && !isClosed;
              const isFollowUpOverdue =
                lead.followUpDate && lead.followUpDate < today && !isClosed;

              return (
                <div key={`mob-${lead.id}`} className="crm-lead-card">
                  <div className="crm-lead-card-header">
                    <div>
                      <h3
                        className="crm-lead-card-title"
                        onClick={() => setViewingLead(lead)}
                      >
                        {lead.name} {lead.dateOfBirth ? `(DOB: ${formatBookingDate(lead.dateOfBirth)})` : ''}
                      </h3>
                      <div className="crm-lead-card-sub">
                        <span className="booking-ref-badge">{lead.leadCode}</span>
                        <span>{lead.nativePlace || 'Native N/A'}</span>
                        {isTodayNew && (
                          <span className="crm-date-pill crm-date-pill-new">New Today</span>
                        )}
                      </div>
                    </div>
                    <span className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}>
                      <SrcIcon size={11} />
                      {lead.sourceChannel}
                    </span>
                  </div>

                  <div className="crm-lead-card-grid">
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Phone</span>
                      <a href={`tel:${lead.phone}`} className="crm-phone-link">
                        {lead.phone}
                      </a>
                    </div>
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Alt. Phone</span>
                      <span className="crm-lead-card-val">{lead.alternatePhone || '—'}</span>
                    </div>
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Doctor</span>
                      <span className="crm-lead-card-val">
                        {lead.doctor || CRM_DOCTOR_OPTIONS[0]}
                      </span>
                    </div>
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Condition</span>
                      <span className="crm-lead-card-val">{lead.condition || 'General'}</span>
                    </div>
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Follow-Up</span>
                      <span className="crm-lead-card-val">
                        {lead.followUpDate ? formatBookingDate(lead.followUpDate) : 'Not set'}
                        {isFollowUpToday && ' (Today)'}
                        {isFollowUpOverdue && ' (Overdue)'}
                      </span>
                    </div>
                    <div className="crm-lead-card-field">
                      <span className="crm-lead-card-lbl">Assigned By</span>
                      <span className="crm-lead-card-val">{lead.assignedTo || 'Front Desk'}</span>
                    </div>
                    <div
                      className="crm-lead-card-field"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAuditLead(lead);
                      }}
                      style={{ cursor: 'pointer' }}
                      title="Tap to see added & edit history"
                    >
                      <span className="crm-lead-card-lbl">Added By (History)</span>
                      <span className="crm-lead-card-val" style={{ color: 'var(--admin-accent)' }}>
                        {lead.createdByEmail || lead.createdBy || 'Admin'}
                      </span>
                    </div>
                    <div
                      className="crm-lead-card-field"
                      onClick={(e) => {
                        e.stopPropagation();
                        setAuditLead(lead);
                      }}
                      style={{ cursor: 'pointer' }}
                      title="Tap to see added & edit history"
                    >
                      <span className="crm-lead-card-lbl">Updated By (History)</span>
                      <span className="crm-lead-card-val" style={{ color: 'var(--admin-accent)' }}>
                        {lead.updatedByEmail ||
                          lead.updatedBy ||
                          lead.createdByEmail ||
                          lead.createdBy ||
                          'Admin'}
                      </span>
                    </div>
                  </div>

                  <div className="crm-quick-contact-row">
                    <a
                      href={`tel:${lead.phone}`}
                      className="crm-mini-action crm-mini-action--call"
                    >
                      <PhoneCall size={11} /> Call
                    </a>
                    <a
                      href={formatWhatsAppUrl(lead.phone, lead.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="crm-mini-action crm-mini-action--wa"
                    >
                      <MessageCircle size={11} /> WhatsApp
                    </a>
                    {canLogFollowUp && (
                      <button
                        type="button"
                        className="crm-mini-action"
                        onClick={(e) => handleOpenFollowUp(lead, e)}
                      >
                        <CalendarClock size={11} /> Log Follow-Up
                      </button>
                    )}
                  </div>

                  <div className="crm-lead-card-footer">
                    <select
                      className={`crm-status-select opt-${(
                        lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                      ).toLowerCase()}`}
                      value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                      onChange={(e) => handleInlineStatusChange(lead, e.target.value)}
                      disabled={updatingId === lead.id || !canChangeStatus}
                    >
                      {CRM_LEAD_STATUS_LIST.map((s) => (
                        <option key={s} value={s}>
                          {getCrmStatusLabel(s)}
                        </option>
                      ))}
                    </select>

                    <div className="cell-actions">
                      <button
                        type="button"
                        className="admin-icon-btn"
                        title="View"
                        onClick={() => setViewingLead(lead)}
                      >
                        <Eye size={14} />
                      </button>
                      {canEditLead && quickFilter !== 'TODAY_NEW' && quickFilter !== 'TODAY_FOLLOWUP' && (
                        <button
                          type="button"
                          className="admin-icon-btn"
                          title="Edit"
                          onClick={(e) => handleOpenEdit(lead, e)}
                        >
                          <Edit2 size={14} />
                        </button>
                      )}
                      {canDeleteLead && (
                        <button
                          type="button"
                          className="admin-icon-btn btn-delete"
                          title="Soft Delete"
                          onClick={() => setLeadToDelete(lead)}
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
                              entityType: 'patient_lead',
                              id: lead.id,
                              code: lead.leadCode,
                              name: lead.name,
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
              );
            })}
          </div>

          {/* Pagination */}
          {totalPages > 1 && (
            <div className="pagination-container">
              <div className="pagination-info">
                Showing <strong>{startIndex + 1}</strong> to{' '}
                <strong>{Math.min(startIndex + ITEMS_PER_PAGE, totalItems)}</strong> of{' '}
                <strong>{totalItems}</strong> leads
              </div>
              <div className="pagination-controls">
                <button
                  className="pagination-btn"
                  onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                >
                  <ChevronLeft size={15} />
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1)
                  .filter(
                    (p) =>
                      p === 1 ||
                      p === totalPages ||
                      (p >= currentPage - 1 && p <= currentPage + 1)
                  )
                  .map((p, idx, arr) => (
                    <React.Fragment key={p}>
                      {idx > 0 && arr[idx - 1] !== p - 1 && (
                        <span className="pagination-ellipsis">...</span>
                      )}
                      <button
                        className={`pagination-btn ${p === currentPage ? 'pagination-active' : ''}`}
                        onClick={() => setCurrentPage(p)}
                      >
                        {p}
                      </button>
                    </React.Fragment>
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

      {/* ── CREATE / EDIT LEAD MODAL ─────────────────────────────────────────── */}
      {modalMode && (
        <div className="admin-modal-overlay" onClick={() => setModalMode(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2>
                {modalMode === 'create'
                  ? 'Add New Lead'
                  : `Update Lead — ${editingLead?.name || ''}`}
              </h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setModalMode(null)}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleFormSubmit} noValidate>
              <div className="crm-modal-body">
                {modalError && (
                  <div className="admin-alert admin-alert-error">
                    <AlertCircle size={15} />
                    <span>{modalError}</span>
                  </div>
                )}

                {/* Section 1: Entry Channel Pills, Default Status, Doctor & Assigned By */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">
                    1. Channel, Doctor & Assignment
                  </div>
                  <div className="crm-channel-pills" style={{ marginBottom: '0.9rem' }}>
                    {CRM_SOURCE_CHANNELS.map((c) => {
                      const Icon = getSourceIcon(c.value);
                      const active = formData.sourceChannel === c.value;
                      return (
                        <button
                          type="button"
                          key={c.value}
                          className={`crm-channel-pill-btn ${
                            active ? 'crm-channel-pill-btn--active' : ''
                          }`}
                          onClick={() => {
                            setFormData((prev) => ({ ...prev, sourceChannel: c.value }));
                            if (formErrors.sourceChannel) {
                              setFormErrors((prev) => {
                                const next = { ...prev };
                                delete next.sourceChannel;
                                return next;
                              });
                            }
                          }}
                        >
                          <Icon size={13} />
                          <span>{c.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  {formErrors.sourceChannel && (
                    <span
                      className="admin-field-error"
                      style={{ display: 'block', marginBottom: '0.6rem' }}
                    >
                      {formErrors.sourceChannel}
                    </span>
                  )}

                  <div className="admin-form-grid">
                    {/* Lead Status: fixed read-only "New Lead" on Add Lead; editable on Edit */}
                    <div className="admin-field-group">
                      <label className="admin-field-label">Lead Status</label>
                      {modalMode === 'create' ? (
                        <input
                          type="text"
                          className="admin-field-input"
                          value="New Lead"
                          readOnly
                          style={{
                            background: '#fef3c7',
                            color: '#92400e',
                            fontWeight: 700,
                            borderColor: '#f59e0b',
                            cursor: 'default',
                          }}
                        />
                      ) : (
                        <select
                          name="leadStatus"
                          className="admin-field-select"
                          value={formData.leadStatus}
                          onChange={handleFormChange}
                        >
                          {CRM_LEAD_STATUS_LIST.map((s) => (
                            <option key={s} value={s}>
                              {getCrmStatusLabel(s)}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Lead Date *</label>
                      {modalMode === 'create' ? (
                        <input
                          type="text"
                          className="admin-field-input"
                          value={formatBookingDate(today)}
                          readOnly
                          style={{
                            background: '#f1f5f9',
                            color: '#334155',
                            cursor: 'not-allowed',
                          }}
                          title="Lead date is automatically set to today"
                        />
                      ) : (
                        <input
                          type="date"
                          name="leadDate"
                          max={today}
                          className="admin-field-input"
                          value={formData.leadDate}
                          onChange={handleFormChange}
                          required
                        />
                      )}
                      {formErrors.leadDate && (
                        <span className="admin-field-error">{formErrors.leadDate}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Choose Doctor *</label>
                      <select
                        name="doctor"
                        className="admin-field-select"
                        value={formData.doctor}
                        onChange={handleFormChange}
                      >
                        {CRM_DOCTOR_OPTIONS.map((docName) => (
                          <option key={docName} value={docName}>
                            {docName}
                          </option>
                        ))}
                      </select>
                      {formErrors.doctor && (
                        <span className="admin-field-error">{formErrors.doctor}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Assigned By</label>
                      <select
                        name="assignedTo"
                        className="admin-field-select"
                        value={formData.assignedTo}
                        onChange={handleFormChange}
                      >
                        {CRM_ASSIGNED_TO_OPTIONS.map((a) => (
                          <option key={a} value={a}>
                            {a}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">
                        {modalMode === 'create'
                          ? 'Added By (Admin Email)'
                          : 'Updated By (Admin Email)'}
                      </label>
                      <input
                        type="text"
                        className="admin-field-input"
                        value={adminEmail || 'Signed-in Admin'}
                        readOnly
                        style={{ background: '#f1f5f9', color: '#334155', cursor: 'not-allowed' }}
                      />
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Staff Note / Name (Optional)</label>
                      <input
                        type="text"
                        name="actorName"
                        className="admin-field-input"
                        placeholder="e.g. Priya (Front Desk)"
                        value={formData.actorName || ''}
                        onChange={handleFormChange}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 2: Patient / Lead Personal Details */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">
                    2. Name, DOB, Native Place & Phone Details
                  </div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Full Name *</label>
                      <input
                        type="text"
                        name="name"
                        className="admin-field-input"
                        placeholder="e.g. Karthik Subramanian"
                        value={formData.name}
                        onChange={handleFormChange}
                        required
                      />
                      {formErrors.name && (
                        <span className="admin-field-error">{formErrors.name}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Native Place</label>
                      <input
                        type="text"
                        name="nativePlace"
                        className="admin-field-input"
                        placeholder="e.g. Tirunelveli, Tuticorin"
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
                        name="dateOfBirth"
                        max={today}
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
                        <option value="">Select Gender</option>
                        {CRM_GENDER_OPTIONS.map((g) => (
                          <option key={g} value={g}>
                            {g}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Phone Number *</label>
                      <input
                        type="tel"
                        name="phone"
                        inputMode="tel"
                        maxLength={16}
                        className="admin-field-input"
                        placeholder="10-digit mobile (e.g. 9842156789)"
                        value={formData.phone}
                        onChange={handleFormChange}
                        required
                      />
                      {formErrors.phone && (
                        <span className="admin-field-error">{formErrors.phone}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Alternate Phone Number</label>
                      <input
                        type="tel"
                        name="alternatePhone"
                        inputMode="tel"
                        maxLength={16}
                        className="admin-field-input"
                        placeholder="Optional 10-digit secondary contact"
                        value={formData.alternatePhone}
                        onChange={handleFormChange}
                      />
                      {formErrors.alternatePhone && (
                        <span className="admin-field-error">{formErrors.alternatePhone}</span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Section 3: Requirement & Notes */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">
                    3. Condition, Requirement & Notes
                  </div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Condition / Service Interest</label>
                      <input
                        type="text"
                        name="condition"
                        list="crm-service-suggestions"
                        className="admin-field-input"
                        placeholder="e.g. Class IV Laser Therapy"
                        value={formData.condition}
                        onChange={handleFormChange}
                      />
                      <datalist id="crm-service-suggestions">
                        {CRM_SERVICE_INTEREST_OPTIONS.map((opt) => (
                          <option key={opt} value={opt} />
                        ))}
                      </datalist>
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Inquiry Type</label>
                      <select
                        name="inquiryType"
                        className="admin-field-select"
                        value={formData.inquiryType}
                        onChange={handleFormChange}
                      >
                        {CRM_INQUIRY_TYPE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Email (Optional)</label>
                      <input
                        type="email"
                        name="email"
                        className="admin-field-input"
                        placeholder="patient@example.com"
                        value={formData.email}
                        onChange={handleFormChange}
                      />
                      {formErrors.email && (
                        <span className="admin-field-error">{formErrors.email}</span>
                      )}
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">
                        Admin Notes (Details typed from Call / WhatsApp / Instagram)
                      </label>
                      <textarea
                        name="notes"
                        rows="2"
                        className="admin-field-input"
                        placeholder="Enter complaint, conversation details, or remarks..."
                        value={formData.notes}
                        onChange={handleFormChange}
                      />
                    </div>
                  </div>
                </div>

                {/* Section 4: Follow-Up Schedule (only shown when editing existing lead) */}
                {modalMode === 'edit' && (
                  <div className="admin-form-section">
                    <div className="admin-form-section-title">4. Follow-Up Schedule</div>
                    <div className="admin-form-grid">
                      <div className="admin-field-group">
                        <label className="admin-field-label">Follow-Up Date</label>
                        <input
                          type="date"
                          name="followUpDate"
                          min={formData.leadDate || undefined}
                          className="admin-field-input"
                          value={formData.followUpDate}
                          onChange={handleFormChange}
                        />
                        <FollowUpDatePresets
                          value={formData.followUpDate}
                          onSelect={(nextDate) => {
                            setFormData((prev) => ({ ...prev, followUpDate: nextDate }));
                            if (formErrors.followUpDate) {
                              setFormErrors((prev) => {
                                const next = { ...prev };
                                delete next.followUpDate;
                                return next;
                              });
                            }
                          }}
                        />
                        {formErrors.followUpDate && (
                          <span className="admin-field-error">{formErrors.followUpDate}</span>
                        )}
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label">Follow-Up Time</label>
                        <input
                          type="text"
                          name="followUpTime"
                          className="admin-field-input"
                          placeholder="e.g. 11:30 AM"
                          value={formData.followUpTime}
                          onChange={handleFormChange}
                        />
                      </div>

                      <div className="admin-field-group admin-form-grid-full">
                        <label className="admin-field-label">Follow-Up Action / Notes</label>
                        <input
                          type="text"
                          name="followUpNotes"
                          className="admin-field-input"
                          placeholder="e.g. Call to confirm appointment slot"
                          value={formData.followUpNotes}
                          onChange={handleFormChange}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setModalMode(null)}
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
                    'Save New Lead'
                  ) : (
                    'Update Lead Details'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── VIEW LEAD DETAILS & FOLLOW-UP TIMELINE MODAL ─────────────────────── */}
      {viewingLead && (
        <div className="admin-modal-overlay" onClick={() => setViewingLead(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span>{viewingLead.name}</span>
                  <span className="booking-ref-badge">{viewingLead.leadCode}</span>
                </h2>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setViewingLead(null)}
              >
                <X size={15} />
              </button>
            </div>

            <div className="crm-modal-body">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.75rem',
                  flexWrap: 'wrap',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                  <span className={`status-badge ${getCrmStatusBadgeClass(viewingLead.leadStatus)}`}>
                    {getCrmStatusLabel(viewingLead.leadStatus)}
                  </span>
                  <span className={`source-badge ${getCrmSourceBadgeClass(viewingLead.sourceChannel)}`}>
                    Filled Via: {viewingLead.sourceChannel}
                  </span>
                </div>

                <div className="crm-quick-contact-row">
                  <a
                    href={`tel:${viewingLead.phone}`}
                    className="crm-mini-action crm-mini-action--call"
                  >
                    <PhoneCall size={12} /> Call {viewingLead.phone}
                  </a>
                  <a
                    href={formatWhatsAppUrl(viewingLead.phone, viewingLead.name)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="crm-mini-action crm-mini-action--wa"
                  >
                    <MessageCircle size={12} /> WhatsApp
                  </a>
                </div>
              </div>

              <div className="crm-detail-grid">
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Date of Birth & Gender</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.dateOfBirth ? formatBookingDate(viewingLead.dateOfBirth) : '—'}
                    {viewingLead.gender ? ` · ${viewingLead.gender}` : ''}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Native Place</div>
                  <div className="crm-detail-box-value">{viewingLead.nativePlace || '—'}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Phone Number</div>
                  <div className="crm-detail-box-value">{viewingLead.phone || '—'}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Alternate Phone Number</div>
                  <div className="crm-detail-box-value">{viewingLead.alternatePhone || '—'}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Doctor</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.doctor || CRM_DOCTOR_OPTIONS[0]}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Assigned By</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.assignedTo || 'Front Desk'}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Condition / Service Interest</div>
                  <div className="crm-detail-box-value">{viewingLead.condition || '—'}</div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Inquiry Type</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.inquiryType || '—'}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Lead Date</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.leadDate ? formatBookingDate(viewingLead.leadDate) : '—'}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Next Follow-Up</div>
                  <div className="crm-detail-box-value">
                    {viewingLead.followUpDate
                      ? formatBookingDate(viewingLead.followUpDate)
                      : 'Not scheduled'}
                    {viewingLead.followUpTime ? ` at ${viewingLead.followUpTime}` : ''}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Added By (Admin)</div>
                  <div className="crm-detail-box-value">
                    {formatActorDisplay(viewingLead.createdBy, viewingLead.createdByEmail)}
                    {viewingLead.createdAt ? (
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 2 }}>
                        {formatDateTime(viewingLead.createdAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="crm-detail-box">
                  <div className="crm-detail-box-label">Last Updated By (Admin)</div>
                  <div className="crm-detail-box-value">
                    {formatActorDisplay(
                      viewingLead.updatedBy || viewingLead.createdBy,
                      viewingLead.updatedByEmail || viewingLead.createdByEmail
                    )}
                    {viewingLead.updatedAt ? (
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 2 }}>
                        {formatDateTime(viewingLead.updatedAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {(viewingLead.notes || viewingLead.followUpNotes) && (
                <div className="crm-detail-box" style={{ marginBottom: '1.15rem' }}>
                  <div className="crm-detail-box-label">Admin Notes & Follow-Up Remarks</div>
                  <div className="crm-detail-box-value" style={{ fontWeight: 500, lineHeight: 1.5 }}>
                    {viewingLead.notes}
                    {viewingLead.notes && viewingLead.followUpNotes ? <br /> : null}
                    {viewingLead.followUpNotes && (
                      <span style={{ color: '#0f766e' }}>
                        Next Action: {viewingLead.followUpNotes}
                      </span>
                    )}
                  </div>
                </div>
              )}

              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: '0.6rem',
                  }}
                >
                  <div className="admin-form-section-title" style={{ margin: 0 }}>
                    Follow-Up Activity Log ({(viewingLead.followUpHistory || []).length})
                  </div>
                  {canLogFollowUp && (
                    <button
                      type="button"
                      className="admin-btn admin-btn-primary admin-btn-sm"
                      onClick={() => handleOpenFollowUp(viewingLead)}
                    >
                      <Plus size={13} /> Log Follow-Up
                    </button>
                  )}
                </div>

                {!viewingLead.followUpHistory || viewingLead.followUpHistory.length === 0 ? (
                  <p style={{ fontSize: '0.82rem', color: '#64748b' }}>
                    No follow-up history logged yet.
                  </p>
                ) : (
                  <div className="crm-timeline">
                    {viewingLead.followUpHistory.map((item, idx) => (
                      <div key={idx} className="crm-timeline-item">
                        <div className="crm-timeline-head">
                          <span className="crm-timeline-date">
                            {item.date ? formatBookingDate(item.date) : '—'} · via{' '}
                            {item.channel || 'Call'}
                            {(item.updatedByEmail || item.updatedBy)
                              ? ` · by ${formatActorDisplay(item.updatedBy, item.updatedByEmail)}`
                              : ''}
                          </span>
                          <span className={`status-badge ${getCrmStatusBadgeClass(item.status)}`}>
                            {getCrmStatusLabel(item.status)}
                          </span>
                        </div>
                        <p className="crm-timeline-note">{item.note}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="admin-modal-footer">
              {canDeleteLead && (
                <button
                  type="button"
                  className="admin-btn admin-btn-danger"
                  onClick={() => setLeadToDelete(viewingLead)}
                >
                  <Trash2 size={14} /> Delete
                </button>
              )}
              {canRequestChange && (
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    const target = viewingLead;
                    setViewingLead(null);
                    setRequestChangeTarget({
                      entityType: 'patient_lead',
                      id: target.id,
                      code: target.leadCode,
                      name: target.name,
                    });
                    setRequestChangeOpen(true);
                  }}
                >
                  <MessageSquarePlus size={14} /> Request Change
                </button>
              )}
              {canEditLead && quickFilter !== 'TODAY_NEW' && quickFilter !== 'TODAY_FOLLOWUP' && (
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    const target = viewingLead;
                    setViewingLead(null);
                    handleOpenEdit(target);
                  }}
                >
                  <Edit2 size={14} /> Edit Details
                </button>
              )}
              <button
                type="button"
                className="admin-btn admin-btn-primary"
                onClick={() => setViewingLead(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── QUICK LOG FOLLOW-UP MODAL (Displays all lead details read-only + compulsory follow-up & status change) ── */}
      <FollowUpWithDetailsModal
        lead={followUpLead}
        form={followUpForm}
        setForm={setFollowUpForm}
        errors={followUpErrors}
        setErrors={setFollowUpErrors}
        saving={followUpSaving}
        requiredPrompt={followUpRequiredPrompt}
        adminEmail={adminEmail}
        onClose={() => {
          setFollowUpLead(null);
          setFollowUpRequiredPrompt(false);
        }}
        onSubmit={handleFollowUpSubmit}
      />

      {/* ── CONSULTATION POPUP MODAL (When changing status to Consultation) ─── */}
      {consultationLead && (
        <div className="admin-modal-overlay" onClick={() => setConsultationLead(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                  <Stethoscope size={18} style={{ color: 'var(--admin-accent)' }} />
                  <span>Move to Consultation — {consultationLead.name}</span>
                </h2>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setConsultationLead(null)}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleConsultationSubmit} noValidate>
              <div className="crm-modal-body">
                {/* Existing Patient / Lead Details Summary */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">
                    Patient Details ({consultationLead.leadCode})
                  </div>
                  <div className="crm-detail-grid" style={{ marginBottom: 0 }}>
                    <div className="crm-detail-box">
                      <div className="crm-detail-box-label">Name & Date of Birth</div>
                      <div className="crm-detail-box-value">
                        {consultationLead.name}
                        {consultationLead.dateOfBirth ? ` (DOB: ${formatBookingDate(consultationLead.dateOfBirth)})` : ''}
                        {consultationLead.gender ? ` · ${consultationLead.gender}` : ''}
                      </div>
                    </div>
                    <div className="crm-detail-box">
                      <div className="crm-detail-box-label">Native Place</div>
                      <div className="crm-detail-box-value">
                        {consultationLead.nativePlace || '—'}
                      </div>
                    </div>
                    <div className="crm-detail-box">
                      <div className="crm-detail-box-label">Phone & Alternate Phone</div>
                      <div className="crm-detail-box-value">
                        {consultationLead.phone}
                        {consultationLead.alternatePhone
                          ? ` / Alt: ${consultationLead.alternatePhone}`
                          : ''}
                      </div>
                    </div>
                    <div className="crm-detail-box">
                      <div className="crm-detail-box-label">Filled Via & Assigned By</div>
                      <div className="crm-detail-box-value">
                        {consultationLead.sourceChannel} ·{' '}
                        {consultationLead.assignedTo || 'Front Desk'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Required Consultation Details */}
                <div className="admin-form-section">
                  <div className="admin-form-section-title">
                    Required Consultation Details
                  </div>
                  <div className="admin-form-grid">
                    <div className="admin-field-group">
                      <label className="admin-field-label">Consulting Doctor *</label>
                      <select
                        className="admin-field-select"
                        value={consultationForm.doctor}
                        onChange={(e) => {
                          setConsultationForm((p) => ({ ...p, doctor: e.target.value }));
                          if (consultationErrors.doctor) {
                            setConsultationErrors((p) => ({ ...p, doctor: '' }));
                          }
                        }}
                      >
                        {CRM_DOCTOR_OPTIONS.map((d) => (
                          <option key={d} value={d}>
                            {d}
                          </option>
                        ))}
                      </select>
                      {consultationErrors.doctor && (
                        <span className="admin-field-error">{consultationErrors.doctor}</span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Consultation Type *</label>
                      <select
                        className="admin-field-select"
                        value={consultationForm.consultationType}
                        onChange={(e) => {
                          setConsultationForm((p) => ({
                            ...p,
                            consultationType: e.target.value,
                          }));
                          if (consultationErrors.consultationType) {
                            setConsultationErrors((p) => ({ ...p, consultationType: '' }));
                          }
                        }}
                      >
                        {CONSULTATION_TYPE_OPTIONS.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </select>
                      {consultationErrors.consultationType && (
                        <span className="admin-field-error">
                          {consultationErrors.consultationType}
                        </span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Consultation Date *</label>
                      <input
                        type="date"
                        min={today}
                        className="admin-field-input"
                        value={consultationForm.consultationDate}
                        onChange={(e) => {
                          setConsultationForm((p) => ({
                            ...p,
                            consultationDate: e.target.value,
                          }));
                          if (consultationErrors.consultationDate) {
                            setConsultationErrors((p) => ({ ...p, consultationDate: '' }));
                          }
                        }}
                      />
                      {consultationErrors.consultationDate && (
                        <span className="admin-field-error">
                          {consultationErrors.consultationDate}
                        </span>
                      )}
                    </div>

                    <div className="admin-field-group">
                      <label className="admin-field-label">Preferred Time Slot *</label>
                      <select
                        className="admin-field-select"
                        value={consultationForm.timeSlot}
                        onChange={(e) => {
                          setConsultationForm((p) => ({ ...p, timeSlot: e.target.value }));
                          if (consultationErrors.timeSlot) {
                            setConsultationErrors((p) => ({ ...p, timeSlot: '' }));
                          }
                        }}
                      >
                        {CONSULTATION_SLOT_OPTIONS.map((slot) => (
                          <option key={slot} value={slot}>
                            {slot}
                          </option>
                        ))}
                      </select>
                      {consultationErrors.timeSlot && (
                        <span className="admin-field-error">{consultationErrors.timeSlot}</span>
                      )}
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Chief Complaint / Condition *</label>
                      <input
                        type="text"
                        list="crm-service-suggestions"
                        className="admin-field-input"
                        placeholder="e.g. L4-L5 Back Pain / Knee Rehab"
                        value={consultationForm.condition}
                        onChange={(e) => {
                          setConsultationForm((p) => ({ ...p, condition: e.target.value }));
                          if (consultationErrors.condition) {
                            setConsultationErrors((p) => ({ ...p, condition: '' }));
                          }
                        }}
                      />
                      {consultationErrors.condition && (
                        <span className="admin-field-error">{consultationErrors.condition}</span>
                      )}
                    </div>

                    <div className="admin-field-group admin-form-grid-full">
                      <label className="admin-field-label">Consultation Notes</label>
                      <textarea
                        rows="2"
                        className="admin-field-input"
                        placeholder="Medical history, pain duration, or special instructions..."
                        value={consultationForm.notes}
                        onChange={(e) =>
                          setConsultationForm((p) => ({ ...p, notes: e.target.value }))
                        }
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
                        onChange={handleConsultationPhotosChange}
                      />
                      {(consultationForm.treatmentHistoryPhotos?.length || 0) > 0 && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.5rem' }}>
                          {consultationForm.treatmentHistoryPhotos.map((img, idx) => (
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
                              <div
                                style={{
                                  fontSize: '0.68rem',
                                  marginTop: '2px',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {img.name || 'Photo'}
                              </div>
                              <button
                                type="button"
                                title="Remove photo"
                                onClick={() =>
                                  setConsultationForm((p) => ({
                                    ...p,
                                    treatmentHistoryPhotos: (p.treatmentHistoryPhotos || []).filter((_, i) => i !== idx),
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
                  </div>
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setConsultationLead(null)}
                  disabled={consultationSaving}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={consultationSaving}
                >
                  {consultationSaving ? (
                    <>
                      <Loader2 size={14} className="admin-spinner-icon" /> Submitting...
                    </>
                  ) : (
                    'Submit to Consultation'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── DELETE CONFIRMATION MODAL ────────────────────────────────────────── */}
      {leadToDelete && (
        <div className="admin-modal-overlay" onClick={() => setLeadToDelete(null)}>
          <div
            className="crm-modal-card"
            style={{ maxWidth: '440px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <h2>Confirm Soft Delete</h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setLeadToDelete(null)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="crm-modal-body">
              <p
                style={{
                  margin: '0 0 0.85rem',
                  color: '#475569',
                  fontSize: '0.85rem',
                  lineHeight: 1.5,
                }}
              >
                Are you sure you want to archive (soft-delete) this lead from active views?
              </p>
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  borderRadius: '8px',
                  padding: '0.85rem 1rem',
                  marginBottom: '0.85rem',
                }}
              >
                <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--admin-text)' }}>
                  {leadToDelete.name} ({leadToDelete.leadCode})
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b', marginTop: 3 }}>
                  Phone: {leadToDelete.phone} · Native: {leadToDelete.nativePlace || '—'}
                </div>
                <div style={{ fontSize: '0.78rem', color: '#64748b' }}>
                  Filled Via: {leadToDelete.sourceChannel} · Status:{' '}
                  {getCrmStatusLabel(leadToDelete.leadStatus)}
                </div>
              </div>
              <p style={{ color: '#64748b', fontSize: '0.78rem', margin: 0, fontWeight: 600 }}>
                Record will remain preserved in the database audit archive.
              </p>
            </div>
            <div className="admin-modal-footer">
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setLeadToDelete(null)}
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
                {deleteLoading ? 'Deleting...' : 'Delete Lead'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ── AUDIT HISTORY POPUP MODAL (Added / Updated By click) ──────────── */}
      <LeadAuditHistoryModal lead={auditLead} onClose={() => setAuditLead(null)} />

      {/* ── REQUEST CHANGE / ACTION MODAL (Senior / Junior roles) ─────────── */}
      <RequestChangeModal
        isOpen={requestChangeOpen}
        target={requestChangeTarget}
        defaultEntityType="patient_lead"
        onClose={() => {
          setRequestChangeOpen(false);
          setRequestChangeTarget(null);
        }}
        onSubmitted={(req) => {
          showNotification(`Request ${req.requestCode} submitted to Admin / SuperAdmin for review.`);
        }}
      />
    </div>
  );
}
