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
  hospitalId?: string;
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

const SHARED_LEADER_ROLE_CODES = new Set(["SUPERVISOR", "TEAM_LEADER", "MANAGER", "DEPT_HEAD"]);

function getTrackOperationalPermissions(
  employeeType: string,
  roleCode: string
): Record<string, string[]> {
  if (!SHARED_LEADER_ROLE_CODES.has(roleCode.toUpperCase())) return {};
  switch (employeeType.toLowerCase()) {
    case "receptionist":
      return {
        patients: ["view", "create", "edit"],
        doctors: ["view"],
        appointments: ["view", "create", "edit"],
        physio: ["view"],
        opd: ["view", "create"],
        ipd: ["view"],
        billing: ["view"]
      };
    case "nurse":
      return {
        patients: ["view"],
        doctors: ["view"],
        appointments: ["view"],
        physio: ["view"],
        opd: ["view", "vitals"],
        ipd: ["view", "vitals", "care_log"]
      };
    case "biller":
      return {
        patients: ["view"],
        physio: ["view"],
        opd: ["view"],
        ipd: ["view"],
        billing:
          roleCode.toUpperCase() === "DEPT_HEAD"
            ? ["view", "create", "discount", "refund"]
            : ["view", "create", "discount"]
      };
    case "accountant":
      return {
        billing: ["view"],
        finance: ["view", "manage"]
      };
    case "watchman":
      return {
        appointments: ["view"],
        doctors: ["view"]
      };
    default:
      return {};
  }
}

export function buildAuthenticatedUser(account: {
  id: string;
  hospital_id: string;
  employee_id: string;
  role_id: string;
  username: string;
  email: string;
  extra_permissions: unknown;
  revoked_permissions: unknown;
  role: { code: string; name: string; permissions: unknown };
  employee: {
    hospital_id: string;
    employee_code: string;
    employee_type: string;
    first_name: string;
    last_name: string;
    designation: string;
    department_id: string;
    department: { code: string; name: string };
    hospital?: {
      id: string;
      code: string;
      name: string;
      is_active: boolean;
      configuration?: { hospital_size: string } | null;
    } | null;
  };
}): AuthenticatedUser {
  const trackDefaults = getTrackOperationalPermissions(account.employee.employee_type, account.role.code);
  const mergedRolePerms: Record<string, string[]> = {};
  const rawRolePerms =
    account.role.permissions && typeof account.role.permissions === "object" && !Array.isArray(account.role.permissions)
      ? (account.role.permissions as Record<string, string[]>)
      : {};
  for (const mod of new Set([...Object.keys(rawRolePerms), ...Object.keys(trackDefaults)])) {
    mergedRolePerms[mod] = Array.from(
      new Set([...(rawRolePerms[mod] ?? []), ...(trackDefaults[mod] ?? [])])
    );
  }

  const basePermissions = computeEffectivePermissions(
    mergedRolePerms,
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
    hospitalId: account.hospital_id ?? account.employee.hospital_id,
    hospitalCode: account.employee.hospital?.code ?? "HOSP-001",
    hospitalName: account.employee.hospital?.name ?? "PhysioCare Hospital",
    hospitalSize: account.employee.hospital?.configuration?.hospital_size ?? "LARGE",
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
      employee: {
        include: {
          department: true,
          hospital: { include: { configuration: true } }
        }
      }
    }
  });

  if (
    !account ||
    !account.is_active ||
    account.employee.status !== "Active" ||
    (account.employee.hospital && !account.employee.hospital.is_active)
  ) {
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

  if (decoded.hospitalId && decoded.hospitalId !== user.hospitalId) {
    throw new AppError("Cross-hospital token mismatch", 403);
  }

  // Enforce hospital-level isolation against parameter/body/header tampering
  const requestedHospitalId =
    req.header("x-hospital-id") ??
    (typeof req.query?.hospital_id === "string" ? req.query.hospital_id : undefined) ??
    (req.body && typeof req.body === "object" && typeof (req.body as Record<string, unknown>).hospital_id === "string"
      ? String((req.body as Record<string, unknown>).hospital_id)
      : undefined);

  if (requestedHospitalId && requestedHospitalId !== user.hospitalId) {
    throw new AppError("Cross-hospital access denied", 403);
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
