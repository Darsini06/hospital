import React, { useState, useEffect } from 'react';
import { Outlet } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import AdminSidebar from './AdminSidebar';
import { useAuth } from '../hooks/useAuth';

export default function AdminLayout() {
  // On desktop (≥900px) sidebar is open by default; on mobile it's closed
  const isDesktop = () => window.innerWidth >= 900;
  const [sidebarOpen, setSidebarOpen] = useState(isDesktop);
  const { user } = useAuth();

  // Keep sidebar open on resize to desktop, close on shrink to mobile
  useEffect(() => {
    const onResize = () => {
      if (window.innerWidth >= 900) setSidebarOpen(true);
      else setSidebarOpen(false);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const toggleSidebar = () => setSidebarOpen((prev) => !prev);

  return (
    <div className="admin-layout">
      <AdminSidebar
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
      />

      <div className="admin-main">
        {/* Top header bar */}
        <header className="admin-topbar">
          {/* Toggle works on ALL screen sizes — open and close */}
          <button
            className="admin-menu-toggle"
            onClick={toggleSidebar}
            aria-label={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
            title={sidebarOpen ? 'Close sidebar' : 'Open sidebar'}
          >
            {sidebarOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <div className="admin-topbar-right">
            <div className="admin-user-badge">
              <div className="admin-user-avatar">
                {user?.email?.charAt(0)?.toUpperCase() || 'A'}
              </div>
              <span className="admin-user-email">{user?.email || 'Admin'}</span>
            </div>
          </div>
        </header>

        {/* Page content rendered here */}
        <main className="admin-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
