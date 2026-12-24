import crypto from "crypto";
import { Router } from "express";
import mongoose from "mongoose";
import { z } from "zod";
import { prisma } from "../config/databases";
import { invalidateUserCache } from "../middleware/auth.middleware";
import { APPROVAL_REQUEST_TYPES, ApprovalRequestModel } from "../models/mongo.models";
import { resolveDynamicApprovalChain, verifyActorForDynamicStep } from "../services/approvalResolver.service";
import { flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { AppError, asyncHandler } from "../utils/errors";
import { validateBody } from "../middleware/validate.middleware";

const router = Router();

const createApprovalSchema = z.object({
  request_type: z.enum(APPROVAL_REQUEST_TYPES),
  target_entity_type: z.string().max(80).optional(),
  target_entity_id: z.string().max(80).optional(),
  target_label: z.string().max(200).optional(),
  reason: z.string().min(4, "Please provide a reason (at least 4 characters)").max(500),
  payload: z.record(z.unknown()).optional()
});

const actionSchema = z.object({
  decision: z.enum(["Approve", "Reject"]),
  comment: z.string().max(300).optional().default("")
});

router.get(
  "/",
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      res.json({ items: [] });
      return;
    }

    const user = req.user!;
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";
    const filter: Record<string, unknown> = { hospital_id: user.hospitalId };
    if (statusFilter !== "ALL") filter.status = statusFilter;

    // Employees & Doctors without management audit/approval rank see their own submitted requests
    if (user.hierarchy.rank <= 1) {
      filter.requester_employee_id = user.employeeId;
    } else if (
      user.hierarchy.tier === "TEAM_LEADER" ||
      user.hierarchy.tier === "SUPERVISOR" ||
      user.hierarchy.tier === "MANAGER" ||
      user.hierarchy.tier === "DEPT_HEAD"
    ) {
      filter.$or = [
        { department_id: user.departmentId },
        { requester_employee_id: user.employeeId }
      ];
    } else if (user.hierarchy.tier === "MEDICAL_OPS_MANAGER") {
      filter.$or = [
        { requester_tier: { $in: ["DOCTOR_JUNIOR", "DOCTOR_SENIOR", "DOCTOR_CHIEF"] } },
        { department_id: user.departmentId },
        { requester_employee_id: user.employeeId }
      ];
    }

    const items = await ApprovalRequestModel.find(filter).sort({ created_at: -1 }).limit(100).lean();
    res.json({ items });
  })
);

router.post(
  "/",
  validateBody(createApprovalSchema),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      throw new AppError("MongoDB workflow store is unavailable", 503);
    }

    const user = req.user!;
    const body = req.body as z.infer<typeof createApprovalSchema>;

    const chainRecords = await resolveDynamicApprovalChain({
      hospitalId: user.hospitalId,
      requesterEmployeeId: user.employeeId,
      requestType: body.request_type
    });
    const firstStep = chainRecords[0];

    const created = await ApprovalRequestModel.create({
      hospital_id: user.hospitalId,
      request_id: crypto.randomUUID(),
      request_type: body.request_type,
      requester_employee_id: user.employeeId,
      requester_name: user.fullName,
      requester_tier: user.hierarchy.tier,
      requester_designation: user.designation,
      department_id: user.departmentId,
      department_name: user.departmentName,
      target_entity_type: body.target_entity_type ?? null,
      target_entity_id: body.target_entity_id ?? null,
      target_label: body.target_label ?? null,
      reason: body.reason,
      payload: body.payload ?? null,
      approval_chain: chainRecords,
      current_step: 1,
      next_approver_id: firstStep?.expected_approver_id ?? null,
      next_approver_name: firstStep?.expected_approver_name ?? null,
      status: "Pending"
    });

    res.status(201).json(created);
  })
);

router.patch(
  "/:requestId/action",
  validateBody(actionSchema),
  asyncHandler(async (req, res) => {
    if (mongoose.connection.readyState !== 1) {
      throw new AppError("MongoDB workflow store is unavailable", 503);
    }

    const user = req.user!;
    const body = req.body as z.infer<typeof actionSchema>;
    const doc = await ApprovalRequestModel.findOne({
      request_id: req.params.requestId,
      hospital_id: user.hospitalId
    });
    if (!doc) throw new AppError("Approval request not found", 404);
    if (doc.status === "Approved" || doc.status === "Rejected") {
      throw new AppError(`Request is already ${doc.status}`, 409);
    }

    const idx = doc.approval_chain.findIndex((s) => s.step === doc.current_step);
    const activeStep = idx >= 0 ? doc.approval_chain[idx] : doc.approval_chain[0];
    if (!activeStep) throw new AppError("Approval chain step not configured", 400);

    const check = verifyActorForDynamicStep({
      actorTier: user.hierarchy.tier,
      actorEmployeeId: user.employeeId,
      actorDepartmentId: user.departmentId,
      requesterEmployeeId: doc.requester_employee_id,
      requesterDepartmentId: doc.department_id,
      step: activeStep
    });
    if (!check.allowed) {
      throw new AppError(check.reason ?? "You are not authorized for this approval step", 403);
    }

    const now = new Date();
    const updatedChain = doc.approval_chain.map((s) =>
      s.step === activeStep.step
        ? {
            ...s,
            status:
              body.decision === "Reject"
                ? ("Rejected" as const)
                : activeStep.action_label === "Recommend"
                  ? ("Recommended" as const)
                  : ("Approved" as const),
            acted_by_id: user.employeeId,
            acted_by_name: check.isAlternativeApprover ? `${user.fullName} (Alt. Approver)` : user.fullName,
            comment: body.comment || null,
            acted_at: now
          }
        : s
    );

    let nextStatus: "Pending" | "Recommended" | "Approved" | "Rejected" = doc.status;
    let nextStep = doc.current_step;

    if (body.decision === "Reject") {
      nextStatus = "Rejected";
    } else if (doc.current_step < updatedChain.length) {
      nextStep = doc.current_step + 1;
      nextStatus = "Recommended";
    } else {
      nextStatus = "Approved";
    }

    // Apply approved side-effects safely inside PostgreSQL transaction + Audit Outbox
    if (nextStatus === "Approved") {
      if (doc.request_type === "ATTENDANCE_CORRECTION" && doc.payload) {
        const dateStr = String(doc.payload.attendance_date ?? "").slice(0, 10);
        const newStatus = String(doc.payload.requested_status ?? "Present");
        if (dateStr) {
          const attDate = new Date(dateStr);
          await prisma.$transaction(async (tx) => {
            const existingAtt = await tx.employeeAttendance.findUnique({
              where: {
                employee_id_attendance_date: {
                  employee_id: doc.requester_employee_id,
                  attendance_date: attDate
                }
              }
            });
            const saved = existingAtt
              ? await tx.employeeAttendance.update({
                  where: { id: existingAtt.id },
                  data: { status: newStatus }
                })
              : await tx.employeeAttendance.create({
                  data: {
                    hospital_id: user.hospitalId,
                    employee_id: doc.requester_employee_id,
                    attendance_date: attDate,
                    status: newStatus
                  }
                });
            await queueOutboxEvent(tx, {
              actor: user,
              entityType: "employee_attendance",
              entityId: saved.id,
              action: "ATTENDANCE_CORRECTION_APPROVED",
              changedFields: ["status"],
              oldValues: existingAtt ? { status: existingAtt.status } : null,
              newValues: { status: newStatus, approved_by: user.fullName },
              requestId: req.requestId
            });
          });
          void flushOutboxBatch();
        }
      } else if (doc.request_type === "PROMOTION" && doc.payload) {
        const newDesignation = typeof doc.payload.new_designation === "string" ? doc.payload.new_designation.trim() : "";
        const newRoleId = typeof doc.payload.new_role_id === "string" ? doc.payload.new_role_id : "";
        const targetEmpId = doc.target_entity_id || doc.requester_employee_id;
        await prisma.$transaction(async (tx) => {
          if (newDesignation) {
            await tx.employee.update({
              where: { id: targetEmpId },
              data: { designation: newDesignation, updated_by: user.employeeId }
            });
          }
          if (newRoleId) {
            await tx.userAccount.updateMany({
              where: { employee_id: targetEmpId },
              data: { role_id: newRoleId }
            });
          }
          await queueOutboxEvent(tx, {
            actor: user,
            entityType: "employees",
            entityId: targetEmpId,
            action: "PROMOTION_APPROVED",
            changedFields: ["designation", ...(newRoleId ? ["role_id"] : [])],
            newValues: { new_designation: newDesignation, approved_by: user.fullName },
            requestId: req.requestId
          });
        });
        invalidateUserCache();
        void flushOutboxBatch();
      }
    }

    doc.approval_chain = updatedChain;
    doc.current_step = nextStep;
    doc.status = nextStatus;
    if (nextStatus === "Recommended") {
      const upcoming = updatedChain.find((s) => s.step === nextStep);
      doc.next_approver_id = upcoming?.expected_approver_id ?? null;
      doc.next_approver_name = upcoming?.expected_approver_name ?? null;
    } else {
      doc.next_approver_id = null;
      doc.next_approver_name = null;
    }
    await doc.save();

    res.json(doc);
  })
);

export default router;
