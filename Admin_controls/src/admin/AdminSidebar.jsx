import React, { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  Stethoscope,
  GraduationCap,
  Send,
  ShieldCheck,
  ClipboardCheck,
  ScrollText,
  LogOut,
  X,
  Activity,
  Receipt,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  History,
} from 'lucide-react';
import { signOut } from '../services/firebase/auth';
import { useAuth } from '../hooks/useAuth';
import { canAccessStaffIam, getRoleLabel, IAM_ROLES } from '../constants/permissions';
import { getPendingApprovalsCount } from '../services/approvalService';

const NAV_ITEMS = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true, allRoles: true },
  { to: '/admin/crm', label: 'Patient Leads', icon: Users, permission: 'patient_leads.view' },
  { to: '/admin/consultation', label: 'Consultation', icon: Stethoscope, permission: 'consultations.view' },
  {
    key: 'billing',
    label: 'Billing',
    icon: Receipt,
    basePath: '/admin/billing',
    allRoles: true,
    children: [
      { to: '/admin/billing', label: 'Billing Dashboard', icon: LayoutDashboard, end: true },
      { to: '/admin/billing/new', label: 'New Bills', icon: FilePlus2 },
      { to: '/admin/billing/treatments', label: 'Treatment', icon: Stethoscope },
      { to: '/admin/billing/history', label: 'History', icon: History },
    ],
  },
  { to: '/admin/students', label: 'Students', icon: GraduationCap, roles: [IAM_ROLES.SUPER_ADMIN, IAM_ROLES.ADMIN] },
  { to: '/admin/invitations', label: 'Invitations', icon: Send, roles: [IAM_ROLES.SUPER_ADMIN, IAM_ROLES.ADMIN] },
  { to: '/admin/staff', label: 'Staff & IAM', icon: ShieldCheck, roles: [IAM_ROLES.SUPER_ADMIN, IAM_ROLES.ADMIN] },
  { to: '/admin/approvals', label: 'Approvals', seniorJuniorLabel: 'Requests', icon: ClipboardCheck, allRoles: true, showPendingBadge: true },
];

export default function AdminSidebar({ isOpen, onClose }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, role, hasPermission } = useAuth();
  const [pendingCount, setPendingCount] = useState(0);
  const isBillingActive = location.pathname.startsWith('/admin/billing');
  const [billingExpanded, setBillingExpanded] = useState(isBillingActive);

  useEffect(() => {
    if (isBillingActive) {
      setBillingExpanded(true);
    }
  }, [isBillingActive]);

  const isApprover = role === IAM_ROLES.SUPER_ADMIN || role === IAM_ROLES.ADMIN;

  useEffect(() => {
    let active = true;
    const refreshBadge = async () => {
      if (!user) return;
      try {
        const count = await getPendingApprovalsCount(user);
        if (active) setPendingCount(count);
      } catch {
        // ignore badge error
      }
    };
    refreshBadge();
    window.addEventListener('approvals-updated', refreshBadge);
    return () => {
      active = false;
      window.removeEventListener('approvals-updated', refreshBadge);
    };
  }, [user, location.pathname]);

  const visibleNavItems = NAV_ITEMS.filter((item) => {
    if (role === IAM_ROLES.SUPER_ADMIN) return true;
    if (item.allRoles) return true;
    if (item.to === '/admin/staff') return canAccessStaffIam(role);
    if (item.permission) return hasPermission(item.permission);
    if (item.roles) return item.roles.includes(role);
    return true;
  });

  const handleLogout = async () => {
    try {
      await signOut();
      navigate('/admin/login');
    } catch (err) {
      console.error('Logout failed:', err);
    }
  };

  return (
    <>
      {/* Mobile overlay — only show on small screens */}
      {isOpen && <div className="sidebar-overlay sidebar-overlay-mobile" onClick={onClose} />}

      <aside className={`admin-sidebar ${isOpen ? 'sidebar-open' : 'sidebar-closed'}`}>
        {/* Logo / Brand */}
        <div className="sidebar-brand">
          <div className="sidebar-brand-icon">
            <Activity size={20} />
          </div>
          <div className="sidebar-brand-text">
            <span className="sidebar-brand-name">Dr. Abdul</span>
            <span className="sidebar-brand-sub">
              {user?.staffCode ? `${user.staffCode} · ${getRoleLabel(role)}` : 'Admin Panel'}
            </span>
          </div>
          <button className="sidebar-close-btn" onClick={onClose} aria-label="Close sidebar">
            <X size={18} />
          </button>
        </div>

        {/* Navigation */}
        <nav className="sidebar-nav">
          {visibleNavItems.map((item) => {
            if (Array.isArray(item.children) && item.children.length > 0) {
              const ParentIcon = item.icon;
              return (
                <div key={item.key || item.label} className="sidebar-nav-group">
                  <button
                    type="button"
                    onClick={() => setBillingExpanded((prev) => !prev)}
                    className={`sidebar-nav-item sidebar-group-toggle ${isBillingActive ? 'sidebar-nav-item--active' : ''
                      }`}
                    aria-expanded={billingExpanded}
                  >
                    <ParentIcon size={18} />
                    <span style={{ flex: 1 }}>{item.label}</span>
                    {billingExpanded ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                  </button>

                  {billingExpanded && (
                    <div className="sidebar-subnav">
                      {item.children.map(({ to: childTo, label: childLabel, icon: ChildIcon, end: childEnd }) => (
                        <NavLink
                          key={childTo}
                          to={childTo}
                          end={childEnd}
                          className={({ isActive }) =>
                            `sidebar-subnav-item ${isActive ? 'sidebar-subnav-item--active' : ''}`
                          }
                          onClick={onClose}
                        >
                          <ChildIcon size={15} />
                          <span>{childLabel}</span>
                        </NavLink>
                      ))}
                    </div>
                  )}
                </div>
              );
            }

            const { to, label, seniorJuniorLabel, icon: Icon, end, showPendingBadge } = item;
            const displayLabel = !isApprover && seniorJuniorLabel ? seniorJuniorLabel : label;
            return (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  `sidebar-nav-item ${isActive ? 'sidebar-nav-item--active' : ''}`
                }
                onClick={onClose}
              >
                <Icon size={18} />
                <span style={{ flex: 1 }}>{displayLabel}</span>
                {showPendingBadge && pendingCount > 0 && (
                  <span
                    style={{
                      background: isApprover ? '#dc2626' : '#f59e0b',
                      color: '#fff',
                      fontSize: '0.68rem',
                      fontWeight: 800,
                      padding: '0.1rem 0.42rem',
                      borderRadius: '999px',
                      lineHeight: 1.3,
                    }}
                  >
                    {pendingCount}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        {/* Footer: Log directly above Sign Out */}
        <div className="sidebar-footer">
          <NavLink
            to="/admin/logs"
            className={({ isActive }) =>
              `sidebar-nav-item ${isActive ? 'sidebar-nav-item--active' : ''}`
            }
            onClick={onClose}
            style={{ marginBottom: '0.45rem' }}
          >
            <ScrollText size={18} />
            <span>Log</span>
          </NavLink>
          <button className="sidebar-logout-btn" onClick={handleLogout}>
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>
    </>
  );
}
