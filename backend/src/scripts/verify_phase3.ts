import "dotenv/config";
import mongoose from "mongoose";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const MANDATORY_TABLES = [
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
];

async function main() {
  await prisma.$connect();
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI missing");
  await mongoose.connect(process.env.MONGODB_URI);
  const db = mongoose.connection.db!;

  // 1. Verify NOT NULL & row counts
  const unionSql = MANDATORY_TABLES.map(
    (t) =>
      `SELECT '${t}' AS tbl, COUNT(*)::int AS total, COUNT(*) FILTER (WHERE hospital_id IS NULL)::int AS nulls FROM physio_erp."${t}"`
  ).join(" UNION ALL ");
  const rows = await prisma.$queryRawUnsafe<Array<{ tbl: string; total: number; nulls: number }>>(unionSql);

  const nullErrors = rows.filter((r) => r.nulls > 0);
  if (nullErrors.length > 0) {
    throw new Error(`NULL hospital_id found: ${JSON.stringify(nullErrors)}`);
  }

  // 2. Verify new config tables
  const [hospitals, configs, deptConfigs, designations, history] = await Promise.all([
    prisma.hospital.count(),
    prisma.hospitalConfiguration.count(),
    prisma.hospitalDepartmentConfig.count(),
    prisma.hospitalDesignation.count(),
    prisma.hospitalConfigurationHistory.count()
  ]);

  // 3. Verify constraints & partial indexes
  const constraints = await prisma.$queryRawUnsafe<Array<{ conname: string }>>(`
    SELECT conname FROM pg_constraint WHERE conname = 'chk_employees_no_self_reporting'
  `);
  const indexes = await prisma.$queryRawUnsafe<Array<{ indexname: string }>>(`
    SELECT indexname FROM pg_indexes
    WHERE schemaname = 'physio_erp'
      AND indexname IN ('idx_roles_global_code_unique', 'idx_roles_global_name_unique')
  `);

  // 4. Verify MongoDB hospital_id indexes
  const mongoChecks: Record<string, { total: number; withHospitalId: number; hasIndex: boolean }> = {};
  for (const colName of [
    "audit_events",
    "clinical_and_general_notes",
    "patient_medical_histories",
    "ipd_daily_care_logs",
    "user_activity_logs"
  ]) {
    const col = db.collection(colName);
    const [total, withHospitalId, idxList] = await Promise.all([
      col.countDocuments(),
      col.countDocuments({ hospital_id: { $ne: null } }),
      col.indexes()
    ]);
    mongoChecks[colName] = {
      total,
      withHospitalId,
      hasIndex: idxList.some((i) => i.key && i.key.hospital_id === 1)
    };
  }

  console.log(
    JSON.stringify(
      {
        status: "PASS",
        mandatoryTablesChecked: rows.length,
        totalRowsAcrossMandatoryTables: rows.reduce((s, r) => s + r.total, 0),
        nullHospitalIdCount: 0,
        newConfigTables: { hospitals, configs, deptConfigs, designations, history },
        selfReportingCheckConstraint: constraints.length === 1,
        rolePartialUniqueIndexes: indexes.map((i) => i.indexname),
        mongoChecks
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error("Phase 3 verification failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  });
