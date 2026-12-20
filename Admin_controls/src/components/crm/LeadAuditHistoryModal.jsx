import React from 'react';
import { Clock, History, UserCheck, X } from 'lucide-react';
import { buildEffectiveAuditLog, formatActorDisplay } from '../../services/crmService';
import { formatDateTime } from '../../utils/date';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ACTION_BADGE_COLORS = {
  'Lead Created': { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' },
  'Consultation Created': { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' },
  'Lead Edited': { bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  'Consultation Edited': { bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  'Status Changed': { bg: '#ede9fe', color: '#5b21b6', border: '#c4b5fd' },
  'Follow-Up Logged': { bg: '#dcfce7', color: '#166534', border: '#86efac' },
  'Follow-Up / Activity': { bg: '#dcfce7', color: '#166534', border: '#86efac' },
  'Record Updated': { bg: '#f1f5f9', color: '#334155', border: '#cbd5e1' },
};

/**
 * Audit History / Edit Log popup modal (shared by Patient Leads and Consultation).
 * Shows who added & edited the record, exact date/time, and every field-level change.
 */
export default function LeadAuditHistoryModal({
  lead,
  item,
  auditEntries,
  code,
  entityLabel = 'lead',
  onClose,
}) {
  const record = item || lead;
  if (!record) return null;

  const entries = Array.isArray(auditEntries) ? auditEntries : buildEffectiveAuditLog(record);
  const displayCode = code || record.leadCode || record.consultationCode;
  const fallbackDate = record.leadDate || record.consultationDate || '—';

  return (
    <div className="admin-modal-overlay" onClick={onClose}>
      <div
        className="crm-modal-card"
        style={{ maxWidth: '680px' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="admin-modal-header">
          <div>
            <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
              <History size={18} style={{ color: 'var(--admin-accent)' }} />
              <span>Added &amp; Edit History — {record.name}</span>
              {displayCode && <span className="booking-ref-badge">{displayCode}</span>}
              {record.patientCode && (
                <span className="booking-ref-badge" style={{ background: '#e0f2fe', color: '#0369a1' }}>
                  {record.patientCode}
                </span>
              )}
            </h2>
            <p style={{ fontSize: '0.74rem', color: '#64748b', margin: '0.2rem 0 0' }}>
              Complete log of who added or edited this {entityLabel}, what details changed, and exact date &amp; time.
            </p>
          </div>
          <button
            type="button"
            className="admin-icon-btn"
            onClick={onClose}
            aria-label="Close audit history"
          >
            <X size={15} />
          </button>
        </div>

        <div className="crm-modal-body">
          {/* Summary Strip */}
          <div className="crm-detail-grid" style={{ marginBottom: '1.1rem' }}>
            <div className="crm-detail-box">
              <div className="crm-detail-box-label">Added By</div>
              <div className="crm-detail-box-value">
                {formatActorDisplay(record.createdBy, record.createdByEmail)}
              </div>
              <div
                style={{
                  fontSize: '0.72rem',
                  color: '#64748b',
                  marginTop: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Clock size={11} />
                <span>{record.createdAt ? formatDateTime(record.createdAt) : fallbackDate}</span>
              </div>
            </div>

            <div className="crm-detail-box">
              <div className="crm-detail-box-label">Last Updated By</div>
              <div className="crm-detail-box-value">
                {formatActorDisplay(
                  record.updatedBy || record.createdBy,
                  record.updatedByEmail || record.createdByEmail
                )}
              </div>
              <div
                style={{
                  fontSize: '0.72rem',
                  color: '#64748b',
                  marginTop: 4,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Clock size={11} />
                <span>
                  {record.updatedAt
                    ? formatDateTime(record.updatedAt)
                    : record.createdAt
                      ? formatDateTime(record.createdAt)
                      : fallbackDate}
                </span>
              </div>
            </div>
          </div>

          <div className="admin-form-section-title" style={{ marginTop: 0 }}>
            Edit &amp; Activity Log ({entries.length})
          </div>

          {entries.length === 0 ? (
            <p style={{ fontSize: '0.84rem', color: '#64748b', margin: 0 }}>
              No edit history recorded yet.
            </p>
          ) : (
            <div className="crm-timeline">
              {entries.map((entry) => {
                const badgeStyle = ACTION_BADGE_COLORS[entry.action] || {
                  bg: '#f1f5f9',
                  color: '#334155',
                  border: '#cbd5e1',
                };
                const changes = Array.isArray(entry.changes) ? entry.changes : [];

                return (
                  <div key={entry.id} className="crm-timeline-item">
                    <div className="crm-timeline-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            padding: '2px 8px',
                            borderRadius: '999px',
                            background: badgeStyle.bg,
                            color: badgeStyle.color,
                            border: `1px solid ${badgeStyle.border}`,
                          }}
                        >
                          {entry.action}
                        </span>
                        {entry.auditCode && (
                          <span className="booking-ref-badge" style={{ fontSize: '0.68rem', padding: '1px 6px' }}>
                            {entry.auditCode}
                          </span>
                        )}
                        <span
                          style={{
                            fontSize: '0.78rem',
                            fontWeight: 700,
                            color: 'var(--admin-text)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          <UserCheck size={12} style={{ color: 'var(--admin-accent)' }} />
                          {formatActorDisplay(entry.actorName, entry.actorEmail)}
                        </span>
                      </div>

                      <span
                        className="crm-timeline-date"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          color: '#475569',
                          fontWeight: 600,
                        }}
                      >
                        <Clock size={11} />
                        {entry.timestamp ? formatDateTime(entry.timestamp) : '—'}
                      </span>
                    </div>

                    {entry.summary && (
                      <p className="crm-timeline-note" style={{ marginBottom: changes.length ? '0.45rem' : 0 }}>
                        {entry.summary}
                      </p>
                    )}

                    {changes.length > 0 && (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.3rem',
                          background: '#ffffff',
                          border: '1px solid #e2e8f0',
                          borderRadius: '6px',
                          padding: '0.45rem 0.65rem',
                        }}
                      >
                        {changes.map((chg, idx) => (
                          <div
                            key={`${entry.id}-${chg.field}-${idx}`}
                            style={{
                              fontSize: '0.77rem',
                              lineHeight: 1.4,
                              display: 'flex',
                              flexWrap: 'wrap',
                              gap: '0.35rem',
                              alignItems: 'baseline',
                            }}
                          >
                            <strong style={{ color: '#0f172a' }}>{chg.label}:</strong>
                            {chg.from && chg.from !== '—' ? (
                              <>
                                <span
                                  style={{
                                    color: '#991b1b',
                                    background: '#fee2e2',
                                    padding: '0 5px',
                                    borderRadius: '4px',
                                    textDecoration: 'line-through',
                                  }}
                                >
                                  {chg.from}
                                </span>
                                <span style={{ color: '#64748b' }}>→</span>
                              </>
                            ) : null}
                            <span
                              style={{
                                color: '#166534',
                                background: '#dcfce7',
                                padding: '0 5px',
                                borderRadius: '4px',
                                fontWeight: 600,
                              }}
                            >
                              {chg.to}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="admin-modal-footer">
          <button type="button" className="admin-btn admin-btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
