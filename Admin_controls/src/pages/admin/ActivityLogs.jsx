import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Clock,
  Inbox,
  Loader2,
  RefreshCw,
  ScrollText,
  Search,
  Shield,
  UserCheck,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { getScopedActivityLogs } from '../../services/auditLogService';
import { getRoleLabel, IAM_ROLES } from '../../constants/permissions';
import { formatActorDisplay } from '../../services/crmService';
import { formatDateTime } from '../../utils/date';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ENTITY_LABELS = {
  patient_lead: 'Patient Lead',
  consultation: 'Consultation',
  staff_profile: 'Staff & IAM',
  auth_session: 'Login Session',
};

export default function ActivityLogs() {
  const { user, role } = useAuth();
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [search, setSearch] = useState('');
  const [entityFilter, setEntityFilter] = useState('ALL');

  const fetchLogs = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getScopedActivityLogs(user);
      setLogs(data);
    } catch (err) {
      console.error('Failed to fetch activity logs:', err);
      setError(err.message || 'Unable to load activity logs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) fetchLogs();
  }, [user]);

  const filteredLogs = useMemo(() => {
    return logs.filter((item) => {
      if (entityFilter !== 'ALL' && item.entityType !== entityFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const fields = [
          item.auditCode,
          item.entityCode,
          item.entityName,
          item.action,
          item.summary,
          item.actorEmail,
          item.actorName,
          getRoleLabel(item.actorRole),
        ];
        if (!fields.some((v) => String(v || '').toLowerCase().includes(q))) {
          return false;
        }
      }
      return true;
    });
  }, [logs, entityFilter, search]);

  const scopeDescription =
    role === IAM_ROLES.SUPER_ADMIN
      ? 'SuperAdmin Scope: All actions across SuperAdmins, Admins, Senior & Junior roles.'
      : role === IAM_ROLES.ADMIN
        ? 'Admin Scope: All actions across Admins, Senior & Junior roles (excluding SuperAdmin logs).'
        : `${getRoleLabel(role)} Scope: Showing only your own personal activity logs.`;

  return (
    <div className="admin-page admin-page-wide">
      <div className="admin-page-header" style={{ marginBottom: '1.15rem' }}>
        <div>
          <h1 className="admin-page-title">Activity Log</h1>
          <p className="admin-page-subtitle">
            Complete Audit Trail · {filteredLogs.length} record{filteredLogs.length === 1 ? '' : 's'} · Signed in as{' '}
            <strong>{user?.email}</strong> ({getRoleLabel(role)})
          </p>
        </div>

        <div className="crm-header-actions">
          <button
            type="button"
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={fetchLogs}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Role Scope Banner */}
      <div
        className="crm-toolbar-card"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: '0.85rem',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '0.6rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.83rem', color: '#334155' }}>
            <Shield size={17} style={{ color: 'var(--admin-accent)', flexShrink: 0 }} />
            <span>{scopeDescription}</span>
          </div>
          <span className="booking-ref-badge">{getRoleLabel(role)}</span>
        </div>

        <div className="crm-filter-grid" style={{ gridTemplateColumns: '2fr 1fr' }}>
          <div className="bookings-search-wrap">
            <Search size={15} className="bookings-search-icon" />
            <input
              type="text"
              className="bookings-search-input"
              placeholder="Search audit ID, CRM/CON/ADM code, admin email, action, or summary..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="bookings-filter-select"
            value={entityFilter}
            onChange={(e) => setEntityFilter(e.target.value)}
          >
            <option value="ALL">Module: All</option>
            <option value="patient_lead">Patient Leads</option>
            <option value="consultation">Consultation</option>
            <option value="staff_profile">Staff &amp; IAM</option>
            <option value="auth_session">Login Sessions</option>
          </select>
        </div>
      </div>

      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={28} className="admin-spinner-icon" />
          <p>Loading audit activity logs...</p>
        </div>
      )}

      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && filteredLogs.length === 0 && (
        <div className="admin-empty-state">
          <Inbox size={38} />
          <h3>No audit logs found</h3>
          <p>Actions performed within your role scope will appear here automatically.</p>
        </div>
      )}

      {!loading && !error && filteredLogs.length > 0 && (
        <div className="crm-desktop-table-wrap" style={{ display: 'block' }}>
          <table className="bookings-table crm-table">
            <thead>
              <tr>
                <th>Audit ID &amp; Date/Time</th>
                <th>Performed By (Role)</th>
                <th>Module &amp; Target ID</th>
                <th>Action</th>
                <th>Details &amp; Field Changes</th>
              </tr>
            </thead>
            <tbody>
              {filteredLogs.map((item) => {
                const changes = Array.isArray(item.changes) ? item.changes : [];
                return (
                  <tr key={item.id} className="bookings-table-row">
                    <td>
                      <div className="cell-stack">
                        <span className="booking-ref-badge">{item.auditCode || 'AUD'}</span>
                        <span
                          className="cell-secondary"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <Clock size={11} />
                          {item.timestamp ? formatDateTime(item.timestamp) : '—'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span
                          className="cell-primary"
                          style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}
                        >
                          <UserCheck size={12} style={{ color: 'var(--admin-accent)' }} />
                          {formatActorDisplay(item.actorName, item.actorEmail)}
                        </span>
                        <span className="cell-secondary">
                          {item.actorRole ? getRoleLabel(item.actorRole) : 'Staff'}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">
                          {ENTITY_LABELS[item.entityType] || item.entityType}
                        </span>
                        <span className="cell-secondary">
                          {item.entityCode || '—'}
                          {item.entityName ? ` · ${item.entityName}` : ''}
                        </span>
                      </div>
                    </td>
                    <td>
                      <span className="status-badge crm-badge-followup">
                        <ScrollText size={11} style={{ marginRight: 4 }} />
                        {item.action}
                      </span>
                    </td>
                    <td>
                      <div className="cell-stack" style={{ gap: '0.3rem' }}>
                        {item.summary && <span className="cell-primary">{item.summary}</span>}
                        {changes.length > 0 && (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
                            {changes.map((chg, idx) => (
                              <span key={idx} className="cell-secondary">
                                <strong>{chg.label}:</strong> {chg.from} → <strong>{chg.to}</strong>
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
