import crypto from "crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import {
  AuditEventModel,
  CONSULTATION_STATUSES,
  ConsultationBookingModel
} from "../models/mongo.models";
import { recordMongoAudit } from "../services/audit.service";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination } from "../utils/pagination";

const router = Router();

const consultationSchema = z.object({
  lead_code: z.string().max(40).optional().nullable(),
  name: z.string().min(2, "Patient name is required").max(160).trim(),
  date_of_birth: z.string().max(20).optional().nullable(),
  gender: z.string().max(20).optional().nullable(),
  native_place: z.string().max(120).optional().nullable(),
  phone: z.string().min(6, "Valid phone number is required").max(30).trim(),
  alternate_phone: z.string().max(30).optional().nullable(),
  email: z.string().email().optional().or(z.literal("")).nullable(),
  source_channel: z.string().max(40).default("Call"),
  doctor: z.string().min(2, "Doctor is required").max(120).trim(),
  consultation_type: z.string().max(80).default("In-Clinic Consultation"),
  consultation_date: z.string().min(4, "Consultation date is required"),
  time_slot: z.string().max(80).default("Morning (9:30 AM - 12:30 PM)"),
  condition: z.string().min(2, "Condition / chief complaint is required").max(250).trim(),
  treatments_planned: z.string().max(300).optional().nullable(),
  consultation_fee: z.string().max(40).optional().nullable(),
  notes: z.string().max(1000).optional().nullable(),
  treatment_history_photo: z.string().max(7_000_000).optional().nullable(),
  treatment_history_photo_name: z.string().max(250).optional().nullable(),
  status: z.enum(CONSULTATION_STATUSES).default("SCHEDULED")
});

const photoItemSchema = z.object({
  photo_id: z.string().optional(),
  photo_data: z.string().max(7_000_000),
  file_name: z.string().max(250).nullable().optional()
});

const photoUpdateSchema = z.object({
  treatment_history_photo: z.string().max(7_000_000).nullable().optional(),
  treatment_history_photo_name: z.string().max(250).nullable().optional(),
  add_photos: z.array(photoItemSchema).optional(),
  remove_photo_id: z.string().optional(),
  clear_all: z.boolean().optional()
});

const linkPatientSchema = z.object({
  patient_id: z.string().uuid()
});

export const consultationWebhookRouter = Router();

async function upsertSyncedConsultations(
  hospitalId: string,
  rows: Array<Record<string, unknown>>,
  actor?: { employeeId?: string | null; fullName?: string | null }
): Promise<number> {
  let synced = 0;
  for (const row of rows) {
    const code = String(row.consultation_code ?? row.consultationCode ?? row.code ?? "").trim();
    const name = String(row.name ?? "").trim();
    const phone = String(row.phone ?? "").trim();
    if (!code || !name || !phone) continue;

    const cid = String(row.consultation_id ?? row.id ?? `sync-${code}-${hospitalId.slice(0, 8)}`);
    const rawPhotos = row.treatment_history_photos ?? row.treatmentHistoryPhotos;
    const parsedPhotos = Array.isArray(rawPhotos)
      ? rawPhotos
          .map((p: any, idx: number) => {
            const photoData = p?.photo_data ?? p?.photo ?? "";
            if (!photoData) return null;
            return {
              photo_id: String(p?.photo_id ?? p?.id ?? `sync-${code}-${idx}`),
              photo_data: String(photoData),
              file_name: p?.file_name ?? p?.name ? String(p?.file_name ?? p?.name) : `treatment-${idx + 1}.jpg`,
              uploaded_at: new Date(String(p?.uploaded_at ?? p?.uploadedAt ?? new Date().toISOString()))
            };
          })
          .filter((x): x is { photo_id: string; photo_data: string; file_name: string; uploaded_at: Date } => Boolean(x))
      : null;

    const photo =
      row.treatment_history_photo ?? row.treatmentHistoryPhoto ?? (parsedPhotos && parsedPhotos[0]?.photo_data) ?? undefined;
    const photoName =
      row.treatment_history_photo_name ?? row.treatmentHistoryPhotoName ?? (parsedPhotos && parsedPhotos[0]?.file_name) ?? null;
    const photoUploadedAt = photo
      ? new Date(
          String(
            row.treatment_history_photo_uploaded_at ??
              row.treatmentHistoryPhotoUploadedAt ??
              (parsedPhotos && parsedPhotos[0]?.uploaded_at?.toISOString()) ??
              new Date().toISOString()
          )
        )
      : null;

    await ConsultationBookingModel.findOneAndUpdate(
      { consultation_code: code, hospital_id: hospitalId },
      {
        $set: {
          hospital_id: hospitalId,
          lead_code: row.lead_code ?? row.leadCode ? String(row.lead_code ?? row.leadCode) : null,
          name,
          date_of_birth: row.date_of_birth ?? row.dateOfBirth ? String(row.date_of_birth ?? row.dateOfBirth) : null,
          gender: row.gender ? String(row.gender) : null,
          native_place: row.native_place ?? row.nativePlace ? String(row.native_place ?? row.nativePlace) : null,
          phone,
          alternate_phone: row.alternate_phone ?? row.alternatePhone ? String(row.alternate_phone ?? row.alternatePhone) : null,
          email: row.email ? String(row.email) : null,
          source_channel: row.source_channel ?? row.sourceChannel ? String(row.source_channel ?? row.sourceChannel) : "Call",
          doctor: String(row.doctor ?? "Dr. Abdul Cader"),
          consultation_type: String(row.consultation_type ?? row.consultationType ?? "In-Clinic Consultation"),
          consultation_date: String(row.consultation_date ?? row.consultationDate ?? new Date().toISOString().slice(0, 10)).slice(0, 10),
          time_slot: String(row.time_slot ?? row.timeSlot ?? "Morning (9:30 AM - 12:30 PM)"),
          condition: String(row.condition ?? "Consultation"),
          treatments_planned: row.treatments_planned ?? row.treatmentsPlanned ? String(row.treatments_planned ?? row.treatmentsPlanned) : null,
          consultation_fee: row.consultation_fee ?? row.consultationFee ? String(row.consultation_fee ?? row.consultationFee) : null,
          notes: row.notes ? String(row.notes) : null,
          ...(parsedPhotos !== null ? { treatment_history_photos: parsedPhotos } : {}),
          ...(photo !== undefined
            ? {
                treatment_history_photo: photo ? String(photo) : null,
                treatment_history_photo_name: photoName ? String(photoName) : null,
                treatment_history_photo_uploaded_at: photoUploadedAt
              }
            : {}),
          status: CONSULTATION_STATUSES.includes(String(row.status) as any)
            ? (String(row.status) as (typeof CONSULTATION_STATUSES)[number])
            : "SCHEDULED",
          is_deleted: Boolean(row.is_deleted ?? row.isDeleted ?? false),
          updated_by: actor?.employeeId ?? null,
          updated_by_name: String(row.updatedBy ?? row.updated_by_name ?? actor?.fullName ?? "Admin Controls Sync")
        },
        $setOnInsert: {
          consultation_id: cid,
          created_by: actor?.employeeId ?? null,
          created_by_name: String(row.createdBy ?? row.created_by_name ?? actor?.fullName ?? "Admin Controls Sync")
        }
      },
      { upsert: true, new: true }
    );
    synced++;
  }
  return synced;
}

consultationWebhookRouter.post(
  "/webhook-sync",
  asyncHandler(async (req, res) => {
    const expectedKey = process.env.ADMIN_CONTROLS_SYNC_KEY || "physiocare-erp-sync-2026";
    const providedKey = req.header("x-erp-sync-key");
    if (!providedKey || providedKey !== expectedKey) {
      throw new AppError("Invalid consultation sync key", 401);
    }
    if (mongoose.connection.readyState !== 1) {
      throw new AppError("MongoDB hospital_erp database is unavailable", 503);
    }
    const hospitalCode = String((req.body as { hospital_code?: string })?.hospital_code || "HOSP-001");
    const hosp = await prisma.hospital.findUnique({ where: { code: hospitalCode } });
    if (!hosp) throw new AppError("Target hospital not found", 404);

    const rows = Array.isArray((req.body as { consultations?: unknown[] })?.consultations)
      ? (req.body as { consultations: Array<Record<string, unknown>> }).consultations
      : [];
    const synced = await upsertSyncedConsultations(hosp.id, rows);
    res.json({ ok: true, synced });
  })
);

const statusOnlySchema = z.object({
  status: z.enum(CONSULTATION_STATUSES)
});

async function ensureAdminControlsSeed(hospitalId: string) {
  const existingCount = await ConsultationBookingModel.countDocuments({ hospital_id: hospitalId });
  if (existingCount > 0) return;

  // Claim legacy unowned sample doc if it exists without a hospital_id, otherwise seed for this hospital
  const legacy = await ConsultationBookingModel.findOne({ consultation_id: "consult-sample-1", hospital_id: null });
  if (legacy) {
    legacy.hospital_id = hospitalId;
    await legacy.save();
    return;
  }

  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  await ConsultationBookingModel.create({
    hospital_id: hospitalId,
    consultation_id: `consult-sample-${hospitalId.slice(0, 8)}`,
    consultation_code: "CON-2001",
    lead_id: "crm-sample-7",
    lead_code: "CRM-1007",
    name: "Muthu Selvam",
    date_of_birth: "1963-09-05",
    gender: "Male",
    native_place: "Ambasamudram",
    phone: "9944123987",
    alternate_phone: "9486223311",
    email: "",
    source_channel: "Call",
    doctor: "Dr. Abdul Cader",
    consultation_type: "In-Clinic Consultation",
    consultation_date: tomorrow,
    time_slot: "Morning (9:30 AM - 12:30 PM)",
    condition: "Post-Surgery Rehabilitation",
    treatments_planned: "Post-op Knee Mobility & Electrophysiotherapy",
    consultation_fee: "₹7,500",
    notes: "Total knee replacement 4 weeks post-op; daughter called for initial enquiry.",
    status: "SCHEDULED",
    is_deleted: false,
    created_by_name: "Karthik (Reception)",
    updated_by_name: "Karthik (Reception)"
  });
}

async function generateNextConsultationCode(): Promise<string> {
  const latest = await ConsultationBookingModel.find({}, { consultation_code: 1 }).lean();
  let maxNum = 2000;
  for (const row of latest) {
    const match = (row.consultation_code || "").match(/CON-(\d+)/);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `CON-${maxNum + 1}`;
}

router.get(
  "/",
  requirePermission("patients", "view"),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.json({
        items: [],
        total: 0,
        page: 1,
        pageSize: 10,
        totalPages: 1,
        stats: { total: 0, today: 0, scheduled: 0, arrived: 0, completed: 0, needsFollowUp: 0 }
      });
      return;
    }

    await ensureAdminControlsSeed(req.user!.hospitalId);

    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const quickFilter = typeof req.query.quick === "string" ? req.query.quick : "ALL";
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";
    const doctorFilter = typeof req.query.doctor === "string" ? req.query.doctor : "ALL";
    const today = new Date().toISOString().slice(0, 10);

    const allActive = await ConsultationBookingModel.find({
      hospital_id: req.user!.hospitalId,
      is_deleted: { $ne: true }
    })
      .sort({ consultation_date: -1, consultation_code: -1 })
      .lean();

    const nonFollowUp = allActive.filter((c) => c.status !== "NEEDS_FOLLOW_UP");
    const stats = {
      total: nonFollowUp.length,
      today: nonFollowUp.filter((c) => c.consultation_date === today).length,
      scheduled: allActive.filter((c) => c.status === "SCHEDULED").length,
      arrived: allActive.filter((c) => c.status === "ARRIVED").length,
      completed: allActive.filter((c) => c.status === "COMPLETED").length,
      needsFollowUp: allActive.filter((c) => c.status === "NEEDS_FOLLOW_UP").length
    };

    const doctors = Array.from(new Set(allActive.map((c) => c.doctor).filter(Boolean))).sort();

    const filtered = allActive.filter((c) => {
      if (quickFilter === "TODAY") {
        if (c.consultation_date !== today || c.status === "NEEDS_FOLLOW_UP") return false;
      } else if (quickFilter !== "ALL") {
        if (c.status !== quickFilter) return false;
      } else if (statusFilter === "ALL" && c.status === "NEEDS_FOLLOW_UP") {
        return false;
      }

      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      if (doctorFilter !== "ALL" && c.doctor !== doctorFilter) return false;

      if (pg.search) {
        const q = pg.search.toLowerCase();
        const hay = [
          c.consultation_code,
          c.lead_code,
          c.name,
          c.phone,
          c.alternate_phone,
          c.native_place,
          c.doctor,
          c.condition,
          c.treatments_planned,
          c.consultation_type
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const pageSlice = filtered.slice(pg.skip, pg.skip + pg.pageSize);
    const ids = pageSlice.map((c) => c.consultation_id);

    const latestAudits =
      ids.length > 0
        ? await AuditEventModel.find({
            entity_type: "consultation_bookings",
            entity_id: { $in: ids }
          })
            .sort({ timestamp: -1 })
            .lean()
        : [];
    const auditMap = new Map<string, { actor_name: string; actor_role: string; action: string; timestamp: Date }>();
    for (const a of latestAudits) {
      if (a.entity_id && !auditMap.has(a.entity_id)) {
        auditMap.set(a.entity_id, {
          actor_name: a.actor_name ?? "System",
          actor_role: a.actor_role,
          action: a.action,
          timestamp: a.timestamp
        });
      }
    }

    const enriched = pageSlice.map((c) => ({
      ...c,
      last_activity:
        auditMap.get(c.consultation_id) ??
        (c.updated_by_name
          ? {
              actor_name: c.updated_by_name,
              actor_role: "Receptionist",
              action: "UPDATED",
              timestamp: c.updated_at
            }
          : null)
    }));

    res.json({
      ...buildPaginatedResponse(enriched, filtered.length, pg),
      stats,
      doctors
    });
  })
);

router.post(
  "/sync",
  requirePermission("patients", "create"),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      throw new AppError("MongoDB hospital_erp database is unavailable", 503);
    }
    const user = req.user!;
    const rows = Array.isArray((req.body as { consultations?: unknown[] })?.consultations)
      ? ((req.body as { consultations: Array<Record<string, unknown>> }).consultations)
      : [];
    const synced = await upsertSyncedConsultations(user.hospitalId, rows, user);
    res.json({ ok: true, synced });
  })
);

router.post(
  "/",
  requirePermission("patients", "create"),
  validateBody(consultationSchema),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      throw new AppError("MongoDB hospital_erp database is unavailable", 503);
    }

    const body = req.body as z.infer<typeof consultationSchema>;
    const user = req.user!;
    const consultationId = crypto.randomUUID();
    const consultationCode = await generateNextConsultationCode();

    const created = await ConsultationBookingModel.create({
      hospital_id: user.hospitalId,
      consultation_id: consultationId,
      consultation_code: consultationCode,
      lead_code: body.lead_code?.trim() || null,
      name: body.name,
      date_of_birth: body.date_of_birth || null,
      gender: body.gender || null,
      native_place: body.native_place?.trim() || null,
      phone: body.phone,
      alternate_phone: body.alternate_phone?.trim() || null,
      email: body.email?.trim() || null,
      source_channel: body.source_channel,
      doctor: body.doctor,
      consultation_type: body.consultation_type,
      consultation_date: body.consultation_date.slice(0, 10),
      time_slot: body.time_slot,
      condition: body.condition,
      treatments_planned: body.treatments_planned?.trim() || null,
      consultation_fee: body.consultation_fee?.trim() || null,
      notes: body.notes?.trim() || null,
      treatment_history_photo: body.treatment_history_photo || null,
      treatment_history_photo_name: body.treatment_history_photo_name || null,
      treatment_history_photo_uploaded_at: body.treatment_history_photo ? new Date() : null,
      status: body.status,
      is_deleted: false,
      created_by: user.employeeId,
      created_by_name: user.fullName,
      updated_by: user.employeeId,
      updated_by_name: user.fullName
    });

    await recordMongoAudit({
      actor: user,
      entityType: "consultation_bookings",
      entityId: consultationId,
      action: "CREATE",
      changedFields: ["consultation_code", "name", "doctor", "consultation_date", "status"],
      newValues: {
        consultation_code: consultationCode,
        name: body.name,
        doctor: body.doctor,
        status: body.status
      },
      requestId: req.requestId
    });

    res.status(201).json(created);
  })
);

router.put(
  "/:id",
  requirePermission("patients", "edit"),
  validateBody(consultationSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof consultationSchema>;
    const user = req.user!;

    const existing = await ConsultationBookingModel.findOne({
      hospital_id: user.hospitalId,
      consultation_id: id,
      is_deleted: { $ne: true }
    });
    if (!existing) throw new AppError("Consultation record not found", 404);

    const oldValues = {
      name: existing.name,
      phone: existing.phone,
      doctor: existing.doctor,
      consultation_date: existing.consultation_date,
      time_slot: existing.time_slot,
      condition: existing.condition,
      treatments_planned: existing.treatments_planned,
      consultation_fee: existing.consultation_fee,
      status: existing.status
    };

    const updated = await ConsultationBookingModel.findOneAndUpdate(
      { consultation_id: id },
      {
        $set: {
          lead_code: body.lead_code?.trim() || null,
          name: body.name,
          date_of_birth: body.date_of_birth || null,
          gender: body.gender || null,
          native_place: body.native_place?.trim() || null,
          phone: body.phone,
          alternate_phone: body.alternate_phone?.trim() || null,
          email: body.email?.trim() || null,
          source_channel: body.source_channel,
          doctor: body.doctor,
          consultation_type: body.consultation_type,
          consultation_date: body.consultation_date.slice(0, 10),
          time_slot: body.time_slot,
          condition: body.condition,
          treatments_planned: body.treatments_planned?.trim() || null,
          consultation_fee: body.consultation_fee?.trim() || null,
          notes: body.notes?.trim() || null,
          ...(body.treatment_history_photo !== undefined
            ? {
                treatment_history_photo: body.treatment_history_photo || null,
                treatment_history_photo_name: body.treatment_history_photo_name || null,
                treatment_history_photo_uploaded_at: body.treatment_history_photo ? new Date() : null
              }
            : {}),
          status: body.status,
          updated_by: user.employeeId,
          updated_by_name: user.fullName
        }
      },
      { new: true }
    );

    const newValues = {
      name: body.name,
      phone: body.phone,
      doctor: body.doctor,
      consultation_date: body.consultation_date.slice(0, 10),
      time_slot: body.time_slot,
      condition: body.condition,
      treatments_planned: body.treatments_planned?.trim() || null,
      consultation_fee: body.consultation_fee?.trim() || null,
      status: body.status
    };
    const changedFields = (Object.keys(newValues) as Array<keyof typeof newValues>).filter(
      (k) => String(oldValues[k] ?? "") !== String(newValues[k] ?? "")
    );

    await recordMongoAudit({
      actor: user,
      entityType: "consultation_bookings",
      entityId: id,
      action: "UPDATE",
      changedFields,
      oldValues,
      newValues,
      requestId: req.requestId
    });

    res.json(updated);
  })
);

router.patch(
  "/:id/status",
  requirePermission("patients", "edit"),
  validateBody(statusOnlySchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { status } = req.body as z.infer<typeof statusOnlySchema>;
    const user = req.user!;

    const existing = await ConsultationBookingModel.findOne({
      hospital_id: user.hospitalId,
      consultation_id: id,
      is_deleted: { $ne: true }
    });
    if (!existing) throw new AppError("Consultation record not found", 404);

    const oldStatus = existing.status;
    existing.status = status;
    existing.updated_by = user.employeeId;
    existing.updated_by_name = user.fullName;
    await existing.save();

    await recordMongoAudit({
      actor: user,
      entityType: "consultation_bookings",
      entityId: id,
      action: "STATUS_CHANGE",
      changedFields: ["status"],
      oldValues: { status: oldStatus },
      newValues: { status },
      requestId: req.requestId
    });

    res.json(existing);
  })
);

router.patch(
  "/:id/photo",
  requirePermission("patients", "edit"),
  validateBody(photoUpdateSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof photoUpdateSchema>;
    const user = req.user!;

    const existing = await ConsultationBookingModel.findOne({
      hospital_id: user.hospitalId,
      consultation_id: id,
      is_deleted: { $ne: true }
    });
    if (!existing) throw new AppError("Consultation record not found", 404);

    if (body.clear_all) {
      existing.treatment_history_photos = [];
      existing.treatment_history_photo = null;
      existing.treatment_history_photo_name = null;
      existing.treatment_history_photo_uploaded_at = null;
    } else if (body.remove_photo_id) {
      const currentList = existing.treatment_history_photos?.length
        ? existing.treatment_history_photos
        : existing.treatment_history_photo
          ? [
              {
                photo_id: "legacy-0",
                photo_data: existing.treatment_history_photo,
                file_name: existing.treatment_history_photo_name || "treatment-history.jpg",
                uploaded_at: existing.treatment_history_photo_uploaded_at || new Date()
              }
            ]
          : [];
      const remaining = currentList.filter((p) => p.photo_id !== body.remove_photo_id);
      existing.treatment_history_photos = remaining;
      existing.treatment_history_photo = remaining[0]?.photo_data || null;
      existing.treatment_history_photo_name = remaining[0]?.file_name || null;
      existing.treatment_history_photo_uploaded_at = remaining[0]?.uploaded_at || null;
    } else if (body.add_photos && body.add_photos.length > 0) {
      const currentList = existing.treatment_history_photos?.length
        ? existing.treatment_history_photos
        : existing.treatment_history_photo
          ? [
              {
                photo_id: "legacy-0",
                photo_data: existing.treatment_history_photo,
                file_name: existing.treatment_history_photo_name || "treatment-history.jpg",
                uploaded_at: existing.treatment_history_photo_uploaded_at || new Date()
              }
            ]
          : [];
      const now = new Date();
      const added = body.add_photos.map((p) => ({
        photo_id: p.photo_id || crypto.randomUUID(),
        photo_data: p.photo_data,
        file_name: p.file_name || "treatment-history.jpg",
        uploaded_at: now
      }));
      const merged = [...currentList, ...added];
      existing.treatment_history_photos = merged;
      existing.treatment_history_photo = merged[0]?.photo_data || null;
      existing.treatment_history_photo_name = merged[0]?.file_name || null;
      existing.treatment_history_photo_uploaded_at = merged[0]?.uploaded_at || null;
    } else {
      existing.treatment_history_photo = body.treatment_history_photo || null;
      existing.treatment_history_photo_name = body.treatment_history_photo
        ? body.treatment_history_photo_name || "treatment-history.jpg"
        : null;
      existing.treatment_history_photo_uploaded_at = body.treatment_history_photo ? new Date() : null;
      existing.treatment_history_photos = body.treatment_history_photo
        ? [
            {
              photo_id: crypto.randomUUID(),
              photo_data: body.treatment_history_photo,
              file_name: existing.treatment_history_photo_name,
              uploaded_at: existing.treatment_history_photo_uploaded_at!
            }
          ]
        : [];
    }
    existing.updated_by = user.employeeId;
    existing.updated_by_name = user.fullName;
    await existing.save();

    await recordMongoAudit({
      actor: user,
      entityType: "consultation_bookings",
      entityId: id,
      action: existing.treatment_history_photos.length > 0 ? "PHOTO_UPLOADED" : "PHOTO_REMOVED",
      changedFields: ["treatment_history_photos", "treatment_history_photo"],
      newValues: {
        count: existing.treatment_history_photos.length,
        file_name: existing.treatment_history_photo_name
      },
      requestId: req.requestId
    });

    res.json(existing);
  })
);

router.patch(
  "/:id/link-patient",
  requirePermission("patients", "create"),
  validateBody(linkPatientSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { patient_id } = req.body as z.infer<typeof linkPatientSchema>;
    const user = req.user!;

    const existing = await ConsultationBookingModel.findOne({
      hospital_id: user.hospitalId,
      consultation_id: id,
      is_deleted: { $ne: true }
    });
    if (!existing) throw new AppError("Consultation record not found", 404);

    existing.patient_id = patient_id;
    existing.updated_by = user.employeeId;
    existing.updated_by_name = user.fullName;
    await existing.save();

    res.json(existing);
  })
);

router.delete(
  "/:id",
  requirePermission("patients", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;

    const existing = await ConsultationBookingModel.findOne({
      hospital_id: user.hospitalId,
      consultation_id: id,
      is_deleted: { $ne: true }
    });
    if (!existing) throw new AppError("Consultation record not found", 404);

    existing.is_deleted = true;
    existing.updated_by = user.employeeId;
    existing.updated_by_name = user.fullName;
    await existing.save();

    await recordMongoAudit({
      actor: user,
      entityType: "consultation_bookings",
      entityId: id,
      action: "DELETE",
      changedFields: ["is_deleted"],
      oldValues: { is_deleted: false },
      newValues: { is_deleted: true },
      requestId: req.requestId
    });

    res.json({ ok: true });
  })
);

export default router;
