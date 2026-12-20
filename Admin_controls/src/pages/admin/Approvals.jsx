import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Loader2,
  MessageSquarePlus,
  RefreshCw,
  ShieldCheck,
  ThumbsDown,
  ThumbsUp,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getRoleLabel, IAM_ROLES } from '../../constants/permissions';
import {
  APPROVAL_CATEGORIES,
  APPROVAL_REQUEST_TYPES,
  APPROVAL_STATUS,
  getApprovalRequests,
  updateApprovalRequestDecision,
} from '../../services/approvalService';
import { approveOrRejectStaffRequest } from '../../services/iamService';
import { deleteCrmLead } from '../../services/crmService';
import { deleteConsultation } from '../../services/consultationService';
import { formatDateTime } from '../../utils/date';
import RequestChangeModal from '../../components/crm/RequestChangeModal';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

function getRequestTypeLabel(type) {
  if (String(type || '').startsWith('Create ')) {
    return 'Add Staff Account';
  }
  switch (type) {
    case APPROVAL_REQUEST_TYPES.ADD_STAFF:
      return 'Add Staff Account';
    case APPROVAL_REQUEST_TYPES.REQUEST_DELETE:
      return 'Request Soft Delete';
    case APPROVAL_REQUEST_TYPES.REQUEST_EDIT:
      return 'Request Detail Edit';
    case APPROVAL_REQUEST_TYPES.REQUEST_STATUS_OVERRIDE:
      return 'Request Status / Schedule Override';
    case APPROVAL_REQUEST_TYPES.REQUEST_OTHER:
    default:
      return 'Action Request';
  }
}

export default function Approvals() {
  const { user } = useAuth();
  const role = user?.role || '';
  const isSuperAdmin = role === IAM_ROLES.SUPER_ADMIN;
  const isAdmin = role === IAM_ROLES.ADMIN;
  const isStaffApprover = isSuperAdmin || isAdmin;
  const isSeniorOrJunior = !isStaffApprover;

  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [notification, setNotification] = useState(null);

  // Review Decision Modal
  const [reviewModal, setReviewModal] = useState(null); // { req, decision: 'APPROVED' | 'REJECTED', executeDelete: boolean }
  const [reviewNote, setReviewNote] = useState('');
  const [processingId, setProcessingId] = useState(null);

  // Submit new request (for Senior / Junior roles)
  const [requestChangeOpen, setRequestChangeOpen] = useState(false);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const loadRequests = async () => {
    if (!user) return;
    setLoading(true);
    try {
      const data = await getApprovalRequests(user);
      setRequests(data);
    } catch (err) {
      console.error('Failed to load approval requests:', err);
      showNotification(err.message || 'Unable to load requests.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadRequests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id, user?.email, user?.role]);

  const counts = useMemo(() => {
    return {
      total: requests.length,
      pending: requests.filter((r) => r.status === APPROVAL_STATUS.PENDING).length,
      staffPending: requests.filter(
        (r) =>
          r.status === APPROVAL_STATUS.PENDING &&
          r.requestCategory === APPROVAL_CATEGORIES.STAFF_CREATION
      ).length,
      changePending: requests.filter(
        (r) =>
          r.status === APPROVAL_STATUS.PENDING &&
          r.requestCategory === APPROVAL_CATEGORIES.CHANGE_ACTION
      ).length,
      approved: requests.filter((r) => r.status === APPROVAL_STATUS.APPROVED).length,
      rejected: requests.filter((r) => r.status === APPROVAL_STATUS.REJECTED).length,
    };
  }, [requests]);

  const filteredRequests = useMemo(() => {
    return requests.filter((r) => {
      if (statusFilter !== 'ALL' && r.status !== statusFilter) return false;
      if (categoryFilter !== 'ALL' && r.requestCategory !== categoryFilter) return false;
      return true;
    });
  }, [requests, statusFilter, categoryFilter]);

  const openDecisionModal = (req, decision, executeDelete = false) => {
    setReviewNote('');
    setReviewModal({ req, decision, executeDelete });
  };

  const handleConfirmDecision = async (e) => {
    e.preventDefault();
    if (!reviewModal) return;
    const { req, decision, executeDelete } = reviewModal;
    setProcessingId(req.id);
    try {
      if (req.requestCategory === APPROVAL_CATEGORIES.STAFF_CREATION) {
        await approveOrRejectStaffRequest(req, decision, reviewNote.trim());
        showNotification(
          decision === APPROVAL_STATUS.APPROVED
            ? `Approved & activated ${req.payload?.fullName || 'staff'} (${getRoleLabel(req.payload?.role)}).`
            : `Rejected staff request ${req.requestCode}.`
        );
      } else {
        let extraNote = reviewNote.trim();
        if (
          decision === APPROVAL_STATUS.APPROVED &&
          executeDelete &&
          req.targetEntityId &&
          req.requestType === APPROVAL_REQUEST_TYPES.REQUEST_DELETE
        ) {
          if (req.targetEntityType === 'patient_lead') {
            await deleteCrmLead(
              req.targetEntityId,
              user?.displayName || user?.email,
              user?.email
            );
            extraNote = extraNote
              ? `${extraNote} (Soft-deleted ${req.targetCode || 'lead'})`
              : `Approved & soft-deleted ${req.targetCode || 'lead'}`;
          } else if (req.targetEntityType === 'consultation') {
            await deleteConsultation(
              req.targetEntityId,
              user?.displayName || user?.email,
              user?.email
            );
            extraNote = extraNote
              ? `${extraNote} (Soft-deleted ${req.targetCode || 'consultation'})`
              : `Approved & soft-deleted ${req.targetCode || 'consultation'}`;
          }
        }
        await updateApprovalRequestDecision(req.id, decision, extraNote);
        showNotification(
          decision === APPROVAL_STATUS.APPROVED
            ? `Approved request ${req.requestCode}.`
            : `Rejected request ${req.requestCode}.`
        );
      }

      setReviewModal(null);
      setReviewNote('');
      await loadRequests();
      window.dispatchEvent(new Event('approvals-updated'));
    } catch (err) {
      showNotification(err.message || 'Unable to process approval decision.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  const defaultEntityType =
    role === IAM_ROLES.SENIOR_CONSULTATION || role === IAM_ROLES.JUNIOR_CONSULTATION
      ? 'consultation'
      : 'patient_lead';

  return (
    <div className="admin-page admin-page-wide">
      {notification && (
        <div
          className={`admin-toast-alert ${
            notification.type === 'error' ? 'admin-toast-error' : 'admin-toast-success'
          }`}
        >
          {notification.type === 'error' ? <AlertCircle size={17} /> : <CheckCircle2 size={17} />}
          <span>{notification.msg}</span>
        </div>
      )}

      <div className="admin-page-header" style={{ marginBottom: '1.15rem' }}>
        <div>
          <h1 className="admin-page-title">
            {isStaffApprover ? 'Approvals & Change Requests' : 'My Change Requests'}
          </h1>
          <p className="admin-page-subtitle">
            {isSuperAdmin
              ? 'Approve new staff accounts requested by Admins and resolve Senior / Junior change requests.'
              : isAdmin
                ? 'Track staff accounts submitted for SuperAdmin approval and review Senior / Junior change requests.'
                : 'Submit edit, soft-delete, or status override requests to Admin & SuperAdmin.'}
          </p>
        </div>

        <div className="crm-header-actions">
          <button
            type="button"
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={loadRequests}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          {isSeniorOrJunior && (
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={() => setRequestChangeOpen(true)}
            >
              <MessageSquarePlus size={16} />
              <span>New Change Request</span>
            </button>
          )}
        </div>
      </div>

      {/* Stat Cards */}
      <div className="crm-stats-grid" style={{ marginBottom: '1rem' }}>
        <button
          type="button"
          className={`dashboard-stat-card stat-blue ${
            statusFilter === 'ALL' && categoryFilter === 'ALL' ? 'stat-card-active' : ''
          }`}
          onClick={() => {
            setStatusFilter('ALL');
            setCategoryFilter('ALL');
          }}
        >
          <div className="stat-card-icon">
            <ClipboardCheck size={20} />
          </div>
          <div>
            <div className="stat-card-value">{counts.total}</div>
            <div className="stat-card-label">Total Requests</div>
          </div>
        </button>

        <button
          type="button"
          className={`dashboard-stat-card stat-amber ${
            statusFilter === APPROVAL_STATUS.PENDING && categoryFilter === 'ALL'
              ? 'stat-card-active'
              : ''
          }`}
          onClick={() => {
            setStatusFilter(APPROVAL_STATUS.PENDING);
            setCategoryFilter('ALL');
          }}
        >
          <div className="stat-card-icon">
            <Clock size={20} />
          </div>
          <div>
            <div className="stat-card-value">{counts.pending}</div>
            <div className="stat-card-label">Pending</div>
          </div>
        </button>

        {isStaffApprover && (
          <button
            type="button"
            className={`dashboard-stat-card stat-violet ${
              categoryFilter === APPROVAL_CATEGORIES.STAFF_CREATION ? 'stat-card-active' : ''
            }`}
            onClick={() => {
              setStatusFilter('ALL');
              setCategoryFilter((prev) =>
                prev === APPROVAL_CATEGORIES.STAFF_CREATION ? 'ALL' : APPROVAL_CATEGORIES.STAFF_CREATION
              );
            }}
          >
            <div className="stat-card-icon">
              <UserPlus size={20} />
            </div>
            <div>
              <div className="stat-card-value">{counts.staffPending}</div>
              <div className="stat-card-label">Staff Pending</div>
            </div>
          </button>
        )}

        <button
          type="button"
          className={`dashboard-stat-card stat-green ${
            statusFilter === APPROVAL_STATUS.APPROVED ? 'stat-card-active' : ''
          }`}
          onClick={() => {
            setStatusFilter(APPROVAL_STATUS.APPROVED);
            setCategoryFilter('ALL');
          }}
        >
          <div className="stat-card-icon">
            <CheckCircle2 size={20} />
          </div>
          <div>
            <div className="stat-card-value">{counts.approved}</div>
            <div className="stat-card-label">Approved</div>
          </div>
        </button>

        <button
          type="button"
          className={`dashboard-stat-card stat-red ${
            statusFilter === APPROVAL_STATUS.REJECTED ? 'stat-card-active' : ''
          }`}
          onClick={() => {
            setStatusFilter(APPROVAL_STATUS.REJECTED);
            setCategoryFilter('ALL');
          }}
        >
          <div className="stat-card-icon">
            <ThumbsDown size={20} />
          </div>
          <div>
            <div className="stat-card-value">{counts.rejected}</div>
            <div className="stat-card-label">Rejected</div>
          </div>
        </button>
      </div>

      {/* Category Filter Strip */}
      {isStaffApprover && (
        <div className="crm-toolbar-card" style={{ marginBottom: '1rem' }}>
          <div className="bookings-quick-tabs" style={{ marginBottom: 0 }}>
            <button
              type="button"
              className={`quick-tab-btn ${categoryFilter === 'ALL' ? 'quick-tab-active' : ''}`}
              onClick={() => setCategoryFilter('ALL')}
            >
              All Types ({requests.length})
            </button>
            <button
              type="button"
              className={`quick-tab-btn ${
                categoryFilter === APPROVAL_CATEGORIES.STAFF_CREATION ? 'quick-tab-active' : ''
              }`}
              onClick={() => setCategoryFilter(APPROVAL_CATEGORIES.STAFF_CREATION)}
            >
              Staff Account Requests (
              {requests.filter((r) => r.requestCategory === APPROVAL_CATEGORIES.STAFF_CREATION).length})
            </button>
            <button
              type="button"
              className={`quick-tab-btn ${
                categoryFilter === APPROVAL_CATEGORIES.CHANGE_ACTION ? 'quick-tab-active' : ''
              }`}
              onClick={() => setCategoryFilter(APPROVAL_CATEGORIES.CHANGE_ACTION)}
            >
              Change / Action Requests (
              {requests.filter((r) => r.requestCategory === APPROVAL_CATEGORIES.CHANGE_ACTION).length})
            </button>
          </div>
        </div>
      )}

      {/* Requests Table */}
      {loading ? (
        <div className="admin-loading-state">
          <Loader2 size={28} className="admin-spinner-icon" />
          <p>Loading approval queue...</p>
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="admin-empty-state">
          <ClipboardCheck size={42} strokeWidth={1.3} style={{ color: '#94a3b8' }} />
          <h3>No Requests Found</h3>
          <p>
            {isSeniorOrJunior
              ? 'You have not submitted any change requests yet.'
              : 'There are no matching approval requests right now.'}
          </p>
        </div>
      ) : (
        <div className="crm-desktop-table-wrap" style={{ display: 'block' }}>
          <table className="bookings-table crm-table">
            <thead>
              <tr>
                <th>Request ID</th>
                <th>Type</th>
                <th>Requested By</th>
                <th>Details / Reason</th>
                <th>Status</th>
                <th>Reviewed By</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredRequests.map((req) => {
                const isPending = req.status === APPROVAL_STATUS.PENDING;
                const isStaffReq = req.requestCategory === APPROVAL_CATEGORIES.STAFF_CREATION;
                const canApproveThis =
                  isPending && (isStaffReq ? isSuperAdmin : isStaffApprover);

                return (
                  <tr key={req.id} className="bookings-table-row">
                    <td>
                      <div className="booking-ref-badge">{req.requestCode}</div>
                      <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                        {formatDateTime(req.createdAt)}
                      </div>
                    </td>

                    <td>
                      <div className="cell-primary">{getRequestTypeLabel(req.requestType)}</div>
                      {req.targetCode && (
                        <div className="cell-secondary">
                          Ref: <strong>{req.targetCode}</strong>
                        </div>
                      )}
                    </td>

                    <td>
                      <div className="cell-primary">
                        {req.requestedByName || req.requestedByEmail || 'Staff'}
                      </div>
                      <div className="cell-secondary">
                        {getRoleLabel(req.requestedByRole)} · {req.requestedByEmail}
                      </div>
                    </td>

                    <td style={{ maxWidth: '340px' }}>
                      {isStaffReq ? (
                        <div>
                          <div style={{ fontWeight: 700, color: 'var(--admin-text)', fontSize: '0.83rem' }}>
                            New Account: {req.payload?.fullName} ({getRoleLabel(req.payload?.role)})
                          </div>
                          <div style={{ fontSize: '0.76rem', color: '#475569' }}>
                            Email: {req.payload?.email} · {(req.payload?.permissions || []).length} permissions
                          </div>
                        </div>
                      ) : (
                        <div>
                          {req.targetName && (
                            <div style={{ fontWeight: 700, fontSize: '0.82rem', color: 'var(--admin-text)' }}>
                              {req.targetName} {req.targetCode ? `(${req.targetCode})` : ''}
                            </div>
                          )}
                          <div style={{ fontSize: '0.8rem', color: '#334155', whiteSpace: 'normal', lineHeight: 1.4 }}>
                            {req.reason || '—'}
                          </div>
                        </div>
                      )}
                    </td>

                    <td>
                      <span
                        className={`status-badge ${
                          req.status === APPROVAL_STATUS.APPROVED
                            ? 'badge-completed'
                            : req.status === APPROVAL_STATUS.REJECTED
                              ? 'badge-cancelled'
                              : 'badge-pending'
                        }`}
                      >
                        {req.status}
                      </span>
                    </td>

                    <td>
                      {req.reviewedByEmail ? (
                        <div>
                          <div className="cell-primary">{req.reviewedByName || req.reviewedByEmail}</div>
                          {req.reviewNote && (
                            <div className="cell-secondary" style={{ whiteSpace: 'normal' }}>
                              Note: {req.reviewNote}
                            </div>
                          )}
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: '#94a3b8' }}>
                          {isStaffReq ? 'Awaiting SuperAdmin' : 'Awaiting Review'}
                        </span>
                      )}
                    </td>

                    <td style={{ textAlign: 'right' }}>
                      {canApproveThis ? (
                        <div className="cell-actions" style={{ justifyContent: 'flex-end' }}>
                          {!isStaffReq &&
                            req.requestType === APPROVAL_REQUEST_TYPES.REQUEST_DELETE &&
                            req.targetEntityId && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-primary admin-btn-sm"
                                title="Approve & immediately soft-delete the record"
                                disabled={processingId === req.id}
                                onClick={() => openDecisionModal(req, APPROVAL_STATUS.APPROVED, true)}
                              >
                                <ThumbsUp size={13} />
                                <span>Approve &amp; Soft Delete</span>
                              </button>
                            )}
                          <button
                            type="button"
                            className="admin-btn admin-btn-primary admin-btn-sm"
                            disabled={processingId === req.id}
                            onClick={() => openDecisionModal(req, APPROVAL_STATUS.APPROVED, false)}
                          >
                            <ThumbsUp size={13} />
                            <span>{isStaffReq ? 'Approve & Add Staff' : 'Approve'}</span>
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-outline admin-btn-sm"
                            style={{ color: '#b91c1c', borderColor: '#fecaca' }}
                            disabled={processingId === req.id}
                            onClick={() => openDecisionModal(req, APPROVAL_STATUS.REJECTED, false)}
                          >
                            <ThumbsDown size={13} />
                            <span>Reject</span>
                          </button>
                        </div>
                      ) : (
                        <span style={{ fontSize: '0.76rem', color: '#64748b' }}>
                          {isPending && isStaffReq && isAdmin
                            ? 'SuperAdmin approval required'
                            : req.reviewedAt
                              ? formatDateTime(req.reviewedAt)
                              : '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Decision Confirmation Modal */}
      {reviewModal && (
        <div className="admin-modal-overlay" onClick={() => setReviewModal(null)}>
          <div
            className="crm-modal-card"
            style={{ maxWidth: '460px' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="admin-modal-header">
              <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <ShieldCheck size={18} style={{ color: 'var(--admin-accent)' }} />
                <span>
                  {reviewModal.decision === APPROVAL_STATUS.APPROVED
                    ? reviewModal.executeDelete
                      ? 'Approve & Soft Delete Record'
                      : 'Approve Request'
                    : 'Reject Request'}{' '}
                  ({reviewModal.req.requestCode})
                </span>
              </h2>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => setReviewModal(null)}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleConfirmDecision}>
              <div className="crm-modal-body">
                <p style={{ margin: '0 0 0.85rem', fontSize: '0.84rem', color: '#475569' }}>
                  {reviewModal.req.requestCategory === APPROVAL_CATEGORIES.STAFF_CREATION
                    ? `Confirm ${
                        reviewModal.decision === APPROVAL_STATUS.APPROVED
                          ? 'activating new staff account for'
                          : 'rejecting staff request for'
                      } ${reviewModal.req.payload?.fullName} (${getRoleLabel(reviewModal.req.payload?.role)}).`
                    : `${
                        reviewModal.decision === APPROVAL_STATUS.APPROVED
                          ? reviewModal.executeDelete
                            ? 'Confirm approving this request and soft-deleting the record from active views.'
                            : 'Confirm marking this request as approved / resolved.'
                          : 'Confirm rejecting this request.'
                      }`}
                </p>

                <div className="admin-field-group">
                  <label className="admin-field-label">Review Note (Optional)</label>
                  <textarea
                    rows={3}
                    className="admin-field-textarea"
                    placeholder="Add any instructions or remark for the requester..."
                    value={reviewNote}
                    onChange={(e) => setReviewNote(e.target.value)}
                  />
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setReviewModal(null)}
                  disabled={processingId !== null}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={`admin-btn ${
                    reviewModal.decision === APPROVAL_STATUS.REJECTED
                      ? 'admin-btn-danger'
                      : 'admin-btn-primary'
                  }`}
                  disabled={processingId !== null}
                >
                  {processingId !== null ? (
                    <>
                      <Loader2 size={14} className="admin-spinner-icon" /> Processing...
                    </>
                  ) : reviewModal.decision === APPROVAL_STATUS.APPROVED ? (
                    'Confirm Approval'
                  ) : (
                    'Confirm Reject'
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <RequestChangeModal
        isOpen={requestChangeOpen}
        target={null}
        defaultEntityType={defaultEntityType}
        onClose={() => setRequestChangeOpen(false)}
        onSubmitted={(req) => {
          showNotification(`Submitted request ${req.requestCode} to Admin & SuperAdmin.`);
          loadRequests();
          window.dispatchEvent(new Event('approvals-updated'));
        }}
      />
    </div>
  );
}
