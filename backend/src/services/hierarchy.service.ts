import { prisma } from "../config/databases";
import { buildHierarchyProfile } from "../utils/hierarchy";

export const HIERARCHY_ROLE_DEFS = [
  { code: "SUPER_ADMIN", name: "Super Admin", permissions: { all: ["*"] } },
  {
    code: "HOSPITAL_ADMIN",
    name: "Hospital Administrator",
    permissions: {
      dashboard: ["view"],
      doctors: ["view", "manage"],
      hr: ["view", "manage", "payroll"],
      permissions: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "HOSPITAL_OPS_MANAGER",
    name: "Hospital Operations Manager",
    permissions: {
      dashboard: ["view"],
      patients: ["view"],
      doctors: ["view"],
      appointments: ["view"],
      physio: ["view"],
      opd: ["view"],
      ipd: ["view"],
      billing: ["view"],
      finance: ["view"],
      hr: ["view", "manage"],
      permissions: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "MEDICAL_OPS_MANAGER",
    name: "Medical Operations Manager",
    permissions: {
      dashboard: ["view"],
      patients: ["view"],
      doctors: ["view", "manage"],
      appointments: ["view"],
      physio: ["view", "create", "edit", "session"],
      opd: ["view", "vitals", "consult"],
      ipd: ["view", "admit", "discharge"],
      hr: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "DEPT_HEAD",
    name: "Department Head",
    permissions: {
      dashboard: ["view"],
      patients: ["view"],
      doctors: ["view"],
      appointments: ["view"],
      physio: ["view"],
      opd: ["view", "vitals"],
      ipd: ["view", "admit", "discharge", "vitals", "care_log"],
      hr: ["view", "manage"],
      permissions: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "MANAGER",
    name: "Department Manager",
    permissions: {
      dashboard: ["view"],
      patients: ["view"],
      doctors: ["view"],
      appointments: ["view"],
      physio: ["view"],
      opd: ["view", "vitals"],
      ipd: ["view", "admit", "vitals", "care_log"],
      hr: ["view", "manage"],
      permissions: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "TEAM_LEADER",
    name: "Team Leader",
    permissions: {
      dashboard: ["view"],
      patients: ["view"],
      appointments: ["view"],
      physio: ["view"],
      opd: ["view", "vitals"],
      ipd: ["view", "vitals", "care_log"],
      hr: ["view"],
      audit: ["view"]
    }
  },
  {
    code: "SUPERVISOR",
    name: "Facility Supervisor",
    permissions: {
      dashboard: ["view"],
      appointments: ["view"],
      hr: ["view"],
      audit: ["view"]
    }
  }
];

let rolesSynced = false;

export async function ensureHierarchyRoles(): Promise<void> {
  if (rolesSynced) return;
  for (const r of HIERARCHY_ROLE_DEFS) {
    const existing = await prisma.role.findFirst({
      where: { hospital_id: null, code: r.code }
    });
    if (existing) {
      await prisma.role.update({
        where: { id: existing.id },
        data: { permissions: r.permissions }
      });
    } else {
      await prisma.role.create({
        data: { ...r, hospital_id: null, is_system_role: true }
      });
    }
  }
  rolesSynced = true;
}

export async function buildOrgHierarchySnapshot(hospitalId?: string) {
  await ensureHierarchyRoles();
  const [departments, employees] = await Promise.all([
    prisma.department.findMany({
      where: { is_active: true, ...(hospitalId ? { hospital_id: hospitalId } : {}) },
      orderBy: { name: "asc" }
    }),
    prisma.employee.findMany({
      relationLoadStrategy: "join",
      where: { status: { not: "Resigned" }, ...(hospitalId ? { hospital_id: hospitalId } : {}) },
      include: {
        department: true,
        user_account: { include: { role: true } }
      },
      orderBy: [{ employee_code: "asc" }]
    })
  ]);

  const mapped = employees.map((e) => {
    const roleCode = e.user_account?.role.code ?? e.employee_type.toUpperCase();
    const hierarchy = buildHierarchyProfile({
      roleCode,
      employeeType: e.employee_type,
      designation: e.designation,
      departmentCode: e.department.code
    });
    return {
      employee_id: e.id,
      employee_code: e.employee_code,
      full_name: `${e.first_name} ${e.last_name}`.trim(),
      employee_type: e.employee_type,
      designation: e.designation,
      department_id: e.department_id,
      department_code: e.department.code,
      department_name: e.department.name,
      has_login: Boolean(e.user_account),
      is_login_active: e.user_account?.is_active ?? false,
      username: e.user_account?.username ?? null,
      role_code: e.user_account?.role.code ?? null,
      role_name: e.user_account?.role.name ?? null,
      hierarchy
    };
  });

  return { departments, staff: mapped };
}
