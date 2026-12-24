import "dotenv/config";
import mongoose from "mongoose";
import { PrismaClient } from "@prisma/client";
import { ConsultationBookingModel } from "../models/mongo.models";

const prisma = new PrismaClient();

const ADMIN_CONTROLS_CONSULTATIONS = [
  {
    consultation_id: "admin-con-2001",
    consultation_code: "CON-2001",
    lead_code: "CRM-1011",
    name: "Vigneshwaran K",
    date_of_birth: "1989-02-17",
    gender: "Male",
    native_place: "Tirunelveli",
    phone: "9842991101",
    alternate_phone: "9443991101",
    doctor: "Associate Physiotherapist",
    consultation_type: "In-Clinic Consultation",
    consultation_date: "2026-12-14",
    time_slot: "Morning (9:30 AM - 12:30 PM)",
    condition: "Back & Neck Pain Rehab",
    notes: "Called clinic helpline today morning after severe lower back spasm.",
    status: "SCHEDULED" as const
  },
  {
    consultation_id: "admin-con-2002",
    consultation_code: "CON-2002",
    lead_code: "CRM-1004",
    name: "Lakshmi Narayanan",
    gender: "Female",
    native_place: "Nagercoil",
    phone: "9655210987",
    doctor: "Dr. Abdul Cader",
    consultation_type: "In-Clinic Consultation",
    consultation_date: "2026-12-03",
    time_slot: "05:30 PM",
    condition: "Back & Neck Pain Rehab",
    notes: "IT professional working remotely from Nagercoil; stiff neck & shoulder pain for 3 months.",
    status: "COMPLETED" as const
  },
  {
    consultation_id: "admin-con-2003",
    consultation_code: "CON-2003",
    lead_code: "CRM-1007",
    name: "Muthu Selvam",
    gender: "Male",
    native_place: "Ambasamudram",
    phone: "9944123987",
    alternate_phone: "9486223311",
    doctor: "Dr. Abdul Cader",
    consultation_type: "In-Clinic Consultation",
    consultation_date: "2026-12-04",
    time_slot: "09:30 AM",
    condition: "Post-Surgery Rehabilitation",
    notes: "Total knee replacement 4 weeks post-op; daughter accompanied for initial enquiry.",
    status: "SCHEDULED" as const
  },
  {
    consultation_id: "admin-con-2004",
    consultation_code: "CON-2004",
    lead_code: "CRM-1001",
    name: "Karthik Subramanian",
    gender: "Male",
    native_place: "Tirunelveli",
    phone: "9842156789",
    alternate_phone: "9443187654",
    doctor: "Dr. Abdul Cader",
    consultation_type: "In-Clinic Consultation",
    consultation_date: "2026-12-18",
    time_slot: "Morning (9:30 AM - 12:30 PM)",
    condition: "Class IV Laser Therapy",
    notes: "Enquired via WhatsApp about chronic L4-L5 lower back pain radiating to right leg.",
    status: "SCHEDULED" as const
  },
  {
    consultation_id: "admin-con-2005",
    consultation_code: "CON-2005",
    lead_code: "CRM-1008",
    name: "Divya Bharathi",
    gender: "Female",
    native_place: "Kovilpatti",
    phone: "8056778899",
    doctor: "Dr. Abdul Cader",
    consultation_type: "In-Clinic Consultation",
    consultation_date: "2026-12-04",
    time_slot: "Morning (9:30 AM - 12:30 PM)",
    condition: "Medical Acupuncture",
    notes: "Enquired on Instagram about dry needling & acupuncture for chronic tension headaches.",
    status: "SCHEDULED" as const
  }
];

async function main() {
  await prisma.$connect();
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI missing");
  await mongoose.connect(process.env.MONGODB_URI);

  const hosp = await prisma.hospital.findUnique({ where: { code: "HOSP-001" } });
  if (!hosp) throw new Error("HOSP-001 not found");

  // Remove old placeholder sample if CON-2001 is being replaced cleanly
  await ConsultationBookingModel.deleteMany({
    hospital_id: hosp.id,
    consultation_id: { $in: ["consult-sample-1", `consult-sample-${hosp.id.slice(0, 8)}`] }
  });

  for (const row of ADMIN_CONTROLS_CONSULTATIONS) {
    await ConsultationBookingModel.findOneAndUpdate(
      { consultation_code: row.consultation_code },
      {
        $set: {
          hospital_id: hosp.id,
          ...row,
          is_deleted: false,
          source_channel: "Admin Controls",
          created_by_name: "Admin Controls Sync",
          updated_by_name: "Admin Controls Sync"
        }
      },
      { upsert: true, new: true }
    );
  }

  const total = await ConsultationBookingModel.countDocuments({ hospital_id: hosp.id, is_deleted: { $ne: true } });
  console.log(JSON.stringify({ synced: ADMIN_CONTROLS_CONSULTATIONS.length, totalInHosp001: total }));
}

main()
  .catch((err) => {
    console.error("Sync failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  });
