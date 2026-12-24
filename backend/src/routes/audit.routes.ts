import { Router } from "express";
import mongoose from "mongoose";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { AuditEventModel, ClinicalNoteModel, SystemEventLogModel, UserActivityLogModel } from "../models/mongo.models";
import { getEntityAuditTimeline } from "../services/audit.service";
import { asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination } from "../utils/pagination";

import type { Request } from "express";

const router = Router();

/**
 * Resolves the allowed actor/author IDs for scoped Audit Trail, Clinical Notes, and Activity Logs.
 * Returns null for cross-department executive roles (Super Admin, Hospital Admin, Hospital Ops Manager).
 */
async function resolveAuditScope(user: NonNullable<Request["user"]>): Promise<{
  userIds: string[];
  employeeIds: string[];
} | null> {
  const crossDept = ["SUPER_ADMIN", "HOSPITAL_ADMIN", "HOSPITAL_OPS_MANAGER"];
  if (crossDept.includes(user.hierarchy.tier)) return null;

  const accounts = await prisma.userAccount.findMany({
    where: {
      hospital_id: user.hospitalId,
      ...(user.hierarchy.tier === "MEDICAL_OPS_MANAGER"
        ? {
            OR: [
              { employee: { employee_type: "Doctor" } },
              { role: { code: "MEDICAL_OPS_MANAGER" } }
            ]
          }
        : { employee: { employee_type: user.employeeType } })
    },
    select: { id: true, employee_id: true }
  });

  return {
    userIds: accounts.map((a) => a.id),
    employeeIds: accounts.map((a) => a.employee_id)
  };
}

router.get(
  "/events",
  requirePermission("audit", "view"),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.json({ items: [], total: 0, page: 1, pageSize: 10, totalPages: 1 });
      return;
    }

    const user = req.user!;
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const roleFilter = typeof req.query.role === "string" ? req.query.role : "ALL";
    const patientFilter = typeof req.query.patient_id === "string" ? req.query.patient_id : "ALL";

    const filter: Record<string, unknown> = { hospital_id: user.hospitalId };
    if (roleFilter !== "ALL") filter.actor_role = roleFilter;
    if (patientFilter !== "ALL") filter.patient_id = patientFilter;

    // Strict role/designation scoping: Nurse sees only Nurse audit events, Receptionist only Receptionist, etc.
    const scope = await resolveAuditScope(user);
    if (scope) {
      filter.actor_id = { $in: scope.userIds };
    }

    if (pg.search) {
      filter.$or = [
        { actor_name: { $regex: pg.search, $options: "i" } },
        { entity_type: { $regex: pg.search, $options: "i" } },
        { action: { $regex: pg.search, $options: "i" } }
      ];
    }

    const [items, total, patients] = await Promise.all([
      AuditEventModel.find(filter)
        .sort({ timestamp: -1 })
        .skip(pg.skip)
        .limit(pg.pageSize)
        .lean(),
      AuditEventModel.countDocuments(filter),
      prisma.patient.findMany({
        where: { hospital_id: user.hospitalId },
        select: { id: true, uhid: true, first_name: true, last_name: true }
      })
    ]);

    const patMap = new Map(
      patients.map((p) => [p.id, `${p.first_name} ${p.last_name} (${p.uhid})`])
    );

    const enriched = items.map((e) => ({
      ...e,
      patient_label: e.patient_id ? patMap.get(e.patient_id) ?? e.patient_id : "—"
    }));

    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.get(
  "/notes",
  requirePermission("audit", "view"),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.json({ items: [] });
      return;
    }

    const user = req.user!;
    const scope = await resolveAuditScope(user);
    const noteFilter: Record<string, unknown> = {
      hospital_id: user.hospitalId,
      ...(scope ? { author_id: { $in: scope.employeeIds } } : {})
    };

    const [notes, patients] = await Promise.all([
      ClinicalNoteModel.find(noteFilter).sort({ created_at: -1 }).limit(100).lean(),
      prisma.patient.findMany({
        where: { hospital_id: user.hospitalId },
        select: { id: true, uhid: true, first_name: true, last_name: true }
      })
    ]);
    const patMap = new Map(
      patients.map((p) => [p.id, `${p.first_name} ${p.last_name} (${p.uhid})`])
    );

    res.json({
      items: notes.map((n) => ({
        ...n,
        patient_label: n.patient_id ? patMap.get(n.patient_id) ?? "—" : "—"
      }))
    });
  })
);

router.get(
  "/activity",
  requirePermission("audit", "view"),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.json({ userActivity: [], systemEvents: [] });
      return;
    }

    const user = req.user!;
    const scope = await resolveAuditScope(user);
    const activityFilter: Record<string, unknown> = {
      hospital_id: user.hospitalId,
      ...(scope ? { user_id: { $in: scope.userIds } } : {})
    };

    const [userActivity, systemEvents] = await Promise.all([
      UserActivityLogModel.find(activityFilter).sort({ timestamp: -1 }).limit(50).lean(),
      scope
        ? Promise.resolve([])
        : SystemEventLogModel.find().sort({ timestamp: -1 }).limit(50).lean()
    ]);

    res.json({ userActivity, systemEvents });
  })
);

router.get(
  "/entity/:entityType/:entityId",
  asyncHandler(async (req, res) => {
    const items = await getEntityAuditTimeline(req.params.entityType, req.params.entityId);
    res.json({ items });
  })
);

export default router;
