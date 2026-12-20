import React from 'react';
import { Link } from 'react-router-dom';
import { ShieldAlert, LayoutDashboard, ArrowLeft } from 'lucide-react';

export default function NotFound() {
  return (
    <div className="admin-login-page" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div className="admin-login-card" style={{ textAlign: 'center', maxWidth: '480px' }}>
        <div style={{ display: 'inline-flex', padding: '1rem', borderRadius: '12px', background: 'rgba(239, 68, 68, 0.1)', color: '#ef4444', marginBottom: '1rem' }}>
          <ShieldAlert size={48} />
        </div>
        <h1 style={{ fontSize: '2.5rem', fontWeight: 800, margin: '0 0 0.5rem 0', color: 'var(--admin-text)' }}>
          404
        </h1>
        <h2 style={{ fontSize: '1.25rem', fontWeight: 700, margin: '0 0 0.75rem 0', color: 'var(--admin-text)' }}>
          Admin Page Not Found
        </h2>
        <p style={{ fontSize: '0.9rem', color: '#64748b', lineHeight: 1.5, marginBottom: '1.5rem' }}>
          The requested admin page does not exist or has been moved.
        </p>
        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'center' }}>
          <Link to="/admin" className="admin-btn admin-btn-primary">
            <LayoutDashboard size={16} />
            <span>Go to Dashboard</span>
          </Link>
          <Link to="/admin/login" className="admin-btn admin-btn-outline">
            <ArrowLeft size={16} />
            <span>Login</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
