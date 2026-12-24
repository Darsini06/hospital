import { ChevronDown, ChevronRight, LogOut, Menu, Plus } from "lucide-react";
import React, { useState } from "react";
import {
  ALL_NAV_ITEMS,
  DASHBOARD_NAV,
  NAV_GROUPS,
  canAccessNavPage,
  type PageId
} from "../config/navigation";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";
import { ProfileModal } from "./ProfileModal";
import { StatusBadge } from "./StatusBadge";

interface LayoutProps {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  children: React.ReactNode;
}

export function Layout({ activePage, onNavigate, children }: LayoutProps) {
  const { user, can, logout } = useAuth();
  const { showToast } = useToast();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string>>(() => new Set(["grp-physio"]));

  if (!user) return null;

  const canAccess = (perm: string, id: PageId) =>
    canAccessNavPage(id, perm, can, user.hierarchy?.tier);

  const toggleGroup = (id: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelect = (id: PageId, allowed: boolean) => {
    if (!allowed) {
      showToast(`Access denied for role ${user.roleName}`);
      return;
    }
    onNavigate(id);
    setSidebarOpen(false);
  };

  const handleLogout = async () => {
    setProfileOpen(false);
    await logout();
    showToast("Signed out");
  };

  const currentMeta = ALL_NAV_ITEMS.find((i) => i.id === activePage) ?? DASHBOARD_NAV;
  const dashboardLabel = user.hierarchy?.dashboardTitle || DASHBOARD_NAV.label;
  const pageTitle = activePage === "dashboard" ? dashboardLabel : currentMeta.label;
  const initials = user.fullName
    .replace(/^Dr\.\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join("") || "U";
  const hasExtra = Object.keys(user.extraPermissions).length > 0;
  const dashAllowed = canAccess(DASHBOARD_NAV.perm, DASHBOARD_NAV.id);

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? "open" : ""}`}>
        <div className="brand">
          <div className="brand-logo">
            <Plus size={20} />
          </div>
          <div>
            <div className="brand-title">PhysioCare ERP</div>
            <div className="brand-sub">Clinic &amp; Hospital Management</div>
          </div>
        </div>

        <nav className="nav-list">
          {dashAllowed && (
            <button
              type="button"
              className={`nav-standalone ${activePage === "dashboard" ? "active" : ""}`}
              onClick={() => handleSelect("dashboard", true)}
            >
              <span>{dashboardLabel}</span>
            </button>
          )}

          <div className="nav-divider" />

          {NAV_GROUPS.map((group) => {
            const visibleItems = group.items.filter((item) => canAccess(item.perm, item.id));
            if (visibleItems.length === 0) return null;
            const hasActive = visibleItems.some((i) => i.id === activePage);
            const isOpen = openGroups.has(group.id) || hasActive;
            return (
              <div key={group.id} className="nav-group">
                <button
                  type="button"
                  className={`nav-parent ${hasActive ? "has-active" : ""}`}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span>{group.title}</span>
                  {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
                {isOpen && (
                  <div className="nav-sublist">
                    {visibleItems.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className={`nav-btn ${activePage === item.id ? "active" : ""}`}
                        onClick={() => handleSelect(item.id, true)}
                      >
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="profile-card-btn"
            onClick={() => setProfileOpen(true)}
            title="View My Profile"
          >
            <div className="profile-avatar">{initials}</div>
            <div className="profile-info">
              <div className="profile-name">{user.fullName}</div>
              <div className="profile-role">
                {hasExtra ? `${user.roleName} + Extra Access` : user.designation}
              </div>
            </div>
            <span style={{ fontSize: 10.5, color: "var(--admin-accent)", fontWeight: 700 }}>Profile</span>
          </button>
          <button type="button" className="btn btn-logout btn-sm" onClick={() => void handleLogout()}>
            <LogOut size={14} /> Logout
          </button>
        </div>
      </aside>

      <div className="main-wrap">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="btn btn-outline btn-sm mobile-only"
              onClick={() => setSidebarOpen((o) => !o)}
            >
              <Menu size={16} /> Menu
            </button>
            <div>
              <h1 className="page-title">{pageTitle}</h1>
              <p className="page-subtitle">{currentMeta.sub}</p>
            </div>
          </div>

          <div className="action-group" style={{ alignItems: "center" }}>
            <span style={{ fontSize: 12.5, color: "var(--muted)" }}>
              {user.departmentName} • {user.hierarchy?.title ?? user.designation}
            </span>
            <StatusBadge
              status={hasExtra ? `${user.roleName} + Override` : user.roleName}
              tone="badge-primary"
            />
          </div>
        </header>

        <main className="content">{children}</main>
      </div>

      <ProfileModal open={profileOpen} onClose={() => setProfileOpen(false)} onLogout={() => void handleLogout()} />
    </div>
  );
}
