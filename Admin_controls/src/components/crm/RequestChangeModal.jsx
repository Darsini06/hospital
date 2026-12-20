import React, { useState, useEffect } from 'react';
import { Loader2, MessageSquarePlus, Send, X, AlertCircle } from 'lucide-react';
import {
  APPROVAL_REQUEST_TYPES,
  submitChangeActionRequest,
} from '../../services/approvalService';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const CHANGE_TYPE_OPTIONS = [
  { value: APPROVAL_REQUEST_TYPES.REQUEST_EDIT, label: 'Request Detail Edit / Correction' },
  { value: APPROVAL_REQUEST_TYPES.REQUEST_DELETE, label: 'Request Soft Delete (Archive Record)' },
  { value: APPROVAL_REQUEST_TYPES.REQUEST_STATUS_OVERRIDE, label: 'Request Status / Schedule Override' },
  { value: APPROVAL_REQUEST_TYPES.REQUEST_OTHER, label: 'Other Action Request to Admin / SuperAdmin' },
];

export default function RequestChangeModal({
  isOpen,
  target = null, // { entityType: 'patient_lead' | 'consultation' | 'general', id, code, name }
  defaultEntityType = 'patient_lead',
  onClose,
  onSubmitted,
}) {
  const [requestType, setRequestType] = useState(APPROVAL_REQUEST_TYPES.REQUEST_EDIT);
  const [entityType, setEntityType] = useState(defaultEntityType);
  const [targetCode, setTargetCode] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setRequestType(APPROVAL_REQUEST_TYPES.REQUEST_EDIT);
    setEntityType(target?.entityType || defaultEntityType || 'patient_lead');
    setTargetCode(target?.code || '');
    setReason('');
    setError('');
  }, [isOpen, target, defaultEntityType]);

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!reason.trim() || reason.trim().length < 5) {
      setError('Please describe clearly what needs to be changed or approved (min 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const req = await submitChangeActionRequest({
        requestType,
        targetEntityType: target?.entityType || entityType,
        targetEntityId: target?.id || null,
        targetCode: target?.code || targetCode.trim() || null,
        targetName: target?.name || '',
        reason: reason.trim(),
      });
      if (onSubmitted) onSubmitted(req);
      onClose();
    } catch (err) {
      setError(err.message || 'Unable to submit request.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div
        className="crm-modal-card"
        style={{ maxWidth: '520px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-modal-header">
          <div>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <MessageSquarePlus size={18} style={{ color: 'var(--admin-accent)' }} />
              <span>Request Change / Action to Admin</span>
            </h2>
            <p style={{ margin: '0.25rem 0 0', fontSize: '0.76rem', color: '#64748b' }}>
              Submit this request for Admin or SuperAdmin review in Approvals.
            </p>
          </div>
          <button type="button" className="admin-icon-btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSubmit} noValidate>
          <div className="crm-modal-body">
            {error && (
              <div className="admin-alert admin-alert-error" style={{ marginBottom: '0.9rem' }}>
                <AlertCircle size={16} />
                <span>{error}</span>
              </div>
            )}

            {target?.code || target?.name ? (
              <div
                style={{
                  background: '#f8fafc',
                  border: '1px solid #e2e8f0',
                  borderRadius: '8px',
                  padding: '0.75rem 0.9rem',
                  marginBottom: '1rem',
                }}
              >
                <div style={{ fontSize: '0.72rem', fontWeight: 700, color: '#64748b', textTransform: 'uppercase' }}>
                  Target Record
                </div>
                <div style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--admin-text)', marginTop: 2 }}>
                  {target.name || 'Record'} {target.code ? `(${target.code})` : ''}
                </div>
              </div>
            ) : (
              <div className="admin-form-grid" style={{ marginBottom: '0.85rem' }}>
                <div className="admin-field-group">
                  <label className="admin-field-label">Module / Page *</label>
                  <select
                    className="admin-field-select"
                    value={entityType}
                    onChange={(e) => setEntityType(e.target.value)}
                  >
                    <option value="patient_lead">Patient Leads</option>
                    <option value="consultation">Consultation</option>
                    <option value="general">General / Other</option>
                  </select>
                </div>
                <div className="admin-field-group">
                  <label className="admin-field-label">Record ID (Optional)</label>
                  <input
                    type="text"
                    className="admin-field-input"
                    placeholder="e.g. CRM-1004 or CON-1002"
                    value={targetCode}
                    onChange={(e) => setTargetCode(e.target.value)}
                  />
                </div>
              </div>
            )}

            <div className="admin-field-group" style={{ marginBottom: '0.9rem' }}>
              <label className="admin-field-label">Action Needed *</label>
              <select
                className="admin-field-select"
                value={requestType}
                onChange={(e) => setRequestType(e.target.value)}
              >
                {CHANGE_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="admin-field-group">
              <label className="admin-field-label">What needs to be changed &amp; why? *</label>
              <textarea
                rows={4}
                className="admin-field-textarea"
                placeholder="Explain clearly what field, status, or deletion is needed and the reason..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="admin-modal-footer">
            <button
              type="button"
              className="admin-btn admin-btn-outline"
              onClick={onClose}
              disabled={submitting}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="admin-btn admin-btn-primary"
              disabled={submitting}
            >
              {submitting ? (
                <>
                  <Loader2 size={14} className="admin-spinner-icon" /> Submitting...
                </>
              ) : (
                <>
                  <Send size={14} /> Send Request to Admin
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
