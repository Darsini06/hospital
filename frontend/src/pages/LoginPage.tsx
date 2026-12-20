import React, { useState } from "react";
import { useAuth } from "../context/AuthContext";
import { useToast } from "../context/ToastContext";

export function LoginPage() {
  const { login } = useAuth();
  const { showToast } = useToast();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      const user = await login(identifier, password);
      showToast(`Welcome, ${user.fullName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign in failed");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-shell">
      <div className="login-card">
        <blockquote
          style={{
            margin: "0 0 22px",
            padding: "12px 14px",
            borderLeft: "3px solid var(--color-ruby-petals)",
            background: "var(--clinic-50)",
            borderRadius: "8px",
            fontSize: 13,
            fontStyle: "italic",
            color: "var(--clinic-900)",
            lineHeight: 1.5
          }}
        >
          &ldquo;Movement is medicine&mdash;restoring strength, mobility, and hope one session at a time.&rdquo;
        </blockquote>

        <div style={{ display: "flex", alignItems: "center", gap: 12, marginBottom: 26 }}>
          <div className="brand-logo">+</div>
          <div>
            <h1 style={{ margin: 0, fontSize: 19 }}>PhysioCare &amp; Hospital ERP</h1>
            <div style={{ fontSize: 12.5, color: "var(--muted)" }}>Staff Sign-In Portal</div>
          </div>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div className="form-field">
            <label htmlFor="loginIdentifier">Username or Email</label>
            <input
              id="loginIdentifier"
              type="text"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="Enter username or email"
              required
              autoFocus
            />
          </div>

          <div className="form-field">
            <label htmlFor="loginPassword">Password</label>
            <input
              id="loginPassword"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
          </div>

          {error && (
            <div style={{ fontSize: 12.5, color: "var(--red)", background: "var(--red-soft)", padding: "8px 10px", borderRadius: 7 }}>
              {error}
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ marginTop: 8, padding: "11px 16px" }}>
            {submitting ? "Signing In..." : "Sign In"}
          </button>
        </form>
      </div>
    </div>
  );
}
