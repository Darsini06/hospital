import crypto from "crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { ClinicalNoteModel, IpdDailyCareLogModel } from "../models/mongo.models";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent, recordMongoAudit } from "../services/audit.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

const createOpdSchema = z.object({
  patient_id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  follow_up_date: z.string().optional().or(z.literal(""))
});

const vitalsSchema = z.object({
  patient_id: z.string().uuid(),
  opd_visit_id: z.string().uuid().optional().nullable(),
  ipd_admission_id: z.string().uuid().optional().nullable(),
  temperature_c: z.coerce.number().min(30).max(45),
  blood_pressure_systolic: z.coerce.number().int().min(50).max(260),
  blood_pressure_diastolic: z.coerce.number().int().min(30).max(160),
  pulse_bpm: z.coerce.number().int().min(20).max(240),
  spo2_percent: z.coerce.number().min(50).max(100),
  weight_kg: z.coerce.number().min(1).max(350).optional(),
  height_cm: z.coerce.number().min(30).max(250).optional()
});

const consultSchema = z.object({
  diagnosis_code: z.string().max(30).optional().default(""),
  diagnosis_summary: z.string().min(2).max(2000),
  clinical_notes: z.string().min(2).max(5000)
});

const admitSchema = z.object({
  patient_id: z.string().uuid(),
  admitting_doctor_id: z.string().uuid(),
  bed_id: z.string().uuid(),
  source_opd_visit_id: z.string().uuid().optional().nullable(),
  admission_type: z.enum(["Planned", "Emergency", "Transfer"]).default("Planned"),
  expected_discharge_date: z.string().optional().or(z.literal(""))
});

const transferBedSchema = z.object({
  new_bed_id: z.string().uuid()
});

const careLogSchema = z.object({
  day_number: z.coerce.number().int().min(1).max(90),
  log_date: z.string().min(4),
  shift_name: z.enum(["Morning", "Evening", "Night"]),
  observations: z.string().min(2).max(3000),
  treatments_given: z.array(z.string()).default([]),
  intake_ml: z.coerce.number().min(0).max(10000).default(0),
  output_ml: z.coerce.number().min(0).max(10000).default(0),
  pain_score: z.coerce.number().int().min(0).max(10).default(0)
});

const createRoomBedSchema = z
  .object({
    room_id: z.string().uuid().optional().or(z.literal("")),
    ward_id: z.string().uuid().optional().or(z.literal("")),
    room_number: z.string().min(1).max(30).trim().optional().or(z.literal("")),
    room_type: z.enum(["Single", "Shared", "ICU", "Suite"]).default("Single"),
    daily_charge: z.coerce.number().min(0).default(2000),
    bed_number: z.string().min(1).max(30).trim()
  })
  .refine((d) => Boolean(d.room_id || (d.ward_id && d.room_number)), {
    message: "Select an existing room or choose a ward and room number"
  });

const updateBedSchema = z.object({
  bed_number: z.string().min(1).max(30).trim(),
  room_type: z.enum(["Single", "Shared", "ICU", "Suite"]).optional(),
  daily_charge: z.coerce.number().min(0).optional()
});

// ==================== OPD VISITS ====================

router.get(
  "/opd",
  requirePermission("opd", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";

    const where = {
      hospital_id: req.user!.hospitalId,
      ...(statusFilter !== "ALL" ? { visit_status: statusFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { opd_number: { contains: pg.search, mode: "insensitive" as const } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.opdVisit.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        patient: true,
        doctor: { include: { employee: true } },
        department: true,
        vitals: { include: { recorder: true }, orderBy: { recorded_at: "desc" } },
        consultations: {
          include: { doctor: { include: { employee: true } } },
          orderBy: { consultation_date: "desc" }
        }
      },
      orderBy: { visit_date: "desc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.opdVisit.count({ where }));

    const noteIds = items
      .flatMap((v) => v.consultations.map((c) => c.mongo_note_id))
      .filter((id): id is string => Boolean(id));
    const notes =
      noteIds.length > 0 && mongoose.connection.readyState === 1
        ? await ClinicalNoteModel.find({ note_id: { $in: noteIds } }).lean()
        : [];
    const noteMap = new Map(notes.map((n) => [n.note_id, n]));

    const enriched = items.map((v) => {
      const consultations = v.consultations.map((c) => ({
        ...c,
        clinical_note: c.mongo_note_id ? (noteMap.get(c.mongo_note_id) ?? null) : null
      }));
      return {
        ...v,
        consultations,
        consultation_note: consultations[0]?.clinical_note ?? null
      };
    });

    const enrichedWithAudit = await attachLastActivity("opd_visits", enriched, (v) => v.updated_by ?? v.registered_by);
    res.json(buildPaginatedResponse(enrichedWithAudit, total, pg));
  })
);

router.post(
  "/opd",
  requirePermission("opd", "create"),
  validateBody(createOpdSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createOpdSchema>;
    const user = req.user!;

    const visit = await prisma.$transaction(async (tx) => {
      assertSameHospital(
        await tx.patient.findUnique({ where: { id: body.patient_id } }),
        user.hospitalId,
        "Patient"
      );
      const doctor = assertSameHospital(
        await tx.doctor.findUnique({ where: { id: body.doctor_id } }),
        user.hospitalId,
        "Doctor"
      );

      const opdNumber = await generateNextCode(tx, "opd_visits", "opd_number", "OPD", 6, 100001, user.hospitalId);
      const created = await tx.opdVisit.create({
        data: {
          hospital_id: user.hospitalId,
          opd_number: opdNumber,
          patient_id: body.patient_id,
          doctor_id: doctor.id,
          department_id: doctor.department_id,
          visit_status: "Waiting",
          follow_up_date: body.follow_up_date ? new Date(body.follow_up_date) : null,
          registered_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "opd_visits",
        entityId: created.id,
        patientId: created.patient_id,
        action: "CREATE",
        changedFields: ["opd_number", "visit_status"],
        newValues: { opd_number: opdNumber },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(visit);
  })
);

router.get(
  "/vitals",
  requirePermission("opd", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const where = {
      hospital_id: req.user!.hospitalId,
      ...(pg.search
        ? {
            OR: [
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.patientVitals.findMany({
      relationLoadStrategy: "join",
      where,
      include: { patient: true, recorder: true },
      orderBy: { recorded_at: "desc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.patientVitals.count({ where }));

    res.json(buildPaginatedResponse(items, total, pg));
  })
);

router.post(
  "/vitals",
  requirePermission("opd", "vitals"),
  validateBody(vitalsSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof vitalsSchema>;
    if (!body.opd_visit_id && !body.ipd_admission_id) {
      throw new AppError("Either opd_visit_id or ipd_admission_id is required", 400);
    }
    if (body.opd_visit_id && body.ipd_admission_id) {
      throw new AppError("Specify only one encounter (OPD or IPD)", 400);
    }

    const user = req.user!;
    const bmi =
      body.weight_kg && body.height_cm
        ? Number((body.weight_kg / (body.height_cm / 100) ** 2).toFixed(1))
        : null;

    const vitals = await prisma.$transaction(async (tx) => {
      assertSameHospital(
        await tx.patient.findUnique({ where: { id: body.patient_id } }),
        user.hospitalId,
        "Patient"
      );
      if (body.opd_visit_id) {
        assertSameHospital(
          await tx.opdVisit.findUnique({ where: { id: body.opd_visit_id } }),
          user.hospitalId,
          "OPD visit"
        );
      }
      if (body.ipd_admission_id) {
        assertSameHospital(
          await tx.ipdAdmission.findUnique({ where: { id: body.ipd_admission_id } }),
          user.hospitalId,
          "IPD admission"
        );
      }

      const created = await tx.patientVitals.create({
        data: {
          hospital_id: user.hospitalId,
          patient_id: body.patient_id,
          opd_visit_id: body.opd_visit_id ?? null,
          ipd_admission_id: body.ipd_admission_id ?? null,
          temperature_c: body.temperature_c,
          blood_pressure_systolic: body.blood_pressure_systolic,
          blood_pressure_diastolic: body.blood_pressure_diastolic,
          pulse_bpm: body.pulse_bpm,
          spo2_percent: body.spo2_percent,
          weight_kg: body.weight_kg ?? null,
          height_cm: body.height_cm ?? null,
          bmi,
          recorded_by: user.employeeId
        }
      });

      if (body.opd_visit_id) {
        await tx.opdVisit.updateMany({
          where: { id: body.opd_visit_id, visit_status: "Waiting" },
          data: { visit_status: "Vitals-Recorded", updated_by: user.employeeId }
        });
      }

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "patient_vitals",
        entityId: created.id,
        patientId: created.patient_id,
        action: "CREATE",
        changedFields: ["temperature_c", "blood_pressure_systolic", "spo2_percent"],
        newValues: {
          bp: `${body.blood_pressure_systolic}/${body.blood_pressure_diastolic}`,
          spo2: body.spo2_percent
        },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(vitals);
  })
);

router.post(
  "/opd/:id/consult",
  requirePermission("opd", "consult"),
  validateBody(consultSchema),
  asyncHandler(async (req, res) => {
    const opdId = req.params.id;
    const body = req.body as z.infer<typeof consultSchema>;
    const user = req.user!;

    const visit = assertSameHospital(
      await prisma.opdVisit.findUnique({ where: { id: opdId } }),
      user.hospitalId,
      "OPD visit"
    );

    const noteId = crypto.randomUUID();
    if (mongoose.connection.readyState === 1) {
      await ClinicalNoteModel.create({
        hospital_id: user.hospitalId,
        note_id: noteId,
        note_type: "consultation",
        patient_id: visit.patient_id,
        doctor_id: visit.doctor_id,
        opd_visit_id: visit.id,
        author_id: user.employeeId,
        author_name: user.fullName,
        author_role: user.actorRole,
        title: "Consultation Clinical Note",
        content: body.clinical_notes,
        created_by: user.employeeId,
        updated_by: user.employeeId
      });

      await recordMongoAudit({
        actor: user,
        entityType: "clinical_and_general_notes",
        entityId: noteId,
        patientId: visit.patient_id,
        action: "CREATE",
        changedFields: ["note_type", "content"],
        newValues: { opd_number: visit.opd_number },
        requestId: req.requestId
      });
    }

    const consultation = await prisma.$transaction(async (tx) => {
      const created = await tx.consultation.create({
        data: {
          hospital_id: user.hospitalId,
          patient_id: visit.patient_id,
          doctor_id: visit.doctor_id,
          opd_visit_id: visit.id,
          diagnosis_code: body.diagnosis_code || null,
          diagnosis_summary: body.diagnosis_summary,
          mongo_note_id: noteId,
          updated_by: user.employeeId
        }
      });

      await tx.opdVisit.update({
        where: { id: opdId },
        data: { visit_status: "Completed", updated_by: user.employeeId }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "consultations",
        entityId: created.id,
        patientId: visit.patient_id,
        action: "CREATE",
        changedFields: ["diagnosis_code", "diagnosis_summary"],
        newValues: { diagnosis_code: body.diagnosis_code, diagnosis_summary: body.diagnosis_summary },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(consultation);
  })
);

// ==================== IPD WARDS, BEDS, ADMISSIONS & 10-DAY CARE LOGS ====================

router.get(
  "/ipd",
  requirePermission("ipd", "view"),
  asyncHandler(async (req, res) => {
    const hospitalId = req.user!.hospitalId;
    const [wards, rooms, beds, admissions, logs] = await Promise.all([
      prisma.ward.findMany({ where: { hospital_id: hospitalId, is_active: true }, orderBy: { name: "asc" } }),
      prisma.room.findMany({
        where: { hospital_id: hospitalId, is_active: true },
        include: { ward: true },
        orderBy: { room_number: "asc" }
      }),
      prisma.bed.findMany({
        relationLoadStrategy: "join",
        where: { hospital_id: hospitalId, is_active: true },
        include: { room: { include: { ward: true } } },
        orderBy: [{ room: { room_number: "asc" } }, { bed_number: "asc" }]
      }),
      prisma.ipdAdmission.findMany({
        relationLoadStrategy: "join",
        where: { hospital_id: hospitalId },
        include: {
          patient: true,
          admitting_doctor: { include: { employee: true } },
          current_bed: { include: { room: { include: { ward: true } } } },
          bed_allocations: { orderBy: { allocated_from: "desc" } }
        },
        orderBy: { admission_date: "desc" }
      }),
      mongoose.connection.readyState === 1
        ? IpdDailyCareLogModel.find({ hospital_id: hospitalId }).sort({ day_number: 1, created_at: 1 }).lean()
        : Promise.resolve([])
    ]);

    const [bedsWithAudit, admissionsWithAudit] = await Promise.all([
      attachLastActivity("beds", beds),
      attachLastActivity("ipd_admissions", admissions, (a) => a.updated_by ?? a.admitted_by)
    ]);

    res.json({ wards, rooms, beds: bedsWithAudit, admissions: admissionsWithAudit, careLogs: logs });
  })
);

router.post(
  "/ipd/beds",
  requirePermission("ipd", "admit"),
  validateBody(createRoomBedSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createRoomBedSchema>;
    const user = req.user!;

    const created = await prisma.$transaction(async (tx) => {
      let targetRoomId = body.room_id?.trim() || "";
      if (targetRoomId) {
        assertSameHospital(
          await tx.room.findUnique({ where: { id: targetRoomId } }),
          user.hospitalId,
          "Room"
        );
      } else {
        const ward = assertSameHospital(
          await tx.ward.findUnique({ where: { id: body.ward_id! } }),
          user.hospitalId,
          "Selected ward"
        );

        const existingRoom = await tx.room.findUnique({
          where: { ward_id_room_number: { ward_id: ward.id, room_number: body.room_number!.trim() } }
        });
        if (existingRoom) {
          targetRoomId = existingRoom.id;
        } else {
          const newRoom = await tx.room.create({
            data: {
              hospital_id: user.hospitalId,
              ward_id: ward.id,
              room_number: body.room_number!.trim(),
              room_type: body.room_type,
              daily_charge: body.daily_charge,
              is_active: true
            }
          });
          targetRoomId = newRoom.id;
        }
      }

      const dupBed = await tx.bed.findUnique({
        where: { room_id_bed_number: { room_id: targetRoomId, bed_number: body.bed_number } }
      });
      if (dupBed) {
        throw new AppError(`Bed "${body.bed_number}" already exists in that room`, 409);
      }

      const bed = await tx.bed.create({
        data: {
          hospital_id: user.hospitalId,
          room_id: targetRoomId,
          bed_number: body.bed_number,
          status: "Available",
          is_active: true
        },
        include: { room: { include: { ward: true } } }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "beds",
        entityId: bed.id,
        action: "CREATE",
        changedFields: ["room_id", "bed_number", "daily_charge"],
        newValues: { room_number: bed.room.room_number, bed_number: bed.bed_number },
        requestId: req.requestId
      });

      return bed;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.put(
  "/ipd/beds/:id",
  requirePermission("ipd", "admit"),
  validateBody(updateBedSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof updateBedSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.bed.findUnique({ where: { id }, include: { room: true } }),
        user.hospitalId,
        "Bed"
      );

      if (body.bed_number !== existing.bed_number) {
        const dup = await tx.bed.findUnique({
          where: { room_id_bed_number: { room_id: existing.room_id, bed_number: body.bed_number } }
        });
        if (dup) throw new AppError(`Bed "${body.bed_number}" already exists in this room`, 409);
      }

      if (body.room_type !== undefined || body.daily_charge !== undefined) {
        await tx.room.update({
          where: { id: existing.room_id },
          data: {
            ...(body.room_type !== undefined ? { room_type: body.room_type } : {}),
            ...(body.daily_charge !== undefined ? { daily_charge: body.daily_charge } : {})
          }
        });
      }

      const saved = await tx.bed.update({
        where: { id },
        data: { bed_number: body.bed_number },
        include: { room: { include: { ward: true } } }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "beds",
        entityId: id,
        action: "UPDATE",
        changedFields: ["bed_number", "daily_charge", "room_type"],
        newValues: { bed_number: saved.bed_number, daily_charge: saved.room.daily_charge },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.patch(
  "/ipd/beds/:id/maintenance",
  requirePermission("ipd", "admit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const bed = assertSameHospital(
      await prisma.bed.findUnique({ where: { id } }),
      req.user!.hospitalId,
      "Bed"
    );
    if (bed.status === "Occupied") throw new AppError("Cannot change maintenance on occupied bed", 409);

    const updated = await prisma.bed.update({
      where: { id },
      data: { status: bed.status === "Available" ? "Maintenance" : "Available" }
    });
    res.json(updated);
  })
);

router.post(
  "/ipd/admissions",
  requirePermission("ipd", "admit"),
  validateBody(admitSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof admitSchema>;
    const user = req.user!;

    const admission = await prisma.$transaction(async (tx) => {
      assertSameHospital(
        await tx.patient.findUnique({ where: { id: body.patient_id } }),
        user.hospitalId,
        "Patient"
      );
      const bed = assertSameHospital(
        await tx.bed.findUnique({
          where: { id: body.bed_id },
          include: { room: true }
        }),
        user.hospitalId,
        "Bed"
      );
      if (bed.status !== "Available") throw new AppError("Selected bed is not available", 409);

      const occupiedInRoom = await tx.bed.findFirst({
        where: { room_id: bed.room_id, status: "Occupied" }
      });
      if (occupiedInRoom) {
        throw new AppError(`Room ${bed.room.room_number} is already booked until freed`, 409);
      }

      const doctor = assertSameHospital(
        await tx.doctor.findUnique({ where: { id: body.admitting_doctor_id } }),
        user.hospitalId,
        "Admitting doctor"
      );

      const now = new Date();
      const activeLeave = await tx.doctorLeave.findFirst({
        where: {
          doctor_id: doctor.id,
          unavailable_from: { lte: now },
          unavailable_to: { gte: now }
        }
      });
      if (activeLeave) {
        throw new AppError("Selected doctor is currently on blocked leave", 409);
      }

      const ipdNumber = await generateNextCode(
        tx,
        "ipd_admissions",
        "ipd_number",
        "IPD",
        6,
        100001,
        user.hospitalId
      );

      await tx.bed.update({ where: { id: bed.id }, data: { status: "Occupied" } });

      const created = await tx.ipdAdmission.create({
        data: {
          hospital_id: user.hospitalId,
          ipd_number: ipdNumber,
          patient_id: body.patient_id,
          admitting_doctor_id: doctor.id,
          department_id: doctor.department_id,
          source_opd_visit_id: body.source_opd_visit_id ?? null,
          current_bed_id: bed.id,
          admission_type: body.admission_type,
          status: "Admitted",
          expected_discharge_date: body.expected_discharge_date
            ? new Date(body.expected_discharge_date)
            : null,
          admitted_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await tx.bedAllocation.create({
        data: {
          hospital_id: user.hospitalId,
          ipd_admission_id: created.id,
          bed_id: bed.id,
          daily_rate: bed.room.daily_charge,
          allocated_by: user.employeeId
        }
      });

      if (body.source_opd_visit_id) {
        await tx.opdVisit.update({
          where: { id: body.source_opd_visit_id },
          data: { visit_status: "Referred-To-IPD", updated_by: user.employeeId }
        });
      }

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "ipd_admissions",
        entityId: created.id,
        patientId: created.patient_id,
        action: "CREATE",
        changedFields: ["ipd_number", "current_bed_id", "status"],
        newValues: { ipd_number: ipdNumber, bed_number: bed.bed_number },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(admission);
  })
);

router.post(
  "/ipd/admissions/:id/transfer-bed",
  requirePermission("ipd", "admit"),
  validateBody(transferBedSchema),
  asyncHandler(async (req, res) => {
    const admissionId = req.params.id;
    const { new_bed_id } = req.body as z.infer<typeof transferBedSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const adm = assertSameHospital(
        await tx.ipdAdmission.findUnique({ where: { id: admissionId } }),
        user.hospitalId,
        "Admission"
      );
      if (adm.status !== "Admitted") throw new AppError("Patient is not currently admitted", 409);

      const newBed = assertSameHospital(
        await tx.bed.findUnique({
          where: { id: new_bed_id },
          include: { room: true }
        }),
        user.hospitalId,
        "Target bed"
      );
      if (newBed.status !== "Available") {
        throw new AppError("Target bed is not available", 409);
      }

      const occupiedInRoom = await tx.bed.findFirst({
        where: {
          room_id: newBed.room_id,
          status: "Occupied",
          ...(adm.current_bed_id ? { id: { not: adm.current_bed_id } } : {})
        }
      });
      if (occupiedInRoom) {
        throw new AppError(`Room ${newBed.room.room_number} is already booked until freed`, 409);
      }

      const now = new Date();
      if (adm.current_bed_id) {
        await tx.bed.update({ where: { id: adm.current_bed_id }, data: { status: "Available" } });
      }
      await tx.bedAllocation.updateMany({
        where: { ipd_admission_id: admissionId, allocated_to: null },
        data: { allocated_to: now }
      });

      await tx.bed.update({ where: { id: newBed.id }, data: { status: "Occupied" } });
      await tx.bedAllocation.create({
        data: {
          hospital_id: user.hospitalId,
          ipd_admission_id: admissionId,
          bed_id: newBed.id,
          allocated_from: now,
          daily_rate: newBed.room.daily_charge,
          allocated_by: user.employeeId
        }
      });

      const saved = await tx.ipdAdmission.update({
        where: { id: admissionId },
        data: { current_bed_id: newBed.id, updated_by: user.employeeId }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "ipd_admissions",
        entityId: admissionId,
        patientId: adm.patient_id,
        action: "UPDATE",
        changedFields: ["current_bed_id"],
        oldValues: { current_bed_id: adm.current_bed_id },
        newValues: { current_bed_id: newBed.id, bed_number: newBed.bed_number },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.post(
  "/ipd/admissions/:id/discharge",
  requirePermission("ipd", "discharge"),
  asyncHandler(async (req, res) => {
    const admissionId = req.params.id;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const adm = assertSameHospital(
        await tx.ipdAdmission.findUnique({ where: { id: admissionId } }),
        user.hospitalId,
        "Admission"
      );
      if (adm.status !== "Admitted") throw new AppError("Admission already closed", 409);

      const now = new Date();
      if (adm.current_bed_id) {
        await tx.bed.update({ where: { id: adm.current_bed_id }, data: { status: "Available" } });
      }
      await tx.bedAllocation.updateMany({
        where: { ipd_admission_id: admissionId, allocated_to: null },
        data: { allocated_to: now }
      });

      const saved = await tx.ipdAdmission.update({
        where: { id: admissionId },
        data: { status: "Discharged", actual_discharge_date: now, updated_by: user.employeeId }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "ipd_admissions",
        entityId: admissionId,
        patientId: adm.patient_id,
        action: "UPDATE",
        changedFields: ["status", "actual_discharge_date"],
        oldValues: { status: "Admitted" },
        newValues: { status: "Discharged" },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/ipd/care-logs",
  requirePermission("ipd", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const hospitalId = req.user!.hospitalId;
    const filter = {
      hospital_id: hospitalId,
      ...(pg.search
        ? {
            $or: [
              { observations: { $regex: pg.search, $options: "i" } },
              { nurse_name: { $regex: pg.search, $options: "i" } }
            ]
          }
        : {})
    };

    const [items, total, admissions] = await Promise.all([
      IpdDailyCareLogModel.find(filter)
        .sort({ log_date: -1, day_number: -1 })
        .skip(pg.skip)
        .limit(pg.pageSize)
        .lean(),
      IpdDailyCareLogModel.countDocuments(filter),
      prisma.ipdAdmission.findMany({ where: { hospital_id: hospitalId }, include: { patient: true } })
    ]);

    const admMap = new Map(admissions.map((a) => [a.id, a]));
    const enriched = items.map((l) => {
      const adm = admMap.get(l.ipd_admission_id);
      return {
        ...l,
        id: l.log_id,
        ipd_number: adm?.ipd_number ?? "—",
        patient_name: adm ? `${adm.patient.first_name} ${adm.patient.last_name} (${adm.patient.uhid})` : "—"
      };
    });

    const enrichedWithAudit = await attachLastActivity("ipd_daily_care_logs", enriched, (l) => l.updated_by ?? l.nurse_id);
    res.json(buildPaginatedResponse(enrichedWithAudit, total, pg));
  })
);

router.post(
  "/ipd/admissions/:id/care-logs",
  requirePermission("ipd", "care_log"),
  validateBody(careLogSchema),
  asyncHandler(async (req, res) => {
    const admissionId = req.params.id;
    const body = req.body as z.infer<typeof careLogSchema>;
    const user = req.user!;

    const adm = assertSameHospital(
      await prisma.ipdAdmission.findUnique({ where: { id: admissionId } }),
      user.hospitalId,
      "Admission"
    );

    const logId = crypto.randomUUID();
    const doc = await IpdDailyCareLogModel.create({
      hospital_id: user.hospitalId,
      log_id: logId,
      ipd_admission_id: adm.id,
      bed_id: adm.current_bed_id,
      patient_id: adm.patient_id,
      day_number: body.day_number,
      log_date: new Date(body.log_date),
      shift_name: body.shift_name,
      nurse_id: user.employeeId,
      nurse_name: user.fullName,
      observations: body.observations,
      treatments_given: body.treatments_given,
      intake_ml: body.intake_ml,
      output_ml: body.output_ml,
      pain_score: body.pain_score,
      created_by: user.employeeId,
      updated_by: user.employeeId
    });

    await recordMongoAudit({
      actor: user,
      entityType: "ipd_daily_care_logs",
      entityId: logId,
      patientId: adm.patient_id,
      action: "CREATE",
      changedFields: ["day_number", "observations", "pain_score"],
      newValues: { day_number: body.day_number, pain_score: body.pain_score },
      requestId: req.requestId
    });

    res.status(201).json(doc);
  })
);

router.delete(
  "/opd/:id",
  requirePermission("opd", "create"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.opdVisit.findUnique({ where: { id } }),
        user.hospitalId,
        "OPD visit"
      );
      const saved = await tx.opdVisit.update({
        where: { id },
        data: { visit_status: "Cancelled", updated_by: user.employeeId }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "opd_visits",
        entityId: id,
        patientId: existing.patient_id,
        action: "DELETE",
        changedFields: ["visit_status"],
        oldValues: { visit_status: existing.visit_status },
        newValues: { visit_status: "Cancelled" },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(result);
  })
);

router.delete(
  "/ipd/beds/:id",
  requirePermission("ipd", "admit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.bed.findUnique({ where: { id } }),
        user.hospitalId,
        "Bed"
      );
      if (existing.status === "Occupied") throw new AppError("Cannot delete an occupied bed", 409);
      const allocCount = await tx.bedAllocation.count({ where: { bed_id: id } });
      const saved =
        allocCount === 0
          ? await tx.bed.delete({ where: { id } })
          : await tx.bed.update({ where: { id }, data: { is_active: false } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "beds",
        entityId: id,
        action: "DELETE",
        changedFields: ["is_active"],
        oldValues: { is_active: existing.is_active },
        newValues: { is_active: false },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(result);
  })
);

router.delete(
  "/ipd/admissions/:id",
  requirePermission("ipd", "discharge"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.ipdAdmission.findUnique({ where: { id } }),
        user.hospitalId,
        "Admission"
      );
      if (existing.current_bed_id && existing.status === "Admitted") {
        await tx.bed.update({ where: { id: existing.current_bed_id }, data: { status: "Available" } });
      }
      const saved = await tx.ipdAdmission.update({
        where: { id },
        data: { status: "Cancelled", updated_by: user.employeeId }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "ipd_admissions",
        entityId: id,
        patientId: existing.patient_id,
        action: "DELETE",
        changedFields: ["status"],
        oldValues: { status: existing.status },
        newValues: { status: "Cancelled" },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(result);
  })
);

export default router;
