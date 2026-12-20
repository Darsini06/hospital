import bcrypt from "bcryptjs";
import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { invalidateUserCache, requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { buildOrgHierarchySnapshot, ensureHierarchyRoles } from "../services/hierarchy.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildHierarchyProfile, canActOnApprovalStep, type HierarchyTier } from "../utils/hierarchy";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { hasEffectivePagePermission, PERMISSION_MODULES } from "../utils/rbac";

const router = Router();
let metaCache: { data: unknown; expiresAt: number } | null = null;

/**
 * Returns the employee_type the logged-in user is strictly scoped to inside HR views
 * (e.g., Nurse -> "Nurse", Receptionist -> "Receptionist"), or null for cross-dept Admin/HR/Ops.
 */
function getScopedEmployeeType(user: NonNullable<Request["user"]>): string | null {
  const crossDeptTiers = ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"];
  if (crossDeptTiers.includes(user.hierarchy.tier)) return null;
  if (user.employeeType.toLowerCase() === "hr" || user.departmentCode.toUpperCase() === "HR") {
    return null;
  }
  return user.employeeType;
}

function requirePermissionsAccess(action: "view" | "manage") {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      next(new AppError("Authentication required", 401));
      return;
    }
    const allowed =
      hasEffectivePagePermission(user.permissions, user.revokedPermissions, user.hierarchy.tier, "permissions", action) ||
      hasEffectivePagePermission(user.permissions, user.revokedPermissions, user.hierarchy.tier, "hr", action === "view" ? "view" : "manage");
    if (!allowed) {
      next(new AppError(`Access denied: requires permissions:${action} or hr:${action}`, 403));
      return;
    }
    next();
  };
}

async function createLockedAttendance(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  employeeId: string,
  dateStr: string,
  status: string,
  checkInTime?: Date | null,
  checkOutTime?: Date | null
) {
  const date = new Date(dateStr);
  const existing = await tx.employeeAttendance.findUnique({
    where: {
      employee_id_attendance_date: {
        employee_id: employeeId,
        attendance_date: date
      }
    }
  });
  if (existing) {
    throw new AppError(
      `Attendance for ${dateStr} is already marked as ${existing.status} and cannot be changed`,
      409
    );
  }
  const nonWorking = status === "Absent" || status === "On-Leave" || status === "Holiday";
  return tx.employeeAttendance.create({
    data: {
      employee_id: employeeId,
      attendance_date: date,
      check_in_time: checkInTime !== undefined ? checkInTime : nonWorking ? null : new Date(),
      check_out_time: checkOutTime ?? null,
      status
    }
  });
}

const createEmployeeSchema = z.object({
  first_name: z.string().min(1).max(80).trim(),
  last_name: z.string().min(1).max(80).trim(),
  department_id: z.string().uuid(),
  employee_type: z.enum([
    "Doctor",
    "Nurse",
    "Watchman",
    "Biller",
    "Receptionist",
    "HR",
    "Accountant",
    "Admin",
    "Other"
  ]),
  designation: z.string().min(2).max(120).trim(),
  phone: z.string().min(6).max(30).trim(),
  email: z.string().email().optional().or(z.literal("")),
  basic_salary: z.coerce.number().min(0),
  create_login: z.boolean().optional().default(false),
  role_id: z.string().uuid().optional(),
  username: z.string().min(3).max(80).optional(),
  password: z.string().min(6).optional()
});

const createUserAccountSchema = z.object({
  employee_id: z.string().uuid(),
  role_id: z.string().uuid(),
  username: z.string().min(3).max(80).trim(),
  email: z.string().email().optional().or(z.literal("")),
  password: z.string().min(6, "Password must be at least 6 characters"),
  extra_permissions: z.record(z.array(z.string())).default({}),
  revoked_permissions: z.record(z.array(z.string())).default({})
});

const resetPasswordSchema = z.object({
  password: z.string().min(6, "Password must be at least 6 characters")
});

const permissionsOverrideSchema = z.object({
  role_id: z.string().uuid().optional(),
  designation: z.string().min(2).max(120).trim().optional(),
  extra_permissions: z.record(z.array(z.string())).default({}),
  revoked_permissions: z.record(z.array(z.string())).default({}),
  is_active: z.boolean().optional()
});

const selfAttendanceSchema = z.object({
  attendance_date: z.string().min(4).optional(),
  status: z.enum(["Present", "Absent", "Half-Day", "Late"])
});

const selfCheckoutSchema = z.object({
  attendance_date: z.string().min(4).optional()
});

const attendanceSchema = z.object({
  employee_id: z.string().uuid(),
  attendance_date: z.string().min(4),
  status: z.enum(["Present", "Absent", "Half-Day", "Late", "On-Leave", "Holiday"])
});

const updateAttendanceSchema = z.object({
  attendance_date: z.string().min(4).optional(),
  status: z.enum(["Present", "Absent", "Half-Day", "Late", "On-Leave", "Holiday"]),
  check_in_time: z.string().nullable().optional(),
  check_out_time: z.string().nullable().optional()
});

const leaveActionSchema = z.object({
  status: z.enum(["Approved", "Rejected", "Cancelled"])
});

const updateEmployeeSchema = z.object({
  department_id: z.string().uuid(),
  employee_type: z.enum([
    "Doctor",
    "Nurse",
    "Watchman",
    "Biller",
    "Receptionist",
    "HR",
    "Accountant",
    "Admin",
    "Other"
  ]),
  designation: z.string().min(2).max(120).trim(),
  phone: z.string().min(6).max(30).trim(),
  basic_salary: z.coerce.number().min(0),
  status: z.enum(["Active", "On-Leave", "Resigned"]).default("Active")
});

const createLeaveSchema = z.object({
  employee_id: z.string().uuid(),
  leave_type_id: z.string().uuid(),
  start_date: z.string().min(4),
  end_date: z.string().min(4)
});

const createShiftSchema = z.object({
  employee_id: z.string().uuid(),
  shift_id: z.string().uuid(),
  department_id: z.string().uuid(),
  shift_date: z.string().min(4)
});

const createPayrollSchema = z.object({
  payroll_month: z.coerce.number().int().min(1).max(12),
  payroll_year: z.coerce.number().int().min(2020).max(2100)
});

router.get(
  "/meta",
  requirePermissionsAccess("view"),
  asyncHandler(async (_req, res) => {
    if (metaCache && metaCache.expiresAt > Date.now()) {
      res.json(metaCache.data);
      return;
    }
    await ensureHierarchyRoles();
    const [departments, roles, shifts, leaveTypes] = await Promise.all([
      prisma.department.findMany({ where: { is_active: true }, orderBy: { name: "asc" } }),
      prisma.role.findMany({ orderBy: { name: "asc" } }),
      prisma.shift.findMany({ where: { is_active: true }, orderBy: { code: "asc" } }),
      prisma.leaveType.findMany({ orderBy: { name: "asc" } })
    ]);
    const payload = { departments, roles, shifts, leaveTypes, permissionModules: PERMISSION_MODULES };
    metaCache = { data: payload, expiresAt: Date.now() + 60_000 };
    res.json(payload);
  })
);

router.get(
  "/hierarchy",
  asyncHandler(async (_req, res) => {
    const snapshot = await buildOrgHierarchySnapshot();
    res.json(snapshot);
  })
);

router.get(
  "/employees",
  requirePermission("hr", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const requestedType = typeof req.query.employee_type === "string" ? req.query.employee_type : "ALL";
    const scopedType = getScopedEmployeeType(req.user!);
    const empType = scopedType ?? requestedType;

    const where = {
      ...(empType !== "ALL" ? { employee_type: empType } : {}),
      ...(pg.search
        ? {
            OR: [
              { employee_code: { contains: pg.search, mode: "insensitive" as const } },
              { first_name: { contains: pg.search, mode: "insensitive" as const } },
              { last_name: { contains: pg.search, mode: "insensitive" as const } },
              { designation: { contains: pg.search, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const items = await prisma.employee.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        department: true
      },
      orderBy: { employee_code: "asc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.employee.count({ where }));
    const enriched = await attachLastActivity("employees", items, (e) => e.updated_by ?? e.created_by);

    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.post(
  "/employees",
  requirePermissionsAccess("manage"),
  validateBody(createEmployeeSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createEmployeeSchema>;
    const user = req.user!;

    const employee = await prisma.$transaction(async (tx) => {
      if (body.create_login && body.username) {
        const dup = await tx.userAccount.findUnique({ where: { username: body.username.toLowerCase() } });
        if (dup) throw new AppError("Username is already in use", 409);
      }

      const empCode = await generateNextCode(tx, "employees", "employee_code", "EMP", 5, 1001);
      const created = await tx.employee.create({
        data: {
          employee_code: empCode,
          department_id: body.department_id,
          employee_type: body.employee_type,
          designation: body.designation,
          first_name: body.first_name,
          last_name: body.last_name,
          phone: body.phone,
          email: body.email || null,
          date_of_joining: new Date(),
          status: "Active",
          basic_salary: body.basic_salary,
          created_by: user.employeeId,
          updated_by: user.employeeId
        },
        include: { department: true }
      });

      if (body.create_login && body.role_id && body.username && body.password) {
        const hash = await bcrypt.hash(body.password, 10);
        await tx.userAccount.create({
          data: {
            employee_id: created.id,
            role_id: body.role_id,
            username: body.username.toLowerCase(),
            email: (body.email || `${body.username}@physiocare.local`).toLowerCase(),
            password_hash: hash,
            is_active: true
          }
        });
      }

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employees",
        entityId: created.id,
        action: "CREATE",
        changedFields: ["employee_code", "employee_type", "designation"],
        newValues: { employee_code: empCode, employee_type: body.employee_type },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(employee);
  })
);

router.put(
  "/employees/:id",
  requirePermission("hr", "manage"),
  validateBody(updateEmployeeSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof updateEmployeeSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.employee.findUnique({ where: { id } });
      if (!existing) throw new AppError("Staff member not found", 404);

      const saved = await tx.employee.update({
        where: { id },
        data: {
          department_id: body.department_id,
          employee_type: body.employee_type,
          designation: body.designation,
          phone: body.phone,
          basic_salary: body.basic_salary,
          status: body.status,
          updated_by: user.employeeId
        },
        include: { department: true }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employees",
        entityId: id,
        action: "UPDATE",
        changedFields: ["designation", "phone", "basic_salary", "status", "department_id"],
        oldValues: { designation: existing.designation, basic_salary: existing.basic_salary, status: existing.status },
        newValues: { designation: saved.designation, basic_salary: saved.basic_salary, status: saved.status },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/my-attendance",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";
    const todayStr = new Date().toISOString().slice(0, 10);
    const todayDate = new Date(todayStr);

    const where = {
      employee_id: user.employeeId,
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {})
    };

    const [items, total, todayRecord] = await Promise.all([
      prisma.employeeAttendance.findMany({
        where,
        orderBy: { attendance_date: "desc" },
        skip: pg.skip,
        take: pg.pageSize
      }),
      prisma.employeeAttendance.count({ where }),
      prisma.employeeAttendance.findUnique({
        where: {
          employee_id_attendance_date: {
            employee_id: user.employeeId,
            attendance_date: todayDate
          }
        }
      })
    ]);

    res.json({
      todayDate: todayStr,
      todayRecord,
      ...buildPaginatedResponse(items, total, pg)
    });
  })
);

router.post(
  "/my-attendance",
  validateBody(selfAttendanceSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof selfAttendanceSchema>;
    const user = req.user!;
    const dateStr = (body.attendance_date ?? new Date().toISOString().slice(0, 10)).slice(0, 10);

    const record = await prisma.$transaction(async (tx) => {
      const saved = await createLockedAttendance(tx, user.employeeId, dateStr, body.status);

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employee_attendance",
        entityId: saved.id,
        action: "ATTENDANCE_MARKED",
        changedFields: ["status", "attendance_date"],
        newValues: { attendance_date: dateStr, status: body.status },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.status(201).json(record);
  })
);

router.post(
  "/my-attendance/checkout",
  validateBody(selfCheckoutSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof selfCheckoutSchema>;
    const user = req.user!;
    const dateStr = (body.attendance_date ?? new Date().toISOString().slice(0, 10)).slice(0, 10);
    const date = new Date(dateStr);

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeAttendance.findUnique({
        where: {
          employee_id_attendance_date: {
            employee_id: user.employeeId,
            attendance_date: date
          }
        }
      });
      if (!existing) {
        throw new AppError(`Please mark today's attendance (${dateStr}) before checking out`, 404);
      }
      if (existing.status === "Absent" || existing.status === "On-Leave" || existing.status === "Holiday") {
        throw new AppError(`Cannot check out when status is ${existing.status}`, 409);
      }
      if (existing.check_out_time) {
        throw new AppError(`Already checked out for ${dateStr}`, 409);
      }

      const now = new Date();
      const saved = await tx.employeeAttendance.update({
        where: { id: existing.id },
        data: { check_out_time: now }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employee_attendance",
        entityId: saved.id,
        action: "ATTENDANCE_CHECKOUT",
        changedFields: ["check_out_time"],
        newValues: { attendance_date: dateStr, check_out_time: now.toISOString() },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/attendance/history",
  requirePermission("hr", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";
    const employeeId =
      typeof req.query.employee_id === "string" && req.query.employee_id.trim()
        ? req.query.employee_id.trim()
        : "";
    const dateParam =
      typeof req.query.date === "string" && req.query.date.trim()
        ? req.query.date.trim().slice(0, 10)
        : "";
    const scopedType = getScopedEmployeeType(req.user!);

    const where = {
      ...(employeeId ? { employee_id: employeeId } : {}),
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(dateParam ? { attendance_date: new Date(dateParam) } : {}),
      ...(scopedType || pg.search
        ? {
            employee: {
              ...(scopedType ? { employee_type: scopedType } : {}),
              ...(pg.search
                ? {
                    OR: [
                      { employee_code: { contains: pg.search, mode: "insensitive" as const } },
                      { first_name: { contains: pg.search, mode: "insensitive" as const } },
                      { last_name: { contains: pg.search, mode: "insensitive" as const } }
                    ]
                  }
                : {})
            }
          }
        : {})
    };

    const items = await prisma.employeeAttendance.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        employee: { include: { department: true } }
      },
      orderBy: [{ attendance_date: "desc" }, { check_in_time: "desc" }],
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () =>
      prisma.employeeAttendance.count({ where })
    );

    res.json(buildPaginatedResponse(items, total, pg));
  })
);

router.get(
  "/attendance",
  requirePermission("hr", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const requestedType = typeof req.query.employee_type === "string" ? req.query.employee_type.trim() : "ALL";
    const scopedType = getScopedEmployeeType(req.user!);
    const empType = scopedType ?? requestedType;
    const dateStr =
      typeof req.query.date === "string" && req.query.date.trim()
        ? req.query.date.trim().slice(0, 10)
        : new Date().toISOString().slice(0, 10);
    const targetDate = new Date(dateStr);

    const where = {
      status: "Active",
      ...(empType !== "ALL" ? { employee_type: empType } : {}),
      ...(pg.search
        ? {
            OR: [
              { employee_code: { contains: pg.search, mode: "insensitive" as const } },
              { first_name: { contains: pg.search, mode: "insensitive" as const } },
              { last_name: { contains: pg.search, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const staff = await prisma.employee.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        department: true,
        attendance_records: {
          where: { attendance_date: targetDate },
          take: 1
        }
      },
      orderBy: { employee_code: "asc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, staff.length, () => prisma.employee.count({ where }));

    res.json({ date: dateStr, ...buildPaginatedResponse(staff, total, pg) });
  })
);

router.post(
  "/attendance",
  requirePermission("hr", "manage"),
  validateBody(attendanceSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof attendanceSchema>;
    const user = req.user!;
    const dateStr = body.attendance_date.slice(0, 10);

    const record = await prisma.$transaction(async (tx) => {
      const saved = await createLockedAttendance(tx, body.employee_id, dateStr, body.status);

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employee_attendance",
        entityId: saved.id,
        action: "ATTENDANCE_MARKED",
        changedFields: ["status", "attendance_date"],
        newValues: { employee_id: body.employee_id, attendance_date: dateStr, status: body.status },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.status(201).json(record);
  })
);

router.put(
  "/attendance/:id",
  requirePermission("hr", "manage"),
  validateBody(updateAttendanceSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof updateAttendanceSchema>;
    const user = req.user!;
    const isAdmin = Boolean(user.permissions.all?.includes("*") || user.actorRole === "Admin");
    if (!isAdmin) {
      throw new AppError("Only Admin can edit marked attendance records", 403);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.employeeAttendance.findUnique({ where: { id } });
      if (!existing) throw new AppError("Attendance record not found", 404);

      const nextDate = body.attendance_date ? new Date(body.attendance_date.slice(0, 10)) : existing.attendance_date;
      const nextCheckIn =
        body.check_in_time === undefined
          ? existing.check_in_time
          : body.check_in_time
            ? new Date(body.check_in_time)
            : null;
      const nextCheckOut =
        body.check_out_time === undefined
          ? existing.check_out_time
          : body.check_out_time
            ? new Date(body.check_out_time)
            : null;

      if (nextCheckIn && nextCheckOut && nextCheckOut < nextCheckIn) {
        throw new AppError("Check-out time cannot be earlier than check-in time", 400);
      }

      const saved = await tx.employeeAttendance.update({
        where: { id },
        data: {
          attendance_date: nextDate,
          status: body.status,
          check_in_time: nextCheckIn,
          check_out_time: nextCheckOut
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employee_attendance",
        entityId: saved.id,
        action: "ATTENDANCE_EDITED",
        changedFields: ["attendance_date", "status", "check_in_time", "check_out_time"],
        oldValues: {
          status: existing.status,
          check_in_time: existing.check_in_time?.toISOString() ?? null,
          check_out_time: existing.check_out_time?.toISOString() ?? null
        },
        newValues: {
          status: saved.status,
          check_in_time: saved.check_in_time?.toISOString() ?? null,
          check_out_time: saved.check_out_time?.toISOString() ?? null
        },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/user-accounts",
  requirePermissionsAccess("view"),
  asyncHandler(async (req, res) => {
    const scopedType = getScopedEmployeeType(req.user!);
    const [accounts, unlinkedEmployees] = await Promise.all([
      prisma.userAccount.findMany({
        relationLoadStrategy: "join",
        ...(scopedType ? { where: { employee: { employee_type: scopedType } } } : {}),
        select: {
          id: true,
          username: true,
          email: true,
          is_active: true,
          last_login_at: true,
          extra_permissions: true,
          revoked_permissions: true,
          role_id: true,
          role: true,
          employee: { include: { department: true } }
        },
        orderBy: { username: "asc" }
      }),
      prisma.employee.findMany({
        relationLoadStrategy: "join",
        where: {
          user_account: null,
          status: { not: "Resigned" },
          ...(scopedType ? { employee_type: scopedType } : {})
        },
        include: { department: true },
        orderBy: { employee_code: "asc" }
      })
    ]);
    const withHierarchy = accounts.map((a) => ({
      ...a,
      hierarchy: buildHierarchyProfile({
        roleCode: a.role.code,
        employeeType: a.employee.employee_type,
        designation: a.employee.designation,
        departmentCode: a.employee.department.code
      })
    }));
    const enriched = await attachLastActivity("user_accounts", withHierarchy);
    res.json({ items: enriched, unlinkedEmployees });
  })
);

router.post(
  "/user-accounts",
  requirePermissionsAccess("manage"),
  validateBody(createUserAccountSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createUserAccountSchema>;
    const user = req.user!;
    const usernameNorm = body.username.toLowerCase();

    const created = await prisma.$transaction(async (tx) => {
      const emp = await tx.employee.findUnique({
        where: { id: body.employee_id },
        include: { user_account: true, department: true }
      });
      if (!emp) throw new AppError("Employee not found", 404);
      if (emp.user_account) throw new AppError("This employee already has a login account", 409);

      const dupUser = await tx.userAccount.findUnique({ where: { username: usernameNorm } });
      if (dupUser) throw new AppError("Username is already in use", 409);

      const role = await tx.role.findUnique({ where: { id: body.role_id } });
      if (!role) throw new AppError("Selected role not found", 404);
      if (role.code === "SUPER_ADMIN" && user.hierarchy.tier !== "SUPER_ADMIN") {
        throw new AppError("Only Super Admin can assign the Super Admin role", 403);
      }

      const emailNorm = (body.email || emp.email || `${usernameNorm}@physiocare.local`).toLowerCase();
      const hash = await bcrypt.hash(body.password, 10);

      const account = await tx.userAccount.create({
        data: {
          employee_id: emp.id,
          role_id: role.id,
          username: usernameNorm,
          email: emailNorm,
          password_hash: hash,
          extra_permissions: body.extra_permissions,
          revoked_permissions: body.revoked_permissions,
          is_active: true
        },
        select: { id: true, username: true, email: true, is_active: true, role: true }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "user_accounts",
        entityId: account.id,
        action: "CREATE",
        changedFields: ["username", "role_id", "is_active"],
        newValues: { username: usernameNorm, role: role.name, employee: `${emp.first_name} ${emp.last_name}` },
        requestId: req.requestId
      });

      return account;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.put(
  "/user-accounts/:id/permissions",
  requirePermissionsAccess("manage"),
  validateBody(permissionsOverrideSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const body = req.body as z.infer<typeof permissionsOverrideSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.userAccount.findUnique({
        where: { id },
        include: { role: true, employee: true }
      });
      if (!existing) throw new AppError("User account not found", 404);

      const changingPerms =
        JSON.stringify(body.extra_permissions ?? {}) !== JSON.stringify(existing.extra_permissions ?? {}) ||
        JSON.stringify(body.revoked_permissions ?? {}) !== JSON.stringify(existing.revoked_permissions ?? {});

      if (changingPerms && !user.hierarchy.canManageRoles) {
        throw new AppError(
          "Only Super Admin can modify ERP role permissions. Hospital Admin manages employee accounts and approved designations.",
          403
        );
      }

      if (body.role_id && body.role_id !== existing.role_id) {
        const targetRole = await tx.role.findUnique({ where: { id: body.role_id } });
        if (!targetRole) throw new AppError("Role not found", 404);
        if (targetRole.code === "SUPER_ADMIN" && user.hierarchy.tier !== "SUPER_ADMIN") {
          throw new AppError("Only Super Admin can assign the Super Admin role", 403);
        }
      }

      if (body.designation && body.designation !== existing.employee.designation) {
        await tx.employee.update({
          where: { id: existing.employee_id },
          data: { designation: body.designation, updated_by: user.employeeId }
        });
      }

      const saved = await tx.userAccount.update({
        where: { id },
        data: {
          ...(body.role_id ? { role_id: body.role_id } : {}),
          ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
          extra_permissions: body.extra_permissions,
          revoked_permissions: body.revoked_permissions
        },
        select: {
          id: true,
          username: true,
          extra_permissions: true,
          revoked_permissions: true,
          role: true,
          is_active: true
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "user_accounts",
        entityId: id,
        action: "UPDATE",
        changedFields: ["role_id", "is_active", "extra_permissions", "revoked_permissions"],
        oldValues: {
          role_id: existing.role_id,
          is_active: existing.is_active,
          extra_permissions: existing.extra_permissions,
          revoked_permissions: existing.revoked_permissions
        },
        newValues: {
          role_id: body.role_id ?? existing.role_id,
          is_active: body.is_active ?? existing.is_active,
          extra_permissions: body.extra_permissions,
          revoked_permissions: body.revoked_permissions
        },
        requestId: req.requestId
      });

      return saved;
    });

    invalidateUserCache(id);
    void flushOutboxBatch();
    res.json(updated);
  })
);

router.post(
  "/user-accounts/:id/reset-password",
  requirePermissionsAccess("manage"),
  validateBody(resetPasswordSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { password } = req.body as z.infer<typeof resetPasswordSchema>;
    const user = req.user!;

    const existing = await prisma.userAccount.findUnique({ where: { id } });
    if (!existing) throw new AppError("User account not found", 404);

    const hash = await bcrypt.hash(password, 10);
    await prisma.$transaction(async (tx) => {
      await tx.userAccount.update({ where: { id }, data: { password_hash: hash } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "user_accounts",
        entityId: id,
        action: "PASSWORD_RESET",
        changedFields: ["password_hash"],
        newValues: { reset_by: user.fullName },
        requestId: req.requestId
      });
    });

    invalidateUserCache(id);
    void flushOutboxBatch();
    res.json({ ok: true });
  })
);

router.get(
  "/leaves-shifts",
  requirePermission("hr", "view"),
  asyncHandler(async (req, res) => {
    const scopedType = getScopedEmployeeType(req.user!);
    const [leaves, shifts] = await Promise.all([
      prisma.leaveRequest.findMany({
        relationLoadStrategy: "join",
        ...(scopedType ? { where: { employee: { employee_type: scopedType } } } : {}),
        include: { employee: true, leave_type: true, approver: true },
        orderBy: { created_at: "desc" }
      }),
      prisma.shiftSchedule.findMany({
        relationLoadStrategy: "join",
        ...(scopedType ? { where: { employee: { employee_type: scopedType } } } : {}),
        include: { employee: true, shift: true, department: true },
        orderBy: { shift_date: "desc" }
      })
    ]);
    const enrichedLeaves = await attachLastActivity("leave_requests", leaves, (l) => l.approved_by);
    res.json({ leaves: enrichedLeaves, shifts });
  })
);

router.post(
  "/leaves",
  requirePermission("hr", "manage"),
  validateBody(createLeaveSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createLeaveSchema>;
    const start = new Date(body.start_date.slice(0, 10));
    const end = new Date(body.end_date.slice(0, 10));
    if (end < start) throw new AppError("End date must be on or after start date", 400);
    const totalDays = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;

    const created = await prisma.leaveRequest.create({
      data: {
        employee_id: body.employee_id,
        leave_type_id: body.leave_type_id,
        start_date: start,
        end_date: end,
        total_days: totalDays,
        status: "Pending"
      }
    });
    res.status(201).json(created);
  })
);

router.post(
  "/shifts",
  requirePermission("hr", "manage"),
  validateBody(createShiftSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createShiftSchema>;
    const shiftDate = new Date(body.shift_date.slice(0, 10));
    const created = await prisma.shiftSchedule.upsert({
      where: {
        employee_id_shift_date_shift_id: {
          employee_id: body.employee_id,
          shift_date: shiftDate,
          shift_id: body.shift_id
        }
      },
      update: { department_id: body.department_id, status: "Scheduled" },
      create: {
        employee_id: body.employee_id,
        shift_id: body.shift_id,
        department_id: body.department_id,
        shift_date: shiftDate,
        status: "Scheduled"
      }
    });
    res.status(201).json(created);
  })
);

router.get(
  "/my-leaves",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const [leaveTypes, items] = await Promise.all([
      prisma.leaveType.findMany({ orderBy: { name: "asc" } }),
      prisma.leaveRequest.findMany({
        relationLoadStrategy: "join",
        where: { employee_id: user.employeeId },
        include: { leave_type: true, approver: true },
        orderBy: { created_at: "desc" },
        take: 30
      })
    ]);
    res.json({ leaveTypes, items });
  })
);

router.post(
  "/my-leaves",
  validateBody(
    z.object({
      leave_type_id: z.string().uuid(),
      start_date: z.string().min(4),
      end_date: z.string().min(4),
      reason: z.string().max(400).optional()
    })
  ),
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const body = req.body as {
      leave_type_id: string;
      start_date: string;
      end_date: string;
      reason?: string;
    };
    const start = new Date(body.start_date.slice(0, 10));
    const end = new Date(body.end_date.slice(0, 10));
    if (end < start) throw new AppError("End date must be on or after start date", 400);
    const totalDays = Math.floor((end.getTime() - start.getTime()) / (24 * 60 * 60 * 1000)) + 1;

    const created = await prisma.$transaction(async (tx) => {
      const saved = await tx.leaveRequest.create({
        data: {
          employee_id: user.employeeId,
          leave_type_id: body.leave_type_id,
          start_date: start,
          end_date: end,
          total_days: totalDays,
          status: "Pending"
        },
        include: { leave_type: true }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "leave_requests",
        entityId: saved.id,
        action: "CREATE",
        changedFields: ["leave_type_id", "start_date", "end_date", "status"],
        newValues: {
          leave_type: saved.leave_type.name,
          start_date: body.start_date.slice(0, 10),
          end_date: body.end_date.slice(0, 10),
          total_days: totalDays,
          reason: body.reason?.trim() || "Personal leave"
        },
        requestId: req.requestId
      });
      return saved;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.patch(
  "/leaves/:id",
  validateBody(leaveActionSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { status } = req.body as z.infer<typeof leaveActionSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const existing = await tx.leaveRequest.findUnique({
        where: { id },
        include: {
          employee: { include: { department: true, user_account: { include: { role: true } } } }
        }
      });
      if (!existing) throw new AppError("Leave request not found", 404);

      if (existing.employee_id === user.employeeId && status !== "Cancelled") {
        throw new AppError("Employees cannot approve or reject their own leave request", 403);
      }

      if (status !== "Cancelled") {
        const reqProfile = buildHierarchyProfile({
          roleCode: existing.employee.user_account?.role.code ?? existing.employee.employee_type.toUpperCase(),
          employeeType: existing.employee.employee_type,
          designation: existing.employee.designation,
          departmentCode: existing.employee.department.code
        });
        const expectedTier: HierarchyTier | "BOARD_EXTERNAL" =
          reqProfile.track === "Doctor" && reqProfile.tier !== "MEDICAL_OPS_MANAGER"
            ? "MEDICAL_OPS_MANAGER"
            : reqProfile.tier === "EMPLOYEE"
              ? "MANAGER"
              : reqProfile.tier === "TEAM_LEADER" || reqProfile.tier === "SUPERVISOR"
                ? "DEPT_HEAD"
                : reqProfile.tier === "MANAGER" || reqProfile.tier === "MEDICAL_OPS_MANAGER"
                  ? "HOSPITAL_OPS_MANAGER"
                  : reqProfile.tier === "DEPT_HEAD" || reqProfile.tier === "HOSPITAL_OPS_MANAGER"
                    ? "HOSPITAL_ADMIN"
                    : "SUPER_ADMIN";

        const permCheck = canActOnApprovalStep({
          actorTier: user.hierarchy.tier,
          actorEmployeeId: user.employeeId,
          actorDepartmentId: user.departmentId,
          requesterEmployeeId: existing.employee_id,
          requesterDepartmentId: existing.employee.department_id,
          expectedStepTier: expectedTier
        });
        const hasHrManage = hasEffectivePagePermission(
          user.permissions,
          user.revokedPermissions,
          user.hierarchy.tier,
          "hr",
          "manage"
        );
        if (!permCheck.allowed && !hasHrManage) {
          throw new AppError(permCheck.reason ?? "Insufficient hierarchy level to approve leave", 403);
        }
      }

      const saved = await tx.leaveRequest.update({
        where: { id },
        data: { status, approved_by: user.employeeId, approved_at: new Date() }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "leave_requests",
        entityId: id,
        action: "UPDATE",
        changedFields: ["status", "approved_by"],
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

router.get(
  "/payroll",
  requirePermission("hr", "view"),
  asyncHandler(async (req, res) => {
    const scopedType = getScopedEmployeeType(req.user!);
    const runs = await prisma.payrollRun.findMany({
      include: {
        processor: true,
        payroll_items: {
          ...(scopedType ? { where: { employee: { employee_type: scopedType } } } : {}),
          include: { employee: { include: { department: true } } },
          orderBy: { employee: { employee_code: "asc" } }
        }
      },
      orderBy: [{ payroll_year: "desc" }, { payroll_month: "desc" }]
    });
    res.json({ runs });
  })
);

router.post(
  "/payroll/runs",
  requirePermission("hr", "payroll"),
  validateBody(createPayrollSchema),
  asyncHandler(async (req, res) => {
    const { payroll_month, payroll_year } = req.body as z.infer<typeof createPayrollSchema>;
    const user = req.user!;

    const run = await prisma.$transaction(async (tx) => {
      const existing = await tx.payrollRun.findUnique({
        where: { payroll_month_payroll_year: { payroll_month, payroll_year } }
      });
      if (existing) throw new AppError("Payroll run already exists for this month/year", 409);

      const activeStaff = await tx.employee.findMany({ where: { status: "Active" } });
      const createdRun = await tx.payrollRun.create({
        data: {
          payroll_month,
          payroll_year,
          status: "Processed",
          processed_by: user.employeeId,
          processed_at: new Date()
        }
      });

      if (activeStaff.length > 0) {
        await tx.payrollItem.createMany({
          data: activeStaff.map((emp) => {
            const basic = Number(emp.basic_salary);
            const allowances = Number((basic * 0.05).toFixed(2));
            const tax = basic > 30000 ? Number((basic * 0.05).toFixed(2)) : 0;
            const net = Number((basic + allowances - tax).toFixed(2));
            return {
              payroll_run_id: createdRun.id,
              employee_id: emp.id,
              basic_salary: basic,
              allowances,
              overtime_pay: 0,
              deductions: 0,
              tax_deduction: tax,
              net_salary: net,
              payment_status: "Pending"
            };
          })
        });
      }

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "payroll_runs",
        entityId: createdRun.id,
        action: "CREATE",
        changedFields: ["payroll_month", "payroll_year", "status"],
        newValues: { payroll_month, payroll_year, staff_count: activeStaff.length },
        requestId: req.requestId
      });

      return createdRun;
    });

    void flushOutboxBatch();
    res.status(201).json(run);
  })
);

router.patch(
  "/payroll/items/:id/pay",
  requirePermission("hr", "payroll"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const item = await prisma.payrollItem.findUnique({ where: { id } });
    if (!item) throw new AppError("Payroll item not found", 404);
    const updated = await prisma.payrollItem.update({
      where: { id },
      data: { payment_status: "Paid", paid_at: new Date() }
    });
    res.json(updated);
  })
);

router.delete(
  "/employees/:id",
  requirePermission("hr", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.employee.findUnique({ where: { id } });
      if (!existing) throw new AppError("Staff member not found", 404);
      const saved = await tx.employee.update({
        where: { id },
        data: { status: "Resigned", updated_by: user.employeeId }
      });
      await tx.userAccount.updateMany({ where: { employee_id: id }, data: { is_active: false } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "employees",
        entityId: id,
        action: "DELETE",
        changedFields: ["status"],
        oldValues: { status: existing.status },
        newValues: { status: "Resigned" },
        requestId: req.requestId
      });
      return saved;
    });
    void flushOutboxBatch();
    res.json(result);
  })
);

router.delete(
  "/leaves/:id",
  requirePermission("hr", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    await prisma.$transaction(async (tx) => {
      const existing = await tx.leaveRequest.findUnique({ where: { id } });
      if (!existing) throw new AppError("Leave request not found", 404);
      await tx.leaveRequest.delete({ where: { id } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "leave_requests",
        entityId: id,
        action: "DELETE",
        changedFields: ["status"],
        oldValues: { status: existing.status },
        requestId: req.requestId
      });
    });
    void flushOutboxBatch();
    res.json({ ok: true });
  })
);

router.delete(
  "/shifts/:id",
  requirePermission("hr", "manage"),
  asyncHandler(async (req, res) => {
    await prisma.shiftSchedule.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);

export default router;
