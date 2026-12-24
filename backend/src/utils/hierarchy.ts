export type HierarchyTier =
  | "EMPLOYEE"
  | "SUPERVISOR"
  | "TEAM_LEADER"
  | "DOCTOR_JUNIOR"
  | "DOCTOR_SENIOR"
  | "DOCTOR_CHIEF"
  | "MANAGER"
  | "DEPT_HEAD"
  | "MEDICAL_OPS_MANAGER"
  | "HOSPITAL_OPS_MANAGER"
  | "HOSPITAL_ADMIN"
  | "SUPER_ADMIN";

export type HierarchyTrack = "Doctor" | "Departmental" | "Executive";
export type AuditScope = "NONE" | "TEAM" | "DEPARTMENT" | "OPERATIONAL" | "ADMIN" | "ALL";
export type DashboardKind =
  | "admin"
  | "hospital_ops"
  | "medical_ops"
  | "doctor"
  | "nurse"
  | "billing"
  | "receptionist"
  | "accountant"
  | "hr"
  | "watchman";

export interface HierarchyProfile {
  tier: HierarchyTier;
  rank: number;
  track: HierarchyTrack;
  title: string;
  reportingToLabel: string;
  auditScope: AuditScope;
  dashboardKind: DashboardKind;
  dashboardTitle: string;
  canDirectDelete: boolean;
  canRequestDelete: boolean;
  canApproveDeletion: boolean;
  canManageLogins: boolean;
  canManageRoles: boolean;
  canManageShifts: boolean;
  recordScope: "ASSIGNED" | "TEAM" | "DEPARTMENT" | "CROSS_DEPT_READ" | "ADMIN_ONLY" | "ALL_AUDITED";
}

export interface ApprovalChainStep {
  step: number;
  tier: HierarchyTier | "BOARD_EXTERNAL";
  roleLabel: string;
  actionLabel: "Recommend" | "Final Approve";
}

export const TIER_DEFINITIONS: Record<
  HierarchyTier,
  Omit<HierarchyProfile, "dashboardKind" | "dashboardTitle">
> = {
  EMPLOYEE: {
    tier: "EMPLOYEE",
    rank: 1,
    track: "Departmental",
    title: "Staff / Employee",
    reportingToLabel: "Team Leader / Manager",
    auditScope: "NONE",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: false,
    recordScope: "ASSIGNED"
  },
  SUPERVISOR: {
    tier: "SUPERVISOR",
    rank: 2,
    track: "Departmental",
    title: "Supervisor",
    reportingToLabel: "Department Manager",
    auditScope: "TEAM",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "TEAM"
  },
  TEAM_LEADER: {
    tier: "TEAM_LEADER",
    rank: 2,
    track: "Departmental",
    title: "Team Leader",
    reportingToLabel: "Department Manager",
    auditScope: "TEAM",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "TEAM"
  },
  DOCTOR_JUNIOR: {
    tier: "DOCTOR_JUNIOR",
    rank: 1,
    track: "Doctor",
    title: "Junior Doctor",
    reportingToLabel: "Medical Operations Manager",
    auditScope: "NONE",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: false,
    recordScope: "ASSIGNED"
  },
  DOCTOR_SENIOR: {
    tier: "DOCTOR_SENIOR",
    rank: 2,
    track: "Doctor",
    title: "Senior Doctor",
    reportingToLabel: "Medical Operations Manager",
    auditScope: "NONE",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: false,
    recordScope: "ASSIGNED"
  },
  DOCTOR_CHIEF: {
    tier: "DOCTOR_CHIEF",
    rank: 3,
    track: "Doctor",
    title: "Chief Doctor",
    reportingToLabel: "Medical Operations Manager",
    auditScope: "NONE",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: false,
    recordScope: "DEPARTMENT"
  },
  MANAGER: {
    tier: "MANAGER",
    rank: 3,
    track: "Departmental",
    title: "Manager",
    reportingToLabel: "Department Head",
    auditScope: "DEPARTMENT",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: false,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "DEPARTMENT"
  },
  DEPT_HEAD: {
    tier: "DEPT_HEAD",
    rank: 4,
    track: "Departmental",
    title: "Department Head",
    reportingToLabel: "Hospital Operations Manager",
    auditScope: "DEPARTMENT",
    canDirectDelete: true,
    canRequestDelete: false,
    canApproveDeletion: true,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "DEPARTMENT"
  },
  MEDICAL_OPS_MANAGER: {
    tier: "MEDICAL_OPS_MANAGER",
    rank: 4,
    track: "Doctor",
    title: "Medical Operations Manager",
    reportingToLabel: "Hospital Operations Manager",
    auditScope: "DEPARTMENT",
    canDirectDelete: true,
    canRequestDelete: false,
    canApproveDeletion: true,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "DEPARTMENT"
  },
  HOSPITAL_OPS_MANAGER: {
    tier: "HOSPITAL_OPS_MANAGER",
    rank: 5,
    track: "Executive",
    title: "Hospital Operations Manager",
    reportingToLabel: "Hospital Administrator",
    auditScope: "OPERATIONAL",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: true,
    canManageLogins: false,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "CROSS_DEPT_READ"
  },
  HOSPITAL_ADMIN: {
    tier: "HOSPITAL_ADMIN",
    rank: 6,
    track: "Executive",
    title: "Hospital Administrator",
    reportingToLabel: "Super Admin",
    auditScope: "ADMIN",
    canDirectDelete: false,
    canRequestDelete: true,
    canApproveDeletion: true,
    canManageLogins: true,
    canManageRoles: false,
    canManageShifts: true,
    recordScope: "ADMIN_ONLY"
  },
  SUPER_ADMIN: {
    tier: "SUPER_ADMIN",
    rank: 7,
    track: "Executive",
    title: "Super Admin",
    reportingToLabel: "Hospital Owner / Board of Directors",
    auditScope: "ALL",
    canDirectDelete: true,
    canRequestDelete: false,
    canApproveDeletion: true,
    canManageLogins: true,
    canManageRoles: true,
    canManageShifts: true,
    recordScope: "ALL_AUDITED"
  }
};

export function resolveHierarchyTier(input: {
  roleCode: string;
  employeeType: string;
  designation: string;
}): HierarchyTier {
  const role = input.roleCode.toUpperCase();
  const desig = input.designation.toLowerCase();
  const empType = input.employeeType.toLowerCase();

  if (role === "SUPER_ADMIN") return "SUPER_ADMIN";
  if (role === "HOSPITAL_ADMIN") return "HOSPITAL_ADMIN";
  if (role === "HOSPITAL_OPS_MANAGER") return "HOSPITAL_OPS_MANAGER";
  if (role === "MEDICAL_OPS_MANAGER") return "MEDICAL_OPS_MANAGER";
  if (role === "DEPT_HEAD") return "DEPT_HEAD";
  if (role === "MANAGER") return "MANAGER";
  if (role === "TEAM_LEADER") return "TEAM_LEADER";
  if (role === "SUPERVISOR") return "SUPERVISOR";

  if (role === "DOCTOR" || empType === "doctor") {
    if (desig.includes("medical operation") || desig.includes("medical ops")) {
      return "MEDICAL_OPS_MANAGER";
    }
    if (desig.includes("chief")) return "DOCTOR_CHIEF";
    if (desig.includes("senior") || desig.includes("consultant")) return "DOCTOR_SENIOR";
    return "DOCTOR_JUNIOR";
  }

  if (desig.includes("hospital operation") || desig.includes("hospital ops")) {
    return "HOSPITAL_OPS_MANAGER";
  }
  if (desig.includes("hospital admin")) return "HOSPITAL_ADMIN";
  if (desig.includes("department head") || desig.includes("dept head")) return "DEPT_HEAD";
  if (desig.includes("manager")) return "MANAGER";
  if (desig.includes("team leader") || /\btl\b/.test(desig)) return "TEAM_LEADER";
  if (desig.includes("supervisor")) return "SUPERVISOR";

  return "EMPLOYEE";
}

export function resolveDashboardMeta(input: {
  tier: HierarchyTier;
  employeeType: string;
  departmentCode?: string;
}): { dashboardKind: DashboardKind; dashboardTitle: string } {
  const { tier, employeeType } = input;
  const dept = (input.departmentCode ?? "").toUpperCase();
  const type = employeeType.toLowerCase();

  if (tier === "SUPER_ADMIN" || tier === "HOSPITAL_ADMIN") {
    return {
      dashboardKind: "admin",
      dashboardTitle: tier === "SUPER_ADMIN" ? "Admin Dashboard" : "Hospital Admin Dashboard"
    };
  }
  if (tier === "HOSPITAL_OPS_MANAGER") {
    return { dashboardKind: "hospital_ops", dashboardTitle: "Hospital Operations Dashboard" };
  }
  if (tier === "MEDICAL_OPS_MANAGER") {
    return { dashboardKind: "medical_ops", dashboardTitle: "Medical Operations Dashboard" };
  }
  if (type === "biller" || dept === "BILL") {
    return { dashboardKind: "billing", dashboardTitle: "Billing Dashboard" };
  }
  if (type === "doctor" || tier.startsWith("DOCTOR_")) {
    return { dashboardKind: "doctor", dashboardTitle: "Doctor Clinical Dashboard" };
  }
  if (type === "nurse" || dept === "NURS") {
    return { dashboardKind: "nurse", dashboardTitle: "Nursing & Ward Dashboard" };
  }
  if (type === "receptionist") {
    return { dashboardKind: "receptionist", dashboardTitle: "Front Desk Dashboard" };
  }
  if (type === "accountant" || dept === "FIN") {
    return { dashboardKind: "accountant", dashboardTitle: "Accounts & Finance Dashboard" };
  }
  if (type === "hr" || dept === "HR") {
    return { dashboardKind: "hr", dashboardTitle: "HR & Workforce Dashboard" };
  }
  if (type === "watchman" || dept === "SEC") {
    return { dashboardKind: "watchman", dashboardTitle: "Gate & Security Dashboard" };
  }
  return { dashboardKind: "admin", dashboardTitle: "Operations Dashboard" };
}

export function buildHierarchyProfile(input: {
  roleCode: string;
  employeeType: string;
  designation: string;
  departmentCode?: string;
}): HierarchyProfile {
  const tier = resolveHierarchyTier(input);
  const def = TIER_DEFINITIONS[tier];
  const { dashboardKind, dashboardTitle } = resolveDashboardMeta({
    tier,
    employeeType: input.employeeType,
    departmentCode: input.departmentCode
  });

  let reportingToLabel = def.reportingToLabel;
  if (tier === "EMPLOYEE" && input.employeeType.toLowerCase() === "watchman") {
    reportingToLabel = "Supervisor -> Manager";
  }

  return {
    ...def,
    reportingToLabel,
    dashboardKind,
    dashboardTitle
  };
}

/**
 * Resolves the exact approval flow from the Hospital ERP Permissions specification:
 * - Doctor track: Junior / Senior / Chief Doctor -> Medical Operations Manager -> Hospital Operations Manager
 * - Departmental track: Employee -> Team Leader (or Supervisor) -> Manager -> Dept Head -> Hospital Ops Manager -> Hospital Admin -> Super Admin
 * - Fallback rule: If a department lacks an intermediate TL or Manager, escalates automatically to the next higher authority.
 */
export function resolveApprovalChain(
  requesterTier: HierarchyTier,
  options: {
    isWatchman?: boolean;
    hasTeamLeader?: boolean;
    hasManager?: boolean;
    hasDeptHead?: boolean;
  } = {}
): ApprovalChainStep[] {
  const hasTl = options.hasTeamLeader ?? true;
  const hasMgr = options.hasManager ?? true;
  const hasHead = options.hasDeptHead ?? true;

  if (
    requesterTier === "DOCTOR_JUNIOR" ||
    requesterTier === "DOCTOR_SENIOR" ||
    requesterTier === "DOCTOR_CHIEF"
  ) {
    return [
      {
        step: 1,
        tier: "MEDICAL_OPS_MANAGER",
        roleLabel: "Medical Operations Manager",
        actionLabel: "Recommend"
      },
      {
        step: 2,
        tier: "HOSPITAL_OPS_MANAGER",
        roleLabel: "Hospital Operations Manager",
        actionLabel: "Final Approve"
      }
    ];
  }

  if (requesterTier === "MEDICAL_OPS_MANAGER") {
    return [
      {
        step: 1,
        tier: "HOSPITAL_OPS_MANAGER",
        roleLabel: "Hospital Operations Manager",
        actionLabel: "Recommend"
      },
      {
        step: 2,
        tier: "HOSPITAL_ADMIN",
        roleLabel: "Hospital Administrator",
        actionLabel: "Final Approve"
      }
    ];
  }

  if (requesterTier === "EMPLOYEE") {
    const steps: ApprovalChainStep[] = [];
    if (hasTl) {
      steps.push({
        step: steps.length + 1,
        tier: options.isWatchman ? "SUPERVISOR" : "TEAM_LEADER",
        roleLabel: options.isWatchman ? "Supervisor" : "Team Leader",
        actionLabel: "Recommend"
      });
    }
    if (hasMgr) {
      steps.push({
        step: steps.length + 1,
        tier: "MANAGER",
        roleLabel: "Manager",
        actionLabel: "Final Approve"
      });
    } else if (hasHead) {
      steps.push({
        step: steps.length + 1,
        tier: "DEPT_HEAD",
        roleLabel: "Department Head",
        actionLabel: "Final Approve"
      });
    } else {
      steps.push({
        step: steps.length + 1,
        tier: "HOSPITAL_OPS_MANAGER",
        roleLabel: "Hospital Operations Manager",
        actionLabel: "Final Approve"
      });
    }
    return steps;
  }

  if (requesterTier === "TEAM_LEADER" || requesterTier === "SUPERVISOR") {
    const steps: ApprovalChainStep[] = [];
    if (hasMgr) {
      steps.push({
        step: steps.length + 1,
        tier: "MANAGER",
        roleLabel: "Manager",
        actionLabel: "Recommend"
      });
    }
    steps.push({
      step: steps.length + 1,
      tier: hasHead ? "DEPT_HEAD" : "HOSPITAL_OPS_MANAGER",
      roleLabel: hasHead ? "Department Head" : "Hospital Operations Manager",
      actionLabel: "Final Approve"
    });
    return steps;
  }

  if (requesterTier === "MANAGER") {
    const steps: ApprovalChainStep[] = [];
    if (hasHead) {
      steps.push({
        step: steps.length + 1,
        tier: "DEPT_HEAD",
        roleLabel: "Department Head",
        actionLabel: "Recommend"
      });
    }
    steps.push({
      step: steps.length + 1,
      tier: "HOSPITAL_OPS_MANAGER",
      roleLabel: "Hospital Operations Manager",
      actionLabel: "Final Approve"
    });
    return steps;
  }

  if (requesterTier === "DEPT_HEAD") {
    return [
      {
        step: 1,
        tier: "HOSPITAL_OPS_MANAGER",
        roleLabel: "Hospital Operations Manager",
        actionLabel: "Recommend"
      },
      {
        step: 2,
        tier: "HOSPITAL_ADMIN",
        roleLabel: "Hospital Administrator",
        actionLabel: "Final Approve"
      }
    ];
  }

  if (requesterTier === "HOSPITAL_OPS_MANAGER") {
    return [
      {
        step: 1,
        tier: "HOSPITAL_ADMIN",
        roleLabel: "Hospital Administrator",
        actionLabel: "Recommend"
      },
      {
        step: 2,
        tier: "SUPER_ADMIN",
        roleLabel: "Super Admin",
        actionLabel: "Final Approve"
      }
    ];
  }

  if (requesterTier === "HOSPITAL_ADMIN") {
    return [
      {
        step: 1,
        tier: "SUPER_ADMIN",
        roleLabel: "Super Admin",
        actionLabel: "Final Approve"
      }
    ];
  }

  return [
    {
      step: 1,
      tier: "BOARD_EXTERNAL",
      roleLabel: "Hospital Owner / Board of Directors (Outside ERP)",
      actionLabel: "Final Approve"
    }
  ];
}

export function canActOnApprovalStep(input: {
  actorTier: HierarchyTier;
  actorEmployeeId: string;
  actorDepartmentId?: string;
  requesterEmployeeId: string;
  requesterDepartmentId?: string;
  expectedStepTier: HierarchyTier | "BOARD_EXTERNAL";
}): { allowed: boolean; isAlternativeApprover?: boolean; reason?: string } {
  if (input.actorEmployeeId === input.requesterEmployeeId) {
    return { allowed: false, reason: "Requester cannot approve or reject their own request" };
  }
  if (input.expectedStepTier === "BOARD_EXTERNAL") {
    return {
      allowed: false,
      reason: "Super Admin requests require Hospital Owner / Board approval outside ERP"
    };
  }
  if (input.actorTier === "SUPER_ADMIN") {
    return {
      allowed: true,
      isAlternativeApprover: input.expectedStepTier !== "SUPER_ADMIN"
    };
  }

  const actorRank = TIER_DEFINITIONS[input.actorTier].rank;
  const expectedRank = TIER_DEFINITIONS[input.expectedStepTier].rank;
  if (actorRank < expectedRank) {
    return {
      allowed: false,
      reason: `Requires ${TIER_DEFINITIONS[input.expectedStepTier].title} or higher authorized authority`
    };
  }

  // Department-level approvers can only act within their own department (unless Hospital Ops/Admin)
  const crossDeptRoles: HierarchyTier[] = ["HOSPITAL_OPS_MANAGER", "HOSPITAL_ADMIN", "SUPER_ADMIN"];
  if (
    !crossDeptRoles.includes(input.actorTier) &&
    input.actorTier !== "MEDICAL_OPS_MANAGER" &&
    input.actorDepartmentId &&
    input.requesterDepartmentId &&
    input.actorDepartmentId !== input.requesterDepartmentId
  ) {
    return { allowed: false, reason: "Cross-department approval is restricted to Hospital Ops / Admin" };
  }

  // Alternative approver rule: next higher authority may step in if immediate approver is unavailable
  return {
    allowed: true,
    isAlternativeApprover: input.actorTier !== input.expectedStepTier
  };
}

/**
 * Deletion approval flow (medical records, finalized bills, payments and audit logs are never permanently deleted):
 * - Employee / TL / Manager -> Department Head (within dept) -> Hospital Ops Manager / Admin (if operational/admin) -> Super Admin (exceptional)
 */
export function resolveDeletionApprovalChain(
  requesterTier: HierarchyTier,
  scope: "department" | "operational" | "admin" | "exceptional" = "department"
): ApprovalChainStep[] {
  if (scope === "exceptional") {
    return [
      { step: 1, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Recommend" },
      { step: 2, tier: "SUPER_ADMIN", roleLabel: "Super Admin (Legal/Audit Reviewed)", actionLabel: "Final Approve" }
    ];
  }
  if (scope === "admin" || requesterTier === "DEPT_HEAD") {
    return [
      { step: 1, tier: "HOSPITAL_OPS_MANAGER", roleLabel: "Hospital Operations Manager", actionLabel: "Recommend" },
      { step: 2, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Final Approve" }
    ];
  }
  if (scope === "operational" || requesterTier === "MANAGER") {
    return [
      { step: 1, tier: "DEPT_HEAD", roleLabel: "Department Head", actionLabel: "Recommend" },
      { step: 2, tier: "HOSPITAL_OPS_MANAGER", roleLabel: "Hospital Operations Manager", actionLabel: "Final Approve" }
    ];
  }
  if (requesterTier.startsWith("DOCTOR_")) {
    return [
      { step: 1, tier: "MEDICAL_OPS_MANAGER", roleLabel: "Medical Operations Manager", actionLabel: "Recommend" },
      { step: 2, tier: "HOSPITAL_OPS_MANAGER", roleLabel: "Hospital Operations Manager", actionLabel: "Final Approve" }
    ];
  }
  return [
    { step: 1, tier: "DEPT_HEAD", roleLabel: "Department Head", actionLabel: "Final Approve" }
  ];
}

/**
 * Promotion approval flows matching the Hospital ERP Permissions policy:
 * - TO_TL: Manager (Recommend) -> Dept Head (Recommend) -> Hospital Admin (Final Approve)
 * - TO_MANAGER: Dept Head (Recommend) -> Hospital Ops Manager (Recommend) -> Hospital Admin (Final Approve)
 * - TO_DEPT_HEAD: Hospital Ops Manager (Recommend) -> Hospital Admin (Recommend) -> Super Admin (Final Approve)
 * - TO_HOSPITAL_OPS: Hospital Admin (Recommend) -> Super Admin (Final Approve)
 * - TO_HOSPITAL_ADMIN: Super Admin (Final Approve)
 * - TO_SUPER_ADMIN: Hospital Owner / Board of Directors (Outside ERP)
 */
export function resolvePromotionApprovalChain(
  targetTier: "TO_TL" | "TO_MANAGER" | "TO_DEPT_HEAD" | "TO_HOSPITAL_OPS" | "TO_HOSPITAL_ADMIN" | "TO_SUPER_ADMIN"
): ApprovalChainStep[] {
  switch (targetTier) {
    case "TO_TL":
      return [
        { step: 1, tier: "MANAGER", roleLabel: "Department Manager", actionLabel: "Recommend" },
        { step: 2, tier: "DEPT_HEAD", roleLabel: "Department Head", actionLabel: "Recommend" },
        { step: 3, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Final Approve" }
      ];
    case "TO_MANAGER":
      return [
        { step: 1, tier: "DEPT_HEAD", roleLabel: "Department Head", actionLabel: "Recommend" },
        { step: 2, tier: "HOSPITAL_OPS_MANAGER", roleLabel: "Hospital Operations Manager", actionLabel: "Recommend" },
        { step: 3, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Final Approve" }
      ];
    case "TO_DEPT_HEAD":
      return [
        { step: 1, tier: "HOSPITAL_OPS_MANAGER", roleLabel: "Hospital Operations Manager", actionLabel: "Recommend" },
        { step: 2, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Recommend" },
        { step: 3, tier: "SUPER_ADMIN", roleLabel: "Super Admin", actionLabel: "Final Approve" }
      ];
    case "TO_HOSPITAL_OPS":
      return [
        { step: 1, tier: "HOSPITAL_ADMIN", roleLabel: "Hospital Administrator", actionLabel: "Recommend" },
        { step: 2, tier: "SUPER_ADMIN", roleLabel: "Super Admin", actionLabel: "Final Approve" }
      ];
    case "TO_HOSPITAL_ADMIN":
      return [
        { step: 1, tier: "SUPER_ADMIN", roleLabel: "Super Admin", actionLabel: "Final Approve" }
      ];
    case "TO_SUPER_ADMIN":
      return [
        { step: 1, tier: "BOARD_EXTERNAL", roleLabel: "Hospital Owner / Board of Directors (Outside ERP)", actionLabel: "Final Approve" }
      ];
  }
}
