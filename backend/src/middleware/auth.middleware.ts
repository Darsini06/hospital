import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { prisma } from "../config/databases";
import { env } from "../config/env";
import type { AuthenticatedUser } from "../types/auth.types";
import { AppError, asyncHandler } from "../utils/errors";
import { buildHierarchyProfile } from "../utils/hierarchy";
import {
  computeEffectivePermissions,
  hasEffectivePagePermission,
  mapRoleCodeToActor
} from "../utils/rbac";

interface JwtPayload {
  sub: string;
}

const AUTH_CACHE_TTL_MS = 60_000;
const userCache = new Map<string, { user: AuthenticatedUser; expiresAt: number }>();

export function setCachedUser(user: AuthenticatedUser): void {
  userCache.set(user.userId, { user, expiresAt: Date.now() + AUTH_CACHE_TTL_MS });
}

export function invalidateUserCache(userId?: string): void {
  if (userId) userCache.delete(userId);
  else userCache.clear();
}

export function buildAuthenticatedUser(account: {
  id: string;
  employee_id: string;
  role_id: string;
  username: string;
  email: string;
  extra_permissions: unknown;
  revoked_permissions: unknown;
  role: { code: string; name: string; permissions: unknown };
  employee: {
    employee_code: string;
    employee_type: string;
    first_name: string;
    last_name: string;
    designation: string;
    department_id: string;
    department: { code: string; name: string };
  };
}): AuthenticatedUser {
  const basePermissions = computeEffectivePermissions(
    account.role.permissions,
    account.extra_permissions,
    account.revoked_permissions
  );
  const extraPermissions = computeEffectivePermissions({}, account.extra_permissions, {});
  const revokedPermissions = computeEffectivePermissions({}, account.revoked_permissions, {});
  const hierarchy = buildHierarchyProfile({
    roleCode: account.role.code,
    employeeType: account.employee.employee_type,
    designation: account.employee.designation,
    departmentCode: account.employee.department.code
  });

  // Expose effective permissions including hierarchy-granted audit/permissions view unless revoked
  const permissions = { ...basePermissions };
  if (
    !permissions.all?.includes("*") &&
    hasEffectivePagePermission(basePermissions, revokedPermissions, hierarchy.tier, "audit", "view")
  ) {
    permissions.audit = Array.from(new Set([...(permissions.audit ?? []), "view"]));
  }
  if (
    !permissions.all?.includes("*") &&
    hasEffectivePagePermission(basePermissions, revokedPermissions, hierarchy.tier, "permissions", "manage")
  ) {
    permissions.permissions = Array.from(new Set([...(permissions.permissions ?? []), "view", "manage"]));
  }

  // Ensure every active staff user can view their tailored home dashboard unless explicitly revoked
  if (!permissions.dashboard && !revokedPermissions.dashboard?.includes("view")) {
    permissions.dashboard = ["view"];
  }

  return {
    userId: account.id,
    employeeId: account.employee_id,
    employeeCode: account.employee.employee_code,
    employeeType: account.employee.employee_type,
    fullName: `${account.employee.first_name} ${account.employee.last_name}`.trim(),
    username: account.username,
    email: account.email,
    roleId: account.role_id,
    roleCode: account.role.code,
    roleName: account.role.name,
    actorRole: mapRoleCodeToActor(account.role.code),
    departmentId: account.employee.department_id,
    departmentCode: account.employee.department.code,
    departmentName: account.employee.department.name,
    designation: account.employee.designation,
    hierarchy,
    permissions,
    extraPermissions,
    revokedPermissions
  };
}

export function attachRequestId(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.header("x-request-id");
  const requestId = incoming && incoming.trim() ? incoming.trim() : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader("x-request-id", requestId);
  next();
}

export async function loadAuthenticatedUser(userId: string): Promise<AuthenticatedUser | null> {
  const cached = userCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.user;
  }

  const account = await prisma.userAccount.findUnique({
    relationLoadStrategy: "join",
    where: { id: userId },
    include: {
      role: true,
      employee: { include: { department: true } }
    }
  });

  if (!account || !account.is_active || account.employee.status !== "Active") {
    userCache.delete(userId);
    return null;
  }

  const user = buildAuthenticatedUser(account);
  setCachedUser(user);
  return user;
}

export const authenticate = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const authHeader = req.header("authorization");
  if (!authHeader?.startsWith("Bearer ")) {
    throw new AppError("Authentication token is required", 401);
  }

  const token = authHeader.slice(7).trim();
  let decoded: JwtPayload;
  try {
    decoded = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    throw new AppError("Invalid or expired session token", 401);
  }

  const user = await loadAuthenticatedUser(decoded.sub);
  if (!user) {
    throw new AppError("User account is inactive or no longer valid", 401);
  }

  req.user = user;
  next();
});

export function requirePermission(moduleName: string, action = "view") {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError("Authentication required", 401));
      return;
    }
    if (
      !hasEffectivePagePermission(
        req.user.permissions,
        req.user.revokedPermissions ?? {},
        req.user.hierarchy?.tier ?? "EMPLOYEE",
        moduleName,
        action
      )
    ) {
      next(
        new AppError(
          `Access denied: requires ${moduleName}:${action} permission`,
          403
        )
      );
      return;
    }
    next();
  };
}
