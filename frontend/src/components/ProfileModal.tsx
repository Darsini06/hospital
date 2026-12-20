import { useEffect, useState } from "react";
import { useAuth } from "../context/AuthContext";
import { api, formatDateTime } from "../services/api";
import { Modal } from "./Modal";
import { StatusBadge } from "./StatusBadge";

interface ProfileModalProps {
  open: boolean;
  onClose: () => void;
  onLogout: () => void;
}

export function ProfileModal({ open, onClose, onLogout }: ProfileModalProps) {
  const { user } = useAuth();
  const [meta, setMeta] = useState<{ phone: string | null; lastLoginAt: string | null }>({
    phone: null,
    lastLoginAt: null
  });

  useEffect(() => {
    if (!open) return;
    api
      .get<{ phone: string | null; lastLoginAt: string | null }>("/auth/me")
      .then((d) => setMeta({ phone: d.phone, lastLoginAt: d.lastLoginAt }))
      .catch(() => {});
  }, [open]);

  if (!user) return null;

  const extraEntries = Object.entries(user.extraPermissions);
  const revokedEntries = Object.entries(user.revokedPermissions);

  return (
    <Modal open={open} title={`My Profile — ${user.fullName}`} onClose={onClose}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div className="card" style={{ padding: 14 }}>
          <div className="form-grid">
            <div><strong>Full Name:</strong> {user.fullName}</div>
            <div><strong>Username:</strong> <span className="mono">{user.username}</span></div>
            <div><strong>Employee Code:</strong> <span className="mono">{user.employeeCode}</span></div>
            <div><strong>Designation:</strong> {user.designation}</div>
            <div><strong>Department:</strong> {user.departmentName}</div>
            <div><strong>Assigned Role:</strong> <StatusBadge status={user.roleName} tone="badge-purple" /></div>
            <div><strong>Phone:</strong> {meta.phone || "—"}</div>
            <div><strong>Email:</strong> {user.email}</div>
            <div><strong>Last Login:</strong> {formatDateTime(meta.lastLoginAt)}</div>
          </div>
        </div>

        <div className="card" style={{ padding: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 8 }}>Effective Module Permissions</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {Object.entries(user.permissions).map(([mod, acts]) => (
              <span key={mod} className="badge badge-primary">
                {mod}: {acts.join(", ")}
              </span>
            ))}
          </div>
          {extraEntries.length > 0 && (
            <div style={{ marginTop: 10, fontSize: 12, color: "var(--green)" }}>
              <strong>Extra Overrides:</strong>{" "}
              {extraEntries.map(([m, a]) => `${m} (${a.join(", ")})`).join("; ")}
            </div>
          )}
          {revokedEntries.length > 0 && (
            <div style={{ marginTop: 4, fontSize: 12, color: "var(--red)" }}>
              <strong>Revoked Overrides:</strong>{" "}
              {revokedEntries.map(([m, a]) => `${m} (${a.join(", ")})`).join("; ")}
            </div>
          )}
        </div>

        <div className="form-actions">
          <button type="button" className="btn btn-outline" onClick={onLogout}>
            Logout
          </button>
        </div>
      </div>
    </Modal>
  );
}
