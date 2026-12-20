// useAuth — Unified IAM session hook (Supabase Auth + local IAM fallback)

import { useState, useEffect, useCallback } from 'react';
import { onAuthChange } from '../services/firebase/auth';
import { hasIamPermission, IAM_ROLES } from '../constants/permissions';

export function useAuth() {
  const [user, setUser] = useState(undefined);
  const [authLoading, setAuthLoading] = useState(true);

  useEffect(() => {
    const unsubscribe = onAuthChange((currentUser) => {
      setUser(currentUser);
      setAuthLoading(false);
    });
    return unsubscribe;
  }, []);

  const isAdmin = Boolean(user && user.email);
  const role = user?.role || IAM_ROLES.SUPER_ADMIN;
  const permissions = user?.permissions || [];

  const hasPermission = useCallback(
    (permCode) => hasIamPermission(user, permCode),
    [user]
  );

  return {
    user,
    role,
    permissions,
    hasPermission,
    isAdmin,
    adminError: null,
    authLoading,
    adminLoading: false,
    isLoading: authLoading,
    retryVerification: () => {},
  };
}
