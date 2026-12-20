import crypto from "crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { ClinicalNoteModel } from "../models/mongo.models";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent, recordMongoAudit } from "../services/audit.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { buildSessionDates } from "../utils/schedule";

const router = Router();

const createTreatmentSchema = z.object({
  name: z.string().min(2).max(160).trim(),
  category: z.string().min(2).max(80).trim().default("Physiotherapy"),
  default_sessions: z.coerce.number().int().min(1).max(100).default(10),
  session_gap_days: z.coerce.number().int().min(1).max(30).default(2),
  skip_sundays: z.boolean().default(true),
  default_package_fee: z.coerce.number().min(0).default(5000),
  per_session_fee: z.coerce.number().min(0).default(600)
});

const createPlanSchema = z
  .object({
    patient_id: z.string().uuid(),
    doctor_id: z.string().uuid(),
    treatment_catalog_id: z.string().uuid().optional(),
    treatment_name: z.string().min(2).max(160).trim().optional(),
    total_sessions: z.coerce.number().int().min(1).max(100),
    session_gap_days: z.coerce.number().int().min(1).max(30).optional(),
    skip_sundays: z.boolean().optional(),
    payment_type: z.enum(["Full-Package", "Per-Session"]).default("Full-Package"),
    package_fee: z.coerce.number().min(0),
    discount_amount: z.coerce.number().min(0).default(0),
    start_date: z.string().min(4)
  })
  .refine((d) => Boolean(d.treatment_catalog_id || d.treatment_name), {
    message: "Please select a treatment name"
  });

const createSessionSchema = z.object({
  scheduled_date: z.string().min(4)
});

const updateSessionSchema = z.object({
  attendance_status: z.enum(["Scheduled", "Attended", "Missed", "Rescheduled", "Cancelled"]),
  scheduled_date: z.string().min(4).optional(),
  note_content: z.string().max(4000).optional()
});

router.get(
  "/treatments",
  requirePermission("physio", "view"),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const activeOnly = req.query.activeOnly === "true";

    const items = await prisma.physioTreatment.findMany({
      where: {
        ...(activeOnly ? { is_active: true } : {}),
        ...(search
          ? {
              OR: [
                { code: { contains: search, mode: "insensitive" as const } },
                { name: { contains: search, mode: "insensitive" as const } },
                { category: { contains: search, mode: "insensitive" as const } }
              ]
            }
          : {})
      },
      orderBy: { name: "asc" }
    });

    const enriched = await attachLastActivity("physio_treatments", items);
    res.json({ items: enriched });
  })
);

router.post(
  "/treatments",
  requirePermission("physio", "create"),
  validateBody(createTreatmentSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createTreatmentSchema>;
    const user = req.user!;

    const created = await prisma.$transaction(async (tx) => {
      const dup = await tx.physioTreatment.findFirst({
        where: { name: { equals: body.name, mode: "insensitive" } }
      });
      if (dup) throw new AppError(`Treatment "${dup.name}" already exists`, 409);

      const code = await generateNextCode(tx, "physio_treatments", "code", "TRT", 3, 1);
      const item = await tx.physioTreatment.create({
        data: {
          code,
          name: body.name,
          category: body.category,
          default_sessions: body.default_sessions,
          session_gap_days: body.session_gap_days,
          skip_sundays: body.skip_sundays,
          default_package_fee: body.default_package_fee,
          per_session_fee: body.per_session_fee,
          is_active: true
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatments",
        entityId: item.id,
        action: "CREATE",
        changedFields: ["code", "name", "default_package_fee"],
        newValues: { code, name: item.name },
        requestId: req.requestId
      });

      return item;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.patch(
  "/treatments/:id/status",
  requirePermission("physio", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.physioTreatment.findUnique({ where: { id } });
      if (!existing) throw new AppError("Treatment not found", 404);
      const saved = await tx.physioTreatment.update({
        where: { id },
        data: { is_active: !existing.is_active }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatments",
        entityId: id,
        action: "UPDATE",
        changedFields: ["is_active"],
        oldValues: { is_active: existing.is_active },
        newValues: { is_active: saved.is_active },
        requestId: req.requestId
      });
      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.put(
  "/treatments/:id",
  requirePermission("physio", "edit"),
  validateBody(createTreatmentSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof createTreatmentSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.physioTreatment.findUnique({ where: { id } });
      if (!existing) throw new AppError("Treatment not found", 404);

      const saved = await tx.physioTreatment.update({
        where: { id },
        data: {
          name: body.name,
          category: body.category,
          default_sessions: body.default_sessions,
          session_gap_days: body.session_gap_days,
          skip_sundays: body.skip_sundays,
          default_package_fee: body.default_package_fee,
          per_session_fee: body.per_session_fee
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatments",
        entityId: id,
        action: "UPDATE",
        changedFields: ["name", "category", "default_sessions", "session_gap_days", "default_package_fee"],
        oldValues: { name: existing.name, default_package_fee: existing.default_package_fee },
        newValues: { name: saved.name, default_package_fee: saved.default_package_fee },
        requestId: req.requestId
      });
      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/plans",
  requirePermission("physio", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const payFilter = typeof req.query.payment_type === "string" ? req.query.payment_type : "ALL";

    const where = {
      ...(payFilter !== "ALL" ? { payment_type: payFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { plan_number: { contains: pg.search, mode: "insensitive" as const } },
              { treatment_name: { contains: pg.search, mode: "insensitive" as const } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.physioTreatmentPlan.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        patient: true,
        doctor: { include: { employee: true } },
        invoice: true,
        sessions: { orderBy: { session_number: "asc" } }
      },
      orderBy: { created_at: "desc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () =>
      prisma.physioTreatmentPlan.count({ where })
    );

    const noteIds = items
      .flatMap((p) => p.sessions.map((s) => s.mongo_note_id))
      .filter((id): id is string => Boolean(id));
    const notes =
      noteIds.length > 0 && mongoose.connection.readyState === 1
        ? await ClinicalNoteModel.find({ note_id: { $in: noteIds } }).lean()
        : [];
    const noteMap = new Map(notes.map((n) => [n.note_id, n]));

    const enrichedPlans = items.map((p) => ({
      ...p,
      sessions: p.sessions.map((s) => ({
        ...s,
        clinical_note: s.mongo_note_id ? (noteMap.get(s.mongo_note_id) ?? null) : null
      }))
    }));

    const enrichedWithAudit = await attachLastActivity(
      "physio_treatment_plans",
      enrichedPlans,
      (p) => p.updated_by ?? p.created_by
    );
    res.json(buildPaginatedResponse(enrichedWithAudit, total, pg));
  })
);

router.post(
  "/plans",
  requirePermission("physio", "create"),
  validateBody(createPlanSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createPlanSchema>;
    if (body.discount_amount > body.package_fee) {
      throw new AppError("Discount cannot exceed package fee", 400);
    }
    const user = req.user!;

    const result = await prisma.$transaction(async (tx) => {
      let resolvedTreatmentName = body.treatment_name ?? "";
      let resolvedGapDays = body.session_gap_days ?? 2;
      let resolvedSkipSundays = body.skip_sundays ?? true;

      if (body.treatment_catalog_id) {
        const catalogItem = await tx.physioTreatment.findUnique({
          where: { id: body.treatment_catalog_id }
        });
        if (!catalogItem) throw new AppError("Selected treatment name not found", 404);
        resolvedTreatmentName = catalogItem.name;
        if (body.session_gap_days === undefined) resolvedGapDays = catalogItem.session_gap_days;
        if (body.skip_sundays === undefined) resolvedSkipSundays = catalogItem.skip_sundays;
      }

      const invNumber = await generateNextCode(tx, "invoices", "invoice_number", "INV", 6, 100001);
      const planNumber = await generateNextCode(
        tx,
        "physio_treatment_plans",
        "plan_number",
        "PHY",
        6,
        100001
      );
      const totalAmount = Math.max(0, body.package_fee - body.discount_amount);

      const invoice = await tx.invoice.create({
        data: {
          invoice_number: invNumber,
          patient_id: body.patient_id,
          billing_type:
            body.payment_type === "Full-Package" ? "Physiotherapy-Package" : "Physiotherapy-Session",
          subtotal_amount: body.package_fee,
          discount_amount: body.discount_amount,
          total_amount: totalAmount,
          status: "Issued",
          generated_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      const plan = await tx.physioTreatmentPlan.create({
        data: {
          plan_number: planNumber,
          patient_id: body.patient_id,
          doctor_id: body.doctor_id,
          billing_id: invoice.id,
          treatment_catalog_id: body.treatment_catalog_id ?? null,
          treatment_name: resolvedTreatmentName,
          total_sessions: body.total_sessions,
          session_gap_days: resolvedGapDays,
          skip_sundays: resolvedSkipSundays,
          attended_sessions: 0,
          package_fee: body.package_fee,
          discount_amount: body.discount_amount,
          payment_type: body.payment_type,
          status: "Active",
          created_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await tx.invoiceItem.create({
        data: {
          invoice_id: invoice.id,
          charge_category: body.payment_type === "Full-Package" ? "Physio-Package" : "Physio-Session",
          description: `${resolvedTreatmentName} (${body.total_sessions} Sessions)`,
          quantity: 1,
          unit_price: body.package_fee,
          discount_amount: body.discount_amount,
          line_total: totalAmount,
          physio_plan_id: plan.id
        }
      });

      const scheduledDates = buildSessionDates(
        body.start_date,
        body.total_sessions,
        resolvedGapDays,
        resolvedSkipSundays
      );
      const sessionsToCreate = scheduledDates.map((dt, i) => ({
        treatment_id: plan.id,
        patient_id: body.patient_id,
        doctor_id: body.doctor_id,
        billing_id: invoice.id,
        session_number: i + 1,
        scheduled_date: dt,
        attendance_status: "Scheduled",
        created_by: user.employeeId,
        updated_by: user.employeeId
      }));

      await tx.physioSession.createMany({ data: sessionsToCreate });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatment_plans",
        entityId: plan.id,
        patientId: plan.patient_id,
        treatmentId: plan.id,
        billingId: invoice.id,
        action: "CREATE",
        changedFields: ["treatment_name", "total_sessions", "package_fee", "discount_amount"],
        newValues: {
          plan_number: planNumber,
          total_sessions: body.total_sessions,
          net_amount: totalAmount
        },
        requestId: req.requestId
      });

      return plan;
    });

    void flushOutboxBatch();
    res.status(201).json(result);
  })
);

router.post(
  "/plans/:id/sessions",
  requirePermission("physio", "session"),
  validateBody(createSessionSchema),
  asyncHandler(async (req, res) => {
    const planId = req.params.id;
    const { scheduled_date } = req.body as z.infer<typeof createSessionSchema>;
    const user = req.user!;

    const session = await prisma.$transaction(async (tx) => {
      const plan = await tx.physioTreatmentPlan.findUnique({ where: { id: planId } });
      if (!plan) throw new AppError("Physio treatment plan not found", 404);

      const maxAgg = await tx.physioSession.aggregate({
        where: { treatment_id: planId },
        _max: { session_number: true }
      });
      const nextNum = (maxAgg._max.session_number ?? 0) + 1;
      if (nextNum > plan.total_sessions) {
        await tx.physioTreatmentPlan.update({
          where: { id: planId },
          data: { total_sessions: nextNum, updated_by: user.employeeId }
        });
      }

      const created = await tx.physioSession.create({
        data: {
          treatment_id: plan.id,
          patient_id: plan.patient_id,
          doctor_id: plan.doctor_id,
          billing_id: plan.billing_id,
          session_number: nextNum,
          scheduled_date: new Date(scheduled_date),
          attendance_status: "Scheduled",
          created_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_sessions",
        entityId: created.id,
        patientId: plan.patient_id,
        treatmentId: plan.id,
        billingId: plan.billing_id,
        action: "CREATE",
        changedFields: ["session_number", "scheduled_date"],
        newValues: { session_number: nextNum, scheduled_date },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(session);
  })
);

router.get(
  "/sessions",
  requirePermission("physio", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";

    const where = {
      ...(statusFilter !== "ALL" ? { attendance_status: statusFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { treatment_plan: { plan_number: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.physioSession.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        treatment_plan: true,
        patient: true,
        doctor: { include: { employee: true } }
      },
      orderBy: [{ scheduled_date: "desc" }, { session_number: "asc" }],
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.physioSession.count({ where }));

    const noteIds = items.map((s) => s.mongo_note_id).filter((id): id is string => Boolean(id));
    const notes =
      noteIds.length > 0 && mongoose.connection.readyState === 1
        ? await ClinicalNoteModel.find({ note_id: { $in: noteIds } }).lean()
        : [];
    const noteMap = new Map(notes.map((n) => [n.note_id, n]));

    const enriched = items.map((s) => ({
      ...s,
      clinical_note: s.mongo_note_id ? noteMap.get(s.mongo_note_id) ?? null : null
    }));

    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.put(
  "/sessions/:id",
  requirePermission("physio", "session"),
  validateBody(updateSessionSchema),
  asyncHandler(async (req, res) => {
    const sessionId = req.params.id;
    const body = req.body as z.infer<typeof updateSessionSchema>;
    const user = req.user!;

    const session = await prisma.physioSession.findUnique({
      where: { id: sessionId },
      include: { treatment_plan: true }
    });
    if (!session) throw new AppError("Physio session not found", 404);

    let mongoNoteId = session.mongo_note_id;
    const trimmedNote = body.note_content?.trim();

    if (trimmedNote && mongoose.connection.readyState === 1) {
      if (mongoNoteId) {
        await ClinicalNoteModel.findOneAndUpdate(
          { note_id: mongoNoteId },
          { $set: { content: trimmedNote, updated_by: user.employeeId } }
        );
      } else {
        mongoNoteId = crypto.randomUUID();
        await ClinicalNoteModel.create({
          note_id: mongoNoteId,
          note_type: "physio_session",
          patient_id: session.patient_id,
          doctor_id: session.doctor_id,
          treatment_id: session.treatment_id,
          session_id: session.id,
          billing_id: session.billing_id,
          author_id: user.employeeId,
          author_name: user.fullName,
          author_role: user.actorRole,
          title: `Session #${session.session_number} Note`,
          content: trimmedNote,
          created_by: user.employeeId,
          updated_by: user.employeeId
        });
      }

      await recordMongoAudit({
        actor: user,
        entityType: "clinical_and_general_notes",
        entityId: mongoNoteId,
        patientId: session.patient_id,
        treatmentId: session.treatment_id,
        action: session.mongo_note_id ? "UPDATE" : "CREATE",
        changedFields: ["content"],
        newValues: { session_number: session.session_number },
        requestId: req.requestId
      });
    }

    const updated = await prisma.$transaction(async (tx) => {
      const saved = await tx.physioSession.update({
        where: { id: sessionId },
        data: {
          attendance_status: body.attendance_status,
          scheduled_date: body.scheduled_date
            ? new Date(body.scheduled_date)
            : session.scheduled_date,
          attended_at:
            body.attendance_status === "Attended" ? session.attended_at ?? new Date() : null,
          mongo_note_id: mongoNoteId,
          updated_by: user.employeeId
        }
      });

      const attendedCount = await tx.physioSession.count({
        where: { treatment_id: session.treatment_id, attendance_status: "Attended" }
      });

      await tx.physioTreatmentPlan.update({
        where: { id: session.treatment_id },
        data: {
          attended_sessions: attendedCount,
          status:
            attendedCount >= session.treatment_plan.total_sessions ? "Completed" : "Active",
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_sessions",
        entityId: saved.id,
        patientId: saved.patient_id,
        treatmentId: saved.treatment_id,
        billingId: saved.billing_id,
        action: body.attendance_status === "Attended" ? "SESSION_ATTENDED" : "UPDATE",
        changedFields: ["attendance_status", "scheduled_date"],
        oldValues: { attendance_status: session.attendance_status },
        newValues: {
          attendance_status: saved.attendance_status,
          session_number: saved.session_number
        },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.delete(
  "/treatments/:id",
  requirePermission("physio", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.physioTreatment.findUnique({ where: { id } });
      if (!existing) throw new AppError("Treatment not found", 404);
      const usedCount = await tx.physioTreatmentPlan.count({ where: { treatment_catalog_id: id } });
      const saved =
        usedCount === 0
          ? await tx.physioTreatment.delete({ where: { id } })
          : await tx.physioTreatment.update({ where: { id }, data: { is_active: false } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatments",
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
  "/plans/:id",
  requirePermission("physio", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.physioTreatmentPlan.findUnique({ where: { id } });
      if (!existing) throw new AppError("Plan not found", 404);
      const saved = await tx.physioTreatmentPlan.update({
        where: { id },
        data: { status: "Cancelled", updated_by: user.employeeId }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "physio_treatment_plans",
        entityId: id,
        patientId: existing.patient_id,
        treatmentId: id,
        billingId: existing.billing_id,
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
