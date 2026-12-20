import { useMemo } from 'react';
import { useAuth } from './useAuth';
import { IAM_ROLES } from '../constants/permissions';
import { BILLING_ROLES, ROLE_PERMISSIONS } from '../constants/billing';
import { deriveDisplayNameFromAuthUser } from '../utils/billingFormatters';

function mapIamRoleToBillingRole(role) {
  if (role === IAM_ROLES.SUPER_ADMIN || role === IAM_ROLES.ADMIN) {
    return BILLING_ROLES.ADMIN;
  }
  if (
    role === IAM_ROLES.SENIOR_PATIENT_LEAD ||
    role === IAM_ROLES.SENIOR_CONSULTATION
  ) {
    return BILLING_ROLES.SENIOR_BILLER;
  }
  return BILLING_ROLES.BILLER;
}

/**
 * Adapts the unified Admin_controls IAM user session to the shape expected
 * by billing services and pages (canCreateBill, canApplyDiscount, etc.).
 */
export function useBillingAuth() {
  const auth = useAuth();
  const rawUser = auth.user;

  const billingUser = useMemo(() => {
    if (!rawUser) return null;
    const billingRole = mapIamRoleToBillingRole(auth.role);
    const perms = ROLE_PERMISSIONS[billingRole] || ROLE_PERMISSIONS[BILLING_ROLES.BILLER];
    const displayName =
      (rawUser.fullName && rawUser.fullName.trim()) ||
      (rawUser.displayName && rawUser.displayName.trim()) ||
      deriveDisplayNameFromAuthUser(rawUser);

    return {
      ...rawUser,
      uid: rawUser.uid || rawUser.id || rawUser.email || 'admin-staff',
      name: displayName,
      email: rawUser.email || '',
      staffCode: rawUser.staffCode || '',
      billingRole,
      isAuthorized: Boolean(auth.isAdmin && rawUser.isActive !== false),
      permissions: { ...perms },
    };
  }, [rawUser, auth.role, auth.isAdmin]);

  return {
    ...auth,
    user: billingUser,
  };
}
