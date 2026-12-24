import "dotenv/config";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const backupDir = path.resolve(process.cwd(), "..", "backups", timestamp);
  fs.mkdirSync(backupDir, { recursive: true });

  await prisma.$connect();

  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) {
    throw new Error("MONGODB_URI is missing in environment");
  }
  await mongoose.connect(mongoUri);
  const mongoDb = mongoose.connection.db;
  if (!mongoDb) {
    throw new Error("MongoDB connection db handle unavailable");
  }

  // 1. Export all 34 PostgreSQL tables
  const pgData: Record<string, unknown[]> = {
    departments: await prisma.department.findMany(),
    roles: await prisma.role.findMany(),
    employees: await prisma.employee.findMany(),
    user_accounts: await prisma.userAccount.findMany(),
    shifts: await prisma.shift.findMany(),
    shift_schedules: await prisma.shiftSchedule.findMany(),
    employee_attendance: await prisma.employeeAttendance.findMany(),
    leave_types: await prisma.leaveType.findMany(),
    leave_requests: await prisma.leaveRequest.findMany(),
    payroll_runs: await prisma.payrollRun.findMany(),
    payroll_items: await prisma.payrollItem.findMany(),
    doctors: await prisma.doctor.findMany(),
    doctor_schedules: await prisma.doctorSchedule.findMany(),
    doctor_leaves: await prisma.doctorLeave.findMany(),
    patients: await prisma.patient.findMany(),
    appointments: await prisma.appointment.findMany(),
    opd_visits: await prisma.opdVisit.findMany(),
    wards: await prisma.ward.findMany(),
    rooms: await prisma.room.findMany(),
    beds: await prisma.bed.findMany(),
    ipd_admissions: await prisma.ipdAdmission.findMany(),
    bed_allocations: await prisma.bedAllocation.findMany(),
    patient_vitals: await prisma.patientVitals.findMany(),
    consultations: await prisma.consultation.findMany(),
    invoices: await prisma.invoice.findMany(),
    physio_treatments: await prisma.physioTreatment.findMany(),
    physio_treatment_plans: await prisma.physioTreatmentPlan.findMany(),
    physio_sessions: await prisma.physioSession.findMany(),
    invoice_items: await prisma.invoiceItem.findMany(),
    payments: await prisma.payment.findMany(),
    refunds: await prisma.refund.findMany(),
    financial_accounts: await prisma.financialAccount.findMany(),
    financial_transactions: await prisma.financialTransaction.findMany(),
    audit_outbox: await prisma.auditOutbox.findMany()
  };

  fs.writeFileSync(
    path.join(backupDir, "postgres_backup.json"),
    JSON.stringify(pgData, null, 2),
    "utf-8"
  );
  fs.copyFileSync(
    path.resolve(process.cwd(), "prisma", "schema.prisma"),
    path.join(backupDir, "schema.prisma.bak")
  );

  // 2. Export all MongoDB collections
  const collections = await mongoDb.listCollections().toArray();
  const mongoData: Record<string, unknown[]> = {};
  const mongoSummary: Record<string, { total: number; missingHospitalId: number; withPatientOrEmployeeOrActor: number }> = {};

  for (const col of collections) {
    const docs = await mongoDb.collection(col.name).find({}).toArray();
    mongoData[col.name] = docs;
    let missingHospitalId = 0;
    let withOwnerLink = 0;
    for (const d of docs) {
      if (!d.hospital_id) missingHospitalId++;
      if (
        d.patient_id ||
        d.employee_id ||
        d.requester_id ||
        d.actor_id ||
        d.doctor_id ||
        d.ipd_admission_id ||
        d.treatment_id ||
        d.billing_id
      ) {
        withOwnerLink++;
      }
    }
    mongoSummary[col.name] = {
      total: docs.length,
      missingHospitalId,
      withPatientOrEmployeeOrActor: withOwnerLink
    };
  }

  fs.writeFileSync(
    path.join(backupDir, "mongodb_backup.json"),
    JSON.stringify(mongoData, null, 2),
    "utf-8"
  );

  // 3. Verify PostgreSQL row counts and duplicate checks
  const pgCounts: Record<string, number> = {};
  for (const [table, rows] of Object.entries(pgData)) {
    pgCounts[table] = rows.length;
  }

  // Check duplicates on key columns before scoped unique migration
  const checkDup = (rows: any[], keyFn: (r: any) => string) => {
    const seen = new Set<string>();
    const dups: string[] = [];
    for (const r of rows) {
      const k = keyFn(r);
      if (seen.has(k)) dups.push(k);
      seen.add(k);
    }
    return dups;
  };

  const duplicateChecks = {
    department_code: checkDup(pgData.departments, (r) => String(r.code)),
    department_name: checkDup(pgData.departments, (r) => String(r.name)),
    role_code: checkDup(pgData.roles, (r) => String(r.code)),
    employee_code: checkDup(pgData.employees, (r) => String(r.employee_code)),
    patient_uhid: checkDup(pgData.patients, (r) => String(r.uhid)),
    doctor_reg: checkDup(pgData.doctors, (r) => String(r.registration_number)),
    payroll_period: checkDup(pgData.payroll_runs, (r) => `${r.payroll_month}-${r.payroll_year}`),
    invoice_number: checkDup(pgData.invoices, (r) => String(r.invoice_number)),
    payment_number: checkDup(pgData.payments, (r) => String(r.payment_number)),
    refund_number: checkDup(pgData.refunds, (r) => String(r.refund_number))
  };

  const manifest = {
    timestamp,
    backupDir,
    pgCounts,
    mongoSummary,
    duplicateChecks
  };

  fs.writeFileSync(
    path.join(backupDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    "utf-8"
  );

  console.log(JSON.stringify(manifest, null, 2));
}

main()
  .catch((err) => {
    console.error("Backup/Verification failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  });
