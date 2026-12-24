import { prisma } from "../config/databases";
import type { IApprovalStepRecord } from "../models/mongo.models";
import {
  buildHierarchyProfile,
  canActOnApprovalStep,
  resolveHierarchyTier,
  TIER_DEFINITIONS,
  type HierarchyTier
} from "../utils/hierarchy";

const CROSS_DEPT_EXEC_TIERS: HierarchyTier[] = [
  "HOSPITAL_OPS_MANAGER",
  "HOSPITAL_ADMIN",
  "SUPER_ADMIN"
];

/**
 * Resolves a dynamic, multi-step approval chain based on:
 * 1. The requester's actual reporting_manager_id chain in PostgreSQL.
 * 2. The department's configured active tiers (HospitalDepartmentConfig) and available active approvers.
 * 3. Authorized escalation to Hospital Ops Manager -> Hospital Admin -> Super Admin when intermediate tiers are absent.
 * Never hardcodes hospital-size branches and never allows self-approval.
 */
export async function resolveDynamicApprovalChain(params: {
  hospitalId: string;
  requesterEmployeeId: string;
  requestType:
    | "LEAVE_REQUEST"
    | "ATTENDANCE_CORRECTION"
    | "SHIFT_CHANGE"
    | "STAFF_ADDITION"
    | "PROMOTION"
    | "DELETION"
    | "ACCOUNT_CHANGE";
}): Promise<IApprovalStepRecord[]> {
  const { hospitalId, requesterEmployeeId, requestType } = params;

  const employees = await prisma.employee.findMany({
    where: { hospital_id: hospitalId, status: "Active" },
    include: {
      department: true,
      user_account: { include: { role: true } }
    }
  });

  const empMap = new Map(employees.map((e) => [e.id, e]));
  const requester = empMap.get(requesterEmployeeId);
  if (!requester) return [];

  const getTier = (emp: (typeof employees)[number]): HierarchyTier =>
    (emp.hierarchy_tier as HierarchyTier | null) ??
    resolveHierarchyTier({
      roleCode: emp.user_account?.role.code ?? emp.employee_type.toUpperCase(),
      employeeType: emp.employee_type,
      designation: emp.designation
    });

  const reqTier = getTier(requester);
  const reqProfile = buildHierarchyProfile({
    roleCode: requester.user_account?.role.code ?? requester.employee_type.toUpperCase(),
    employeeType: requester.employee_type,
    designation: requester.designation,
    departmentCode: requester.department.code
  });

  // Load department hierarchy configuration (optional override)
  const deptConfig = await prisma.hospitalDepartmentConfig.findUnique({
    where: {
      hospital_id_department_id: {
        hospital_id: hospitalId,
        department_id: requester.department_id
      }
    }
  });
  const enabledTiers = new Set<string>(
    Array.isArray(deptConfig?.enabled_tiers) ? (deptConfig.enabled_tiers as string[]) : []
  );

  const steps: IApprovalStepRecord[] = [];
  const seenApproverIds = new Set<string>([requesterEmployeeId]);

  // 1. Walk actual reporting_manager_id chain upward first
  let cursorId = requester.reporting_manager_id;
  let hops = 0;
  while (cursorId && hops < 10) {
    if (seenApproverIds.has(cursorId)) break;
    const mgr = empMap.get(cursorId);
    if (!mgr) break;

    seenApproverIds.add(mgr.id);
    const mgrTier = getTier(mgr);
    // Only include supervisors whose rank > requester rank
    if (TIER_DEFINITIONS[mgrTier].rank > reqProfile.rank) {
      steps.push({
        step: steps.length + 1,
        tier: mgrTier,
        role_label: TIER_DEFINITIONS[mgrTier].title,
        action_label: "Recommend",
        expected_approver_id: mgr.id,
        expected_approver_name: `${mgr.first_name} ${mgr.last_name}`.trim(),
        status: "Pending",
        acted_by_id: null,
        acted_by_name: null,
        comment: null,
        acted_at: null
      });
    }
    cursorId = mgr.reporting_manager_id;
    hops++;
  }

  // 2. If reporting_manager_id chain did not reach a sufficient authority level,
  //    resolve from actual active approvers in the same department -> Medical Ops -> Hospital Ops -> Admin
  if (steps.length === 0) {
    const deptTiersOrder: HierarchyTier[] =
      reqProfile.track === "Doctor"
        ? ["MEDICAL_OPS_MANAGER"]
        : ["TEAM_LEADER", "SUPERVISOR", "MANAGER", "DEPT_HEAD"];

    const candidatesInDept = employees.filter(
      (e) =>
        e.id !== requesterEmployeeId &&
        e.department_id === requester.department_id &&
        TIER_DEFINITIONS[getTier(e)].rank > reqProfile.rank
    );

    for (const tier of deptTiersOrder) {
      if (enabledTiers.size > 0 && !enabledTiers.has(tier) && tier !== "DEPT_HEAD") continue;
      const match = candidatesInDept.find((e) => getTier(e) === tier);
      if (match && !seenApproverIds.has(match.id)) {
        seenApproverIds.add(match.id);
        steps.push({
          step: steps.length + 1,
          tier,
          role_label: TIER_DEFINITIONS[tier].title,
          action_label: "Recommend",
          expected_approver_id: match.id,
          expected_approver_name: `${match.first_name} ${match.last_name}`.trim(),
          status: "Pending",
          acted_by_id: null,
          acted_by_name: null,
          comment: null,
          acted_at: null
        });
      }
    }

    // If still no department-level approver exists (e.g., Small Hospital or no TL/Manager/Head),
    // escalate to next available executive in the same hospital
    if (steps.length === 0 || requestType === "PROMOTION" || requestType === "DELETION") {
      for (const execTier of CROSS_DEPT_EXEC_TIERS) {
        if (TIER_DEFINITIONS[execTier].rank <= reqProfile.rank) continue;
        const execMatch = employees.find(
          (e) => e.id !== requesterEmployeeId && getTier(e) === execTier
        );
        if (execMatch && !seenApproverIds.has(execMatch.id)) {
          seenApproverIds.add(execMatch.id);
          steps.push({
            step: steps.length + 1,
            tier: execTier,
            role_label: TIER_DEFINITIONS[execTier].title,
            action_label: "Recommend",
            expected_approver_id: execMatch.id,
            expected_approver_name: `${execMatch.first_name} ${execMatch.last_name}`.trim(),
            status: "Pending",
            acted_by_id: null,
            acted_by_name: null,
            comment: null,
            acted_at: null
          });
          // For standard requests (leave/shift/attendance), 1-2 executive steps are sufficient
          if (requestType !== "PROMOTION" && requestType !== "DELETION" && steps.length >= 2) {
            break;
          }
        }
      }
    }
  }

  // Fallback if hospital has only a single Super Admin / requester is top-level
  if (steps.length === 0) {
    const fallbackTier: HierarchyTier =
      reqTier === "HOSPITAL_ADMIN" || reqTier === "HOSPITAL_OPS_MANAGER"
        ? "SUPER_ADMIN"
        : "HOSPITAL_OPS_MANAGER";
    const fallbackEmp = employees.find(
      (e) => e.id !== requesterEmployeeId && getTier(e) === fallbackTier
    );
    steps.push({
      step: 1,
      tier: fallbackTier,
      role_label: TIER_DEFINITIONS[fallbackTier].title,
      action_label: "Final Approve",
      expected_approver_id: fallbackEmp?.id ?? null,
      expected_approver_name: fallbackEmp ? `${fallbackEmp.first_name} ${fallbackEmp.last_name}`.trim() : null,
      status: "Pending",
      acted_by_id: null,
      acted_by_name: null,
      comment: null,
      acted_at: null
    });
  }

  // Mark the last step as Final Approve
  if (steps.length > 0) {
    steps[steps.length - 1].action_label = "Final Approve";
  }

  return steps;
}

export function verifyActorForDynamicStep(params: {
  actorEmployeeId: string;
  actorTier: HierarchyTier;
  actorDepartmentId: string;
  requesterEmployeeId: string;
  requesterDepartmentId: string;
  step: IApprovalStepRecord;
}): { allowed: boolean; isAlternativeApprover: boolean; reason?: string } {
  const {
    actorEmployeeId,
    actorTier,
    actorDepartmentId,
    requesterEmployeeId,
    requesterDepartmentId,
    step
  } = params;

  if (actorEmployeeId === requesterEmployeeId) {
    return {
      allowed: false,
      isAlternativeApprover: false,
      reason: "Users cannot approve or reject their own request."
    };
  }

  // Direct match to assigned expected approver (e.g. reporting_manager_id)
  if (step.expected_approver_id && step.expected_approver_id === actorEmployeeId) {
    return { allowed: true, isAlternativeApprover: false };
  }

  const res = canActOnApprovalStep({
    actorTier,
    actorEmployeeId,
    actorDepartmentId,
    requesterEmployeeId,
    requesterDepartmentId,
    expectedStepTier: step.tier as HierarchyTier | "BOARD_EXTERNAL"
  });
  return {
    allowed: res.allowed,
    isAlternativeApprover: Boolean(res.isAlternativeApprover),
    reason: res.reason
  };
}
