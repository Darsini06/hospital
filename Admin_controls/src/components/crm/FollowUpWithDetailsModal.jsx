import React from 'react';
import {
  AlertCircle,
  Lock,
  MessageCircle,
  PhoneCall,
  X,
} from 'lucide-react';
import {
  CRM_DOCTOR_OPTIONS,
  CRM_LEAD_STATUS,
  CRM_LEAD_STATUS_LIST,
  CRM_SOURCE_CHANNELS,
  getCrmSourceBadgeClass,
  getCrmStatusBadgeClass,
  getCrmStatusLabel,
  getFollowUpRequirementHint,
} from '../../constants/crm';
import {
  computeAutoFollowUpAfterHours,
  formatActorDisplay,
} from '../../services/crmService';
import { formatBookingDate, formatDateTime } from '../../utils/date';
import FollowUpDatePresets from './FollowUpDatePresets';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

function buildWhatsAppHref(phone, name) {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return '#';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const text = encodeURIComponent(
    `Hello ${name || ''}, greetings from Dr. Abdul Physiotherapy Clinic, Tirunelveli.`
  );
  return `https://wa.me/${normalized}?text=${text}`;
}

/**
 * Shared Follow-Up & Status Change modal.
 * Displays all patient/lead details strictly read-only (no edit allowed)
 * and enforces filling follow-up details before changing lead status.
 */
export default function FollowUpWithDetailsModal({
  lead,
  form,
  setForm,
  errors,
  setErrors,
  saving,
  requiredPrompt = false,
  adminEmail = '',
  onClose,
  onSubmit,
}) {
  if (!lead) return null;

  const history = Array.isArray(lead.followUpHistory) ? lead.followUpHistory : [];

  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div
        className="crm-modal-card"
        style={{ maxWidth: '720px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-modal-header">
          <div>
            <h2>
              {requiredPrompt
                ? `Fill Follow-Up & Change Status — ${lead.name}`
                : `Log Follow-Up & Status — ${lead.name}`}
            </h2>
            <p
              style={{
                fontSize: '0.74rem',
                color: '#64748b',
                margin: '0.2rem 0 0',
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
              }}
            >
              <Lock size={12} />
              <span>
                {lead.leadCode || 'CRM'} · Patient details are view-only; only Follow-Up &amp; Lead Status can be updated.
              </span>
            </p>
          </div>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={onClose}
            aria-label="Close modal"
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={onSubmit} noValidate>
          <div className="crm-modal-body">
            {requiredPrompt && (
              <div
                className="admin-alert"
                style={{
                  background: '#fef3c7',
                  border: '1px solid #f59e0b',
                  color: '#92400e',
                  marginBottom: '1rem',
                }}
              >
                <AlertCircle size={16} />
                <span>
                  Follow-up details are compulsory to change status from{' '}
                  <strong>{getCrmStatusLabel(lead.leadStatus)}</strong> to{' '}
                  <strong>{getCrmStatusLabel(form.newStatus)}</strong>.{' '}
                  {getFollowUpRequirementHint(lead.leadStatus, form.newStatus)}
                </span>
              </div>
            )}

            {/* ── READ-ONLY USER / LEAD DETAILS ─────────────────────────── */}
            <div
              style={{
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px',
                padding: '0.9rem 1rem',
                marginBottom: '1.15rem',
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.65rem',
                  flexWrap: 'wrap',
                  marginBottom: '0.8rem',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: '0.72rem',
                      fontWeight: 800,
                      textTransform: 'uppercase',
                      letterSpacing: '0.05em',
                      color: '#334155',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.3rem',
                    }}
                  >
                    <Lock size={12} /> Patient / Lead Details (View Only)
                  </span>
                  <span className={`status-badge ${getCrmStatusBadgeClass(lead.leadStatus)}`}>
                    {getCrmStatusLabel(lead.leadStatus)}
                  </span>
                  <span className={`source-badge ${getCrmSourceBadgeClass(lead.sourceChannel)}`}>
                    Via: {lead.sourceChannel || 'Call'}
                  </span>
                </div>

                {lead.phone && (
                  <div className="crm-quick-contact-row">
                    <a
                      href={`tel:${lead.phone}`}
                      className="crm-mini-action crm-mini-action--call"
                    >
                      <PhoneCall size={11} /> Call {lead.phone}
                    </a>
                    <a
                      href={buildWhatsAppHref(lead.phone, lead.name)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="crm-mini-action crm-mini-action--wa"
                    >
                      <MessageCircle size={11} /> WhatsApp
                    </a>
                  </div>
                )}
              </div>

              <div className="crm-detail-grid" style={{ marginBottom: '0.75rem' }}>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Lead Code &amp; Full Name</div>
                  <div className="crm-detail-box-value">
                    {lead.leadCode ? `${lead.leadCode} · ` : ''}
                    {lead.name || '—'}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Date of Birth &amp; Gender</div>
                  <div className="crm-detail-box-value">
                    {lead.dateOfBirth ? formatBookingDate(lead.dateOfBirth) : '—'}
                    {lead.gender ? ` · ${lead.gender}` : ''}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Primary Phone</div>
                  <div className="crm-detail-box-value">{lead.phone || '—'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Alternate Phone</div>
                  <div className="crm-detail-box-value">{lead.alternatePhone || '—'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Native Place</div>
                  <div className="crm-detail-box-value">{lead.nativePlace || '—'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Email</div>
                  <div className="crm-detail-box-value">{lead.email || '—'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Doctor</div>
                  <div className="crm-detail-box-value">
                    {lead.doctor || CRM_DOCTOR_OPTIONS[0]}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Assigned By</div>
                  <div className="crm-detail-box-value">{lead.assignedTo || 'Front Desk'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Condition / Service Interest</div>
                  <div className="crm-detail-box-value">{lead.condition || '—'}</div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Inquiry Type</div>
                  <div className="crm-detail-box-value">
                    {lead.inquiryType || '—'}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Lead Date</div>
                  <div className="crm-detail-box-value">
                    {lead.leadDate ? formatBookingDate(lead.leadDate) : '—'}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Scheduled Follow-Up</div>
                  <div className="crm-detail-box-value">
                    {lead.followUpDate ? formatBookingDate(lead.followUpDate) : 'Not scheduled'}
                    {lead.followUpTime ? ` at ${lead.followUpTime}` : ''}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Added By (Admin)</div>
                  <div className="crm-detail-box-value">
                    {formatActorDisplay(lead.createdBy, lead.createdByEmail)}
                    {lead.createdAt ? (
                      <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: 2 }}>
                        {formatDateTime(lead.createdAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="crm-detail-box" style={{ background: '#ffffff' }}>
                  <div className="crm-detail-box-label">Last Updated By (Admin)</div>
                  <div className="crm-detail-box-value">
                    {formatActorDisplay(
                      lead.updatedBy || lead.createdBy,
                      lead.updatedByEmail || lead.createdByEmail
                    )}
                    {lead.updatedAt ? (
                      <div style={{ fontSize: '0.7rem', color: '#64748b', marginTop: 2 }}>
                        {formatDateTime(lead.updatedAt)}
                      </div>
                    ) : null}
                  </div>
                </div>
              </div>

              {(lead.notes || lead.followUpNotes) && (
                <div
                  className="crm-detail-box"
                  style={{ background: '#ffffff', marginBottom: history.length > 0 ? '0.75rem' : 0 }}
                >
                  <div className="crm-detail-box-label">Patient Notes &amp; Latest Remarks</div>
                  <div
                    className="crm-detail-box-value"
                    style={{ fontWeight: 500, fontSize: '0.8rem', lineHeight: 1.45 }}
                  >
                    {lead.notes || ''}
                    {lead.notes && lead.followUpNotes ? <br /> : null}
                    {lead.followUpNotes ? (
                      <span style={{ color: '#0f766e' }}>Next Action: {lead.followUpNotes}</span>
                    ) : null}
                  </div>
                </div>
              )}

              {history.length > 0 && (
                <div>
                  <div
                    className="crm-detail-box-label"
                    style={{ marginBottom: '0.4rem' }}
                  >
                    Previous Follow-Up Activity ({history.length})
                  </div>
                  <div
                    className="crm-timeline"
                    style={{ maxHeight: '140px', overflowY: 'auto' }}
                  >
                    {history.map((item, idx) => (
                      <div
                        key={idx}
                        className="crm-timeline-item"
                        style={{ background: '#ffffff', padding: '0.45rem 0.7rem' }}
                      >
                        <div className="crm-timeline-head">
                          <span className="crm-timeline-date">
                            {formatBookingDate(item.date)} · {item.channel || 'Call'}
                          </span>
                          <span className={`status-badge ${getCrmStatusBadgeClass(item.status)}`}>
                            {getCrmStatusLabel(item.status)}
                          </span>
                        </div>
                        <p className="crm-timeline-note">{item.note}</p>
                        {(item.updatedByEmail || item.updatedBy) && (
                          <div style={{ fontSize: '0.68rem', color: '#64748b', marginTop: 2 }}>
                            By: {formatActorDisplay(item.updatedBy, item.updatedByEmail)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* ── COMPULSORY FOLLOW-UP & STATUS CHANGE FORM ─────────────── */}
            <div className="admin-form-section-title" style={{ marginTop: 0 }}>
              Fill Compulsory Follow-Up &amp; Lead Status Change
            </div>

            <div className="admin-form-grid">
              <div className="admin-field-group">
                <label className="admin-field-label">Contacted Via *</label>
                <select
                  className="admin-field-select"
                  value={form.channel}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, channel: e.target.value }));
                    if (errors.channel) setErrors((p) => ({ ...p, channel: '' }));
                  }}
                  required
                >
                  {CRM_SOURCE_CHANNELS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
                {errors.channel && <span className="admin-field-error">{errors.channel}</span>}
              </div>

              <div className="admin-field-group">
                <label className="admin-field-label">Change Lead Status *</label>
                <select
                  className="admin-field-select"
                  value={form.newStatus || CRM_LEAD_STATUS.FOLLOW_UP}
                  onChange={(e) => {
                    const nextStatus = e.target.value;
                    if (nextStatus === CRM_LEAD_STATUS.RNR) {
                      const autoSchedule = computeAutoFollowUpAfterHours(2);
                      setForm((p) => ({
                        ...p,
                        newStatus: nextStatus,
                        nextFollowUpDate: autoSchedule.followUpDate,
                        nextFollowUpTime: autoSchedule.followUpTime,
                      }));
                      setErrors((p) => ({ ...p, newStatus: '', note: '', nextFollowUpDate: '' }));
                    } else {
                      setForm((p) => ({ ...p, newStatus: nextStatus }));
                      if (errors.newStatus) setErrors((p) => ({ ...p, newStatus: '' }));
                    }
                  }}
                  required
                >
                  {CRM_LEAD_STATUS_LIST.map((s) => (
                    <option key={s} value={s}>
                      {getCrmStatusLabel(s)}
                    </option>
                  ))}
                </select>
                {errors.newStatus && (
                  <span className="admin-field-error">{errors.newStatus}</span>
                )}
              </div>

              <div className="admin-field-group admin-form-grid-full">
                <label className="admin-field-label">
                  {form.newStatus === CRM_LEAD_STATUS.RNR
                    ? 'Follow-Up Note (Optional — RNR auto-schedules follow-up in 2 hours)'
                    : 'Follow-Up Summary / Outcome * (Compulsory)'}
                </label>
                <textarea
                  rows="3"
                  className="admin-field-input"
                  placeholder={
                    form.newStatus === CRM_LEAD_STATUS.RNR
                      ? 'Optional note (not required for RNR — follow-up auto-set after 2 hours)...'
                      : 'Enter what the patient said / follow-up outcome (compulsory before status changes)...'
                  }
                  value={form.note}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, note: e.target.value }));
                    if (errors.note) setErrors((p) => ({ ...p, note: '' }));
                  }}
                  required={form.newStatus !== CRM_LEAD_STATUS.RNR}
                />
                {errors.note && <span className="admin-field-error">{errors.note}</span>}
              </div>

              <div className="admin-field-group">
                <label className="admin-field-label">Next Follow-Up Date</label>
                <input
                  type="date"
                  className="admin-field-input"
                  min={lead.leadDate || undefined}
                  value={form.nextFollowUpDate}
                  onChange={(e) => {
                    setForm((p) => ({ ...p, nextFollowUpDate: e.target.value }));
                    if (errors.nextFollowUpDate) {
                      setErrors((p) => ({ ...p, nextFollowUpDate: '' }));
                    }
                  }}
                />
                <FollowUpDatePresets
                  value={form.nextFollowUpDate}
                  onSelect={(nextDate) => {
                    setForm((p) => ({ ...p, nextFollowUpDate: nextDate }));
                    if (errors.nextFollowUpDate) {
                      setErrors((p) => ({ ...p, nextFollowUpDate: '' }));
                    }
                  }}
                />
                {errors.nextFollowUpDate && (
                  <span className="admin-field-error">{errors.nextFollowUpDate}</span>
                )}
              </div>

              <div className="admin-field-group">
                <label className="admin-field-label">Next Follow-Up Time</label>
                <input
                  type="text"
                  className="admin-field-input"
                  placeholder="e.g. 11:00 AM"
                  value={form.nextFollowUpTime}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, nextFollowUpTime: e.target.value }))
                  }
                />
              </div>

              <div className="admin-field-group">
                <label className="admin-field-label">Updated By (Admin Email)</label>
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
                  className="admin-field-input"
                  placeholder="e.g. Priya (Front Desk)"
                  value={form.actorName || ''}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, actorName: e.target.value }))
                  }
                />
              </div>
            </div>
          </div>

          <div className="admin-modal-footer">
            <button
              type="button"
              className="admin-btn admin-btn-outline"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={saving}
            >
              {saving
                ? 'Saving...'
                : requiredPrompt
                  ? 'Save Follow-Up & Update Status'
                  : 'Save Follow-Up'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
