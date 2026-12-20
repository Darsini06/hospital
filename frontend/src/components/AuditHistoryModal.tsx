import { useState } from "react";
import { api, formatDateTime } from "../services/api";
import type { LastActivitySummary } from "../types/erp";
import { Modal } from "./Modal";
import { StatusBadge } from "./StatusBadge";

interface EntityAuditEvent {
  event_id: string;
  actor_name: string;
  actor_role: string;
  action: string;
  changed_fields: string[];
  old_values: Record<string, unknown> | null;
  new_values: Record<string, unknown> | null;
  timestamp: string;
}

export function LastUpdatedCell({
  activity,
  onClick
}: {
  activity?: LastActivitySummary | null;
  onClick: () => void;
}) {
  if (!activity) {
    return (
      <button type="button" className="audit-link" onClick={onClick} title="Click to view full change history">
        <span style={{ fontSize: 12, color: "var(--muted)" }}>View History</span>
      </button>
    );
  }
  return (
    <button type="button" className="audit-link" onClick={onClick} title="Click to view all updates">
      <div className="audit-actor" style={{ fontSize: 12.5, fontWeight: 600 }}>
        {activity.actor_name}{" "}
        <span style={{ fontSize: 11, color: "var(--muted)", fontWeight: 400 }}>({activity.actor_role})</span>
      </div>
      <div style={{ fontSize: 11, color: "var(--muted)" }}>
        {activity.action} • {formatDateTime(activity.timestamp)}
      </div>
    </button>
  );
}

export function useEntityAuditHistory() {
  const [auditState, setAuditState] = useState<{
    title: string;
    loading: boolean;
    items: EntityAuditEvent[];
  } | null>(null);

  const openAuditHistory = async (entityType: string, entityId: string, label: string) => {
    setAuditState({ title: label, loading: true, items: [] });
    try {
      const res = await api.get<{ items: EntityAuditEvent[] }>(
        `/audit/entity/${encodeURIComponent(entityType)}/${encodeURIComponent(entityId)}`
      );
      setAuditState({ title: label, loading: false, items: res.items });
    } catch {
      setAuditState({ title: label, loading: false, items: [] });
    }
  };

  const closeAuditHistory = () => setAuditState(null);

  return { auditState, openAuditHistory, closeAuditHistory };
}

export function AuditHistoryModal({
  auditState,
  onClose
}: {
  auditState: { title: string; loading: boolean; items: EntityAuditEvent[] } | null;
  onClose: () => void;
}) {
  return (
    <Modal
      open={Boolean(auditState)}
      title={auditState ? `Change History — ${auditState.title}` : ""}
      onClose={onClose}
    >
      {auditState && (
        <div>
          {auditState.loading ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>Loading change history...</p>
          ) : auditState.items.length === 0 ? (
            <p style={{ color: "var(--muted)", margin: 0 }}>No detailed audit log entries recorded for this item yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Who Updated</th>
                    <th>Action</th>
                    <th>What Changed</th>
                    <th>When</th>
                  </tr>
                </thead>
                <tbody>
                  {auditState.items.map((e) => (
                    <tr key={e.event_id}>
                      <td>
                        <strong>{e.actor_name}</strong>{" "}
                        <StatusBadge status={e.actor_role} tone="badge-purple" />
                      </td>
                      <td>
                        <StatusBadge status={e.action} tone="badge-blue" />
                      </td>
                      <td className="mono" style={{ fontSize: 11.5 }}>
                        <div><strong>Fields:</strong> {e.changed_fields.join(", ") || "—"}</div>
                        {e.old_values && <div><strong>Old:</strong> {JSON.stringify(e.old_values)}</div>}
                        {e.new_values && <div><strong>New:</strong> {JSON.stringify(e.new_values)}</div>}
                      </td>
                      <td style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {formatDateTime(e.timestamp)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
