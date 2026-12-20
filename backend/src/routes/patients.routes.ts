import crypto from "crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { AuditEventModel, PatientMedicalHistoryModel } from "../models/mongo.models";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent, recordMongoAudit } from "../services/audit.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";

const router = Router();

const patientCreateSchema = z.object({
  first_name: z.string().min(1).max(80).trim(),
  last_name: z.string().min(1).max(80).trim(),
  date_of_birth: z.string().min(4),
  gender: z.enum(["Male", "Female", "Other"]),
  blood_group: z
    .enum(["A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-", "Unknown"])
    .optional()
    .default("Unknown"),
  phone: z.string().min(6).max(30).trim(),
  email: z.string().email().optional().or(z.literal("")),
  insurance_provider: z.string().max(120).optional().or(z.literal("")),
  insurance_policy_no: z.string().max(80).optional().or(z.literal("")),
  allergies: z.array(z.string()).optional().default([]),
  address: z.string().max(300).optional().or(z.literal("")),
  emergency_contact: z.string().max(160).optional().or(z.literal(""))
});

const patientUpdateSchema = patientCreateSchema.partial();

const medicalHistorySchema = z.object({
  allergies: z.array(z.string()).default([]),
  chronic_conditions: z.array(z.string()).default([]),
  past_surgeries: z.array(z.string()).default([]),
  current_medications: z.array(z.string()).default([]),
  family_history: z.array(z.string()).default([]),
  immunizations: z.array(z.string()).default([]),
  summary_notes: z.string().max(2000).optional().default(""),
  extended_profile: z.record(z.unknown()).optional()
});

router.get(
  "/",
  requirePermission("patients", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";

    const where = {
      ...(statusFilter === "Active"
        ? { is_active: true }
        : statusFilter === "Inactive"
        ? { is_active: false }
        : {}),
      ...(pg.search
        ? {
            OR: [
              { uhid: { contains: pg.search, mode: "insensitive" as const } },
              { first_name: { contains: pg.search, mode: "insensitive" as const } },
              { last_name: { contains: pg.search, mode: "insensitive" as const } },
              { phone: { contains: pg.search, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const items = await prisma.patient.findMany({
      where,
      orderBy: { created_at: "desc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.patient.count({ where }));
    const enriched = await attachLastActivity("patients", items, (p) => p.updated_by ?? p.registered_by);

    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.get(
  "/histories/list",
  requirePermission("patients", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const patients = await prisma.patient.findMany({
      select: { id: true, uhid: true, first_name: true, last_name: true }
    });
    const patMap = new Map(patients.map((p) => [p.id, p]));

    const queryFilter = pg.search
      ? {
          $or: [
            { uhid: { $regex: pg.search, $options: "i" } },
            { allergies: { $regex: pg.search, $options: "i" } },
            { chronic_conditions: { $regex: pg.search, $options: "i" } }
          ]
        }
      : {};

    const [docs, total] = await Promise.all([
      PatientMedicalHistoryModel.find(queryFilter)
        .sort({ updated_at: -1 })
        .skip(pg.skip)
        .limit(pg.pageSize)
        .lean(),
      PatientMedicalHistoryModel.countDocuments(queryFilter)
    ]);

    const items = docs.map((d) => {
      const p = patMap.get(d.patient_id);
      return {
        ...d,
        patient_name: p ? `${p.first_name} ${p.last_name}` : d.uhid
      };
    });

    res.json(buildPaginatedResponse(items, total, pg));
  })
);

router.post(
  "/",
  requirePermission("patients", "create"),
  validateBody(patientCreateSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof patientCreateSchema>;
    const dob = new Date(body.date_of_birth);
    const user = req.user!;

    const duplicate = await prisma.patient.findFirst({
      where: { phone: body.phone, date_of_birth: dob }
    });
    if (duplicate) {
      throw new AppError(
        `Duplicate patient prevented: ${duplicate.first_name} ${duplicate.last_name} (${duplicate.uhid}) already registered`,
        409
      );
    }

    const patient = await prisma.$transaction(async (tx) => {
      const year = new Date().getUTCFullYear();
      const uhid = await generateNextCode(tx, "patients", "uhid", `UHID-${year}`, 6, 100001);
      const created = await tx.patient.create({
        data: {
          uhid,
          first_name: body.first_name,
          last_name: body.last_name,
          date_of_birth: dob,
          gender: body.gender,
          blood_group: body.blood_group,
          phone: body.phone,
          email: body.email || null,
          insurance_provider: body.insurance_provider || null,
          insurance_policy_no: body.insurance_policy_no || null,
          registered_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "patients",
        entityId: created.id,
        patientId: created.id,
        action: "CREATE",
        changedFields: ["uhid", "first_name", "last_name", "phone"],
        newValues: { uhid: created.uhid, first_name: created.first_name, phone: created.phone },
        requestId: req.requestId
      });

      return created;
    });

    if (mongoose.connection.readyState === 1) {
      await PatientMedicalHistoryModel.create({
        history_id: crypto.randomUUID(),
        patient_id: patient.id,
        uhid: patient.uhid,
        allergies: body.allergies,
        chronic_conditions: [],
        past_surgeries: [],
        current_medications: [],
        extended_profile: {
          address: body.address || "",
          emergency_contact: body.emergency_contact || ""
        },
        summary_notes: "Initial registration",
        recorded_by: user.employeeId,
        updated_by: user.employeeId
      });
    }

    void flushOutboxBatch();
    res.status(201).json(patient);
  })
);

router.put(
  "/:id",
  requirePermission("patients", "edit"),
  validateBody(patientUpdateSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof patientUpdateSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.patient.findUnique({ where: { id } });
      if (!existing) throw new AppError("Patient not found", 404);

      const saved = await tx.patient.update({
        where: { id },
        data: {
          ...(body.first_name !== undefined ? { first_name: body.first_name } : {}),
          ...(body.last_name !== undefined ? { last_name: body.last_name } : {}),
          ...(body.date_of_birth !== undefined ? { date_of_birth: new Date(body.date_of_birth) } : {}),
          ...(body.gender !== undefined ? { gender: body.gender } : {}),
          ...(body.blood_group !== undefined ? { blood_group: body.blood_group } : {}),
          ...(body.phone !== undefined ? { phone: body.phone } : {}),
          ...(body.email !== undefined ? { email: body.email || null } : {}),
          ...(body.insurance_provider !== undefined
            ? { insurance_provider: body.insurance_provider || null }
            : {}),
          ...(body.insurance_policy_no !== undefined
            ? { insurance_policy_no: body.insurance_policy_no || null }
            : {}),
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "patients",
        entityId: id,
        patientId: id,
        action: "UPDATE",
        changedFields: Object.keys(body),
        oldValues: {
          first_name: existing.first_name,
          phone: existing.phone,
          insurance_provider: existing.insurance_provider
        },
        newValues: {
          first_name: saved.first_name,
          phone: saved.phone,
          insurance_provider: saved.insurance_provider
        },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.patch(
  "/:id/status",
  requirePermission("patients", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.patient.findUnique({ where: { id } });
      if (!existing) throw new AppError("Patient not found", 404);

      const nextActive = !existing.is_active;
      const saved = await tx.patient.update({
        where: { id },
        data: { is_active: nextActive, updated_by: user.employeeId }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "patients",
        entityId: id,
        patientId: id,
        action: nextActive ? "UPDATE" : "DEACTIVATE",
        changedFields: ["is_active"],
        oldValues: { is_active: existing.is_active },
        newValues: { is_active: nextActive },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.put(
  "/:id/history",
  requirePermission("patients", "edit"),
  validateBody(medicalHistorySchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof medicalHistorySchema>;
    const user = req.user!;

    const patient = await prisma.patient.findUnique({ where: { id } });
    if (!patient) throw new AppError("Patient not found", 404);

    const existing = await PatientMedicalHistoryModel.findOne({ patient_id: id }).lean();
    const doc = await PatientMedicalHistoryModel.findOneAndUpdate(
      { patient_id: id },
      {
        $set: {
          uhid: patient.uhid,
          allergies: body.allergies,
          chronic_conditions: body.chronic_conditions,
          past_surgeries: body.past_surgeries,
          current_medications: body.current_medications,
          family_history: body.family_history,
          immunizations: body.immunizations,
          summary_notes: body.summary_notes,
          ...(body.extended_profile ? { extended_profile: body.extended_profile } : {}),
          updated_by: user.employeeId
        },
        $setOnInsert: {
          history_id: crypto.randomUUID(),
          patient_id: id,
          recorded_by: user.employeeId
        }
      },
      { upsert: true, new: true }
    );

    await recordMongoAudit({
      actor: user,
      entityType: "patient_medical_histories",
      entityId: doc.history_id,
      patientId: id,
      action: existing ? "UPDATE" : "CREATE",
      changedFields: ["allergies", "chronic_conditions", "summary_notes"],
      oldValues: existing ? { allergies: existing.allergies } : null,
      newValues: { allergies: doc.allergies, chronic_conditions: doc.chronic_conditions },
      requestId: req.requestId
    });

    res.json(doc);
  })
);

router.get(
  "/:id/360",
  requirePermission("patients", "view"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const patient = await prisma.patient.findUnique({
      where: { id },
      include: {
        physio_plans: { orderBy: { created_at: "desc" } },
        invoices: { orderBy: { invoice_date: "desc" } },
        appointments: { orderBy: { appointment_date: "desc" }, take: 10 },
        ipd_admissions: { orderBy: { admission_date: "desc" }, take: 5 }
      }
    });
    if (!patient) throw new AppError("Patient not found", 404);

    const [history, audits] =
      mongoose.connection.readyState === 1
        ? await Promise.all([
            PatientMedicalHistoryModel.findOne({ patient_id: id }).lean(),
            AuditEventModel.find({ patient_id: id }).sort({ timestamp: -1 }).limit(30).lean()
          ])
        : [null, []];

    res.json({ patient, history, audits });
  })
);

router.delete(
  "/:id",
  requirePermission("patients", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.patient.findUnique({ where: { id } });
      if (!existing) throw new AppError("Patient not found", 404);
      const saved = await tx.patient.update({
        where: { id },
        data: { is_active: false, updated_by: user.employeeId }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "patients",
        entityId: id,
        patientId: id,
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

export default router;
