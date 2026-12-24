import bcrypt from "bcryptjs";
import crypto from "crypto";
import { connectDatabases, disconnectDatabases, prisma } from "../config/databases";
import { HIERARCHY_ROLE_DEFS } from "../services/hierarchy.service";
import {
  AuditEventModel,
  ClinicalNoteModel,
  IpdDailyCareLogModel,
  PatientMedicalHistoryModel,
  SystemEventLogModel,
  UserActivityLogModel
} from "../models/mongo.models";

async function seed() {
  await connectDatabases();

  const existingDepts = await prisma.department.count();
  if (existingDepts > 0 && (await prisma.userAccount.count()) > 0) {
    console.log("Database already seeded — skipping duplicate seed.");
    await disconnectDatabases();
    return;
  }

  console.log("Seeding Hospital ERP PostgreSQL & MongoDB...");

  const hospital =
    (await prisma.hospital.findUnique({ where: { code: "HOSP-001" } })) ??
    (await prisma.hospital.create({
      data: { code: "HOSP-001", name: "PhysioCare Hospital", is_active: true }
    }));
  const hospitalId = hospital.id;

  // 1. Departments
  const deptDefs = [
    { code: "PHYSIO", name: "Physiotherapy & Rehab", is_clinical: true },
    { code: "ORTHO", name: "Orthopedics", is_clinical: true },
    { code: "GEN", name: "General Medicine", is_clinical: true },
    { code: "NURS", name: "Nursing", is_clinical: true },
    { code: "ADMIN", name: "Administration", is_clinical: false },
    { code: "BILL", name: "Billing", is_clinical: false },
    { code: "HR", name: "Human Resources", is_clinical: false },
    { code: "FIN", name: "Accounts & Finance", is_clinical: false },
    { code: "SEC", name: "Security & Facility", is_clinical: false }
  ];
  for (const d of deptDefs) {
    await prisma.department.upsert({
      where: { hospital_id_code: { hospital_id: hospitalId, code: d.code } },
      update: {},
      create: { ...d, hospital_id: hospitalId }
    });
  }
  const depts = Object.fromEntries(
    (await prisma.department.findMany({ where: { hospital_id: hospitalId } })).map((d) => [d.code, d])
  );

  // 2. Merged Roles (including organizational hierarchy roles)
  const roleDefs = [
    ...HIERARCHY_ROLE_DEFS,
    {
      code: "RECEPTIONIST",
      name: "Receptionist",
      permissions: {
        dashboard: ["view"],
        patients: ["view", "create", "edit"],
        doctors: ["view"],
        appointments: ["view", "create", "edit"],
        physio: ["view"],
        opd: ["view", "create"],
        ipd: ["view"],
        billing: ["view"]
      }
    },
    {
      code: "DOCTOR",
      name: "Doctor",
      permissions: {
        dashboard: ["view"],
        patients: ["view", "edit"],
        doctors: ["view"],
        appointments: ["view"],
        physio: ["view", "create", "edit", "session"],
        opd: ["view", "vitals", "consult"],
        ipd: ["view", "admit", "discharge"]
      }
    },
    {
      code: "NURSE",
      name: "Nurse",
      permissions: {
        dashboard: ["view"],
        patients: ["view"],
        appointments: ["view"],
        physio: ["view"],
        opd: ["view", "vitals"],
        ipd: ["view", "vitals", "care_log"]
      }
    },
    {
      code: "BILLING_STAFF",
      name: "Billing Staff",
      permissions: {
        dashboard: ["view"],
        patients: ["view"],
        appointments: ["view"],
        physio: ["view"],
        opd: ["view"],
        ipd: ["view"],
        billing: ["view", "create", "discount", "refund"]
      }
    },
    { code: "WATCHMAN", name: "Watchman", permissions: { dashboard: ["view"], appointments: ["view"] } },
    {
      code: "HR",
      name: "HR",
      permissions: {
        dashboard: ["view"],
        doctors: ["view"],
        hr: ["view", "manage", "payroll"],
        permissions: ["view", "manage"],
        audit: ["view"]
      }
    },
    {
      code: "ACCOUNTANT",
      name: "Accountant",
      permissions: {
        dashboard: ["view"],
        billing: ["view"],
        hr: ["view"],
        finance: ["view", "manage"]
      }
    }
  ];
  for (const r of roleDefs) {
    const existingRole = await prisma.role.findFirst({
      where: { hospital_id: null, code: r.code }
    });
    if (!existingRole) {
      await prisma.role.create({
        data: { ...r, hospital_id: null, is_system_role: true }
      });
    }
  }
  const roles = Object.fromEntries(
    (await prisma.role.findMany({ where: { hospital_id: null } })).map((r) => [r.code, r])
  );

  // 3. Shifts, Leave Types, Chart of Accounts
  const shiftDefs = [
    { code: "MORN", name: "Morning Shift", start: "07:00", end: "15:00", break_minutes: 30 },
    { code: "EVE", name: "Evening Shift", start: "15:00", end: "23:00", break_minutes: 30 },
    { code: "NIGHT", name: "Night Shift", start: "23:00", end: "07:00", break_minutes: 30 },
    { code: "GEN", name: "General Day", start: "09:00", end: "17:30", break_minutes: 45 }
  ];
  for (const s of shiftDefs) {
    await prisma.shift.upsert({
      where: { hospital_id_code: { hospital_id: hospitalId, code: s.code } },
      update: {},
      create: {
        hospital_id: hospitalId,
        code: s.code,
        name: s.name,
        start_time: new Date(`1970-01-01T${s.start}:00.000Z`),
        end_time: new Date(`1970-01-01T${s.end}:00.000Z`),
        break_minutes: s.break_minutes
      }
    });
  }
  const shifts = Object.fromEntries(
    (await prisma.shift.findMany({ where: { hospital_id: hospitalId } })).map((s) => [s.code, s])
  );

  const leaveTypeDefs = [
    { code: "CL", name: "Casual Leave", max_days_per_year: 12, is_paid: true },
    { code: "SL", name: "Sick Leave", max_days_per_year: 10, is_paid: true },
    { code: "EL", name: "Earned Leave", max_days_per_year: 15, is_paid: true },
    { code: "LWP", name: "Leave Without Pay", max_days_per_year: 30, is_paid: false }
  ];
  for (const lt of leaveTypeDefs) {
    await prisma.leaveType.upsert({
      where: { hospital_id_code: { hospital_id: hospitalId, code: lt.code } },
      update: {},
      create: { ...lt, hospital_id: hospitalId }
    });
  }
  const leaveTypes = Object.fromEntries(
    (await prisma.leaveType.findMany({ where: { hospital_id: hospitalId } })).map((l) => [l.code, l])
  );

  const accountDefs = [
    { account_code: "1000", account_name: "Cash in Hand", account_type: "Asset" },
    { account_code: "1010", account_name: "Clinic Bank Account", account_type: "Asset" },
    { account_code: "4000", account_name: "OPD Consultation Revenue", account_type: "Income" },
    { account_code: "4010", account_name: "IPD & Bed Revenue", account_type: "Income" },
    { account_code: "4040", account_name: "Physiotherapy Package Revenue", account_type: "Income" },
    { account_code: "5000", account_name: "Staff Salaries & Payroll", account_type: "Expense" },
    { account_code: "5020", account_name: "Clinic Rent, Utilities & Maint.", account_type: "Expense" },
    { account_code: "5030", account_name: "Patient Refunds", account_type: "Expense" }
  ];
  for (const a of accountDefs) {
    await prisma.financialAccount.upsert({
      where: { hospital_id_account_code: { hospital_id: hospitalId, account_code: a.account_code } },
      update: {},
      create: { ...a, hospital_id: hospitalId }
    });
  }
  const accounts = Object.fromEntries(
    (await prisma.financialAccount.findMany({ where: { hospital_id: hospitalId } })).map((a) => [a.account_code, a])
  );

  // 4. Unified Employees + User Accounts (default demo password: Clinic@2026)
  const passwordHash = await bcrypt.hash("Clinic@2026", 10);
  const staffDefs = [
    { code: "EMP-01001", dept: "ADMIN", type: "Admin", desig: "Clinic Director", first: "Darsini", last: "CS", phone: "9840011001", email: "darsinics@physiocare.local", salary: 95000, role: "SUPER_ADMIN", username: "darsinics", extra: {} },
    { code: "EMP-01002", dept: "PHYSIO", type: "Doctor", desig: "Chief Physiotherapist", first: "Arun", last: "Kumar", phone: "9840011002", email: "arun@physiocare.local", salary: 85000, role: "DOCTOR", username: "dr.arun", extra: {} },
    { code: "EMP-01003", dept: "ORTHO", type: "Doctor", desig: "Orthopedic Consultant", first: "Meera", last: "Nair", phone: "9840011003", email: "meera@physiocare.local", salary: 110000, role: "DOCTOR", username: "dr.meera", extra: {} },
    { code: "EMP-01004", dept: "NURS", type: "Nurse", desig: "Senior Ward Nurse", first: "Priya", last: "Menon", phone: "9840011004", email: "priya@physiocare.local", salary: 38000, role: "NURSE", username: "nurse.priya", extra: { billing: ["view"] } },
    { code: "EMP-01005", dept: "NURS", type: "Nurse", desig: "Staff Nurse", first: "Kavya", last: "S", phone: "9840011005", email: "kavya@physiocare.local", salary: 32000, role: "NURSE", username: "nurse.kavya", extra: {} },
    { code: "EMP-01006", dept: "BILL", type: "Biller", desig: "Senior Billing Executive", first: "Darsini", last: "M", phone: "9840011006", email: "darsini@physiocare.local", salary: 35000, role: "BILLING_STAFF", username: "biller.darsini", extra: {} },
    { code: "EMP-01007", dept: "ADMIN", type: "Receptionist", desig: "Front Desk Coordinator", first: "Anitha", last: "K", phone: "9840011007", email: "anitha@physiocare.local", salary: 28000, role: "RECEPTIONIST", username: "recep.anitha", extra: {} },
    { code: "EMP-01008", dept: "HR", type: "HR", desig: "HR Manager", first: "Deepak", last: "Verma", phone: "9840011008", email: "deepak@physiocare.local", salary: 48000, role: "HR", username: "hr.deepak", extra: {} },
    { code: "EMP-01009", dept: "FIN", type: "Accountant", desig: "Senior Accountant", first: "Suresh", last: "Iyer", phone: "9840011009", email: "suresh@physiocare.local", salary: 52000, role: "ACCOUNTANT", username: "acc.suresh", extra: {} },
    { code: "EMP-01010", dept: "SEC", type: "Watchman", desig: "Main Gate Security", first: "Raju", last: "Singh", phone: "9840011010", email: "raju@physiocare.local", salary: 18000, role: "WATCHMAN", username: "sec.raju", extra: {} }
  ];

  const empMap: Record<string, { id: string }> = {};
  const userMap: Record<string, { id: string }> = {};

  for (const s of staffDefs) {
    const emp = await prisma.employee.upsert({
      where: { hospital_id_employee_code: { hospital_id: hospitalId, employee_code: s.code } },
      update: {},
      create: {
        hospital_id: hospitalId,
        employee_code: s.code,
        department_id: depts[s.dept].id,
        employee_type: s.type,
        designation: s.desig,
        first_name: s.first,
        last_name: s.last,
        phone: s.phone,
        email: s.email,
        date_of_joining: new Date("2024-03-01"),
        status: "Active",
        basic_salary: s.salary
      }
    });
    empMap[s.code] = emp;

    const ua = await prisma.userAccount.upsert({
      where: { username: s.username },
      update: {},
      create: {
        hospital_id: hospitalId,
        employee_id: emp.id,
        role_id: roles[s.role].id,
        username: s.username,
        email: s.email,
        password_hash: passwordHash,
        extra_permissions: s.extra,
        revoked_permissions: {},
        is_active: true
      }
    });
    userMap[s.username] = ua;
  }

  // 5. Doctors & Schedules
  const docArun = await prisma.doctor.upsert({
    where: { hospital_id_registration_number: { hospital_id: hospitalId, registration_number: "IAP-PT-44210" } },
    update: {},
    create: {
      hospital_id: hospitalId,
      employee_id: empMap["EMP-01002"].id,
      department_id: depts.PHYSIO.id,
      registration_number: "IAP-PT-44210",
      specialization: "Musculoskeletal & Sports Physiotherapy",
      qualification: "BPT, MPT (Ortho)",
      experience_years: 9,
      consultation_fee: 600,
      follow_up_fee: 400,
      avg_consultation_minutes: 30,
      is_available_for_booking: true
    }
  });
  const docMeera = await prisma.doctor.upsert({
    where: { hospital_id_registration_number: { hospital_id: hospitalId, registration_number: "MCI-OR-88921" } },
    update: {},
    create: {
      hospital_id: hospitalId,
      employee_id: empMap["EMP-01003"].id,
      department_id: depts.ORTHO.id,
      registration_number: "MCI-OR-88921",
      specialization: "Orthopedic & Spine Surgery",
      qualification: "MBBS, MS (Ortho)",
      experience_years: 12,
      consultation_fee: 900,
      follow_up_fee: 500,
      avg_consultation_minutes: 20,
      is_available_for_booking: true
    }
  });

  if ((await prisma.doctorSchedule.count()) === 0) {
    await prisma.doctorSchedule.createMany({
      data: [
        { hospital_id: hospitalId, doctor_id: docArun.id, day_of_week: 1, start_time: new Date("1970-01-01T09:00:00Z"), end_time: new Date("1970-01-01T14:00:00Z"), slot_duration_minutes: 30, consultation_room: "PT-01" },
        { hospital_id: hospitalId, doctor_id: docMeera.id, day_of_week: 1, start_time: new Date("1970-01-01T10:00:00Z"), end_time: new Date("1970-01-01T14:00:00Z"), slot_duration_minutes: 20, consultation_room: "OPD-02" }
      ]
    });
  }

  // 6. Patients
  const patRamesh = await prisma.patient.upsert({
    where: { hospital_id_uhid: { hospital_id: hospitalId, uhid: "UHID-2026-100001" } },
    update: {},
    create: {
      hospital_id: hospitalId,
      uhid: "UHID-2026-100001",
      first_name: "Ramesh",
      last_name: "Sharma",
      date_of_birth: new Date("1989-05-14"),
      gender: "Male",
      blood_group: "B+",
      phone: "9876543210",
      email: "ramesh@example.com",
      insurance_provider: "Star Health",
      registered_by: empMap["EMP-01007"].id
    }
  });
  const patLakshmi = await prisma.patient.upsert({
    where: { hospital_id_uhid: { hospital_id: hospitalId, uhid: "UHID-2026-100002" } },
    update: {},
    create: {
      hospital_id: hospitalId,
      uhid: "UHID-2026-100002",
      first_name: "Lakshmi",
      last_name: "Devi",
      date_of_birth: new Date("1968-11-20"),
      gender: "Female",
      blood_group: "O+",
      phone: "9876501122",
      email: "lakshmi@example.com",
      insurance_provider: "HDFC Ergo",
      registered_by: empMap["EMP-01007"].id
    }
  });
  const patKarthik = await prisma.patient.upsert({
    where: { hospital_id_uhid: { hospital_id: hospitalId, uhid: "UHID-2026-100003" } },
    update: {},
    create: {
      hospital_id: hospitalId,
      uhid: "UHID-2026-100003",
      first_name: "Karthik",
      last_name: "Raj",
      date_of_birth: new Date("1996-02-08"),
      gender: "Male",
      blood_group: "A+",
      phone: "9811223344",
      email: "karthik@example.com",
      registered_by: empMap["EMP-01007"].id
    }
  });

  // 7. Wards, Rooms, Beds
  const wardGen = await prisma.ward.upsert({
    where: { hospital_id_code: { hospital_id: hospitalId, code: "REHAB-G" } },
    update: {},
    create: { hospital_id: hospitalId, code: "REHAB-G", name: "Rehab General Ward", department_id: depts.NURS.id, ward_type: "General", floor_number: "1st Floor" }
  });
  const wardPvt = await prisma.ward.upsert({
    where: { hospital_id_code: { hospital_id: hospitalId, code: "PVT-1" } },
    update: {},
    create: { hospital_id: hospitalId, code: "PVT-1", name: "Private Recovery Wing", department_id: depts.ORTHO.id, ward_type: "Private", floor_number: "2nd Floor" }
  });

  const room101 = await prisma.room.upsert({
    where: { ward_id_room_number: { ward_id: wardGen.id, room_number: "101" } },
    update: {},
    create: { hospital_id: hospitalId, ward_id: wardGen.id, room_number: "101", room_type: "Shared", daily_charge: 1200 }
  });
  const room201 = await prisma.room.upsert({
    where: { ward_id_room_number: { ward_id: wardPvt.id, room_number: "201" } },
    update: {},
    create: { hospital_id: hospitalId, ward_id: wardPvt.id, room_number: "201", room_type: "Single", daily_charge: 2800 }
  });

  const bed1 = await prisma.bed.upsert({
    where: { room_id_bed_number: { room_id: room101.id, bed_number: "101-A" } },
    update: {},
    create: { hospital_id: hospitalId, room_id: room101.id, bed_number: "101-A", status: "Occupied" }
  });
  await prisma.bed.upsert({
    where: { room_id_bed_number: { room_id: room101.id, bed_number: "101-B" } },
    update: {},
    create: { hospital_id: hospitalId, room_id: room101.id, bed_number: "101-B", status: "Available" }
  });
  await prisma.bed.upsert({
    where: { room_id_bed_number: { room_id: room201.id, bed_number: "201-A" } },
    update: {},
    create: { hospital_id: hospitalId, room_id: room201.id, bed_number: "201-A", status: "Available" }
  });

  // 7b. Physiotherapy Treatments Catalog
  const treatmentDefs = [
    { code: "TRT-001", name: "ACL Knee Post-Op Rehab", category: "Orthopedic Rehab", default_sessions: 10, session_gap_days: 2, skip_sundays: true, default_package_fee: 5000, per_session_fee: 600 },
    { code: "TRT-002", name: "Cervical Spondylosis Therapy", category: "Spine Care", default_sessions: 5, session_gap_days: 1, skip_sundays: true, default_package_fee: 2500, per_session_fee: 550 },
    { code: "TRT-003", name: "Lumbar Stabilization Rehab", category: "Spine Care", default_sessions: 10, session_gap_days: 2, skip_sundays: true, default_package_fee: 4800, per_session_fee: 550 },
    { code: "TRT-004", name: "Frozen Shoulder Mobilization", category: "Joint Rehab", default_sessions: 8, session_gap_days: 3, skip_sundays: true, default_package_fee: 4000, per_session_fee: 550 }
  ];
  for (const t of treatmentDefs) {
    await prisma.physioTreatment.upsert({
      where: { hospital_id_code: { hospital_id: hospitalId, code: t.code } },
      update: {},
      create: { ...t, hospital_id: hospitalId }
    });
  }

  // 8. Sample Operational Records (if empty)
  if ((await prisma.physioTreatmentPlan.count()) === 0) {
    const inv1 = await prisma.invoice.create({
      data: {
        hospital_id: hospitalId,
        invoice_number: "INV-100001",
        patient_id: patRamesh.id,
        billing_type: "Physiotherapy-Package",
        subtotal_amount: 5000,
        discount_amount: 500,
        total_amount: 4500,
        paid_amount: 4500,
        status: "Paid",
        generated_by: empMap["EMP-01006"].id,
        updated_by: empMap["EMP-01001"].id
      }
    });

    const plan1 = await prisma.physioTreatmentPlan.create({
      data: {
        hospital_id: hospitalId,
        plan_number: "PHY-100001",
        patient_id: patRamesh.id,
        doctor_id: docArun.id,
        billing_id: inv1.id,
        treatment_name: "ACL Knee Post-Op Rehab (10 Sessions)",
        total_sessions: 10,
        attended_sessions: 4,
        package_fee: 5000,
        discount_amount: 500,
        payment_type: "Full-Package",
        status: "Active",
        created_by: empMap["EMP-01002"].id
      }
    });

    const sessNoteId = crypto.randomUUID();
    for (let i = 1; i <= 10; i++) {
      await prisma.physioSession.create({
        data: {
          hospital_id: hospitalId,
          treatment_id: plan1.id,
          patient_id: patRamesh.id,
          doctor_id: docArun.id,
          billing_id: inv1.id,
          session_number: i,
          scheduled_date: new Date(`2026-12-${String(i + 1).padStart(2, "0")}`),
          attended_at: i <= 4 ? new Date(`2026-12-${String(i + 1).padStart(2, "0")}T10:00:00Z`) : null,
          attendance_status: i <= 4 ? "Attended" : "Scheduled",
          mongo_note_id: i === 4 ? sessNoteId : null,
          created_by: empMap["EMP-01002"].id
        }
      });
    }

    await prisma.payment.create({
      data: {
        hospital_id: hospitalId,
        payment_number: "PAY-100001",
        invoice_id: inv1.id,
        patient_id: patRamesh.id,
        amount: 4500,
        payment_method: "UPI",
        transaction_reference: "UTR9981223",
        status: "Completed",
        received_by: empMap["EMP-01006"].id
      }
    });

    await prisma.financialTransaction.create({
      data: {
        hospital_id: hospitalId,
        transaction_number: "TX-2026-0001",
        transaction_type: "Income",
        account_id: accounts["4040"].id,
        department_id: depts.PHYSIO.id,
        amount: 4500,
        payment_mode: "UPI",
        category: "Physiotherapy-Package",
        invoice_id: inv1.id,
        recorded_by: empMap["EMP-01009"].id
      }
    });

    await ClinicalNoteModel.create({
      note_id: sessNoteId,
      note_type: "physio_session",
      patient_id: patRamesh.id,
      doctor_id: docArun.id,
      treatment_id: plan1.id,
      author_id: empMap["EMP-01002"].id,
      author_name: "Arun Kumar",
      author_role: "Doctor",
      title: "Session #4 Progress",
      content: "Knee flexion improved to 110 deg. Completed straight leg raises and stationary cycling."
    });
  }

  if ((await prisma.appointment.count()) === 0) {
    const apt1 = await prisma.appointment.create({
      data: {
        hospital_id: hospitalId,
        appointment_number: "APT-100001",
        patient_id: patKarthik.id,
        doctor_id: docMeera.id,
        department_id: depts.ORTHO.id,
        appointment_date: new Date("2026-12-14"),
        slot_start_time: new Date("1970-01-01T11:00:00Z"),
        booking_channel: "Online",
        visit_type: "New",
        token_number: 1,
        status: "Checked-In",
        booked_by: empMap["EMP-01007"].id
      }
    });

    const opd1 = await prisma.opdVisit.create({
      data: {
        hospital_id: hospitalId,
        opd_number: "OPD-100001",
        patient_id: patKarthik.id,
        appointment_id: apt1.id,
        doctor_id: docMeera.id,
        department_id: depts.ORTHO.id,
        visit_status: "Vitals-Recorded",
        registered_by: empMap["EMP-01007"].id
      }
    });

    await prisma.patientVitals.create({
      data: {
        hospital_id: hospitalId,
        patient_id: patKarthik.id,
        opd_visit_id: opd1.id,
        temperature_c: 36.8,
        blood_pressure_systolic: 120,
        blood_pressure_diastolic: 80,
        pulse_bpm: 74,
        spo2_percent: 99,
        recorded_by: empMap["EMP-01004"].id
      }
    });
  }

  if ((await prisma.ipdAdmission.count()) === 0) {
    const adm1 = await prisma.ipdAdmission.create({
      data: {
        hospital_id: hospitalId,
        ipd_number: "IPD-100001",
        patient_id: patLakshmi.id,
        admitting_doctor_id: docMeera.id,
        department_id: depts.ORTHO.id,
        current_bed_id: bed1.id,
        admission_type: "Planned",
        status: "Admitted",
        expected_discharge_date: new Date("2026-12-20"),
        admitted_by: empMap["EMP-01007"].id
      }
    });

    await prisma.bedAllocation.create({
      data: {
        hospital_id: hospitalId,
        ipd_admission_id: adm1.id,
        bed_id: bed1.id,
        daily_rate: 1200,
        allocated_by: empMap["EMP-01004"].id
      }
    });

    await IpdDailyCareLogModel.insertMany([
      {
        log_id: crypto.randomUUID(),
        ipd_admission_id: adm1.id,
        bed_id: bed1.id,
        patient_id: patLakshmi.id,
        day_number: 1,
        log_date: new Date("2026-12-10"),
        shift_name: "Morning",
        nurse_id: empMap["EMP-01004"].id,
        nurse_name: "Priya Menon",
        observations: "Admitted comfortably post-TKR. Ice pack applied, limb elevated.",
        treatments_given: ["Ankle pumps", "Cryotherapy"],
        intake_ml: 1400,
        output_ml: 1100,
        pain_score: 6
      },
      {
        log_id: crypto.randomUUID(),
        ipd_admission_id: adm1.id,
        bed_id: bed1.id,
        patient_id: patLakshmi.id,
        day_number: 2,
        log_date: new Date("2026-12-11"),
        shift_name: "Morning",
        nurse_id: empMap["EMP-01005"].id,
        nurse_name: "Kavya S",
        observations: "Assisted standing by bedside with walker. Wound dressing dry & intact.",
        treatments_given: ["Walker mobilization", "Quad sets"],
        intake_ml: 1650,
        output_ml: 1350,
        pain_score: 5
      }
    ]);
  }

  if ((await prisma.leaveRequest.count()) === 0) {
    await prisma.leaveRequest.create({
      data: {
        hospital_id: hospitalId,
        employee_id: empMap["EMP-01005"].id,
        leave_type_id: leaveTypes.CL.id,
        start_date: new Date("2026-12-18"),
        end_date: new Date("2026-12-19"),
        total_days: 2,
        status: "Pending"
      }
    });
    await prisma.shiftSchedule.create({
      data: {
        hospital_id: hospitalId,
        employee_id: empMap["EMP-01004"].id,
        shift_id: shifts.MORN.id,
        department_id: depts.NURS.id,
        shift_date: new Date("2026-12-14"),
        status: "Scheduled"
      }
    });
  }

  // 9. MongoDB Patient Medical Histories + Initial Audit / Activity Logs
  if ((await PatientMedicalHistoryModel.countDocuments()) === 0) {
    await PatientMedicalHistoryModel.insertMany([
      {
        history_id: crypto.randomUUID(),
        patient_id: patRamesh.id,
        uhid: patRamesh.uhid,
        allergies: ["Penicillin (Mild rash)"],
        chronic_conditions: ["Right ACL Reconstruction"],
        past_surgeries: ["Right Knee Arthroscopy"],
        current_medications: ["Calcium + Vit D3"],
        extended_profile: { address: "42 Anna Nagar, Chennai", emergency_contact: "Sunita Sharma - 9876543211" },
        summary_notes: "Active runner recovering post-ACL surgery."
      },
      {
        history_id: crypto.randomUUID(),
        patient_id: patLakshmi.id,
        uhid: patLakshmi.uhid,
        allergies: ["None known"],
        chronic_conditions: ["Hypertension", "Osteoarthritis"],
        past_surgeries: ["Right Total Knee Replacement"],
        current_medications: ["Amlodipine 5mg"],
        extended_profile: { address: "18 Gandhi Road, Chennai", emergency_contact: "Mohan - 9876501199" },
        summary_notes: "Admitted for 10-day post-TKR inpatient rehabilitation."
      }
    ]);
  }

  if ((await AuditEventModel.countDocuments()) === 0) {
    await AuditEventModel.create({
      event_id: crypto.randomUUID(),
      actor_id: userMap["darsinics"].id,
      actor_role: "Admin",
      actor_name: "Darsini CS",
      entity_type: "system_seed",
      action: "CREATE",
      changed_fields: ["initial_clinic_setup"],
      new_values: { seeded_staff: staffDefs.length },
      timestamp: new Date()
    });
    await UserActivityLogModel.create({
      event_id: crypto.randomUUID(),
      user_id: userMap["darsinics"].id,
      user_name: "Darsini CS",
      actor_role: "Admin",
      action: "SYSTEM_INITIALIZED",
      module: "auth",
      timestamp: new Date()
    });
    await SystemEventLogModel.create({
      event_id: crypto.randomUUID(),
      entity_type: "seed",
      action: "INITIAL_SEED_COMPLETED",
      timestamp: new Date()
    });
  }

  console.log("Seed completed successfully! Staff login password for seeded accounts: Clinic@2026");
  await disconnectDatabases();
}

seed().catch(async (err) => {
  console.error("Seed failed:", err);
  await disconnectDatabases();
  process.exit(1);
});
