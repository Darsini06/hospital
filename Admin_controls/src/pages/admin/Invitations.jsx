import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Send,
  Link as LinkIcon,
  Copy,
  Check,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Trash2,
  Ban,
  Search,
  ExternalLink,
  GraduationCap,
  Loader2,
  Inbox,
  ChevronLeft,
  ChevronRight,
  Layers,
  Users,
  Edit2,
} from 'lucide-react';
import {
  getInvitations,
  createInvitation,
  revokeInvitation,
  deleteInvitation,
} from '../../services/invitationService';
import '../../styles/adminStudents.css';

const ITEMS_PER_PAGE = 10;

const DEFAULT_BATCH_PRESETS = ['Batch 1', 'Batch 2', 'Batch 3', 'Batch 4'];

const EXPIRY_OPTIONS = [
  { label: '24 Hours (1 Day)', value: 1 },
  { label: '3 Days', value: 3 },
  { label: '7 Days (1 Week)', value: 7 },
  { label: '14 Days (2 Weeks)', value: 14 },
  { label: '30 Days (1 Month)', value: 30 },
  { label: '90 Days (3 Months)', value: 90 },
];

export default function Invitations() {
  const batchInputRef = useRef(null);

  const [invitations, setInvitations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filter & Search
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [batchFilter, setBatchFilter] = useState('ALL');
  const [currentPage, setCurrentPage] = useState(1);

  // Generator form state
  const [batch, setBatch] = useState('Batch 1');
  const [maxUses, setMaxUses] = useState(1);
  const [recipientEmail, setRecipientEmail] = useState('');
  const [recipientName, setRecipientName] = useState('');
  const [expiryDays, setExpiryDays] = useState(7);
  const [notes, setNotes] = useState('');
  const [creating, setCreating] = useState(false);
  const [generatedLink, setGeneratedLink] = useState('');
  const [copiedId, setCopiedId] = useState(null);

  // Toast Notification
  const [notification, setNotification] = useState(null);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const fetchInvitationsList = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getInvitations();
      setInvitations(data);
    } catch (err) {
      console.error('Failed to load invitations:', err);
      setError('Unable to load registration invitations. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchInvitationsList();
  }, []);

  // Dynamically extract unique batch names for filter dropdown
  const availableBatches = useMemo(() => {
    const set = new Set();
    invitations.forEach((inv) => {
      if (inv.batch && inv.batch.trim()) {
        set.add(inv.batch.trim());
      }
    });
    return Array.from(set).sort();
  }, [invitations]);

  // Filtered invitations
  const filteredInvitations = useMemo(() => {
    return invitations.filter((inv) => {
      if (statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (batchFilter !== 'ALL' && (inv.batch || 'Batch 1') !== batchFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const emailMatch = (inv.recipientEmail || '').toLowerCase().includes(q);
        const nameMatch = (inv.recipientName || '').toLowerCase().includes(q);
        const tokenMatch = (inv.token || '').toLowerCase().includes(q);
        const noteMatch = (inv.notes || '').toLowerCase().includes(q);
        const batchMatch = (inv.batch || '').toLowerCase().includes(q);
        if (!emailMatch && !nameMatch && !tokenMatch && !noteMatch && !batchMatch) return false;
      }
      return true;
    });
  }, [invitations, statusFilter, batchFilter, search]);

  // Reset pagination on filter change
  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusFilter, batchFilter]);

  const totalPages = Math.ceil(filteredInvitations.length / ITEMS_PER_PAGE) || 1;
  const paginatedInvitations = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return filteredInvitations.slice(start, start + ITEMS_PER_PAGE);
  }, [filteredInvitations, currentPage]);

  const handleGenerate = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await createInvitation({
        batch: batch.trim() || 'Batch 1',
        maxUses: Number(maxUses) > 0 ? Number(maxUses) : 1,
        recipientEmail,
        recipientName,
        expiryDays: Number(expiryDays),
        notes,
      });

      setGeneratedLink(res.registrationLink);
      showNotification(`Student invitation link generated for ${res.batch || 'Batch 1'} (Limit: ${res.maxUses} uses).`);

      // Clear non-batch inputs
      setRecipientEmail('');
      setRecipientName('');
      setNotes('');

      fetchInvitationsList();
    } catch (err) {
      console.error('Error generating invitation:', err);
      showNotification(err.message || 'Failed to generate invitation link.', 'error');
    } finally {
      setCreating(false);
    }
  };

  const copyToClipboard = async (text, idKey) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(idKey);
      setTimeout(() => setCopiedId(null), 2500);
      showNotification('Invitation link copied to clipboard.');
    } catch (err) {
      console.error('Copy failed:', err);
    }
  };

  const handleRevoke = async (id) => {
    if (window.confirm('Are you sure you want to revoke this registration invitation?')) {
      try {
        await revokeInvitation(id);
        showNotification('Invitation has been revoked.');
        fetchInvitationsList();
      } catch (err) {
        alert('Failed to revoke invitation.');
      }
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Permanently delete this invitation record?')) {
      try {
        await deleteInvitation(id);
        showNotification('Invitation record permanently deleted.');
        fetchInvitationsList();
      } catch (err) {
        alert('Failed to delete invitation.');
      }
    }
  };

  const formatTimestamp = (ts) => {
    if (!ts) return '—';
    try {
      const date = ts.toDate ? ts.toDate() : new Date(ts);
      return date.toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  };

  const renderStatusBadge = (status) => {
    switch (status) {
      case 'active':
        return <span className="status-badge badge-completed">Active</span>;
      case 'used':
        return <span className="status-badge badge-confirmed">Exhausted</span>;
      case 'expired':
        return <span className="status-badge badge-cancelled">Expired</span>;
      case 'revoked':
        return <span className="status-badge badge-pending">Revoked</span>;
      default:
        return <span className="status-badge">{status}</span>;
    }
  };

  const baseUrl = import.meta.env.VITE_STUDENTS_REGISTRY_URL || (typeof window !== 'undefined' ? window.location.origin : '');

  // Stats
  const activeCount = invitations.filter((i) => i.status === 'active').length;
  const usedCount = invitations.filter((i) => i.status === 'used').length;
  const expiredCount = invitations.filter((i) => i.status === 'expired').length;
  const revokedCount = invitations.filter((i) => i.status === 'revoked').length;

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
          <h1 className="admin-page-title">Registration Invitations</h1>
          <p className="admin-page-subtitle">
            {filteredInvitations.length} invitation{filteredInvitations.length !== 1 ? 's' : ''} in directory
          </p>
        </div>
        <div className="admin-header-actions-group">
          <button
            className="admin-btn admin-btn-outline admin-btn-icon"
            onClick={fetchInvitationsList}
            title="Refresh invitations"
          >
            <RefreshCw size={15} className={loading ? 'student-reg-spinner' : ''} />
            <span>Refresh</span>
          </button>
          <Link
            to="/admin/students"
            className="admin-btn admin-btn-outline admin-btn-icon"
            title="Students directory"
          >
            <GraduationCap size={15} />
            <span>Students Directory</span>
          </Link>
        </div>
      </div>

      {/* Generator Card with Batch, Limited Count & Duration */}
      <div className="admin-invitation-generator-card">
        <div className="admin-card-section-header">
          <div className="admin-card-section-icon">
            <Send size={18} />
          </div>
          <div>
            <h2 className="admin-card-section-title">Create Private Registration Link</h2>
            <p className="admin-card-section-desc">
              Generate a time-limited invitation link assigned to a Batch with controlled registration count.
            </p>
          </div>
        </div>

        <form onSubmit={handleGenerate}>
          <div className="admin-form-grid" style={{ marginBottom: '1.25rem' }}>
            {/* Batch Name Field (Default Batch 1, editable / customizable) */}
            <div className="admin-field-group">
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <label className="admin-field-label" htmlFor="batchInput">
                  Batch Name / Label
                </label>
                <button
                  type="button"
                  onClick={() => batchInputRef.current?.focus()}
                  title="Click to edit batch name"
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '0 2px',
                    cursor: 'pointer',
                    color: 'var(--admin-accent)',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  <Edit2 size={12} />
                </button>
              </div>
              <div style={{ position: 'relative', width: '100%', maxWidth: '360px' }}>
                <input
                  id="batchInput"
                  ref={batchInputRef}
                  type="text"
                  className="admin-field-input"
                  style={{ paddingRight: '2.5rem', width: '100%' }}
                  placeholder="E.g., Batch 1, Batch 2, 2026 Morning Batch"
                  value={batch}
                  onChange={(e) => setBatch(e.target.value)}
                  required
                />
                <button
                  type="button"
                  onClick={() => batchInputRef.current?.focus()}
                  title="Edit batch name"
                  style={{
                    position: 'absolute',
                    right: '8px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    padding: '4px',
                    borderRadius: '4px',
                    color: '#64748b',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transition: 'color 0.15s ease',
                  }}
                  onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--admin-accent)')}
                  onMouseLeave={(e) => (e.currentTarget.style.color = '#64748b')}
                >
                  <Edit2 size={15} />
                </button>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem', marginTop: '0.4rem', flexWrap: 'wrap' }}>
                {DEFAULT_BATCH_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className="admin-btn admin-btn-ghost admin-btn-sm"
                    style={{
                      fontSize: '0.725rem',
                      padding: '2px 8px',
                      background: batch === preset ? 'var(--admin-accent-light)' : '#f1f5f9',
                      color: batch === preset ? 'var(--admin-accent)' : '#475569',
                      border: batch === preset ? '1px solid var(--admin-accent)' : '1px solid #94a3b8',
                      borderRadius: '4px',
                    }}
                    onClick={() => {
                      setBatch(preset);
                      batchInputRef.current?.focus();
                    }}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>

            {/* Registration Count Box (Usage limit) */}
            <div className="admin-field-group">
              <label className="admin-field-label">Limited Usage Count</label>
              <input
                type="number"
                min="1"
                max="1000"
                className="admin-field-input admin-usage-count-input"
                style={{ maxWidth: '160px' }}
                placeholder="1 (Single student) or e.g. 25"
                value={maxUses}
                onChange={(e) => setMaxUses(Math.max(1, parseInt(e.target.value) || 1))}
                required
              />
              <span className="admin-field-desc" style={{ fontSize: '0.75rem', color: '#64748b' }}>
                Maximum students allowed to register with this link
              </span>
            </div>

            {/* Link Validation Duration */}
            <div className="admin-field-group">
              <label className="admin-field-label">Link Validation Duration</label>
              <select
                className="admin-field-select"
                value={expiryDays}
                onChange={(e) => setExpiryDays(Number(e.target.value))}
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Recipient Name (Optional) */}
            <div className="admin-field-group">
              <label className="admin-field-label">Student / Recipient Name (Optional)</label>
              <input
                type="text"
                className="admin-field-input"
                placeholder="E.g., Priya Sharma"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
              />
            </div>

            {/* Recipient Email (Optional) */}
            <div className="admin-field-group">
              <label className="admin-field-label">Recipient Email Address (Optional)</label>
              <input
                type="email"
                className="admin-field-input"
                placeholder="student@example.com"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
              />
            </div>

            {/* Purpose / Notes */}
            <div className="admin-field-group">
              <label className="admin-field-label">Purpose / Notes (Optional)</label>
              <input
                type="text"
                className="admin-field-input"
                placeholder="E.g., Tirunelveli Medical College BPT Cohort"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-start', maxWidth: '760px' }}>
            <button
              type="submit"
              className="admin-btn admin-btn-primary admin-btn-icon"
              disabled={creating}
            >
              {creating ? (
                <>
                  <Loader2 size={14} className="admin-spinner-icon" />
                  <span>Generating Link...</span>
                </>
              ) : (
                <>
                  <LinkIcon size={14} />
                  <span>Generate Invitation Link</span>
                </>
              )}
            </button>
          </div>
        </form>

        {/* Newly Generated Link Panel */}
        {generatedLink && (
          <div className="admin-generated-link-box">
            <div className="admin-link-info">
              <div className="admin-link-header-lbl">Active Registration Link Ready ({batch} • Limit: {maxUses})</div>
              <div className="admin-link-text">{generatedLink}</div>
            </div>

            <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
              <button
                type="button"
                className="admin-btn admin-btn-primary admin-btn-sm"
                onClick={() => copyToClipboard(generatedLink, 'newly-created')}
              >
                {copiedId === 'newly-created' ? (
                  <>
                    <Check size={14} /> Copied!
                  </>
                ) : (
                  <>
                    <Copy size={14} /> Copy Link
                  </>
                )}
              </button>
              <a
                href={generatedLink}
                target="_blank"
                rel="noreferrer"
                className="admin-btn admin-btn-outline admin-btn-sm"
                title="Open registration link"
              >
                <ExternalLink size={14} />
              </a>
            </div>
          </div>
        )}
      </div>

      {/* Quick Filter Tabs */}
      <div className="bookings-quick-tabs">
        <button
          className={`quick-tab-btn ${statusFilter === 'ALL' ? 'quick-tab-active' : ''}`}
          onClick={() => setStatusFilter('ALL')}
        >
          All Links ({invitations.length})
        </button>
        <button
          className={`quick-tab-btn ${statusFilter === 'active' ? 'quick-tab-active' : ''}`}
          onClick={() => setStatusFilter('active')}
        >
          Active ({activeCount})
        </button>
        <button
          className={`quick-tab-btn ${statusFilter === 'used' ? 'quick-tab-active' : ''}`}
          onClick={() => setStatusFilter('used')}
        >
          Exhausted ({usedCount})
        </button>
        <button
          className={`quick-tab-btn ${statusFilter === 'expired' ? 'quick-tab-active' : ''}`}
          onClick={() => setStatusFilter('expired')}
        >
          Expired ({expiredCount})
        </button>
        <button
          className={`quick-tab-btn ${statusFilter === 'revoked' ? 'quick-tab-active' : ''}`}
          onClick={() => setStatusFilter('revoked')}
        >
          Revoked ({revokedCount})
        </button>
      </div>

      {/* Filter Bar with Search and Batch Filter Dropdown */}
      <div className="bookings-filters">
        <div className="bookings-search-wrap">
          <Search size={15} className="bookings-search-icon" />
          <input
            type="text"
            className="bookings-search-input"
            placeholder="Search by recipient email, batch, name, notes, or token..."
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

        {/* Batch Filter Dropdown */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
          <Layers size={15} style={{ color: '#64748b' }} />
          <select
            className="admin-field-select"
            style={{ width: 'auto', minWidth: '160px', height: '38px', padding: '0 0.75rem' }}
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
          >
            <option value="ALL">All Batches</option>
            {availableBatches.map((bName) => (
              <option key={bName} value={bName}>
                {bName}
              </option>
            ))}
          </select>
        </div>

        {(search || batchFilter !== 'ALL') && (
          <button
            className="admin-btn admin-btn-ghost admin-btn-sm"
            onClick={() => {
              setSearch('');
              setBatchFilter('ALL');
            }}
          >
            Clear Filters
          </button>
        )}
      </div>

      {/* Loading State */}
      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={30} className="admin-spinner-icon" />
          <p>Loading invitation directory...</p>
        </div>
      )}

      {/* Error State */}
      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
          <button className="admin-btn admin-btn-ghost admin-btn-sm" onClick={fetchInvitationsList}>
            Retry
          </button>
        </div>
      )}

      {/* Empty State */}
      {!loading && !error && filteredInvitations.length === 0 && (
        <div className="admin-empty-state">
          <Inbox size={40} />
          <h3>No invitations found</h3>
          <p>
            {search || statusFilter !== 'ALL' || batchFilter !== 'ALL'
              ? 'No invitations match the selected criteria.'
              : 'No invitation links have been created yet. Generate one above.'}
          </p>
          {(search || statusFilter !== 'ALL' || batchFilter !== 'ALL') && (
            <button
              className="admin-btn admin-btn-outline admin-btn-sm"
              onClick={() => {
                setSearch('');
                setStatusFilter('ALL');
                setBatchFilter('ALL');
              }}
            >
              Reset Filters
            </button>
          )}
        </div>
      )}

      {/* Data Table */}
      {!loading && !error && filteredInvitations.length > 0 && (
        <>
          <div className="bookings-table-wrap">
            <table className="bookings-table invitations-table">
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Invitation Token</th>
                  <th>Recipient & Notes</th>
                  <th>Usage Count</th>
                  <th>Status</th>
                  <th>Schedule & Validity</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {paginatedInvitations.map((inv) => {
                  const link = `${baseUrl}/student-register?token=${inv.token}`;
                  const maxAllowed = inv.maxUses || 1;
                  const currentUsed = inv.usedCount || 0;
                  const percentUsed = Math.min(100, Math.round((currentUsed / maxAllowed) * 100));

                  return (
                    <tr key={inv.id} className="bookings-table-row">
                      {/* Batch */}
                      <td>
                        <span className="status-badge badge-confirmed" style={{ fontWeight: 600 }}>
                          {inv.batch || 'Batch 1'}
                        </span>
                      </td>

                      {/* Token */}
                      <td>
                        <span className="booking-ref-badge" title={inv.token}>
                          {inv.token.slice(0, 12)}...
                        </span>
                      </td>

                      {/* Recipient & Notes */}
                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary">
                            {inv.recipientName || inv.recipientEmail || 'General Student Link'}
                          </span>
                          {inv.recipientEmail && inv.recipientName && (
                            <span className="cell-secondary">{inv.recipientEmail}</span>
                          )}
                          {inv.notes && (
                            <span className="cell-secondary" style={{ fontStyle: 'italic' }}>
                              {inv.notes}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Usage Count Progress */}
                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary" style={{ fontWeight: 600 }}>
                            {currentUsed} / {maxAllowed} Used
                          </span>
                          <div style={{ height: '4px', background: '#e2e8f0', borderRadius: '2px', width: '90px', marginTop: '4px', overflow: 'hidden' }}>
                            <div
                              style={{
                                height: '100%',
                                background: currentUsed >= maxAllowed ? '#ef4444' : '#10b981',
                                width: `${percentUsed}%`,
                                transition: 'width 0.3s ease',
                              }}
                            />
                          </div>
                        </div>
                      </td>

                      {/* Status */}
                      <td>{renderStatusBadge(inv.status)}</td>

                      {/* Schedule & Validity */}
                      <td>
                        <div className="cell-stack">
                          <span className="cell-primary">
                            Created: {formatTimestamp(inv.createdAt)}
                          </span>
                          <span className="cell-secondary">
                            Expires: {formatTimestamp(inv.expiresAt)}
                          </span>
                        </div>
                      </td>

                      {/* Actions */}
                      <td style={{ textAlign: 'right' }}>
                        <div className="cell-actions">
                          <button
                            type="button"
                            className="admin-icon-btn"
                            title="Copy registration link"
                            onClick={() => copyToClipboard(link, inv.id)}
                          >
                            {copiedId === inv.id ? (
                              <Check size={14} style={{ color: 'var(--admin-accent)' }} />
                            ) : (
                              <Copy size={14} />
                            )}
                          </button>

                          {inv.status === 'active' && (
                            <button
                              type="button"
                              className="admin-icon-btn"
                              title="Revoke link"
                              onClick={() => handleRevoke(inv.id)}
                            >
                              <Ban size={14} />
                            </button>
                          )}

                          <button
                            type="button"
                            className="admin-icon-btn btn-delete"
                            title="Delete invitation"
                            onClick={() => handleDelete(inv.id)}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Unified Pagination */}
          {totalPages > 1 && (
            <div className="pagination-container">
              <div className="pagination-info">
                Showing <strong>{(currentPage - 1) * ITEMS_PER_PAGE + 1}</strong> to{' '}
                <strong>{Math.min(currentPage * ITEMS_PER_PAGE, filteredInvitations.length)}</strong> of{' '}
                <strong>{filteredInvitations.length}</strong> invitations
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
    </div>
  );
}
