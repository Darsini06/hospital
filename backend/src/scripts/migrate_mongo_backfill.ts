import "dotenv/config";
import mongoose from "mongoose";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$connect();
  const mongoUri = process.env.MONGODB_URI;
  if (!mongoUri) throw new Error("MONGODB_URI missing");
  await mongoose.connect(mongoUri);
  const db = mongoose.connection.db;
  if (!db) throw new Error("MongoDB handle unavailable");

  // Build authoritative SQL ownership lookup maps
  const [patients, employees, userAccounts, doctors, ipdAdmissions, plans, invoices] =
    await Promise.all([
      prisma.patient.findMany({ select: { id: true, uhid: true, email: true, phone: true, hospital_id: true } }),
      prisma.employee.findMany({ select: { id: true, hospital_id: true } }),
      prisma.userAccount.findMany({ select: { id: true, username: true, email: true, hospital_id: true } }),
      prisma.doctor.findMany({ select: { id: true, hospital_id: true } }),
      prisma.ipdAdmission.findMany({ select: { id: true, hospital_id: true } }),
      prisma.physioTreatmentPlan.findMany({ select: { id: true, hospital_id: true } }),
      prisma.invoice.findMany({ select: { id: true, hospital_id: true } })
    ]);

  const patientMap = new Map(patients.map((p) => [p.id, p.hospital_id]));
  const patientUhidMap = new Map(patients.map((p) => [p.uhid, p.hospital_id]));
  const patientPhoneMap = new Map(patients.map((p) => [p.phone, p.hospital_id]));
  const empMap = new Map(employees.map((e) => [e.id, e.hospital_id]));
  const userMap = new Map(userAccounts.map((u) => [u.id, u.hospital_id]));
  const usernameMap = new Map(userAccounts.map((u) => [u.username.toLowerCase(), u.hospital_id]));
  const doctorMap = new Map(doctors.map((d) => [d.id, d.hospital_id]));
  const ipdMap = new Map(ipdAdmissions.map((i) => [i.id, i.hospital_id]));
  const planMap = new Map(plans.map((p) => [p.id, p.hospital_id]));
  const invoiceMap = new Map(invoices.map((i) => [i.id, i.hospital_id]));

  const report: Record<string, { total: number; updated: number; alreadySet: number; unownedLeftNull: number }> = {};

  const resolveOwner = (doc: any): string | null => {
    if (doc.patient_id && patientMap.has(String(doc.patient_id))) return patientMap.get(String(doc.patient_id))!;
    if (doc.uhid && patientUhidMap.has(String(doc.uhid))) return patientUhidMap.get(String(doc.uhid))!;
    if (doc.ipd_admission_id && ipdMap.has(String(doc.ipd_admission_id))) return ipdMap.get(String(doc.ipd_admission_id))!;
    if (doc.treatment_id && planMap.has(String(doc.treatment_id))) return planMap.get(String(doc.treatment_id))!;
    if (doc.billing_id && invoiceMap.has(String(doc.billing_id))) return invoiceMap.get(String(doc.billing_id))!;
    if (doc.doctor_id && doctorMap.has(String(doc.doctor_id))) return doctorMap.get(String(doc.doctor_id))!;
    if (doc.employee_id && empMap.has(String(doc.employee_id))) return empMap.get(String(doc.employee_id))!;
    if (doc.requester_employee_id && empMap.has(String(doc.requester_employee_id))) return empMap.get(String(doc.requester_employee_id))!;
    if (doc.nurse_id && empMap.has(String(doc.nurse_id))) return empMap.get(String(doc.nurse_id))!;
    if (doc.author_id && empMap.has(String(doc.author_id))) return empMap.get(String(doc.author_id))!;
    if (doc.recorded_by && empMap.has(String(doc.recorded_by))) return empMap.get(String(doc.recorded_by))!;
    if (doc.actor_id && userMap.has(String(doc.actor_id))) return userMap.get(String(doc.actor_id))!;
    if (doc.actor_id && empMap.has(String(doc.actor_id))) return empMap.get(String(doc.actor_id))!;
    if (doc.user_id && userMap.has(String(doc.user_id))) return userMap.get(String(doc.user_id))!;
    if (doc.user_name && usernameMap.has(String(doc.user_name).toLowerCase())) return usernameMap.get(String(doc.user_name).toLowerCase())!;
    if (doc.phone && patientPhoneMap.has(String(doc.phone))) return patientPhoneMap.get(String(doc.phone))!;
    return null;
  };

  const targetCollections = [
    "audit_events",
    "clinical_and_general_notes",
    "patient_medical_histories",
    "ipd_daily_care_logs",
    "user_activity_logs",
    "approval_requests",
    "consultation_bookings",
    "system_event_logs",
    "error_logs"
  ];

  for (const colName of targetCollections) {
    const col = db.collection(colName);
    const docs = await col.find({}).toArray();
    let updated = 0;
    let alreadySet = 0;
    let unownedLeftNull = 0;

    for (const doc of docs) {
      if (doc.hospital_id) {
        alreadySet++;
        continue;
      }
      const ownerHospitalId = resolveOwner(doc);
      if (ownerHospitalId) {
        await col.updateOne({ _id: doc._id }, { $set: { hospital_id: ownerHospitalId } });
        updated++;
      } else {
        unownedLeftNull++;
      }
    }

    await col.createIndex({ hospital_id: 1 });
    report[colName] = { total: docs.length, updated, alreadySet, unownedLeftNull };
  }

  console.log(JSON.stringify(report, null, 2));
}

main()
  .catch((err) => {
    console.error("MongoDB migration failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  });
