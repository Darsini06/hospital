import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { resolveHierarchyTier } from "../utils/hierarchy.js";

const prisma = new PrismaClient();

const MANDATORY_HOSPITAL_TABLES = [
  "departments",
  "employees",
  "user_accounts",
  "shifts",
  "shift_schedules",
  "employee_attendance",
  "leave_types",
  "leave_requests",
  "payroll_runs",
  "payroll_items",
  "doctors",
  "doctor_schedules",
  "doctor_leaves",
  "patients",
  "appointments",
  "opd_visits",
  "wards",
  "rooms",
  "beds",
  "ipd_admissions",
  "bed_allocations",
  "patient_vitals",
  "consultations",
  "invoices",
  "physio_treatments",
  "physio_treatment_plans",
  "physio_sessions",
  "invoice_items",
  "payments",
  "refunds",
  "financial_accounts",
  "financial_transactions"
] as const;

async function main() {
  await prisma.$connect();

  const result = await prisma.$transaction(
    async (tx) => {
      // 1. Ensure HOSP-001 exists
      let hospital = await tx.hospital.findUnique({ where: { code: "HOSP-001" } });
      if (!hospital) {
        hospital = await tx.hospital.create({
          data: {
            code: "HOSP-001",
            name: "PhysioCare Hospital",
            is_active: true
          }
        });
      }

      // 2. Backfill hospital_id on all 32 mandatory tables + audit_outbox in batches
      const updatedCounts: Record<string, number> = {};
      await Promise.all(
        MANDATORY_HOSPITAL_TABLES.map(async (table) => {
          const count = await tx.$executeRawUnsafe(
            `UPDATE physio_erp."${table}" SET hospital_id = $1::uuid WHERE hospital_id IS NULL`,
            hospital!.id
          );
          updatedCounts[table] = Number(count);
        })
      );

      const [auditUpdated, customRolesUpdated] = await Promise.all([
        tx.$executeRawUnsafe(
          `UPDATE physio_erp."audit_outbox" SET hospital_id = $1::uuid WHERE hospital_id IS NULL`,
          hospital.id
        ),
        tx.$executeRawUnsafe(
          `UPDATE physio_erp."roles" SET hospital_id = $1::uuid WHERE hospital_id IS NULL AND is_system_role = false`,
          hospital.id
        )
      ]);
      updatedCounts["audit_outbox"] = Number(auditUpdated);
      updatedCounts["roles_custom"] = Number(customRolesUpdated);

      // 4. Verify zero NULLs in all 32 mandatory tables in one round-trip
      const unionSql = MANDATORY_HOSPITAL_TABLES.map(
        (t) => `SELECT '${t}' AS tbl, COUNT(*)::int AS cnt FROM physio_erp."${t}" WHERE hospital_id IS NULL`
      ).join(" UNION ALL ");
      const nullCheckRows = await tx.$queryRawUnsafe<Array<{ tbl: string; cnt: number }>>(unionSql);
      const nullViolations: Record<string, number> = {};
      for (const r of nullCheckRows) {
        if (r.cnt > 0) nullViolations[r.tbl] = r.cnt;
      }

      if (Object.keys(nullViolations).length > 0) {
        throw new Error(`Backfill verification failed, NULL hospital_id found: ${JSON.stringify(nullViolations)}`);
      }

      // 5. Initialize HospitalConfiguration (LARGE, locked, version 1) if not present
      let config = await tx.hospitalConfiguration.findUnique({
        where: { hospital_id: hospital.id }
      });

      const defaultWorkflowRules = {
        LEAVE_REQUEST: { requireApproval: true, allowEscalation: true, allowSelfApproval: false },
        ATTENDANCE_CORRECTION: { requireApproval: true, allowEscalation: true, allowSelfApproval: false },
        SHIFT_CHANGE: { requireApproval: true, allowEscalation: true, allowSelfApproval: false },
        STAFF_ADDITION: { requireApproval: true, allowEscalation: true, allowSelfApproval: false },
        PROMOTION: { requireApproval: true, allowEscalation: true, allowSelfApproval: false },
        DELETION: { requireApproval: true, allowEscalation: true, allowSelfApproval: false }
      };

      if (!config) {
        config = await tx.hospitalConfiguration.create({
          data: {
            hospital_id: hospital.id,
            hospital_size: "LARGE",
            is_locked: true,
            version: 1,
            workflow_rules: defaultWorkflowRules
          }
        });

        await tx.hospitalConfigurationHistory.create({
          data: {
            hospital_id: hospital.id,
            version: 1,
            previous_size: null,
            new_size: "LARGE",
            action: "INITIALIZE",
            changes_summary: { note: "Initialized default HOSP-001 configuration from existing seeded hospital" },
            snapshot: { hospital_size: "LARGE", is_locked: true, workflow_rules: defaultWorkflowRules }
          }
        });
      }

      // 6. Initialize HospitalDepartmentConfig for every department
      const departments = await tx.department.findMany({ where: { hospital_id: hospital.id } });
      const largeTiers = ["EMPLOYEE", "SUPERVISOR", "TEAM_LEADER", "MANAGER", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"];
      const doctorTiers = ["DOCTOR_JUNIOR", "DOCTOR_SENIOR", "DOCTOR_CHIEF", "MEDICAL_OPS_MANAGER", "HOSPITAL_OPS_MANAGER"];

      for (const dept of departments) {
        const existingDeptCfg = await tx.hospitalDepartmentConfig.findUnique({
          where: { hospital_id_department_id: { hospital_id: hospital.id, department_id: dept.id } }
        });
        if (!existingDeptCfg) {
          const isMedical = dept.code.toUpperCase() === "PHYSIO" || dept.code.toUpperCase() === "MED" || dept.name.toLowerCase().includes("physio");
          await tx.hospitalDepartmentConfig.create({
            data: {
              hospital_id: hospital.id,
              department_id: dept.id,
              is_enabled: dept.is_active,
              enabled_tiers: isMedical ? doctorTiers : largeTiers
            }
          });
        }
      }

      // 7. Seed HospitalDesignation from existing employees (preserving all existing designations!)
      const employees = await tx.employee.findMany({
        where: { hospital_id: hospital.id },
        include: { user_account: { include: { role: true } } }
      });

      const seenDesig = new Set<string>();
      let order = 1;
      for (const emp of employees) {
        const key = `${emp.employee_type}::${emp.designation}`;
        if (seenDesig.has(key)) continue;
        seenDesig.add(key);

        const tier = resolveHierarchyTier({
          roleCode: emp.user_account?.role?.code ?? "",
          employeeType: emp.employee_type,
          designation: emp.designation
        });
        await tx.hospitalDesignation.upsert({
          where: {
            hospital_id_employee_type_name: {
              hospital_id: hospital.id,
              employee_type: emp.employee_type,
              name: emp.designation
            }
          },
          update: {},
          create: {
            hospital_id: hospital.id,
            department_id: emp.department_id,
            employee_type: emp.employee_type,
            name: emp.designation,
            hierarchy_tier: tier,
            is_active: true,
            is_optional: tier === "TEAM_LEADER" || tier === "MANAGER" || tier === "SUPERVISOR",
            sort_order: order++
          }
        });
      }

      return {
        hospitalId: hospital.id,
        hospitalCode: hospital.code,
        updatedCounts,
        departmentsConfigured: departments.length,
        designationsSeeded: seenDesig.size
      };
    },
    { timeout: 180000 }
  );

  console.log(JSON.stringify(result, null, 2));
}

main()
  .catch((err) => {
    console.error("PG backfill failed (rolled back):", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
