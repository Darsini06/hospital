import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

const createDoctorSchema = z
  .object({
    employee_id: z.string().uuid().optional(),
    first_name: z.string().min(1).max(80).trim().optional(),
    last_name: z.string().min(1).max(80).trim().optional(),
    phone: z.string().min(6).max(30).trim().optional(),
    email: z.string().email().optional().or(z.literal("")),
    designation: z.string().max(120).optional(),
    basic_salary: z.coerce.number().min(0).optional(),
    department_id: z.string().uuid(),
    registration_number: z.string().min(2).max(80).trim(),
    specialization: z.string().min(2).max(120).trim(),
    qualification: z.string().min(2).max(200).trim(),
    experience_years: z.coerce.number().int().min(0).max(80),
    consultation_fee: z.coerce.number().min(0),
    follow_up_fee: z.coerce.number().min(0),
    avg_consultation_minutes: z.coerce.number().int().min(5).max(120).default(20)
  })
  .refine((d) => Boolean(d.employee_id || (d.first_name && d.last_name && d.phone)), {
    message: "Select an existing employee or enter first_name, last_name, and phone"
  });

const scheduleSchema = z.object({
  doctor_id: z.string().uuid(),
  day_of_week: z.coerce.number().int().min(0).max(6),
  start_time: z.string().regex(/^\d{2}:\d{2}$/),
  end_time: z.string().regex(/^\d{2}:\d{2}$/),
  slot_duration_minutes: z.coerce.number().int().min(5).max(120).default(30),
  consultation_room: z.string().max(40).optional().default("OPD-01")
});

const leaveSchema = z.object({
  doctor_id: z.string().uuid(),
  unavailable_from: z.string().min(4),
  unavailable_to: z.string().min(4)
});

const updateDoctorSchema = z.object({
  department_id: z.string().uuid().optional(),
  specialization: z.string().min(2).max(120).trim(),
  qualification: z.string().min(2).max(200).trim(),
  experience_years: z.coerce.number().int().min(0).max(80),
  consultation_fee: z.coerce.number().min(0),
  follow_up_fee: z.coerce.number().min(0),
  avg_consultation_minutes: z.coerce.number().int().min(5).max(120).optional()
});

function timeStringToDate(hhmm: string): Date {
  return new Date(`1970-01-01T${hhmm}:00.000Z`);
}

router.get(
  "/",
  requirePermission("doctors", "view"),
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === "string" ? req.query.search.trim().toLowerCase() : "";
    const now = new Date();
    const doctors = await prisma.doctor.findMany({
      relationLoadStrategy: "join",
      where: { hospital_id: req.user!.hospitalId },
      include: {
        employee: true,
        department: true,
        schedules: true,
        leaves: {
          where: { unavailable_to: { gte: now } },
          orderBy: { unavailable_from: "asc" }
        }
      },
      orderBy: { created_at: "asc" }
    });

    const enriched = doctors.map((d) => {
      const activeLeave =
        d.leaves.find((l) => l.unavailable_from <= now && l.unavailable_to >= now) ?? null;
      return {
        ...d,
        on_leave_now: Boolean(activeLeave),
        active_leave: activeLeave
      };
    });

    const filtered = search
      ? enriched.filter((d) =>
          `${d.employee.first_name} ${d.employee.last_name} ${d.specialization} ${d.registration_number}`
            .toLowerCase()
            .includes(search)
        )
      : enriched;

    const enrichedWithAudit = await attachLastActivity("doctors", filtered);
    res.json({ items: enrichedWithAudit });
  })
);

router.get(
  "/meta",
  requirePermission("doctors", "view"),
  asyncHandler(async (req, res) => {
    const hospitalId = req.user!.hospitalId;
    const [departments, candidates] = await Promise.all([
      prisma.department.findMany({ where: { hospital_id: hospitalId, is_active: true }, orderBy: { name: "asc" } }),
      prisma.employee.findMany({
        where: { hospital_id: hospitalId, status: "Active", doctor_profile: null },
        orderBy: { first_name: "asc" }
      })
    ]);
    res.json({ departments, candidates });
  })
);

router.post(
  "/",
  requirePermission("doctors", "manage"),
  validateBody(createDoctorSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createDoctorSchema>;
    const user = req.user!;
    const doctor = await prisma.$transaction(async (tx) => {
      assertSameHospital(
        await tx.department.findUnique({ where: { id: body.department_id } }),
        user.hospitalId,
        "Department"
      );

      let employeeId = body.employee_id;
      if (employeeId) {
        assertSameHospital(
          await tx.employee.findUnique({ where: { id: employeeId } }),
          user.hospitalId,
          "Employee"
        );
      } else {
        const empCode = await generateNextCode(tx, "employees", "employee_code", "EMP", 5, 1001, user.hospitalId);
        const emp = await tx.employee.create({
          data: {
            hospital_id: user.hospitalId,
            employee_code: empCode,
            department_id: body.department_id,
            employee_type: "Doctor",
            designation: body.designation || body.specialization,
            first_name: body.first_name!,
            last_name: body.last_name!,
            phone: body.phone!,
            email: body.email || null,
            date_of_joining: new Date(),
            status: "Active",
            basic_salary: body.basic_salary ?? 0,
            created_by: user.employeeId,
            updated_by: user.employeeId
          }
        });
        employeeId = emp.id;
      }

      const created = await tx.doctor.create({
        data: {
          hospital_id: user.hospitalId,
          employee_id: employeeId,
          department_id: body.department_id,
          registration_number: body.registration_number,
          specialization: body.specialization,
          qualification: body.qualification,
          experience_years: body.experience_years,
          consultation_fee: body.consultation_fee,
          follow_up_fee: body.follow_up_fee,
          avg_consultation_minutes: body.avg_consultation_minutes
        },
        include: { employee: true, department: true }
      });

      await queueOutboxEvent(tx, {
        actor: req.user,
        entityType: "doctors",
        entityId: created.id,
        action: "CREATE",
        changedFields: ["registration_number", "specialization"],
        newValues: { registration_number: created.registration_number },
        requestId: req.requestId
      });

      return created;
    });
    void flushOutboxBatch();
    res.status(201).json(doctor);
  })
);

router.patch(
  "/:id/availability",
  requirePermission("doctors", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const updated = await prisma.$transaction(async (tx) => {
      const doc = assertSameHospital(
        await tx.doctor.findUnique({ where: { id } }),
        req.user!.hospitalId,
        "Doctor"
      );
      const next = !doc.is_available_for_booking;
      const saved = await tx.doctor.update({
        where: { id },
        data: { is_available_for_booking: next }
      });
      await queueOutboxEvent(tx, {
        actor: req.user,
        entityType: "doctors",
        entityId: id,
        action: "UPDATE",
        changedFields: ["is_available_for_booking"],
        oldValues: { is_available_for_booking: doc.is_available_for_booking },
        newValues: { is_available_for_booking: next },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(updated);
  })
);

router.put(
  "/:id",
  requirePermission("doctors", "manage"),
  validateBody(updateDoctorSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof updateDoctorSchema>;
    const updated = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.doctor.findUnique({ where: { id } }),
        req.user!.hospitalId,
        "Doctor"
      );
      if (body.department_id) {
        assertSameHospital(
          await tx.department.findUnique({ where: { id: body.department_id } }),
          req.user!.hospitalId,
          "Department"
        );
      }
      const saved = await tx.doctor.update({
        where: { id },
        data: {
          ...(body.department_id ? { department_id: body.department_id } : {}),
          specialization: body.specialization,
          qualification: body.qualification,
          experience_years: body.experience_years,
          consultation_fee: body.consultation_fee,
          follow_up_fee: body.follow_up_fee,
          ...(body.avg_consultation_minutes !== undefined
            ? { avg_consultation_minutes: body.avg_consultation_minutes }
            : {})
        },
        include: { employee: true, department: true }
      });
      await queueOutboxEvent(tx, {
        actor: req.user,
        entityType: "doctors",
        entityId: id,
        action: "UPDATE",
        changedFields: ["specialization", "qualification", "consultation_fee", "follow_up_fee"],
        newValues: { consultation_fee: saved.consultation_fee, specialization: saved.specialization },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/schedules",
  requirePermission("doctors", "view"),
  asyncHandler(async (req, res) => {
    const hospitalId = req.user!.hospitalId;
    const [schedules, leaves] = await Promise.all([
      prisma.doctorSchedule.findMany({
        where: { hospital_id: hospitalId },
        include: { doctor: { include: { employee: true, department: true } } },
        orderBy: [{ doctor_id: "asc" }, { day_of_week: "asc" }]
      }),
      prisma.doctorLeave.findMany({
        where: { hospital_id: hospitalId },
        include: { doctor: { include: { employee: true } } },
        orderBy: { unavailable_from: "desc" }
      })
    ]);
    res.json({ schedules, leaves });
  })
);

router.post(
  "/schedules",
  requirePermission("doctors", "manage"),
  validateBody(scheduleSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof scheduleSchema>;
    const hospitalId = req.user!.hospitalId;
    assertSameHospital(
      await prisma.doctor.findUnique({ where: { id: body.doctor_id } }),
      hospitalId,
      "Doctor"
    );
    const start = timeStringToDate(body.start_time);
    const end = timeStringToDate(body.end_time);
    if (end <= start) throw new AppError("End time must be after start time", 400);

    const schedule = await prisma.doctorSchedule.create({
      data: {
        hospital_id: hospitalId,
        doctor_id: body.doctor_id,
        day_of_week: body.day_of_week,
        start_time: start,
        end_time: end,
        slot_duration_minutes: body.slot_duration_minutes,
        consultation_room: body.consultation_room
      }
    });
    res.status(201).json(schedule);
  })
);

router.post(
  "/leaves",
  requirePermission("doctors", "manage"),
  validateBody(leaveSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof leaveSchema>;
    const hospitalId = req.user!.hospitalId;
    assertSameHospital(
      await prisma.doctor.findUnique({ where: { id: body.doctor_id } }),
      hospitalId,
      "Doctor"
    );
    const from = new Date(body.unavailable_from);
    const to = new Date(body.unavailable_to);
    if (to <= from) throw new AppError("unavailable_to must be after unavailable_from", 400);

    const leave = await prisma.doctorLeave.create({
      data: {
        hospital_id: hospitalId,
        doctor_id: body.doctor_id,
        unavailable_from: from,
        unavailable_to: to
      }
    });
    res.status(201).json(leave);
  })
);

router.delete(
  "/schedules/:id",
  requirePermission("doctors", "manage"),
  asyncHandler(async (req, res) => {
    assertSameHospital(
      await prisma.doctorSchedule.findUnique({ where: { id: req.params.id } }),
      req.user!.hospitalId,
      "Doctor schedule"
    );
    await prisma.doctorSchedule.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.delete(
  "/leaves/:id",
  requirePermission("doctors", "manage"),
  asyncHandler(async (req, res) => {
    assertSameHospital(
      await prisma.doctorLeave.findUnique({ where: { id: req.params.id } }),
      req.user!.hospitalId,
      "Doctor leave"
    );
    await prisma.doctorLeave.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

router.delete(
  "/:id",
  requirePermission("doctors", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const doc = assertSameHospital(
        await tx.doctor.findUnique({ where: { id } }),
        user.hospitalId,
        "Doctor"
      );
      const saved = await tx.doctor.update({
        where: { id },
        data: { is_available_for_booking: false }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "doctors",
        entityId: id,
        action: "DELETE",
        changedFields: ["is_available_for_booking"],
        oldValues: { is_available_for_booking: doc.is_available_for_booking },
        newValues: { is_available_for_booking: false },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(result);
  })
);

export default router;
