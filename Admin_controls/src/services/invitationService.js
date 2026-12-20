const LOCAL_INVITATIONS_KEY = 'dr_abdul_invitations_v1';
const LOCAL_INVITATIONS_SEEDED_KEY = 'dr_abdul_invitations_seeded_v1';

function getInitialSampleInvitations() {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  return [
    {
      id: 'inv-sample-active-1',
      token: 'PTPBATCH1ACTIVE2026TOKEN01',
      batch: 'Batch 1',
      maxUses: 10,
      usedCount: 2,
      status: 'active',
      recipientEmail: '',
      recipientName: 'Trichy & Tirunelveli Batch 1 Group',
      notes: 'Open batch registration link for BPT/MPT interns.',
      createdAt: new Date(now - 2 * dayMs).toISOString(),
      expiresAt: new Date(now + 12 * dayMs).toISOString(),
    },
    {
      id: 'inv-sample-used-1',
      token: 'PTPBATCH1USED2026TOKEN0002',
      batch: 'Batch 1',
      maxUses: 1,
      usedCount: 1,
      status: 'used',
      recipientEmail: 'aarav.sundaram@example.com',
      recipientName: 'Aarav Sundaram',
      notes: 'Single-use link assigned to internship candidate.',
      usedAt: new Date(now - 5 * dayMs).toISOString(),
      usedByStudentId: 'stu-sample-1',
      usedByStudentEmail: 'aarav.sundaram@example.com',
      createdAt: new Date(now - 6 * dayMs).toISOString(),
      expiresAt: new Date(now + 1 * dayMs).toISOString(),
    },
    {
      id: 'inv-sample-expired-1',
      token: 'PTPBATCH2EXPIRED2026TOKEN3',
      batch: 'Batch 2',
      maxUses: 5,
      usedCount: 1,
      status: 'active',
      recipientEmail: '',
      recipientName: 'Madurai Workshop Invite',
      notes: 'Expired orientation invitation link.',
      createdAt: new Date(now - 20 * dayMs).toISOString(),
      expiresAt: new Date(now - 3 * dayMs).toISOString(),
    },
  ];
}

function readLocalInvitations() {
  try {
    const raw = localStorage.getItem(LOCAL_INVITATIONS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed;
      }
    }
  } catch (err) {
    console.warn('Failed to parse local invitations:', err);
  }

  const seeded = localStorage.getItem(LOCAL_INVITATIONS_SEEDED_KEY);
  if (!seeded) {
    const initial = getInitialSampleInvitations();
    writeLocalInvitations(initial);
    localStorage.setItem(LOCAL_INVITATIONS_SEEDED_KEY, 'true');
    return initial;
  }
  return [];
}

function writeLocalInvitations(list) {
  try {
    localStorage.setItem(LOCAL_INVITATIONS_KEY, JSON.stringify(list));
    localStorage.setItem(LOCAL_INVITATIONS_SEEDED_KEY, 'true');
  } catch (err) {
    console.warn('Failed to save local invitations:', err);
  }
}

function getTimeMs(val) {
  if (!val) return 0;
  if (val.toMillis) return val.toMillis();
  if (val.toDate) return val.toDate().getTime();
  const t = new Date(val).getTime();
  return isNaN(t) ? 0 : t;
}

/**
 * Generate a cryptographically secure random alphanumeric token.
 */
function generateToken(length = 24) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const array = new Uint8Array(length);
    crypto.getRandomValues(array);
    for (let i = 0; i < length; i++) {
      result += chars[array[i] % chars.length];
    }
  } else {
    for (let i = 0; i < length; i++) {
      result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
  }
  return result;
}

/**
 * Create a new registration invitation link with Batch, Usage Count limit, and Expiry duration.
 * @param {Object} options
 * @param {string} [options.batch='Batch 1']
 * @param {number} [options.maxUses=1]
 * @param {string} [options.recipientEmail]
 * @param {string} [options.recipientName]
 * @param {number} [options.expiryDays=7]
 * @param {string} [options.notes]
 */
export async function createInvitation({
  batch = 'Batch 1',
  maxUses = 1,
  recipientEmail = '',
  recipientName = '',
  expiryDays = 7,
  notes = '',
} = {}) {
  const token = generateToken(28);
  const now = new Date();
  const expiresAtDate = new Date(now.getTime() + expiryDays * 24 * 60 * 60 * 1000);

  const cleanBatch = (batch || 'Batch 1').trim();
  const allowedUses = Number(maxUses) > 0 ? Number(maxUses) : 1;

  const docData = {
    id: `inv-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`,
    token,
    batch: cleanBatch,
    maxUses: allowedUses,
    usedCount: 0,
    status: 'active',
    recipientEmail: (recipientEmail || '').trim().toLowerCase(),
    recipientName: (recipientName || '').trim(),
    notes: (notes || '').trim(),
    createdAt: now.toISOString(),
    expiresAt: expiresAtDate.toISOString(),
  };

  const existing = readLocalInvitations();
  writeLocalInvitations([docData, ...existing]);

  // Always point to the Students Registry subdomain, never the admin origin
  const baseUrl = (
    import.meta.env.VITE_STUDENTS_REGISTRY_URL || 'https://students.drabdulphysiotherapist.com'
  ).replace(/\/$/, '');
  const registrationLink = `${baseUrl}/student-register?token=${token}`;

  return {
    ...docData,
    registrationLink,
  };
}

/**
 * Validate an invitation token.
 * Returns status, reason (if invalid), and invitation details.
 *
 * @param {string} token
 * @returns {Promise<{ valid: boolean, reason?: string, invitation?: Object }>}
 */
export async function validateInvitationToken(token) {
  if (!token || typeof token !== 'string' || !token.trim()) {
    return {
      valid: false,
      reason:
        'No registration invitation token was provided. Please use the private link provided by your administrator.',
    };
  }

  const cleanToken = token.trim();
  const list = readLocalInvitations();
  const invitation = list.find((inv) => inv.token === cleanToken);

  if (!invitation) {
    return {
      valid: false,
      reason: 'Invalid invitation link. This link does not exist or may have been deleted.',
    };
  }

  const maxAllowed = invitation.maxUses || 1;
  const currentUses = invitation.usedCount || 0;
  if (invitation.status === 'used' || currentUses >= maxAllowed) {
    return {
      valid: false,
      reason: 'This invitation link has reached its maximum registration limit.',
      invitation,
    };
  }

  if (invitation.status === 'revoked') {
    return {
      valid: false,
      reason: 'This invitation has been revoked by the administrator.',
      invitation,
    };
  }

  if (invitation.expiresAt) {
    const expiresAtMs = getTimeMs(invitation.expiresAt);
    if (expiresAtMs && Date.now() > expiresAtMs) {
      return {
        valid: false,
        reason:
          'This invitation link has expired. Please contact your administrator for a new invitation.',
        invitation: { ...invitation, status: 'expired' },
      };
    }
  }

  return {
    valid: true,
    invitation,
  };
}

/**
 * Mark an invitation as used after student registration completes.
 * Increments usage count or marks as used when exhausted.
 */
export async function markInvitationUsed(invitationDocId, studentId, studentEmail) {
  const existing = readLocalInvitations();
  const current = existing.find((inv) => inv.id === invitationDocId);
  if (!current) return false;

  const maxAllowed = current.maxUses || 1;
  const newUsedCount = (current.usedCount || 0) + 1;
  const isNowExhausted = newUsedCount >= maxAllowed;

  const updated = {
    ...current,
    usedCount: newUsedCount,
    usedAt: new Date().toISOString(),
    usedByStudentId: studentId,
    usedByStudentEmail: studentEmail || '',
    status: isNowExhausted ? 'used' : current.status,
  };

  writeLocalInvitations(existing.map((inv) => (inv.id === invitationDocId ? updated : inv)));
  return true;
}

/**
 * Get all invitations for the admin panel.
 */
export async function getInvitations() {
  const now = Date.now();
  const list = [...readLocalInvitations()].sort(
    (a, b) => getTimeMs(b.createdAt) - getTimeMs(a.createdAt)
  );

  return list.map((data) => {
    let computedStatus = data.status || 'active';

    const maxAllowed = data.maxUses || 1;
    const currentUses = data.usedCount || 0;
    if (currentUses >= maxAllowed) {
      computedStatus = 'used';
    }

    if (computedStatus === 'active' && data.expiresAt) {
      const expMs = getTimeMs(data.expiresAt);
      if (expMs && now > expMs) {
        computedStatus = 'expired';
      }
    }

    return {
      ...data,
      batch: data.batch || 'Batch 1',
      maxUses: maxAllowed,
      usedCount: currentUses,
      status: computedStatus,
    };
  });
}

/**
 * Revoke an active invitation.
 */
export async function revokeInvitation(invitationId) {
  const existing = readLocalInvitations();
  writeLocalInvitations(
    existing.map((inv) =>
      inv.id === invitationId
        ? { ...inv, status: 'revoked', revokedAt: new Date().toISOString() }
        : inv
    )
  );
  return true;
}

/**
 * Delete an invitation permanently.
 */
export async function deleteInvitation(invitationId) {
  const existing = readLocalInvitations();
  writeLocalInvitations(existing.filter((inv) => inv.id !== invitationId));
  return true;
}
