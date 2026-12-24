import { Prisma } from "@prisma/client";
import { NextFunction, Request, Response, Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { invalidateUserCache } from "../middleware/auth.middleware";
import { invalidateHrMetaCache } from "./hr.routes";
import { validateBody } from "../middleware/validate.middleware";
import { flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import {
  applyHospitalTemplateChange,
  getHospitalConfigBundle,
  previewHospitalTemplateChange,
  type HospitalSizeType
} from "../services/hospitalConfig.service";
import { AppError, asyncHandler } from "../utils/errors";
import { validateReportingManager } from "../utils/reporting";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

function requireSuperAdmin(req: Request, _res: Response, next: NextFunction): void {
  const user = req.user;
  if (!user || user.hierarchy.tier !== "SUPER_ADMIN") {
    next(new AppError("Only authorized Super Admin users can manage Hospital Configuration", 403));
    return;
  }
  next();
}

const sizeSchema = z.object({
  target_size: z.enum(["SMALL", "MEDIUM", "LARGE", "CUSTOM"]),
  note: z.string().max(300).optional()
});

const lockSchema = z.object({
  is_locked: z.boolean(),
  reason: z.string().max(300).optional()
});

const deptConfigSchema = z.object({
  is_enabled: z.boolean(),
  enabled_tiers: z.array(z.string()).min(1)
});

const createDeptSchema = z.object({
  code: z.string().min(2).max(20).trim().toUpperCase(),
  name: z.string().min(2).max(120).trim(),
  is_clinical: z.boolean().default(true),
  enabled_tiers: z.array(z.string()).min(1).optional()
});

const createDesignationSchema = z.object({
  department_id: z.string().uuid().nullable().optional(),
  employee_type: z.string().min(2).max(50).trim(),
  name: z.string().min(2).max(100).trim(),
  hierarchy_tier: z.string().min(2).max(40).trim(),
  is_optional: z.boolean().default(false)
});

const toggleDesignationSchema = z.object({
  is_active: z.boolean().optional(),
  is_optional: z.boolean().optional()
});

const reportingSchema = z.object({
  employee_id: z.string().uuid(),
  reporting_manager_id: z.string().uuid().nullable(),
  hierarchy_tier: z.string().max(40).nullable().optional()
});

const workflowRulesSchema = z.object({
  workflow_rules: z.record(z.unknown())
});

async function assertConfigUnlocked(tx: Prisma.TransactionClient, hospitalId: string) {
  const cfg = await tx.hospitalConfiguration.findUnique({ where: { hospital_id: hospitalId } });
  if (!cfg) throw new AppError("Hospital configuration not found", 404);
  if (cfg.is_locked) {
    throw new AppError("Configuration is locked. Unlock it first to make changes.", 409);
  }
  return cfg;
}

router.get(
  "/",
  requireSuperAdmin,
  asyncHandler(async (req, res) => {
    const bundle = await getHospitalConfigBundle(req.user!.hospitalId);
    res.json(bundle);
  })
);

router.post(
  "/preview",
  requireSuperAdmin,
  validateBody(sizeSchema),
  asyncHandler(async (req, res) => {
    const { target_size } = req.body as z.infer<typeof sizeSchema>;
    const preview = await previewHospitalTemplateChange(
      req.user!.hospitalId,
      target_size as HospitalSizeType
    );
    res.json(preview);
  })
);

router.post(
  "/apply-template",
  requireSuperAdmin,
  validateBody(sizeSchema),
  asyncHandler(async (req, res) => {
    const { target_size, note } = req.body as z.infer<typeof sizeSchema>;
    const updated = await applyHospitalTemplateChange({
      hospitalId: req.user!.hospitalId,
      targetSize: target_size as HospitalSizeType,
      actor: req.user!,
      requestId: req.requestId,
      note
    });
    invalidateUserCache();
    invalidateHrMetaCache(req.user!.hospitalId);
    void flushOutboxBatch();
    res.json(updated);
  })
);

router.patch(
  "/lock",
  requireSuperAdmin,
  validateBody(lockSchema),
  asyncHandler(async (req, res) => {
    const { is_locked, reason } = req.body as z.infer<typeof lockSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const current = await tx.hospitalConfiguration.findUnique({
        where: { hospital_id: user.hospitalId }
      });
      if (!current) throw new AppError("Hospital configuration not found", 404);

      const nextVersion = current.version + 1;
      const saved = await tx.hospitalConfiguration.update({
        where: { id: current.id },
        data: { is_locked, version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: current.hospital_size,
          new_size: current.hospital_size,
          action: is_locked ? "LOCK" : "UNLOCK",
          changes_summary: { reason: reason || (is_locked ? "Locked by Super Admin" : "Unlocked for configuration edit") },
          snapshot: { hospital_size: saved.hospital_size, is_locked: saved.is_locked },
          changed_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        hospitalId: user.hospitalId,
        actor: user,
        entityType: "hospital_configurations",
        entityId: saved.id,
        action: is_locked ? "CONFIG_LOCKED" : "CONFIG_UNLOCKED",
        changedFields: ["is_locked", "version"],
        oldValues: { is_locked: current.is_locked },
        newValues: { is_locked },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    invalidateHrMetaCache(user.hospitalId);
    res.json(updated);
  })
);

router.post(
  "/departments",
  requireSuperAdmin,
  validateBody(createDeptSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createDeptSchema>;
    const user = req.user!;

    const created = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      const dept = await tx.department.create({
        data: {
          hospital_id: user.hospitalId,
          code: body.code,
          name: body.name,
          is_clinical: body.is_clinical,
          is_active: true
        }
      });

      const tiers = body.enabled_tiers ?? ["EMPLOYEE", "DEPT_HEAD", "HOSPITAL_OPS_MANAGER"];
      await tx.hospitalDepartmentConfig.create({
        data: {
          hospital_id: user.hospitalId,
          department_id: dept.id,
          is_enabled: true,
          enabled_tiers: tiers as Prisma.InputJsonValue
        }
      });

      const nextVersion = cfg.version + 1;
      await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: { version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: { added_department: dept.name, code: dept.code, enabled_tiers: tiers },
          snapshot: { department_id: dept.id },
          changed_by: user.employeeId
        }
      });

      return dept;
    });

    invalidateHrMetaCache(user.hospitalId);
    res.status(201).json(created);
  })
);

router.put(
  "/departments/:departmentId",
  requireSuperAdmin,
  validateBody(deptConfigSchema),
  asyncHandler(async (req, res) => {
    const { departmentId } = req.params;
    const body = req.body as z.infer<typeof deptConfigSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      const dept = assertSameHospital(
        await tx.department.findUnique({ where: { id: departmentId } }),
        user.hospitalId,
        "Department"
      );

      const saved = await tx.hospitalDepartmentConfig.upsert({
        where: {
          hospital_id_department_id: {
            hospital_id: user.hospitalId,
            department_id: departmentId
          }
        },
        update: {
          is_enabled: body.is_enabled,
          enabled_tiers: body.enabled_tiers as Prisma.InputJsonValue
        },
        create: {
          hospital_id: user.hospitalId,
          department_id: departmentId,
          is_enabled: body.is_enabled,
          enabled_tiers: body.enabled_tiers as Prisma.InputJsonValue
        }
      });

      const nextVersion = cfg.version + 1;
      await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: { version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: {
            department: dept.name,
            is_enabled: body.is_enabled,
            enabled_tiers: body.enabled_tiers
          },
          snapshot: { department_id: departmentId, enabled_tiers: body.enabled_tiers },
          changed_by: user.employeeId
        }
      });

      return saved;
    });

    invalidateHrMetaCache(user.hospitalId);
    res.json(updated);
  })
);

router.post(
  "/designations",
  requireSuperAdmin,
  validateBody(createDesignationSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createDesignationSchema>;
    const user = req.user!;

    const created = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      if (body.department_id) {
        assertSameHospital(
          await tx.department.findUnique({ where: { id: body.department_id } }),
          user.hospitalId,
          "Department"
        );
      }

      const desig = await tx.hospitalDesignation.create({
        data: {
          hospital_id: user.hospitalId,
          department_id: body.department_id ?? null,
          employee_type: body.employee_type,
          name: body.name,
          hierarchy_tier: body.hierarchy_tier,
          is_active: true,
          is_optional: body.is_optional
        }
      });

      const nextVersion = cfg.version + 1;
      await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: { version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: { added_designation: desig.name, employee_type: desig.employee_type, tier: desig.hierarchy_tier },
          snapshot: { designation_id: desig.id },
          changed_by: user.employeeId
        }
      });

      return desig;
    });

    invalidateHrMetaCache(user.hospitalId);
    res.status(201).json(created);
  })
);

router.patch(
  "/designations/:id",
  requireSuperAdmin,
  validateBody(toggleDesignationSchema),
  asyncHandler(async (req, res) => {
    const { id } = req.params;
    const body = req.body as z.infer<typeof toggleDesignationSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      const existing = assertSameHospital(
        await tx.hospitalDesignation.findUnique({ where: { id } }),
        user.hospitalId,
        "Designation"
      );

      const saved = await tx.hospitalDesignation.update({
        where: { id },
        data: {
          ...(body.is_active !== undefined ? { is_active: body.is_active } : {}),
          ...(body.is_optional !== undefined ? { is_optional: body.is_optional } : {})
        }
      });

      const nextVersion = cfg.version + 1;
      await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: { version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: {
            designation: existing.name,
            is_active: saved.is_active,
            is_optional: saved.is_optional
          },
          snapshot: { designation_id: id, is_active: saved.is_active },
          changed_by: user.employeeId
        }
      });

      return saved;
    });

    invalidateHrMetaCache(user.hospitalId);
    res.json(updated);
  })
);

router.put(
  "/reporting",
  requireSuperAdmin,
  validateBody(reportingSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof reportingSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      const emp = assertSameHospital(
        await tx.employee.findUnique({ where: { id: body.employee_id } }),
        user.hospitalId,
        "Employee"
      );

      const validManagerId = await validateReportingManager({
        tx,
        hospitalId: user.hospitalId,
        employeeId: emp.id,
        employeeDepartmentId: emp.department_id,
        employeeType: emp.employee_type,
        reportingManagerId: body.reporting_manager_id
      });

      const saved = await tx.employee.update({
        where: { id: emp.id },
        data: {
          reporting_manager_id: validManagerId,
          ...(body.hierarchy_tier !== undefined ? { hierarchy_tier: body.hierarchy_tier } : {}),
          updated_by: user.employeeId
        },
        include: {
          reporting_manager: {
            select: { id: true, employee_code: true, first_name: true, last_name: true, designation: true }
          }
        }
      });

      const nextVersion = cfg.version + 1;
      await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: { version: nextVersion, updated_by: user.employeeId }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: {
            employee: `${emp.first_name} ${emp.last_name}`,
            reporting_manager_id: validManagerId
          },
          snapshot: { employee_id: emp.id, reporting_manager_id: validManagerId },
          changed_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        hospitalId: user.hospitalId,
        actor: user,
        entityType: "employees",
        entityId: emp.id,
        action: "REPORTING_UPDATED",
        changedFields: ["reporting_manager_id"],
        oldValues: { reporting_manager_id: emp.reporting_manager_id },
        newValues: { reporting_manager_id: validManagerId },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    invalidateHrMetaCache(user.hospitalId);
    res.json(updated);
  })
);

router.put(
  "/workflow-rules",
  requireSuperAdmin,
  validateBody(workflowRulesSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof workflowRulesSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const cfg = await assertConfigUnlocked(tx, user.hospitalId);
      const nextVersion = cfg.version + 1;

      const saved = await tx.hospitalConfiguration.update({
        where: { id: cfg.id },
        data: {
          workflow_rules: body.workflow_rules as Prisma.InputJsonValue,
          version: nextVersion,
          updated_by: user.employeeId
        }
      });

      await tx.hospitalConfigurationHistory.create({
        data: {
          hospital_id: user.hospitalId,
          version: nextVersion,
          previous_size: cfg.hospital_size,
          new_size: cfg.hospital_size,
          action: "CUSTOMIZE",
          changes_summary: { updated_workflow_rules: Object.keys(body.workflow_rules) },
          snapshot: { workflow_rules: body.workflow_rules } as Prisma.InputJsonValue,
          changed_by: user.employeeId
        }
      });

      return saved;
    });

    invalidateHrMetaCache(user.hospitalId);
    res.json(updated);
  })
);

export default router;
