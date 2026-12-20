// Pure formatting and date helpers for Clinic Billing

export function formatINR(value) {
  const num = Number(value) || 0;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(num);
}

export function sanitizePhoneInput(value) {
  return String(value || '')
    .replace(/\D/g, '')
    .slice(0, 10);
}

export function toDateObject(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  if (typeof value?.toDate === 'function') return value.toDate();
  if (typeof value?.seconds === 'number') return new Date(value.seconds * 1000);
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatBillDateTime(value) {
  const d = toDateObject(value);
  if (!d) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatDateOnly(value) {
  const d = toDateObject(value);
  if (!d) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getLocalDateTimeInputDefault() {
  const now = new Date();
  const offsetMs = now.getTimezoneOffset() * 60000;
  return new Date(now.getTime() - offsetMs).toISOString().slice(0, 16);
}

export function getTodayDateString() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalDateKey(value) {
  const d = toDateObject(value);
  if (!d) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function deriveDisplayNameFromAuthUser(firebaseUser, staffProfile = null) {
  if (staffProfile?.fullName && staffProfile.fullName.trim()) {
    return staffProfile.fullName.trim();
  }
  if (firebaseUser?.displayName && firebaseUser.displayName.trim()) {
    return firebaseUser.displayName.trim();
  }
  if (firebaseUser?.email) {
    const localPart = firebaseUser.email.split('@')[0] || '';
    const formatted = localPart
      .replace(/[._-]+/g, ' ')
      .trim()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());
    return formatted || firebaseUser.email;
  }
  return 'Authorized Staff';
}
