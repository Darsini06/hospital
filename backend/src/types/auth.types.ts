import type { HierarchyProfile } from "../utils/hierarchy";

export type PermissionMap = Record<string, string[]>;

export type ActorRole =
  | "Doctor"
  | "Nurse"
  | "Patient"
  | "Biller"
  | "Receptionist"
  | "Watchman"
  | "HR"
  | "Accountant"
  | "Admin"
  | "System";

export interface AuthenticatedUser {
  userId: string;
  hospitalId: string;
  hospitalCode: string;
  hospitalName: string;
  hospitalSize: string;
  employeeId: string;
  employeeCode: string;
  employeeType: string;
  fullName: string;
  username: string;
  email: string;
  roleId: string;
  roleCode: string;
  roleName: string;
  actorRole: ActorRole;
  departmentId: string;
  departmentCode: string;
  departmentName: string;
  designation: string;
  hierarchy: HierarchyProfile;
  permissions: PermissionMap;
  extraPermissions: PermissionMap;
  revokedPermissions: PermissionMap;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      user?: AuthenticatedUser;
    }
  }
}
