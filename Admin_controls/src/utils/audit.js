/**
 * Shared field-level audit diff & activity entry helpers for Leads and Consultations.
 */

export function getAuditTimeMs(val) {
  if (!val) return 0;
  if (val.toMillis) return val.toMillis();
  if (val.toDate) return val.toDate().getTime();
  const t = new Date(val).getTime();
  return isNaN(t) ? 0 : t;
}

export function formatAuditValue(key, value, formatters = {}) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return 'Empty';
  }
  if (typeof formatters[key] === 'function') {
    return formatters[key](value);
  }
  return String(value).trim();
}

export function computeAuditFieldChanges(before = {}, after = {}, trackedFields = [], formatters = {}) {
  const changes = [];
  for (const { key, label } of trackedFields) {
    if (!(key in after)) continue;
    const prevRaw = before[key] ?? '';
    const nextRaw = after[key] ?? '';
    const prevStr = String(prevRaw).trim();
    const nextStr = String(nextRaw).trim();
    if (prevStr !== nextStr) {
      changes.push({
        field: key,
        label,
        from: formatAuditValue(key, prevRaw, formatters),
        to: formatAuditValue(key, nextRaw, formatters),
      });
    }
  }
  return changes;
}

let localAuditCounter = 1000;

export function createAuditEntry({ action, actor, timestamp, changes = [], summary = '', auditCode = '' }) {
  localAuditCounter += 1;
  return {
    id: `audit-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    auditCode: auditCode || `AUD-${localAuditCounter}`,
    action,
    timestamp: timestamp || new Date().toISOString(),
    actorName: actor?.name || 'Admin',
    actorEmail: actor?.email || actor?.name || 'Admin',
    changes,
    summary,
  };
}
