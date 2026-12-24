import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

const createApptSchema = z.object({
  patient_id: z.string().uuid(),
  doctor_id: z.string().uuid(),
  appointment_date: z.string().min(4),
  slot_start_time: z.string().regex(/^\d{2}:\d{2}$/),
  booking_channel: z.enum(["Online", "Walk-In", "Phone", "Referral"]).default("Walk-In"),
  visit_type: z.enum(["New", "Follow-Up", "Emergency"]).default("New")
});

const statusSchema = z.object({
  status: z.enum([
    "Scheduled",
    "Checked-In",
    "In-Consultation",
    "Completed",
    "Cancelled",
    "No-Show",
    "Rescheduled"
  ])
});

router.get(
  "/",
  requirePermission("appointments", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";

    const where = {
      hospital_id: req.user!.hospitalId,
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { appointment_number: { contains: pg.search, mode: "insensitive" as const } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { last_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.appointment.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        patient: true,
        doctor: { include: { employee: true } },
        department: true,
        opd_visit: { select: { id: true, opd_number: true } }
      },
      orderBy: [{ appointment_date: "desc" }, { token_number: "asc" }],
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.appointment.count({ where }));
    const enriched = await attachLastActivity("appointments", items, (a) => a.updated_by ?? a.booked_by);

    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.post(
  "/",
  requirePermission("appointments", "create"),
  validateBody(createApptSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createApptSchema>;
    const user = req.user!;
    const apptDate = new Date(body.appointment_date);
    const slotStart = new Date(`1970-01-01T${body.slot_start_time}:00.000Z`);

    const created = await prisma.$transaction(async (tx) => {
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
      if (!doctor.is_available_for_booking) {
        throw new AppError("Selected doctor is currently unavailable for booking", 409);
      }

      const tokenAgg = await tx.appointment.aggregate({
        where: { hospital_id: user.hospitalId, doctor_id: doctor.id, appointment_date: apptDate },
        _max: { token_number: true }
      });
      const tokenNumber = (tokenAgg._max.token_number ?? 0) + 1;
      const apptNumber = await generateNextCode(
        tx,
        "appointments",
        "appointment_number",
        "APT",
        6,
        100001,
        user.hospitalId
      );

      const appt = await tx.appointment.create({
        data: {
          hospital_id: user.hospitalId,
          appointment_number: apptNumber,
          patient_id: body.patient_id,
          doctor_id: doctor.id,
          department_id: doctor.department_id,
          appointment_date: apptDate,
          slot_start_time: slotStart,
          booking_channel: body.booking_channel,
          visit_type: body.visit_type,
          token_number: tokenNumber,
          status: "Scheduled",
          booked_by: user.employeeId,
          updated_by: user.employeeId
        },
        include: {
          patient: true,
          doctor: { include: { employee: true } },
          department: true
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "appointments",
        entityId: appt.id,
        patientId: appt.patient_id,
        action: "CREATE",
        changedFields: ["appointment_number", "token_number", "status"],
        newValues: { appointment_number: appt.appointment_number, token_number: tokenNumber },
        requestId: req.requestId
      });

      return appt;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.patch(
  "/:id/status",
  requirePermission("appointments", "edit"),
  validateBody(statusSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { status } = req.body as z.infer<typeof statusSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.appointment.findUnique({ where: { id } }),
        user.hospitalId,
        "Appointment"
      );

      const saved = await tx.appointment.update({
        where: { id },
        data: {
          status,
          ...(status === "Cancelled" ? { cancelled_by: user.employeeId } : {}),
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "appointments",
        entityId: id,
        patientId: existing.patient_id,
        action: "UPDATE",
        changedFields: ["status"],
        oldValues: { status: existing.status },
        newValues: { status },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.post(
  "/:id/convert-opd",
  requirePermission("opd", "create"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;

    const visit = await prisma.$transaction(async (tx) => {
      const appt = assertSameHospital(
        await tx.appointment.findUnique({
          where: { id },
          include: { opd_visit: true }
        }),
        user.hospitalId,
        "Appointment"
      );
      if (appt.opd_visit) throw new AppError("OPD visit already created for this appointment", 409);

      const opdNumber = await generateNextCode(tx, "opd_visits", "opd_number", "OPD", 6, 100001, user.hospitalId);
      const opd = await tx.opdVisit.create({
        data: {
          hospital_id: user.hospitalId,
          opd_number: opdNumber,
          patient_id: appt.patient_id,
          appointment_id: appt.id,
          doctor_id: appt.doctor_id,
          department_id: appt.department_id,
          visit_status: "Waiting",
          registered_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await tx.appointment.update({
        where: { id: appt.id },
        data: { status: "In-Consultation", updated_by: user.employeeId }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "opd_visits",
        entityId: opd.id,
        patientId: opd.patient_id,
        action: "CREATE",
        changedFields: ["opd_number", "appointment_id"],
        newValues: { opd_number: opdNumber },
        requestId: req.requestId
      });

      return opd;
    });

    void flushOutboxBatch();
    res.status(201).json(visit);
  })
);

router.delete(
  "/:id",
  requirePermission("appointments", "edit"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.appointment.findUnique({
          where: { id },
          include: { opd_visit: { select: { id: true } } }
        }),
        user.hospitalId,
        "Appointment"
      );
      let saved;
      if (!existing.opd_visit) {
        saved = await tx.appointment.delete({ where: { id } });
      } else {
        saved = await tx.appointment.update({
          where: { id },
          data: { status: "Cancelled", updated_by: user.employeeId }
        });
      }
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "appointments",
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
