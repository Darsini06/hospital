import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  Shield,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  getPermissionCatalog,
  getStaffDirectory,
  getStaffMode,
  createStaffAccount,
  updateStaffPermissionsAndStatus,
} from '../../services/iamService';
import {
  canAccessStaffIam,
  getAllowedCatalogForRole,
  getCreatableRolesForActor,
  getDefaultPermissionsForRole,
  getRoleLabel,
  IAM_ROLES,
  MODULE_LABELS,
} from '../../constants/permissions';
import '../../styles/adminCrm.css';
import '../../styles/adminStudents.css';

const ROLE_BADGE_STYLES = {
  [IAM_ROLES.SUPER_ADMIN]: { bg: '#fae8ff', color: '#86198f', border: '#f0abfc' },
  [IAM_ROLES.ADMIN]: { bg: '#dbeafe', color: '#1e40af', border: '#93c5fd' },
  [IAM_ROLES.SENIOR_PATIENT_LEAD]: { bg: '#fef3c7', color: '#92400e', border: '#fcd34d' },
  [IAM_ROLES.JUNIOR_PATIENT_LEAD]: { bg: '#dcfce7', color: '#166534', border: '#86efac' },
  [IAM_ROLES.SENIOR_CONSULTATION]: { bg: '#e0e7ff', color: '#3730a3', border: '#a5b4fc' },
  [IAM_ROLES.JUNIOR_CONSULTATION]: { bg: '#ccfbf1', color: '#115e59', border: '#5eead4' },
};

export default function StaffIam() {
  const { user, role } = useAuth();
  const mode = getStaffMode();

  const [staffList, setStaffList] = useState([]);
  const [catalog, setCatalog] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notification, setNotification] = useState(null);

  const [modalMode, setModalMode] = useState(null); // 'create' | 'edit' | null
  const [editingStaff, setEditingStaff] = useState(null);
  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    password: '',
    role: IAM_ROLES.JUNIOR_PATIENT_LEAD,
    permissions: [],
  });
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');

  const isSuperAdmin = role === IAM_ROLES.SUPER_ADMIN;
  const canManageIam = canAccessStaffIam(role);
  const creatableRoles = useMemo(() => getCreatableRolesForActor(role), [role]);

  const showNotification = (msg, type = 'success') => {
    setNotification({ msg, type });
    setTimeout(() => setNotification(null), 4000);
  };

  const loadIamData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [perms, staff] = await Promise.all([
        getPermissionCatalog(),
        getStaffDirectory(),
      ]);
      setCatalog(perms);
      setStaffList(staff);
    } catch (err) {
      console.error('Failed to load IAM directory:', err);
      setError(err.message || 'Unable to load Staff & IAM directory.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadIamData();
  }, []);

  // Dynamically show ONLY the actions valid for the currently selected role in the modal
  const activeRoleCatalog = useMemo(
    () => getAllowedCatalogForRole(formData.role, catalog),
    [formData.role, catalog]
  );

  const groupedPermissions = useMemo(() => {
    const groups = {};
    for (const p of activeRoleCatalog) {
      if (!groups[p.module]) groups[p.module] = [];
      groups[p.module].push(p);
    }
    return Object.entries(groups);
  }, [activeRoleCatalog]);

  const handleOpenCreate = () => {
    const defaultRole = creatableRoles[creatableRoles.length - 1] || IAM_ROLES.JUNIOR_PATIENT_LEAD;
    setEditingStaff(null);
    setModalError('');
    setFormData({
      fullName: '',
      email: '',
      password: '',
      role: defaultRole,
      permissions: getDefaultPermissionsForRole(defaultRole, catalog),
    });
    setModalMode('create');
  };

  const handleRoleChange = (nextRole) => {
    setFormData((prev) => ({
      ...prev,
      role: nextRole,
      permissions: getDefaultPermissionsForRole(nextRole, catalog),
    }));
  };

  const handleOpenEdit = (staff) => {
    const allowedSet = new Set(
      getAllowedCatalogForRole(staff.role, catalog).map((p) => p.code)
    );
    setEditingStaff(staff);
    setModalError('');
    setFormData({
      fullName: staff.fullName || '',
      email: staff.email || '',
      password: '',
      role: staff.role,
      permissions: (staff.permissions || []).filter((c) => allowedSet.has(c)),
    });
    setModalMode('edit');
  };

  const togglePermission = (code) => {
    setFormData((prev) => {
      const exists = prev.permissions.includes(code);
      return {
        ...prev,
        permissions: exists
          ? prev.permissions.filter((c) => c !== code)
          : [...prev.permissions, code],
      };
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setModalError('');
    setSaving(true);
    try {
      if (modalMode === 'create') {
        const res = await createStaffAccount({
          email: formData.email,
          password: formData.password,
          fullName: formData.fullName,
          role: formData.role,
          permissions: formData.permissions,
        });
        if (res?.pendingApproval) {
          showNotification(
            `Staff request ${res.request?.requestCode || ''} for "${formData.fullName}" submitted to SuperAdmin Approvals.`
          );
        } else {
          showNotification(
            `Created ${getRoleLabel(res.profile?.role || formData.role)} "${formData.fullName}" (${res.profile?.staffCode || res.profile?.staff_code || 'ADM'}).`
          );
        }
      } else if (modalMode === 'edit' && editingStaff) {
        await updateStaffPermissionsAndStatus(editingStaff.id, {
          permissions: formData.permissions,
        });
        showNotification(`Updated permissions for "${editingStaff.fullName}".`);
      }
      setModalMode(null);
      setEditingStaff(null);
      loadIamData();
    } catch (err) {
      setModalError(err.message || 'Failed to save staff account.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (staff) => {
    try {
      await updateStaffPermissionsAndStatus(staff.id, { isActive: !staff.isActive });
      showNotification(
        `${staff.fullName} (${staff.staffCode}) ${staff.isActive ? 'deactivated' : 'activated'}.`
      );
      loadIamData();
    } catch (err) {
      showNotification(err.message || 'Action not allowed.', 'error');
    }
  };

  if (!canManageIam) {
    return (
      <div className="admin-page admin-page-wide">
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={18} />
          <span>Access denied: only SuperAdmin and Admin accounts can access Staff &amp; IAM Roles.</span>
        </div>
      </div>
    );
  }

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
          <h1 className="admin-page-title">Staff &amp; IAM Roles</h1>
          <p className="admin-page-subtitle">
            Role-Based Access Control · Signed in as{' '}
            <strong>{user?.staffCode || 'ADM-1001'}</strong> ({getRoleLabel(role)}) ·{' '}
            {mode === 'supabase' ? 'Supabase Auth + RLS Active' : 'Local IAM Mode'}
          </p>
        </div>

        <div className="crm-header-actions">
          <button
            type="button"
            className="admin-btn admin-btn-outline admin-btn-sm"
            onClick={loadIamData}
          >
            <RefreshCw size={14} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            className="admin-btn admin-btn-primary"
            onClick={handleOpenCreate}
          >
            <UserPlus size={16} />
            <span>Add Staff Account</span>
          </button>
        </div>
      </div>

      {/* Hierarchy Info Strip */}
      <div
        className="crm-toolbar-card"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: '0.85rem',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', fontSize: '0.84rem', color: '#334155' }}>
          <ShieldCheck size={18} style={{ color: 'var(--admin-accent)', flexShrink: 0 }} />
          <span>
            {isSuperAdmin
              ? 'SuperAdmin View: All staff accounts (SuperAdmins, Admins, Senior & Junior roles) are activated immediately and shown here.'
              : 'Admin View: Adding a new Admin, Senior, or Junior account sends a request to SuperAdmin in the Approvals queue before activation.'}
          </span>
        </div>
        <span className="booking-ref-badge">
          {staffList.length} Visible Account{staffList.length === 1 ? '' : 's'}
        </span>
      </div>

      {loading && (
        <div className="admin-loading-state">
          <Loader2 size={28} className="admin-spinner-icon" />
          <p>Loading IAM staff directory...</p>
        </div>
      )}

      {!loading && error && (
        <div className="admin-alert admin-alert-error">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {!loading && !error && (
        <div className="crm-desktop-table-wrap" style={{ display: 'block' }}>
          <table className="bookings-table crm-table">
            <thead>
              <tr>
                <th>Staff ID</th>
                <th>Name &amp; Login Email</th>
                <th>IAM Role</th>
                <th>Created By</th>
                <th>Allowed Actions</th>
                <th>Status</th>
                <th style={{ textAlign: 'right' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {staffList.map((s) => {
                const badge = ROLE_BADGE_STYLES[s.role] || {
                  bg: '#f1f5f9',
                  color: '#334155',
                  border: '#cbd5e1',
                };
                const canManageThisRow =
                  s.id !== user?.uid &&
                  (isSuperAdmin || s.role !== IAM_ROLES.SUPER_ADMIN);

                return (
                  <tr key={s.id} className="bookings-table-row">
                    <td>
                      <span className="booking-ref-badge">{s.staffCode}</span>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{s.fullName}</span>
                        <span className="cell-secondary">{s.email}</span>
                      </div>
                    </td>
                    <td>
                      <span
                        style={{
                          fontSize: '0.72rem',
                          fontWeight: 700,
                          padding: '3px 9px',
                          borderRadius: '999px',
                          background: badge.bg,
                          color: badge.color,
                          border: `1px solid ${badge.border}`,
                        }}
                      >
                        {getRoleLabel(s.role)}
                      </span>
                    </td>
                    <td>
                      <div className="cell-stack">
                        <span className="cell-primary">{s.createdByCode || 'SYSTEM'}</span>
                        <span className="cell-secondary">{s.createdByEmail || 'Initial Setup'}</span>
                      </div>
                    </td>
                    <td>
                      {s.role === IAM_ROLES.SUPER_ADMIN ? (
                        <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#86198f' }}>
                          All Actions (Full Access)
                        </span>
                      ) : (
                        <div className="cell-stack">
                          <span className="cell-primary">
                            {(s.permissions || []).length} action(s) enabled
                          </span>
                          <span className="cell-secondary">
                            {(s.permissions || []).slice(0, 3).join(', ')}
                            {(s.permissions || []).length > 3
                              ? ` +${s.permissions.length - 3} more`
                              : ''}
                          </span>
                        </div>
                      )}
                    </td>
                    <td>
                      <span
                        className={`status-badge ${
                          s.isActive ? 'crm-badge-converted' : 'crm-badge-lost'
                        }`}
                      >
                        {s.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div className="cell-actions">
                        {canManageThisRow ? (
                          <>
                            {s.role !== IAM_ROLES.SUPER_ADMIN && (
                              <button
                                type="button"
                                className="admin-btn admin-btn-outline admin-btn-sm"
                                onClick={() => handleOpenEdit(s)}
                                title="Edit Role Permissions"
                              >
                                <KeyRound size={13} /> Actions
                              </button>
                            )}
                            <button
                              type="button"
                              className="admin-btn admin-btn-outline admin-btn-sm"
                              onClick={() => handleToggleActive(s)}
                            >
                              {s.isActive ? 'Disable' : 'Enable'}
                            </button>
                          </>
                        ) : (
                          <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                            {s.id === user?.uid ? 'Current User' : 'Protected'}
                          </span>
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

      {/* Create / Edit Staff & Role-Specific Permissions Modal */}
      {modalMode && (
        <div
          className="admin-modal-overlay"
          onClick={() => {
            setModalMode(null);
            setEditingStaff(null);
          }}
        >
          <div className="crm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="admin-modal-header">
              <div>
                <h2 style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                  <Shield size={18} style={{ color: 'var(--admin-accent)' }} />
                  <span>
                    {modalMode === 'create'
                      ? 'Create Staff Account & Role Actions'
                      : `Manage Actions — ${editingStaff?.fullName} (${getRoleLabel(editingStaff?.role)})`}
                  </span>
                </h2>
              </div>
              <button
                type="button"
                className="admin-icon-btn"
                onClick={() => {
                  setModalMode(null);
                  setEditingStaff(null);
                }}
              >
                <X size={15} />
              </button>
            </div>

            <form onSubmit={handleSubmit}>
              <div className="crm-modal-body">
                {modalError && (
                  <div className="admin-alert admin-alert-error" style={{ marginBottom: '1rem' }}>
                    <AlertCircle size={16} />
                    <span>{modalError}</span>
                  </div>
                )}

                {modalMode === 'create' && (
                  <div className="admin-form-section">
                    <div className="admin-form-section-title">Login &amp; IAM Role</div>
                    <div className="admin-form-grid">
                      <div className="admin-field-group">
                        <label className="admin-field-label">Full Name *</label>
                        <input
                          type="text"
                          className="admin-field-input"
                          placeholder="e.g. Karthik (Reception)"
                          value={formData.fullName}
                          onChange={(e) =>
                            setFormData((p) => ({ ...p, fullName: e.target.value }))
                          }
                          required
                        />
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label">Login Email *</label>
                        <input
                          type="email"
                          className="admin-field-input"
                          placeholder="e.g. reception@drabdul.com"
                          value={formData.email}
                          onChange={(e) =>
                            setFormData((p) => ({ ...p, email: e.target.value }))
                          }
                          required
                        />
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label">Password * (min 6 chars)</label>
                        <input
                          type="password"
                          className="admin-field-input"
                          placeholder="Enter login password"
                          value={formData.password}
                          onChange={(e) =>
                            setFormData((p) => ({ ...p, password: e.target.value }))
                          }
                          required
                        />
                      </div>

                      <div className="admin-field-group">
                        <label className="admin-field-label">IAM Role *</label>
                        <select
                          className="admin-field-select"
                          value={formData.role}
                          onChange={(e) => handleRoleChange(e.target.value)}
                        >
                          {creatableRoles.map((r) => (
                            <option key={r} value={r}>
                              {getRoleLabel(r)}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                <div className="admin-form-section" style={{ marginBottom: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: '0.5rem',
                      marginBottom: '0.65rem',
                    }}
                  >
                    <div className="admin-form-section-title" style={{ margin: 0 }}>
                      Allowed Actions for {getRoleLabel(formData.role)}
                    </div>
                    {formData.role !== IAM_ROLES.SUPER_ADMIN && (
                      <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="admin-btn admin-btn-outline admin-btn-sm"
                          onClick={() =>
                            setFormData((p) => ({
                              ...p,
                              permissions: activeRoleCatalog.map((c) => c.code),
                            }))
                          }
                        >
                          Select All ({activeRoleCatalog.length})
                        </button>
                        <button
                          type="button"
                          className="admin-btn admin-btn-outline admin-btn-sm"
                          onClick={() => setFormData((p) => ({ ...p, permissions: [] }))}
                        >
                          Clear
                        </button>
                      </div>
                    )}
                  </div>

                  {formData.role === IAM_ROLES.SUPER_ADMIN ? (
                    <div
                      className="admin-alert"
                      style={{
                        background: '#fae8ff',
                        color: '#86198f',
                        border: '1px solid #f0abfc',
                      }}
                    >
                      <UserCheck size={16} />
                      <span>
                        SuperAdmin automatically selects and grants all {catalog.length} actions across Dashboard, Patient Leads, Consultation, and Staff &amp; IAM.
                      </span>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      {groupedPermissions.map(([moduleKey, items]) => (
                        <div
                          key={moduleKey}
                          style={{
                            border: '1px solid #e2e8f0',
                            borderRadius: '8px',
                            padding: '0.75rem 0.9rem',
                            background: '#f8fafc',
                          }}
                        >
                          <div
                            style={{
                              fontSize: '0.74rem',
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              color: '#334155',
                              marginBottom: '0.5rem',
                            }}
                          >
                            {MODULE_LABELS[moduleKey] || moduleKey} ({items.length} actions for this role)
                          </div>
                          <div
                            style={{
                              display: 'grid',
                              gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
                              gap: '0.45rem',
                            }}
                          >
                            {items.map((perm) => {
                              const checked = formData.permissions.includes(perm.code);
                              return (
                                <label
                                  key={perm.code}
                                  style={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: '0.45rem',
                                    fontSize: '0.8rem',
                                    color: '#0f172a',
                                    cursor: 'pointer',
                                    background: '#ffffff',
                                    border: `1px solid ${checked ? 'var(--admin-accent)' : '#e2e8f0'}`,
                                    borderRadius: '6px',
                                    padding: '0.4rem 0.55rem',
                                  }}
                                >
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => togglePermission(perm.code)}
                                  />
                                  <span>
                                    {perm.label}{' '}
                                    <small style={{ color: '#64748b' }}>({perm.permCode})</small>
                                  </span>
                                </label>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="admin-modal-footer">
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    setModalMode(null);
                    setEditingStaff(null);
                  }}
                  disabled={saving}
                >
                  Cancel
                </button>
                <button type="submit" className="admin-btn admin-btn-primary" disabled={saving}>
                  {saving
                    ? 'Saving...'
                    : modalMode === 'create'
                      ? 'Create Staff Account'
                      : 'Save Actions'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
