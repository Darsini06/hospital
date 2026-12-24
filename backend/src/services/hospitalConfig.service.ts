import { Prisma } from "@prisma/client";
import { prisma } from "../config/databases";
import { queueOutboxEvent } from "./audit.service";
import type { AuthenticatedUser } from "../types/auth.types";
import { AppError } from "../utils/errors";
import type { HierarchyTier } from "../utils/hierarchy";

export type HospitalSizeType = "SMALL" | "MEDIUM" | "LARGE" | "CUSTOM";

export interface HospitalTemplateDefinition {
  size: HospitalSizeType;
  label: string;
  tagline: string;
  description: string;
  defaultGeneralTiers: HierarchyTier[];
  defaultMedicalTiers: HierarchyTier[];
  optionalTiers: HierarchyTier[];
}

export const HOSPITAL_TEMPLATES: Record<HospitalSizeType, HospitalTemplateDefinition> = {
  SMALL: {
    size: "SMALL",
    label: "Small Hospital",
    tagline: "Lean Clinic & Nursing Home",
    description:
      "Streamlined hierarchy (Staff → Department Head → Hospital Ops Manager → Hospital Admin → Super Admin). Team Leader and Manager tiers are optional.",
    defaultGeneralTiers: ["EMPLOYEE", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"],
    defaultMedicalTiers: ["DOCTOR_JUNIOR", "DOCTOR_SENIOR", "DOCTOR_CHIEF", "HOSPITAL_OPS_MANAGER"],
    optionalTiers: ["SUPERVISOR", "TEAM_LEADER", "MANAGER", "MEDICAL_OPS_MANAGER"]
  },
  MEDIUM: {
    size: "MEDIUM",
    label: "Medium Hospital",
    tagline: "Multi-Department Regional Facility",
    description:
      "Flexible mid-size structure with optional Team Leader and Manager levels per department, plus Department Head and Operations oversight.",
    defaultGeneralTiers: ["EMPLOYEE", "MANAGER", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"],
    defaultMedicalTiers: [
      "DOCTOR_JUNIOR",
      "DOCTOR_SENIOR",
      "DOCTOR_CHIEF",
      "MEDICAL_OPS_MANAGER",
      "HOSPITAL_OPS_MANAGER"
    ],
    optionalTiers: ["SUPERVISOR", "TEAM_LEADER", "MANAGER"]
  },
  LARGE: {
    size: "LARGE",
    label: "Large Hospital",
    tagline: "Full Multi-Tier Enterprise Hierarchy",
    description:
      "Complete organizational hierarchy with Staff, Team Leader / Supervisor, Manager, Department Head, Medical/Hospital Ops Managers, Hospital Admin & Super Admin.",
    defaultGeneralTiers: [
      "EMPLOYEE",
      "SUPERVISOR",
      "TEAM_LEADER",
      "MANAGER",
      "DEPT_HEAD",
      "HOSPITAL_OPS_MANAGER"
    ],
    defaultMedicalTiers: [
      "DOCTOR_JUNIOR",
      "DOCTOR_SENIOR",
      "DOCTOR_CHIEF",
      "MEDICAL_OPS_MANAGER",
      "HOSPITAL_OPS_MANAGER"
    ],
    optionalTiers: []
  },
  CUSTOM: {
    size: "CUSTOM",
    label: "Custom Configuration",
    tagline: "Tailored Department-Wise Governance",
    description:
      "Configure custom departments, designations, per-department hierarchy tiers, employee reporting lines, and approval workflows independently.",
    defaultGeneralTiers: ["EMPLOYEE", "TEAM_LEADER", "MANAGER", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"],
    defaultMedicalTiers: [
      "DOCTOR_JUNIOR",
      "DOCTOR_SENIOR",
      "DOCTOR_CHIEF",
      "MEDICAL_OPS_MANAGER",
      "HOSPITAL_OPS_MANAGER"
    ],
    optionalTiers: ["SUPERVISOR", "TEAM_LEADER", "MANAGER", "DEPT_HEAD", "MEDICAL_OPS_MANAGER"]
  }
};

export function isMedicalDepartment(dept: { code: string; name: string }): boolean {
  const c = dept.code.toUpperCase();
  const n = dept.name.toLowerCase();
  return c === "PHYSIO" || c === "ORTHO" || c === "GEN" || c === "MED" || n.includes("physio") || n.includes("medicine") || n.includes("ortho");
}

export async function getHospitalConfigBundle(hospitalId: string) {
  const [hospital, config, departments, deptConfigs, designations, history, employees] =
    await Promise.all([
      prisma.hospital.findUnique({ where: { id: hospitalId } }),
      prisma.hospitalConfiguration.findUnique({
        where: { hospital_id: hospitalId },
        include: { updater: { select: { id: true, first_name: true, last_name: true, employee_code: true } } }
      }),
      prisma.department.findMany({
        where: { hospital_id: hospitalId },
        orderBy: { name: "asc" }
      }),
      prisma.hospitalDepartmentConfig.findMany({
        where: { hospital_id: hospitalId },
        include: { department: true }
      }),
      prisma.hospitalDesignation.findMany({
        where: { hospital_id: hospitalId },
        include: { department: true },
        orderBy: [{ employee_type: "asc" }, { sort_order: "asc" }, { name: "asc" }]
      }),
      prisma.hospitalConfigurationHistory.findMany({
        where: { hospital_id: hospitalId },
        include: { changer: { select: { id: true, first_name: true, last_name: true, employee_code: true } } },
        orderBy: { version: "desc" },
        take: 30
      }),
      prisma.employee.findMany({
        where: { hospital_id: hospitalId, status: { not: "Resigned" } },
        select: {
          id: true,
          employee_code: true,
          first_name: true,
          last_name: true,
          employee_type: true,
          designation: true,
          department_id: true,
          reporting_manager_id: true,
          hierarchy_tier: true
        },
        orderBy: { employee_code: "asc" }
      })
    ]);

  return {
    hospital,
    configuration: config,
    templates: Object.values(HOSPITAL_TEMPLATES),
    departments,
    departmentConfigs: deptConfigs,
    designations,
    history,
    employees
  };
}

export async function previewHospitalTemplateChange(
  hospitalId: string,
  targetSize: HospitalSizeType
) {
  const [currentConfig, deptConfigs, designations, employees] = await Promise.all([
    prisma.hospitalConfiguration.findUnique({ where: { hospital_id: hospitalId } }),
    prisma.hospitalDepartmentConfig.findMany({
      where: { hospital_id: hospitalId },
      include: { department: true }
    }),
    prisma.hospitalDesignation.findMany({ where: { hospital_id: hospitalId } }),
    prisma.employee.findMany({
      where: { hospital_id: hospitalId, status: { not: "Resigned" } },
      select: { id: true, first_name: true, last_name: true, employee_type: true, designation: true, reporting_manager_id: true }
    })
  ]);

  const template = HOSPITAL_TEMPLATES[targetSize];
  const departmentPreviews = deptConfigs.map((dc) => {
    const currentTiers = Array.isArray(dc.enabled_tiers) ? (dc.enabled_tiers as string[]) : [];
    const proposedTiers =
      targetSize === "CUSTOM"
        ? currentTiers
        : isMedicalDepartment(dc.department)
          ? template.defaultMedicalTiers
          : template.defaultGeneralTiers;
    return {
      department_id: dc.department_id,
      department_name: dc.department.name,
      department_code: dc.department.code,
      current_tiers: currentTiers,
      proposed_tiers: proposedTiers,
      changed: JSON.stringify(currentTiers) !== JSON.stringify(proposedTiers)
    };
  });

  const optionalTiersSet = new Set<string>(template.optionalTiers);
  const designationSummary = designations.map((d) => ({
    id: d.id,
    name: d.name,
    employee_type: d.employee_type,
    hierarchy_tier: d.hierarchy_tier,
    currently_active: d.is_active,
    recommended_optional: optionalTiersSet.has(d.hierarchy_tier)
  }));

  return {
    currentSize: (currentConfig?.hospital_size ?? "LARGE") as HospitalSizeType,
    targetSize,
    isLocked: currentConfig?.is_locked ?? true,
    preservedEmployeesCount: employees.length,
    preservedReportingCount: employees.filter((e) => Boolean(e.reporting_manager_id)).length,
    departmentPreviews,
    designationSummary,
    guarantees: [
      "All existing employees, patients, clinical records, and financial data are preserved.",
      "Existing employee designations, roles, and permissions are NOT automatically modified.",
      "No sensitive permissions (Billing/Finance/Admin) are automatically granted on upgrade."
    ]
  };
}

export async function applyHospitalTemplateChange(params: {
  hospitalId: string;
  targetSize: HospitalSizeType;
  actor: AuthenticatedUser;
  requestId?: string;
  note?: string;
}) {
  const { hospitalId, targetSize, actor, requestId, note } = params;
  const template = HOSPITAL_TEMPLATES[targetSize];

  return prisma.$transaction(async (tx) => {
    const current = await tx.hospitalConfiguration.findUnique({
      where: { hospital_id: hospitalId }
    });
    if (!current) throw new AppError("Hospital configuration not found", 404);
    if (current.is_locked) {
      throw new AppError(
        "Hospital configuration is locked. Unlock configuration before applying size template changes.",
        409
      );
    }

    const previousSize = current.hospital_size;
    const nextVersion = current.version + 1;
    const action =
      targetSize === "CUSTOM"
        ? "CUSTOMIZE"
        : previousSize !== targetSize
          ? "UPGRADE"
          : "CUSTOMIZE";

    const deptConfigs = await tx.hospitalDepartmentConfig.findMany({
      where: { hospital_id: hospitalId },
      include: { department: true }
    });

    const deptChanges: Array<{ department: string; from: unknown; to: unknown }> = [];
    if (targetSize !== "CUSTOM") {
      for (const dc of deptConfigs) {
        const nextTiers = isMedicalDepartment(dc.department)
          ? template.defaultMedicalTiers
          : template.defaultGeneralTiers;
        if (JSON.stringify(dc.enabled_tiers) !== JSON.stringify(nextTiers)) {
          deptChanges.push({
            department: dc.department.name,
            from: dc.enabled_tiers,
            to: nextTiers
          });
          await tx.hospitalDepartmentConfig.update({
            where: { id: dc.id },
            data: { enabled_tiers: nextTiers as Prisma.InputJsonValue }
          });
        }
      }
    }

    const updatedConfig = await tx.hospitalConfiguration.update({
      where: { hospital_id: hospitalId },
      data: {
        hospital_size: targetSize,
        version: nextVersion,
        updated_by: actor.employeeId
      }
    });

    await tx.hospitalConfigurationHistory.create({
      data: {
        hospital_id: hospitalId,
        version: nextVersion,
        previous_size: previousSize,
        new_size: targetSize,
        action,
        changes_summary: {
          note: note ?? `Applied ${template.label} template`,
          department_changes: deptChanges
        } as Prisma.InputJsonValue,
        snapshot: {
          hospital_size: targetSize,
          is_locked: updatedConfig.is_locked,
          dept_configs_updated: deptChanges.length
        } as Prisma.InputJsonValue,
        changed_by: actor.employeeId
      }
    });

    await queueOutboxEvent(tx, {
      hospitalId,
      actor,
      entityType: "hospital_configurations",
      entityId: updatedConfig.id,
      action: "CONFIG_TEMPLATE_APPLIED",
      changedFields: ["hospital_size", "version"],
      oldValues: { hospital_size: previousSize, version: current.version },
      newValues: { hospital_size: targetSize, version: nextVersion },
      requestId
    });

    return updatedConfig;
  });
}
