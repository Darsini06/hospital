import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Activity, Mail, Lock, Eye, EyeOff, AlertCircle, Loader2 } from 'lucide-react';
import { signIn } from '../../services/firebase/auth';
import { useAuth } from '../../hooks/useAuth';
import { getDefaultHomeRouteForUser } from '../../constants/permissions';

export default function AdminLogin() {
  const navigate = useNavigate();
  const { user, isAdmin, isLoading } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  // Already logged in — redirect to role's allowed home route
  useEffect(() => {
    if (!isLoading && user && isAdmin) {
      navigate(getDefaultHomeRouteForUser(user), { replace: true });
    }
  }, [user, isAdmin, isLoading, navigate]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);

    try {
      const res = await signIn(email, password);
      navigate(getDefaultHomeRouteForUser(res?.user), { replace: true });
    } catch (err) {
      setError(err?.message || 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isLoading) {
    return (
      <div className="admin-login-page">
        <div className="admin-auth-loading">
          <div className="admin-auth-spinner"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-login-page">
      <div className="admin-login-card">
        {/* Brand */}
        <div className="login-brand">
          <div className="login-brand-icon">
            <Activity size={28} />
          </div>
          <h1 className="login-title">Admin Portal</h1>
          <p className="login-subtitle">Dr. Abdul Physiotherapy Clinic</p>
        </div>

        {/* Error alert */}
        {error && (
          <div className="admin-alert admin-alert-error">
            <AlertCircle size={16} />
            <span>{error}</span>
          </div>
        )}

        {/* Login form */}
        <form className="login-form" onSubmit={handleSubmit} noValidate>
          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="admin-email">
              Admin Email Address
            </label>
            <div className="admin-input-icon-wrap">
              <Mail size={16} className="admin-input-icon" />
              <input
                id="admin-email"
                type="email"
                className="admin-form-input admin-input-with-icon"
                placeholder="admin@gmail.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                autoComplete="email"
              />
            </div>
          </div>

          <div className="admin-form-group">
            <label className="admin-form-label" htmlFor="admin-password">
              Password
            </label>
            <div className="admin-input-icon-wrap">
              <Lock size={16} className="admin-input-icon" />
              <input
                id="admin-password"
                type={showPassword ? 'text' : 'password'}
                className="admin-form-input admin-input-with-icon admin-input-with-icon-right"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                autoComplete="current-password"
              />
              <button
                type="button"
                className="admin-password-toggle"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            className="admin-btn admin-btn-primary admin-btn-full"
            disabled={submitting || !email || !password}
            style={{ marginTop: '0.5rem' }}
          >
            {submitting ? (
              <>
                <Loader2 size={16} className="admin-spinner-icon" />
                <span>Signing in...</span>
              </>
            ) : (
              <span>Sign In to Dashboard</span>
            )}
          </button>
        </form>

        <p className="login-secure-note">
          Clinic IAM Access · Default SuperAdmin: <code>admin@gmail.com</code>
        </p>
      </div>
    </div>
  );
}
