// Unified Authentication Service
// Uses Supabase Auth + IAM (`staff_profiles` + `staff_permissions`) when configured,
// and seamlessly falls back to local IAM staff accounts until VITE_SUPABASE_ANON_KEY is set.

import { supabase, isSupabaseConfigured } from '../supabase/client';
import { ALL_PERMISSION_CODES, IAM_ROLES } from '../../constants/permissions';
import { readLocalStaffAccounts } from '../iamService';
import { recordActivityLog } from '../auditLogService';

const SESSION_KEY = 'dr_abdul_static_admin_session_v1';
const listeners = new Set();

function readStoredUser() {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && parsed.email) {
      return {
        ...parsed,
        role: parsed.role || IAM_ROLES.SUPER_ADMIN,
        staffCode: parsed.staffCode || 'ADM-1001',
        permissions:
          parsed.role === IAM_ROLES.SUPER_ADMIN || !parsed.role
            ? ALL_PERMISSION_CODES
            : parsed.permissions || [],
      };
    }
  } catch (err) {
    console.warn('Failed to parse stored admin session:', err);
  }
  return null;
}

function notifyListeners(user) {
  listeners.forEach((cb) => {
    try {
      cb(user);
    } catch (err) {
      console.error('Auth listener error:', err);
    }
  });
}

async function fetchSupabaseIamUser(authUser) {
  if (!authUser || !supabase) return null;
  const { data, error } = await supabase.rpc('get_my_iam_context');
  if (error || !data?.profile) {
    throw new Error(error?.message || 'Unable to load clinic IAM profile.');
  }
  const { profile, permissions } = data;
  const sessionUser = {
    uid: profile.id,
    id: profile.id,
    staffCode: profile.staff_code,
    email: profile.email,
    displayName: profile.full_name,
    fullName: profile.full_name,
    role: profile.role,
    isActive: profile.is_active,
    permissions:
      profile.role === IAM_ROLES.SUPER_ADMIN
        ? ALL_PERMISSION_CODES
        : Array.isArray(permissions)
          ? permissions
          : [],
  };
  localStorage.setItem(SESSION_KEY, JSON.stringify(sessionUser));
  return sessionUser;
}

/**
 * Sign in via Supabase Auth + IAM (when configured) or local IAM accounts
 */
export async function signIn(email, password) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPassword = String(password || '');

  if (isSupabaseConfigured && supabase) {
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: cleanPassword,
    });
    if (error) {
      const err = new Error(error.message || 'Invalid email or password.');
      err.code = 'auth/invalid-credential';
      throw err;
    }
    const iamUser = await fetchSupabaseIamUser(data.user);
    await recordActivityLog({
      entityType: 'auth_session',
      entityId: iamUser.uid,
      entityCode: iamUser.staffCode,
      action: 'Admin Login',
      summary: `${iamUser.fullName} (${iamUser.email}) signed in.`,
      actor: iamUser,
    });
    notifyListeners(iamUser);
    return { user: iamUser };
  }

  // Local IAM fallback (supports SuperAdmin admin@gmail.com + created Admin / Junior Admins)
  const accounts = readLocalStaffAccounts();
  const matched = accounts.find(
    (acc) => acc.email.toLowerCase() === cleanEmail && acc.password === cleanPassword
  );

  if (!matched) {
    const err = new Error('Invalid email or password.');
    err.code = 'auth/invalid-credential';
    throw err;
  }

  if (matched.isActive === false) {
    const err = new Error('Your staff account is inactive. Contact your SuperAdmin.');
    err.code = 'auth/user-disabled';
    throw err;
  }

  const user = {
    uid: matched.id,
    id: matched.id,
    staffCode: matched.staffCode || 'ADM-1001',
    email: matched.email,
    displayName: matched.fullName || 'Admin',
    fullName: matched.fullName || 'Admin',
    role: matched.role || IAM_ROLES.SUPER_ADMIN,
    isActive: true,
    permissions:
      matched.role === IAM_ROLES.SUPER_ADMIN
        ? ALL_PERMISSION_CODES
        : matched.permissions || [],
  };

  localStorage.setItem(SESSION_KEY, JSON.stringify(user));
  await recordActivityLog({
    entityType: 'auth_session',
    entityId: user.uid,
    entityCode: user.staffCode,
    action: 'Admin Login',
    summary: `${user.fullName} (${user.email}) signed in.`,
    actor: user,
  });
  notifyListeners(user);
  return { user };
}

export async function sendPasswordReset(email) {
  if (isSupabaseConfigured && supabase) {
    const { error } = await supabase.auth.resetPasswordForEmail(email);
    if (error) throw error;
    return { message: 'Password reset link sent to your email.' };
  }
  return {
    message: 'Default SuperAdmin login is admin@gmail.com (static local mode).',
  };
}

export async function signOut() {
  if (isSupabaseConfigured && supabase) {
    await supabase.auth.signOut();
  }
  localStorage.removeItem(SESSION_KEY);
  notifyListeners(null);
}

export function onAuthChange(callback) {
  listeners.add(callback);

  if (isSupabaseConfigured && supabase) {
    supabase.auth.getSession().then(async ({ data }) => {
      if (!listeners.has(callback)) return;
      if (data?.session?.user) {
        try {
          const iamUser = await fetchSupabaseIamUser(data.session.user);
          callback(iamUser);
        } catch {
          callback(null);
        }
      } else {
        callback(null);
      }
    });

    const { data: sub } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!listeners.has(callback)) return;
      if (session?.user) {
        try {
          const iamUser = await fetchSupabaseIamUser(session.user);
          callback(iamUser);
        } catch {
          callback(null);
        }
      } else {
        localStorage.removeItem(SESSION_KEY);
        callback(null);
      }
    });

    return () => {
      listeners.delete(callback);
      sub?.subscription?.unsubscribe();
    };
  }

  Promise.resolve().then(() => {
    if (listeners.has(callback)) {
      callback(readStoredUser());
    }
  });

  const handleStorage = (e) => {
    if (e.key === SESSION_KEY) {
      callback(readStoredUser());
    }
  };
  window.addEventListener('storage', handleStorage);

  return () => {
    listeners.delete(callback);
    window.removeEventListener('storage', handleStorage);
  };
}

export function getCurrentUser() {
  return readStoredUser();
}
