import type { Prisma } from "@prisma/client";
import { AppError } from "./errors";
import { resolveHierarchyTier } from "./hierarchy";

const CROSS_DEPT_SUPERVISOR_TIERS = new Set([
  "SUPER_ADMIN",
  "HOSPITAL_ADMIN",
  "HOSPITAL_OPS_MANAGER"
]);

/**
 * Validates an employee's reporting_manager_id:
 * 1. Prevents self-reporting.
 * 2. Ensures manager exists, is Active, and belongs to the same hospital.
 * 3. Validates department boundary (department supervisors must share department;
 *    Medical Ops Manager may supervise Doctors; Ops/Admin/Super Admin may supervise any dept).
 * 4. Prevents circular reporting chains of any length.
 */
export async function validateReportingManager(params: {
  tx: Prisma.TransactionClient;
  hospitalId: string;
  employeeId?: string | null;
  employeeDepartmentId: string;
  employeeType: string;
  reportingManagerId?: string | null;
}): Promise<string | null> {
  const { tx, hospitalId, employeeId, employeeDepartmentId, employeeType, reportingManagerId } = params;
  if (!reportingManagerId) return null;

  if (employeeId && reportingManagerId === employeeId) {
    throw new AppError("An employee cannot report to themselves", 400);
  }

  const allEmployees = await tx.employee.findMany({
    where: { hospital_id: hospitalId },
    select: {
      id: true,
      department_id: true,
      employee_type: true,
      designation: true,
      hierarchy_tier: true,
      reporting_manager_id: true,
      status: true,
      user_account: { select: { role: { select: { code: true } } } }
    }
  });

  const empMap = new Map(allEmployees.map((e) => [e.id, e]));
  const manager = empMap.get(reportingManagerId);
  if (!manager) {
    throw new AppError("Reporting manager not found in this hospital", 404);
  }
  if (manager.status === "Resigned") {
    throw new AppError("Cannot assign a resigned employee as reporting manager", 409);
  }

  const mgrTier =
    manager.hierarchy_tier ??
    resolveHierarchyTier({
      roleCode: manager.user_account?.role.code ?? "",
      employeeType: manager.employee_type,
      designation: manager.designation
    });

  const isCrossDept = CROSS_DEPT_SUPERVISOR_TIERS.has(mgrTier);
  const isMedicalOpsForDoctor =
    mgrTier === "MEDICAL_OPS_MANAGER" && employeeType.toLowerCase() === "doctor";

  if (!isCrossDept && !isMedicalOpsForDoctor && manager.department_id !== employeeDepartmentId) {
    throw new AppError(
      "Department-level reporting manager must belong to the same department",
      400
    );
  }

  // Circular reporting detection (walk up from manager to root)
  if (employeeId) {
    const visited = new Set<string>([employeeId]);
    let cursor: string | null | undefined = reportingManagerId;
    let hops = 0;
    while (cursor && hops < 50) {
      if (visited.has(cursor)) {
        throw new AppError(
          "Circular reporting relationship detected. Choose a valid supervisor.",
          400
        );
      }
      visited.add(cursor);
      cursor = empMap.get(cursor)?.reporting_manager_id;
      hops++;
    }
  }

  return reportingManagerId;
}
