import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  Bell,
  CalendarCheck,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  GraduationCap,
  History,
  Inbox,
  Loader2,
  MapPin,
  MessageCircle,
  MessageSquarePlus,
  Phone,
  PhoneCall,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Stethoscope,
  Users,
  X,
} from 'lucide-react';
import {
  getCrmLeads,
  updateCrmLead,
  updateCrmLeadStatus,
  logCrmFollowUp,
  computeCrmSummary,
  formatActorDisplay,
  isTodayFollowUpLead,
  isTodayNewLead,
  sortLeadsWithNewOnTop,
} from '../../services/crmService';
import {
  createConsultationFromLead,
  getConsultations,
  updateConsultationStatus,
} from '../../services/consultationService';
import { getPendingApprovalsCount } from '../../services/approvalService';
import {
  CRM_LEAD_STATUS,
  CRM_LEAD_STATUS_LIST,
  CRM_SOURCE_CHANNELS,
  CRM_DOCTOR_OPTIONS,
  CONSULTATION_STATUS,
  CONSULTATION_STATUS_LIST,
  CONSULTATION_TYPE_OPTIONS,
  CONSULTATION_SLOT_OPTIONS,
  getConsultationStatusLabel,
  getCrmStatusLabel,
  getCrmSourceBadgeClass,
  requiresFollowUpForStatusChange,
} from '../../constants/crm';
import { formatBookingDate, getTodayString } from '../../utils/date';
import { validateFollowUpForm, validateConsultationForm } from '../../utils/crmValidation';
import { useAuth } from '../../hooks/useAuth';
import { getRoleLabel, IAM_ROLES } from '../../constants/permissions';
import FollowUpWithDetailsModal from '../../components/crm/FollowUpWithDetailsModal';
import LeadAuditHistoryModal from '../../components/crm/LeadAuditHistoryModal';
import RequestChangeModal from '../../components/crm/RequestChangeModal';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ITEMS_PER_PAGE = 8;

function formatWhatsAppUrl(phone, name) {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hello ${name || ''}, greetings from Dr. Abdul Physiotherapy Clinic, Tirunelveli.`
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

export default function AdminDashboard() {
  const navigate = useNavigate();
  const { user, role, hasPermission } = useAuth();
  const isSuperAdminOrAdmin = role === IAM_ROLES.SUPER_ADMIN || role === IAM_ROLES.ADMIN;
  const isSeniorOrJunior = !isSuperAdminOrAdmin;
  const canViewLeads =
    isSuperAdminOrAdmin ||
    hasPermission('patient_leads.view') ||
    role === IAM_ROLES.SENIOR_PATIENT_LEAD ||
    role === IAM_ROLES.JUNIOR_PATIENT_LEAD;
  const canViewConsultations =
    isSuperAdminOrAdmin ||
    hasPermission('consultations.view') ||
    role === IAM_ROLES.SENIOR_CONSULTATION ||
    role === IAM_ROLES.JUNIOR_CONSULTATION;
  const isConsultationDashboard = canViewConsultations && !canViewLeads;
  const canChangeLeadStatus = isSuperAdminOrAdmin || hasPermission('patient_leads.change_status');
  const canLogFollowUp = isSuperAdminOrAdmin || hasPermission('patient_leads.log_followup');
  const canChangeConsultStatus = isSuperAdminOrAdmin || hasPermission('consultations.change_status');

  const adminEmail = user?.email || '';
  const defaultActor = user?.displayName || adminEmail || 'Admin';
  const today = getTodayString();

  const [leads, setLeads] = useState([]);
  const [consultations, setConsultations] = useState([]);
  const [pendingApprovals, setPendingApprovals] = useState(0);
  const [consultFilter, setConsultFilter] = useState('ALL');
  const [activeFilter, setActiveFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [error, setError] = useState(null);
  const [currentPage, setCurrentPage] = useState(1);
  const [notification, setNotification] = useState(null);
  const [auditLead, setAuditLead] = useState(null);
  const [requestChangeOpen, setRequestChangeOpen] = useState(false);
  const [requestChangeTarget, setRequestChangeTarget] = useState(null);

  // Fill Follow-Up First Modal (for Today's New Leads Intimation & Today's Follow-Ups status change)
  const [followUpLead, setFollowUpLead] = useState(null);
  const [followUpForm, setFollowUpForm] = useState({
    channel: 'Call',
    note: '',
    nextFollowUpDate: today,
    nextFollowUpTime: '',
    newStatus: CRM_LEAD_STATUS.FOLLOW_UP,
    actorName: '',
  });
  const [followUpErrors, setFollowUpErrors] = useState({});
  const [followUpSaving, setFollowUpSaving] = useState(false);

  // Consultation Popup Modal
  const [consultationLead, setConsultationLead] = useState(null);
  const [consultationForm, setConsultationForm] = useState({
    doctor: CRM_DOCTOR_OPTIONS[0],
    consultationType: CONSULTATION_TYPE_OPTIONS[0],
    consultationDate: today,
    timeSlot: CONSULTATION_SLOT_OPTIONS[0],
    condition: '',
    treatmentsPlanned: '',
    consultationFee: '',
    notes: '',
  });
  const [consultationErrors, setConsultationErrors] = useState({});
  const [consultationSaving, setConsultationSaving] = useState(false);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const loadDashboardData = async () => {
    setError(null);
    try {
      const [leadData, consultData, pendingCnt] = await Promise.all([
        canViewLeads ? getCrmLeads() : Promise.resolve([]),
        canViewConsultations ? getConsultations() : Promise.resolve([]),
        user ? getPendingApprovalsCount(user) : Promise.resolve(0),
      ]);
      setLeads(leadData || []);
      setConsultations(consultData || []);
      setPendingApprovals(pendingCnt || 0);
    } catch (err) {
      console.error('Failed to load dashboard data:', err);
      setError('Unable to load dashboard data. Please try again.');
    }
  };

  useEffect(() => {
    setLoading(true);
    loadDashboardData().finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.role]);

  const consultationStats = useMemo(() => {
    return {
      total: consultations.length,
      today: consultations.filter((c) => c.consultationDate === today).length,
      scheduled: consultations.filter((c) => c.status === CONSULTATION_STATUS.SCHEDULED).length,
      arrived: consultations.filter((c) => c.status === CONSULTATION_STATUS.ARRIVED).length,
      completed: consultations.filter((c) => c.status === CONSULTATION_STATUS.COMPLETED).length,
    };
  }, [consultations, today]);

  const todaysConsultations = useMemo(
    () => consultations.filter((c) => c.consultationDate === today),
    [consultations, today]
  );

  const filteredConsultations = useMemo(() => {
    let list = consultations;
    if (consultFilter === 'TODAY') {
      list = list.filter((c) => c.consultationDate === today);
    } else if (consultFilter !== 'ALL') {
      list = list.filter((c) => c.status === consultFilter);
    }
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (c) =>
          (c.name || '').toLowerCase().includes(q) ||
          (c.phone || '').toLowerCase().includes(q) ||
          (c.nativePlace || '').toLowerCase().includes(q) ||
          (c.doctor || '').toLowerCase().includes(q) ||
          (c.condition || '').toLowerCase().includes(q) ||
          (c.consultationCode || '').toLowerCase().includes(q)
      );
    }
    return list;
  }, [consultations, consultFilter, search, today]);

  const handleConsultStatusChange = async (item, newStatus) => {
    if (!canChangeConsultStatus || !newStatus || newStatus === item.status) return;
    setUpdatingId(item.id);
    try {
      const updated = await updateConsultationStatus(item.id, newStatus, defaultActor, adminEmail);
      setConsultations((prev) => prev.map((c) => (c.id === item.id ? updated : c)));
      showNotification(`Consultation status updated to "${getConsultationStatusLabel(newStatus)}".`);
    } catch (err) {
      showNotification(err.message || 'Unable to update consultation status.', 'error');
      loadDashboardData();
    } finally {
      setUpdatingId(null);
    }
  };

  const summary = useMemo(() => computeCrmSummary(leads), [leads]);

  const todaysNewLeads = useMemo(
    () => leads.filter((l) => isTodayNewLead(l, today)),
    [leads, today]
  );

  const todaysFollowUps = useMemo(
    () => leads.filter((l) => isTodayFollowUpLead(l, today)),
    [leads, today]
  );

  const filteredLeads = useMemo(() => {
    let list = leads;
    const isClosed = (l) =>
      l.leadStatus === CRM_LEAD_STATUS.CONSULTATION_BOOKED ||
      l.leadStatus === CRM_LEAD_STATUS.CONVERTED ||
      l.leadStatus === CRM_LEAD_STATUS.DISCONTINUED ||
      l.leadStatus === CRM_LEAD_STATUS.NOT_INTERESTED;

    if (activeFilter === 'TODAY_NEW') {
      list = list.filter((l) => isTodayNewLead(l, today));
    } else if (activeFilter === 'TODAY_FOLLOWUP') {
      list = list.filter((l) => isTodayFollowUpLead(l, today));
    } else if (activeFilter === 'OVERDUE_FOLLOWUP') {
      list = list.filter((l) => l.followUpDate && l.followUpDate < today && !isClosed(l));
    } else if (activeFilter !== 'ALL') {
      list = list.filter((l) => l.leadStatus === activeFilter);
    } else {
      list = list.filter((l) => l.leadStatus !== CRM_LEAD_STATUS.CONSULTATION_BOOKED);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (l) =>
          (l.name || '').toLowerCase().includes(q) ||
          (l.phone || '').toLowerCase().includes(q) ||
          (l.alternatePhone || '').toLowerCase().includes(q) ||
          (l.nativePlace || '').toLowerCase().includes(q) ||
          (l.sourceChannel || '').toLowerCase().includes(q) ||
          (l.condition || '').toLowerCase().includes(q) ||
          (l.doctor || '').toLowerCase().includes(q) ||
          (l.assignedTo || '').toLowerCase().includes(q) ||
          (l.leadCode || '').toLowerCase().includes(q) ||
          (l.createdBy || '').toLowerCase().includes(q) ||
          (l.createdByEmail || '').toLowerCase().includes(q) ||
          (l.updatedBy || '').toLowerCase().includes(q) ||
          (l.updatedByEmail || '').toLowerCase().includes(q)
      );
    }
    return sortLeadsWithNewOnTop(list);
  }, [leads, activeFilter, search, today]);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeFilter, search]);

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

  // Instant RNR status update: skip reason prompt and auto-schedule follow-up in 2 hours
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
      showNotification(
        `Marked "${lead.name}" as RNR — follow-up auto-scheduled for ${updated.followUpTime || '2 hours later'}.`
      );
    } catch (err) {
      console.error('Failed to mark lead as RNR:', err);
      loadDashboardData();
    } finally {
      setUpdatingId(null);
    }
  };

  // Spotlight (Today's New Leads & Today's Follow-Ups): must fill follow-up first before status change (except RNR)
  const handleSpotlightStatusAttempt = (lead, targetStatus) => {
    if (!targetStatus || targetStatus === lead.leadStatus) return;
    if (targetStatus === CRM_LEAD_STATUS.RNR) {
      handleQuickRnrStatus(lead);
      return;
    }
    setFollowUpLead(lead);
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
        newStatus: wantsConsultation ? followUpLead.leadStatus : followUpForm.newStatus,
        actorName: followUpForm.actorName || defaultActor,
        actorEmail: adminEmail,
      });
      setLeads((prev) => prev.map((l) => (l.id === followUpLead.id ? updated : l)));
      setFollowUpLead(null);

      if (wantsConsultation) {
        openConsultationPopup(updated);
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

  const handleStatusChange = async (lead, newStatus) => {
    const currentStatus = lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD;
    if (!newStatus || newStatus === currentStatus) return;
    if (newStatus === CRM_LEAD_STATUS.RNR) {
      await handleQuickRnrStatus(lead);
      return;
    }
    if (
      activeFilter === 'TODAY_NEW' ||
      activeFilter === 'TODAY_FOLLOWUP' ||
      requiresFollowUpForStatusChange(currentStatus, newStatus)
    ) {
      handleSpotlightStatusAttempt(lead, newStatus);
      return;
    }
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
      showNotification(`Status updated to "${getCrmStatusLabel(newStatus)}".`);
    } catch (err) {
      console.error('Failed to update lead status:', err);
      loadDashboardData();
    } finally {
      setUpdatingId(null);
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
      await createConsultationFromLead(
        consultationLead,
        consultationForm,
        defaultActor,
        adminEmail
      );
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
      setConsultationLead(null);
      showNotification(`"${updatedLead.name}" added to Consultation list.`);
    } catch (err) {
      console.error('Failed to add consultation:', err);
      showNotification(err.message || 'Failed to add to Consultation.', 'error');
    } finally {
      setConsultationSaving(false);
    }
  };

  const totalItems = filteredLeads.length;
  const totalPages = Math.ceil(totalItems / ITEMS_PER_PAGE) || 1;
  const startIndex = (currentPage - 1) * ITEMS_PER_PAGE;
  const paginatedLeads = filteredLeads.slice(startIndex, startIndex + ITEMS_PER_PAGE);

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

      {/* Top Header */}
      <div className="admin-page-header" style={{ marginBottom: '1.15rem' }}>
        <div>
          <h1 className="admin-page-title">
            {isConsultationDashboard
              ? 'Consultation Dashboard'
              : isSeniorOrJunior
                ? 'Patient Leads Dashboard'
                : 'Dashboard'}
          </h1>
          <p className="admin-page-subtitle">
            {getRoleLabel(role)} Workspace ·{' '}
            {new Date().toLocaleDateString('en-IN', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </p>
        </div>
        <div className="crm-header-actions">
          {canViewLeads && (
            <Link to="/admin/crm" className="admin-btn admin-btn-primary">
              <Users size={16} />
              <span>Patient Leads</span>
            </Link>
          )}
          {canViewConsultations && (
            <Link
              to="/admin/consultation"
              className={`admin-btn ${
                isConsultationDashboard ? 'admin-btn-primary' : 'admin-btn-outline admin-btn-sm'
              }`}
            >
              <Stethoscope size={15} />
              <span>Consultation</span>
            </Link>
          )}
          {isSuperAdminOrAdmin && (
            <>
              <Link to="/admin/students" className="admin-btn admin-btn-outline admin-btn-sm">
                <GraduationCap size={15} />
                <span>Students</span>
              </Link>
              <Link to="/admin/invitations" className="admin-btn admin-btn-outline admin-btn-sm">
                <Send size={15} />
                <span>Invitations</span>
              </Link>
            </>
          )}
          <Link to="/admin/approvals" className="admin-btn admin-btn-outline admin-btn-sm">
            <ClipboardCheck size={15} />
            <span>
              {isSuperAdminOrAdmin ? 'Approvals' : 'My Requests'}
              {pendingApprovals > 0 ? ` (${pendingApprovals})` : ''}
            </span>
          </Link>
          {isSeniorOrJunior && (
            <button
              type="button"
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={() => {
                setRequestChangeTarget(null);
                setRequestChangeOpen(true);
              }}
            >
              <MessageSquarePlus size={15} />
              <span>Request Change</span>
            </button>
          )}
          <button
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={loadDashboardData}
            title="Refresh Overview"
          >
            <RefreshCw size={15} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {isSuperAdminOrAdmin && pendingApprovals > 0 && (
        <div
          className="crm-toolbar-card"
          style={{
            marginBottom: '1rem',
            background: '#fef3c7',
            borderColor: '#f59e0b',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '0.75rem',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#78350f', fontSize: '0.86rem', fontWeight: 600 }}>
            <ClipboardCheck size={18} />
            <span>
              {pendingApprovals} pending {pendingApprovals === 1 ? 'request' : 'requests'} awaiting review in Approvals.
            </span>
          </div>
          <Link to="/admin/approvals" className="admin-btn admin-btn-primary admin-btn-sm">
            Review Approvals
          </Link>
        </div>
      )}

      {loading ? (
        <div className="admin-loading-state">
          <Loader2 size={32} className="admin-spinner-icon" />
          <p>Loading dashboard...</p>
        </div>
      ) : isConsultationDashboard ? (
        <>
          {/* Consultation Dashboard for Senior & Junior Consultation Roles */}
          <div className="crm-stats-grid">
            {[
              { key: 'ALL', label: 'Total Consultations', icon: Stethoscope, color: 'stat-blue', count: consultationStats.total },
              { key: 'TODAY', label: "Today's", icon: CalendarCheck, color: 'stat-teal', count: consultationStats.today },
              { key: CONSULTATION_STATUS.SCHEDULED, label: 'Scheduled', icon: Clock, color: 'stat-indigo', count: consultationStats.scheduled },
              { key: CONSULTATION_STATUS.ARRIVED, label: 'Arrived', icon: Users, color: 'stat-violet', count: consultationStats.arrived },
              { key: CONSULTATION_STATUS.COMPLETED, label: 'Completed', icon: CheckCircle2, color: 'stat-green', count: consultationStats.completed },
            ].map(({ key, label, icon: Icon, color, count }) => (
              <button
                type="button"
                key={key}
                className={`dashboard-stat-card ${color} ${consultFilter === key ? 'stat-card-active' : ''}`}
                onClick={() => setConsultFilter(key)}
              >
                <div className="stat-card-icon">
                  <Icon size={18} />
                </div>
                <div className="stat-card-body">
                  <div className="stat-card-value">{count}</div>
                  <div className="stat-card-label">{label}</div>
                </div>
              </button>
            ))}
          </div>

          <div className="crm-today-followup-card" style={{ marginBottom: '1rem' }}>
            <div className="crm-today-followup-header">
              <div className="today-queue-title" style={{ fontSize: '0.95rem' }}>
                <span className="today-pulse-dot" />
                <CalendarCheck size={17} />
                <span>Today's Consultations Queue</span>
                <span className="badge-count-pill" style={{ marginLeft: 0 }}>
                  {todaysConsultations.length}
                </span>
              </div>
              <Link to="/admin/consultation" className="admin-btn admin-btn-outline admin-btn-sm">
                Open Consultation Page
              </Link>
            </div>
            {todaysConsultations.length === 0 ? (
              <p style={{ margin: '0.6rem 0 0', color: '#64748b', fontSize: '0.84rem' }}>
                No consultations scheduled for today.
              </p>
            ) : (
              <div className="crm-followup-list">
                {todaysConsultations.slice(0, 6).map((c) => (
                  <div key={`dash-today-con-${c.id}`} className="crm-followup-row">
                    <div>
                      <div style={{ fontWeight: 700, fontSize: '0.88rem' }}>
                        {c.name}{' '}
                        <span className="booking-ref-badge" style={{ marginLeft: 6 }}>
                          {c.consultationCode}
                        </span>
                      </div>
                      <div style={{ fontSize: '0.76rem', color: '#64748b', marginTop: 2 }}>
                        {c.doctor} · {c.timeSlot} · {c.condition || 'General'}
                      </div>
                    </div>
                    <div className="crm-followup-row-actions">
                      <a href={`tel:${c.phone}`} className="crm-mini-action crm-mini-action--call">
                        <PhoneCall size={11} /> Call
                      </a>
                      <select
                        className={`crm-status-select opt-${(
                          c.status || CONSULTATION_STATUS.SCHEDULED
                        ).toLowerCase()}`}
                        value={c.status || CONSULTATION_STATUS.SCHEDULED}
                        onChange={(e) => handleConsultStatusChange(c, e.target.value)}
                        disabled={updatingId === c.id || !canChangeConsultStatus}
                      >
                        {CONSULTATION_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getConsultationStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="crm-toolbar-card">
            <div className="dashboard-table-header" style={{ marginBottom: 0 }}>
              <h2 className="admin-section-title" style={{ margin: 0 }}>
                Consultations Overview
                <span className="badge-count-pill">{filteredConsultations.length}</span>
              </h2>
              <div className="dashboard-search-wrap">
                <Search size={15} className="bookings-search-icon" />
                <input
                  type="text"
                  className="bookings-search-input"
                  placeholder="Search patient name, phone, doctor, condition..."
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
            </div>
          </div>

          {filteredConsultations.length === 0 ? (
            <div className="admin-empty-state">
              <Inbox size={40} />
              <h3>No consultations found</h3>
              <p>Try resetting your filter or search term.</p>
            </div>
          ) : (
            <div className="crm-desktop-table-wrap">
              <table className="bookings-table crm-table">
                <thead>
                  <tr>
                    <th>ID & Date</th>
                    <th>Patient</th>
                    <th>Phone</th>
                    <th>Doctor & Slot</th>
                    <th>Condition</th>
                    <th>Status</th>
                    <th style={{ textAlign: 'right' }}>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredConsultations.slice(0, 12).map((c) => (
                    <tr key={`dash-con-${c.id}`}>
                      <td>
                        <div className="cell-stack">
                          <span className="booking-ref-badge">{c.consultationCode}</span>
                          <span className="cell-secondary">
                            {c.consultationDate ? formatBookingDate(c.consultationDate) : '—'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary">{c.name}</span>
                          <span className="cell-secondary">{c.nativePlace || '—'}</span>
                        </div>
                      </td>
                      <td>
                        <a href={`tel:${c.phone}`} className="crm-phone-link">
                          <Phone size={11} /> {c.phone}
                        </a>
                      </td>
                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary">{c.doctor}</span>
                          <span className="cell-secondary">{c.timeSlot}</span>
                        </div>
                      </td>
                      <td>{c.condition || '—'}</td>
                      <td>
                        <select
                          className={`crm-status-select opt-${(
                            c.status || CONSULTATION_STATUS.SCHEDULED
                          ).toLowerCase()}`}
                          value={c.status || CONSULTATION_STATUS.SCHEDULED}
                          onChange={(e) => handleConsultStatusChange(c, e.target.value)}
                          disabled={updatingId === c.id || !canChangeConsultStatus}
                        >
                          {CONSULTATION_STATUS_LIST.map((s) => (
                            <option key={s} value={s}>
                              {getConsultationStatusLabel(s)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div className="cell-actions">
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
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : (
        <>
          {/* Stat Cards */}
          <div className="crm-stats-grid">
            {STAT_CARDS.map(({ key, filter, label, icon: Icon, color, count }) => {
              const isActive = activeFilter === filter;
              return (
                <button
                  type="button"
                  key={key}
                  className={`dashboard-stat-card ${color} ${isActive ? 'stat-card-active' : ''}`}
                  onClick={() => setActiveFilter(filter)}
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

          {/* Two-Column Today's Intimation & Today's Follow-Ups (No edit option — only status change after follow-up) */}
          <div className="crm-today-grid">
            <div
              className={`crm-intimation-card ${
                todaysNewLeads.length === 0 ? 'crm-intimation-card--calm' : ''
              }`}
            >
              <div className="crm-intimation-top">
                <div className="crm-intimation-title-wrap">
                  <div className="crm-intimation-icon">
                    <Bell size={18} />
                    {todaysNewLeads.length > 0 && <span className="crm-intimation-pulse" />}
                  </div>
                  <div>
                    <h2 className="crm-intimation-heading">
                      <span>Today's New Leads Intimation</span>
                      <span
                        className="badge-count-pill"
                        style={{
                          marginLeft: 0,
                          background: todaysNewLeads.length > 0 ? 'var(--admin-accent)' : undefined,
                          color: todaysNewLeads.length > 0 ? '#fff' : undefined,
                          borderColor:
                            todaysNewLeads.length > 0 ? 'var(--admin-accent)' : undefined,
                        }}
                      >
                        {todaysNewLeads.length}
                      </span>
                    </h2>
                    <p className="crm-intimation-sub">
                      {todaysNewLeads.length > 0
                        ? `Pending New Leads today: ${sourceBreakdownText}`
                        : 'No pending new leads for today.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-outline admin-btn-sm"
                  onClick={() => navigate('/admin/crm?filter=TODAY_NEW')}
                >
                  View All
                </button>
              </div>

              {todaysNewLeads.length > 0 && (
                <div className="crm-intimation-list">
                  {todaysNewLeads.map((lead) => (
                    <div key={`dash-new-${lead.id}`} className="crm-intimation-row">
                      <div className="crm-followup-row-info">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong style={{ fontSize: '0.84rem', color: 'var(--admin-text)' }}>
                            {lead.name}
                          </strong>
                          <span
                            className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}
                          >
                            {lead.sourceChannel}
                          </span>
                        </div>
                        <div className="crm-followup-meta">
                          {lead.phone} {lead.nativePlace ? `· ${lead.nativePlace}` : ''}
                        </div>
                      </div>
                      <div className="crm-followup-row-actions">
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
                          <MessageCircle size={11} /> WA
                        </a>
                        <select
                          className={`crm-status-select opt-${(
                            lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                          ).toLowerCase()}`}
                          value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                          onChange={(e) => handleSpotlightStatusAttempt(lead, e.target.value)}
                          disabled={!canChangeLeadStatus || !canLogFollowUp}
                          title={
                            canChangeLeadStatus && canLogFollowUp
                              ? 'Fill follow-up first to change status'
                              : 'Status/Follow-up permission required'
                          }
                        >
                          {CRM_LEAD_STATUS_LIST.map((s) => (
                            <option key={s} value={s}>
                              {getCrmStatusLabel(s)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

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
                      color: '#fff',
                      borderColor: '#0f766e',
                    }}
                  >
                    {todaysFollowUps.length}
                  </span>
                </div>
                <button
                  type="button"
                  className="admin-btn admin-btn-outline admin-btn-sm"
                  onClick={() => navigate('/admin/crm?filter=TODAY_FOLLOWUP')}
                >
                  View All
                </button>
              </div>

              {todaysFollowUps.length === 0 ? (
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
                  {todaysFollowUps.map((lead) => (
                    <div key={`dash-fu-${lead.id}`} className="crm-followup-row-card">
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
                          <span
                            className={`source-badge ${getCrmSourceBadgeClass(
                              lead.sourceChannel
                            )}`}
                          >
                            {lead.sourceChannel}
                          </span>
                        </div>
                        <div className="crm-followup-meta">
                          {lead.phone} · {lead.nativePlace || '—'} ·{' '}
                          <strong>{lead.followUpTime || 'Anytime'}</strong>
                        </div>
                      </div>
                      <div className="crm-followup-row-actions">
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
                          <MessageCircle size={11} /> WA
                        </a>
                        <select
                          className={`crm-status-select opt-${(
                            lead.leadStatus || CRM_LEAD_STATUS.FOLLOW_UP
                          ).toLowerCase()}`}
                          value={lead.leadStatus || CRM_LEAD_STATUS.FOLLOW_UP}
                          onChange={(e) => handleSpotlightStatusAttempt(lead, e.target.value)}
                          disabled={!canChangeLeadStatus || !canLogFollowUp}
                          title={
                            canChangeLeadStatus && canLogFollowUp
                              ? 'Fill follow-up first to change status'
                              : 'Status/Follow-up permission required'
                          }
                        >
                          {CRM_LEAD_STATUS_LIST.map((s) => (
                            <option key={s} value={s}>
                              {getCrmStatusLabel(s)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Leads Overview Toolbar */}
          <div className="crm-toolbar-card">
            <div className="dashboard-table-header" style={{ marginBottom: 0 }}>
              <h2 className="admin-section-title" style={{ margin: 0 }}>
                {activeFilter === 'ALL'
                  ? 'Recent Patient Leads'
                  : activeFilter === 'TODAY_NEW'
                    ? "Today's New Leads"
                    : activeFilter === 'TODAY_FOLLOWUP'
                      ? "Today's Follow-Ups"
                      : activeFilter === 'OVERDUE_FOLLOWUP'
                        ? 'Overdue Follow-Ups'
                        : `${getCrmStatusLabel(activeFilter)} Leads`}
                <span className="badge-count-pill">{filteredLeads.length}</span>
              </h2>

              <div className="dashboard-search-wrap">
                <Search size={15} className="bookings-search-icon" />
                <input
                  type="text"
                  className="bookings-search-input"
                  placeholder="Search name, phone, native place, doctor, channel..."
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
            </div>
          </div>

          {error && (
            <div className="admin-alert admin-alert-error">
              <AlertCircle size={16} />
              <span>{error}</span>
              <button
                className="admin-btn admin-btn-ghost admin-btn-sm"
                onClick={loadDashboardData}
              >
                Retry
              </button>
            </div>
          )}

          {filteredLeads.length === 0 ? (
            <div className="admin-empty-state">
              <Inbox size={40} />
              <h3>No leads found</h3>
              <p>No leads match the selected filter or search.</p>
              <button
                className="admin-btn admin-btn-outline admin-btn-sm"
                onClick={() => {
                  setActiveFilter('ALL');
                  setSearch('');
                }}
              >
                Reset Filter
              </button>
            </div>
          ) : (
            <>
              {/* Desktop Table */}
              <div className="crm-desktop-table-wrap">
                <table className="bookings-table crm-table">
                  <thead>
                    <tr>
                      <th>Lead & Date</th>
                      <th>Name, DOB & Native Place</th>
                      <th>Phone & Alt. Phone</th>
                      <th>Filled Via</th>
                      <th>Doctor & Condition</th>
                      <th>Follow-Up</th>
                      <th>Added / Updated By</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedLeads.map((lead) => (
                      <tr
                        key={lead.id}
                        className="bookings-table-row bookings-table-row--clickable"
                        onClick={() => navigate('/admin/crm')}
                        title="Open in Patient Leads"
                      >
                        <td>
                          <div className="cell-stack">
                            <span className="booking-ref-badge">{lead.leadCode || 'CRM'}</span>
                            <span className="cell-secondary">
                              {lead.leadDate ? formatBookingDate(lead.leadDate) : '—'}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="cell-stack">
                            <span className="cell-primary">
                              {lead.name} {lead.dateOfBirth ? `(DOB: ${formatBookingDate(lead.dateOfBirth)})` : ''}
                            </span>
                            <span className="cell-secondary">
                              <MapPin size={10} style={{ verticalAlign: '-1px' }} />{' '}
                              {lead.nativePlace || '—'}
                            </span>
                          </div>
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          <div className="cell-stack">
                            <a href={`tel:${lead.phone}`} className="crm-phone-link">
                              <Phone size={11} /> {lead.phone}
                            </a>
                            <span className="cell-secondary">
                              Alt: {lead.alternatePhone || '—'}
                            </span>
                          </div>
                        </td>
                        <td>
                          <span
                            className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}
                          >
                            {lead.sourceChannel}
                          </span>
                        </td>
                        <td>
                          <div className="cell-stack">
                            <span className="cell-primary">{lead.condition || 'General'}</span>
                            <span className="cell-secondary">
                              {lead.doctor || CRM_DOCTOR_OPTIONS[0]} · By{' '}
                              {lead.assignedTo || 'Front Desk'}
                            </span>
                          </div>
                        </td>
                        <td>
                          <div className="cell-stack">
                            <span className="cell-primary">
                              {lead.followUpDate
                                ? formatBookingDate(lead.followUpDate)
                                : 'Not set'}
                            </span>
                            {lead.followUpTime && (
                              <span className="cell-secondary">{lead.followUpTime}</span>
                            )}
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
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <select
                              className={`crm-status-select opt-${(
                                lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                              ).toLowerCase()}`}
                              value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                              onChange={(e) => handleStatusChange(lead, e.target.value)}
                              disabled={updatingId === lead.id || !canChangeLeadStatus}
                            >
                              {CRM_LEAD_STATUS_LIST.map((s) => (
                                <option key={s} value={s}>
                                  {getCrmStatusLabel(s)}
                                </option>
                              ))}
                            </select>
                            {isSeniorOrJunior && (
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
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Mobile / Tablet Cards */}
              <div className="crm-mobile-cards">
                {paginatedLeads.map((lead) => (
                  <div key={`dash-mob-${lead.id}`} className="crm-lead-card">
                    <div className="crm-lead-card-header">
                      <div>
                        <h3
                          className="crm-lead-card-title"
                          onClick={() => navigate('/admin/crm')}
                        >
                          {lead.name} {lead.dateOfBirth ? `(DOB: ${formatBookingDate(lead.dateOfBirth)})` : ''}
                        </h3>
                        <div className="crm-lead-card-sub">
                          <span className="booking-ref-badge">{lead.leadCode}</span>
                          <span>{lead.nativePlace || '—'}</span>
                        </div>
                      </div>
                      <span
                        className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}
                      >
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
                        <span className="crm-lead-card-lbl">Doctor</span>
                        <span className="crm-lead-card-val">
                          {lead.doctor || CRM_DOCTOR_OPTIONS[0]}
                        </span>
                      </div>
                      <div className="crm-lead-card-field">
                        <span className="crm-lead-card-lbl">Added By (Admin)</span>
                        <span className="crm-lead-card-val">
                          {lead.createdByEmail || lead.createdBy || 'Admin'}
                        </span>
                      </div>
                      <div className="crm-lead-card-field">
                        <span className="crm-lead-card-lbl">Updated By (Admin)</span>
                        <span className="crm-lead-card-val">
                          {lead.updatedByEmail ||
                            lead.updatedBy ||
                            lead.createdByEmail ||
                            lead.createdBy ||
                            'Admin'}
                        </span>
                      </div>
                    </div>

                    <div className="crm-lead-card-footer">
                      <select
                        className={`crm-status-select opt-${(
                          lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD
                        ).toLowerCase()}`}
                        value={lead.leadStatus || CRM_LEAD_STATUS.NEW_LEAD}
                        onChange={(e) => handleStatusChange(lead, e.target.value)}
                        disabled={updatingId === lead.id || !canChangeLeadStatus}
                      >
                        {CRM_LEAD_STATUS_LIST.map((s) => (
                          <option key={s} value={s}>
                            {getCrmStatusLabel(s)}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="admin-btn admin-btn-outline admin-btn-sm"
                        onClick={() => navigate('/admin/crm')}
                      >
                        Open Leads
                      </button>
                    </div>
                  </div>
                ))}
              </div>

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
                      onClick={() => setCurrentPage((p) => Math.max(p - 1, 1))}
                      disabled={currentPage === 1}
                    >
                      <ChevronLeft size={16} />
                    </button>
                    {Array.from({ length: totalPages }, (_, i) => i + 1)
                      .filter(
                        (p) =>
                          p === 1 ||
                          p === totalPages ||
                          (p >= currentPage - 1 && p <= currentPage + 1)
                      )
                      .map((p, idx, arr) => {
                        const prev = arr[idx - 1];
                        return (
                          <React.Fragment key={p}>
                            {prev && p - prev > 1 && (
                              <span className="pagination-ellipsis">...</span>
                            )}
                            <button
                              className={`pagination-btn ${
                                p === currentPage ? 'pagination-active' : ''
                              }`}
                              onClick={() => setCurrentPage(p)}
                            >
                              {p}
                            </button>
                          </React.Fragment>
                        );
                      })}
                    <button
                      className="pagination-btn"
                      onClick={() => setCurrentPage((p) => Math.min(p + 1, totalPages))}
                      disabled={currentPage === totalPages}
                    >
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </>
      )}

      {/* Fill Follow-Up First Modal (Displays full read-only details + compulsory follow-up & status change) */}
      <FollowUpWithDetailsModal
        lead={followUpLead}
        form={followUpForm}
        setForm={setFollowUpForm}
        errors={followUpErrors}
        setErrors={setFollowUpErrors}
        saving={followUpSaving}
        requiredPrompt={true}
        adminEmail={adminEmail}
        onClose={() => setFollowUpLead(null)}
        onSubmit={handleFollowUpSubmit}
      />

      {/* Consultation Popup Modal */}
      {consultationLead && (
        <div className="admin-modal-overlay" onClick={() => setConsultationLead(null)}>
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <Stethoscope size={18} style={{ color: 'var(--admin-accent)' }} />
                <span>Move to Consultation — {consultationLead.name}</span>
              </h2>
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
                <div className="crm-detail-grid" style={{ marginBottom: '1rem' }}>
                  <div className="crm-detail-box">
                    <div className="crm-detail-box-label">Patient</div>
                    <div className="crm-detail-box-value">
                      {consultationLead.name} ({consultationLead.leadCode})
                    </div>
                  </div>
                  <div className="crm-detail-box">
                    <div className="crm-detail-box-label">Phone & Native Place</div>
                    <div className="crm-detail-box-value">
                      {consultationLead.phone} · {consultationLead.nativePlace || '—'}
                    </div>
                  </div>
                </div>

                <div className="admin-form-grid">
                  <div className="admin-field-group">
                    <label className="admin-field-label">Consulting Doctor *</label>
                    <select
                      className="admin-field-select"
                      value={consultationForm.doctor}
                      onChange={(e) =>
                        setConsultationForm((p) => ({ ...p, doctor: e.target.value }))
                      }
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
                      onChange={(e) =>
                        setConsultationForm((p) => ({ ...p, consultationType: e.target.value }))
                      }
                    >
                      {CONSULTATION_TYPE_OPTIONS.map((t) => (
                        <option key={t} value={t}>
                          {t}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field-group">
                    <label className="admin-field-label">Consultation Date *</label>
                    <input
                      type="date"
                      min={today}
                      className="admin-field-input"
                      value={consultationForm.consultationDate}
                      onChange={(e) =>
                        setConsultationForm((p) => ({ ...p, consultationDate: e.target.value }))
                      }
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
                      onChange={(e) =>
                        setConsultationForm((p) => ({ ...p, timeSlot: e.target.value }))
                      }
                    >
                      {CONSULTATION_SLOT_OPTIONS.map((slot) => (
                        <option key={slot} value={slot}>
                          {slot}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="admin-field-group admin-form-grid-full">
                    <label className="admin-field-label">Chief Complaint / Condition *</label>
                    <input
                      type="text"
                      className="admin-field-input"
                      value={consultationForm.condition}
                      onChange={(e) =>
                        setConsultationForm((p) => ({ ...p, condition: e.target.value }))
                      }
                    />
                    {consultationErrors.condition && (
                      <span className="admin-field-error">{consultationErrors.condition}</span>
                    )}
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
                  {consultationSaving ? 'Submitting...' : 'Submit to Consultation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Audit History Popup Modal */}
      <LeadAuditHistoryModal lead={auditLead} onClose={() => setAuditLead(null)} />

      {/* Request Change Modal (Senior / Junior roles) */}
      <RequestChangeModal
        isOpen={requestChangeOpen}
        target={requestChangeTarget}
        defaultEntityType={isConsultationDashboard ? 'consultation' : 'patient_lead'}
        onClose={() => {
          setRequestChangeOpen(false);
          setRequestChangeTarget(null);
        }}
        onSubmitted={(req) => {
          showNotification(`Request ${req.requestCode} submitted to Admin / SuperAdmin.`);
          loadDashboardData();
          window.dispatchEvent(new Event('approvals-updated'));
        }}
      />
    </div>
  );
}
