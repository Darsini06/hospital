import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { postFinancialTransaction } from "../services/finance.service";
import { generateNextCode } from "../utils/codes";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

const createInvoiceSchema = z.object({
  patient_id: z.string().uuid(),
  billing_type: z.enum([
    "Physiotherapy-Package",
    "Physiotherapy-Session",
    "OPD",
    "IPD",
    "Combined"
  ]),
  description: z.string().min(2).max(250),
  subtotal_amount: z.coerce.number().positive(),
  discount_amount: z.coerce.number().min(0).default(0)
});

const discountSchema = z.object({
  discount_amount: z.coerce.number().min(0)
});

const paymentSchema = z.object({
  amount: z.coerce.number().positive(),
  payment_method: z.enum(["Cash", "Card", "UPI", "Bank-Transfer", "Insurance", "Cheque"]),
  transaction_reference: z.string().max(120).optional().default("")
});

const refundSchema = z.object({
  refund_amount: z.coerce.number().positive(),
  refund_method: z.enum(["Cash", "Card", "Bank-Transfer", "UPI"])
});

function deriveInvoiceStatus(
  total: number,
  paid: number,
  refunded: number,
  currentStatus: string
): string {
  if (currentStatus === "Cancelled") return "Cancelled";
  if (refunded > 0 && refunded >= paid) return "Refunded";
  if (total > 0 && paid - refunded >= total) return "Paid";
  if (paid - refunded > 0) return "Partially-Paid";
  return currentStatus === "Draft" ? "Draft" : "Issued";
}

router.get(
  "/invoices",
  requirePermission("billing", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const statusFilter = typeof req.query.status === "string" ? req.query.status : "ALL";

    const where = {
      hospital_id: req.user!.hospitalId,
      ...(statusFilter !== "ALL" ? { status: statusFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { invoice_number: { contains: pg.search, mode: "insensitive" as const } },
              { billing_type: { contains: pg.search, mode: "insensitive" as const } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } },
              { patient: { uhid: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const items = await prisma.invoice.findMany({
      relationLoadStrategy: "join",
      where,
      include: {
        patient: true,
        generator: true,
        items: true,
        payments: true,
        refunds: true
      },
      orderBy: { invoice_date: "desc" },
      skip: pg.skip,
      take: pg.pageSize
    });
    const total = await resolveTotalCount(pg, items.length, () => prisma.invoice.count({ where }));

    const normalized = items.map((inv) => {
      const tot = Number(inv.total_amount);
      const paid = Number(inv.paid_amount);
      const ref = Number(inv.refunded_amount);
      return {
        ...inv,
        balance_amount: Number((tot - paid + ref).toFixed(2))
      };
    });

    const enriched = await attachLastActivity("invoices", normalized, (i) => i.updated_by ?? i.generated_by);
    res.json(buildPaginatedResponse(enriched, total, pg));
  })
);

router.get(
  "/invoices/:id",
  requirePermission("billing", "view"),
  asyncHandler(async (req, res) => {
    const inv = assertSameHospital(
      await prisma.invoice.findUnique({
        where: { id: req.params.id },
        include: {
          patient: true,
          generator: true,
          items: {
            include: {
              physio_plan: { select: { id: true, plan_number: true, treatment_name: true, total_sessions: true, payment_type: true } }
            }
          },
          payments: {
            include: { receiver: { select: { first_name: true, last_name: true } } },
            orderBy: { payment_date: "desc" }
          },
          refunds: {
            include: { processor: { select: { first_name: true, last_name: true } } },
            orderBy: { created_at: "desc" }
          }
        }
      }),
      req.user!.hospitalId,
      "Invoice"
    );

    const tot = Number(inv.total_amount);
    const paid = Number(inv.paid_amount);
    const ref = Number(inv.refunded_amount);
    res.json({
      ...inv,
      balance_amount: Number((tot - paid + ref).toFixed(2))
    });
  })
);

router.post(
  "/invoices",
  requirePermission("billing", "create"),
  validateBody(createInvoiceSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createInvoiceSchema>;
    if (body.discount_amount > body.subtotal_amount) {
      throw new AppError("Discount cannot exceed subtotal", 400);
    }
    const user = req.user!;
    const total = Number((body.subtotal_amount - body.discount_amount).toFixed(2));

    const invoice = await prisma.$transaction(async (tx) => {
      assertSameHospital(
        await tx.patient.findUnique({ where: { id: body.patient_id } }),
        user.hospitalId,
        "Patient"
      );

      const invNumber = await generateNextCode(tx, "invoices", "invoice_number", "INV", 6, 100001, user.hospitalId);
      const created = await tx.invoice.create({
        data: {
          hospital_id: user.hospitalId,
          invoice_number: invNumber,
          patient_id: body.patient_id,
          billing_type: body.billing_type,
          subtotal_amount: body.subtotal_amount,
          discount_amount: body.discount_amount,
          total_amount: total,
          status: "Issued",
          generated_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      await tx.invoiceItem.create({
        data: {
          hospital_id: user.hospitalId,
          invoice_id: created.id,
          charge_category:
            body.billing_type === "Physiotherapy-Package"
              ? "Physio-Package"
              : body.billing_type === "Physiotherapy-Session"
              ? "Physio-Session"
              : body.billing_type === "OPD"
              ? "Consultation"
              : body.billing_type === "IPD"
              ? "Bed-Room"
              : "Other",
          description: body.description,
          quantity: 1,
          unit_price: body.subtotal_amount,
          discount_amount: body.discount_amount,
          line_total: total
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "invoices",
        entityId: created.id,
        patientId: created.patient_id,
        billingId: created.id,
        action: "CREATE",
        changedFields: ["invoice_number", "total_amount", "discount_amount"],
        newValues: { invoice_number: invNumber, total_amount: total },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(invoice);
  })
);

router.patch(
  "/invoices/:id/discount",
  requirePermission("billing", "discount"),
  validateBody(discountSchema),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const { discount_amount } = req.body as z.infer<typeof discountSchema>;
    const user = req.user!;

    const updated = await prisma.$transaction(async (tx) => {
      const inv = assertSameHospital(
        await tx.invoice.findUnique({ where: { id } }),
        user.hospitalId,
        "Invoice"
      );
      const sub = Number(inv.subtotal_amount);
      if (discount_amount > sub) throw new AppError("Discount cannot exceed subtotal", 400);

      const newTotal = Number((sub - discount_amount).toFixed(2));
      const newStatus = deriveInvoiceStatus(
        newTotal,
        Number(inv.paid_amount),
        Number(inv.refunded_amount),
        inv.status
      );

      const saved = await tx.invoice.update({
        where: { id },
        data: {
          discount_amount,
          total_amount: newTotal,
          status: newStatus,
          updated_by: user.employeeId
        }
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "invoices",
        entityId: id,
        patientId: inv.patient_id,
        billingId: id,
        action: "DISCOUNT",
        changedFields: ["discount_amount", "total_amount"],
        oldValues: { discount_amount: Number(inv.discount_amount), total_amount: Number(inv.total_amount) },
        newValues: { discount_amount, total_amount: newTotal },
        requestId: req.requestId
      });

      return saved;
    });

    void flushOutboxBatch();
    res.json(updated);
  })
);

router.get(
  "/payments",
  requirePermission("billing", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const methodFilter = typeof req.query.method === "string" ? req.query.method : "ALL";
    const hospitalId = req.user!.hospitalId;
    const where = {
      hospital_id: hospitalId,
      ...(methodFilter !== "ALL" ? { payment_method: methodFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { payment_number: { contains: pg.search, mode: "insensitive" as const } },
              { payment_method: { contains: pg.search, mode: "insensitive" as const } },
              { patient: { first_name: { contains: pg.search, mode: "insensitive" as const } } }
            ]
          }
        : {})
    };

    const [payments, refunds] = await Promise.all([
      prisma.payment.findMany({
        relationLoadStrategy: "join",
        where,
        include: { invoice: true, patient: true, receiver: true },
        orderBy: { payment_date: "desc" },
        skip: pg.skip,
        take: pg.pageSize
      }),
      prisma.refund.findMany({
        relationLoadStrategy: "join",
        where: { hospital_id: hospitalId },
        include: { invoice: true, patient: true, processor: true },
        orderBy: { created_at: "desc" }
      })
    ]);
    const total = await resolveTotalCount(pg, payments.length, () => prisma.payment.count({ where }));
    const [enrichedPayments, enrichedRefunds] = await Promise.all([
      attachLastActivity("payments", payments, (p) => p.updated_by ?? p.received_by),
      attachLastActivity("refunds", refunds, (r) => r.processed_by)
    ]);

    res.json({ ...buildPaginatedResponse(enrichedPayments, total, pg), refunds: enrichedRefunds });
  })
);

router.post(
  "/invoices/:id/payments",
  requirePermission("billing", "create"),
  validateBody(paymentSchema),
  asyncHandler(async (req, res) => {
    const invoiceId = req.params.id;
    const body = req.body as z.infer<typeof paymentSchema>;
    const user = req.user!;

    const payment = await prisma.$transaction(async (tx) => {
      const inv = assertSameHospital(
        await tx.invoice.findUnique({ where: { id: invoiceId } }),
        user.hospitalId,
        "Invoice"
      );

      const balance = Number(inv.total_amount) - Number(inv.paid_amount) + Number(inv.refunded_amount);
      if (body.amount > balance + 0.01) {
        throw new AppError(`Payment exceeds remaining balance (${balance.toFixed(2)})`, 400);
      }

      const payNumber = await generateNextCode(tx, "payments", "payment_number", "PAY", 6, 100001, user.hospitalId);
      const created = await tx.payment.create({
        data: {
          hospital_id: user.hospitalId,
          payment_number: payNumber,
          invoice_id: inv.id,
          patient_id: inv.patient_id,
          amount: body.amount,
          payment_method: body.payment_method,
          transaction_reference: body.transaction_reference || null,
          status: "Completed",
          received_by: user.employeeId,
          created_by: user.employeeId,
          updated_by: user.employeeId
        }
      });

      const newPaid = Number((Number(inv.paid_amount) + body.amount).toFixed(2));
      const newStatus = deriveInvoiceStatus(
        Number(inv.total_amount),
        newPaid,
        Number(inv.refunded_amount),
        inv.status
      );

      await tx.invoice.update({
        where: { id: inv.id },
        data: { paid_amount: newPaid, status: newStatus, updated_by: user.employeeId }
      });

      const acctCode =
        inv.billing_type.startsWith("Physiotherapy")
          ? "4040"
          : inv.billing_type === "IPD"
          ? "4010"
          : "4000";
      const deptCode = inv.billing_type.startsWith("Physiotherapy") ? "PHYSIO" : "BILL";

      await postFinancialTransaction(tx, {
        hospitalId: user.hospitalId,
        transactionType: "Income",
        accountCode: acctCode,
        departmentCode: deptCode,
        amount: body.amount,
        paymentMode: body.payment_method,
        category: inv.billing_type,
        invoiceId: inv.id,
        paymentId: created.id,
        recordedBy: user.employeeId
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "payments",
        entityId: created.id,
        patientId: inv.patient_id,
        billingId: inv.id,
        action: "CREATE",
        changedFields: ["amount", "payment_method"],
        newValues: { payment_number: payNumber, amount: body.amount },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(payment);
  })
);

router.post(
  "/invoices/:id/refunds",
  requirePermission("billing", "refund"),
  validateBody(refundSchema),
  asyncHandler(async (req, res) => {
    const invoiceId = req.params.id;
    const body = req.body as z.infer<typeof refundSchema>;
    const user = req.user!;

    const refund = await prisma.$transaction(async (tx) => {
      const inv = assertSameHospital(
        await tx.invoice.findUnique({ where: { id: invoiceId } }),
        user.hospitalId,
        "Invoice"
      );

      const refundable = Number(inv.paid_amount) - Number(inv.refunded_amount);
      if (body.refund_amount > refundable + 0.01) {
        throw new AppError(`Refund exceeds net paid amount (${refundable.toFixed(2)})`, 400);
      }

      const refNumber = await generateNextCode(tx, "refunds", "refund_number", "REF", 6, 100001, user.hospitalId);
      const created = await tx.refund.create({
        data: {
          hospital_id: user.hospitalId,
          refund_number: refNumber,
          invoice_id: inv.id,
          patient_id: inv.patient_id,
          refund_amount: body.refund_amount,
          refund_method: body.refund_method,
          status: "Processed",
          approved_by: user.employeeId,
          processed_by: user.employeeId,
          processed_at: new Date()
        }
      });

      const newRefunded = Number((Number(inv.refunded_amount) + body.refund_amount).toFixed(2));
      const newStatus = deriveInvoiceStatus(
        Number(inv.total_amount),
        Number(inv.paid_amount),
        newRefunded,
        inv.status
      );

      await tx.invoice.update({
        where: { id: inv.id },
        data: { refunded_amount: newRefunded, status: newStatus, updated_by: user.employeeId }
      });

      await postFinancialTransaction(tx, {
        hospitalId: user.hospitalId,
        transactionType: "Expense",
        accountCode: "5030",
        departmentCode: "BILL",
        amount: body.refund_amount,
        paymentMode: body.refund_method,
        category: "Patient-Refund",
        invoiceId: inv.id,
        refundId: created.id,
        recordedBy: user.employeeId
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "refunds",
        entityId: created.id,
        patientId: inv.patient_id,
        billingId: inv.id,
        action: "CREATE",
        changedFields: ["refund_amount", "status"],
        newValues: { refund_number: refNumber, refund_amount: body.refund_amount },
        requestId: req.requestId
      });

      return created;
    });

    void flushOutboxBatch();
    res.status(201).json(refund);
  })
);

router.delete(
  "/invoices/:id",
  requirePermission("billing", "create"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.invoice.findUnique({ where: { id } }),
        user.hospitalId,
        "Invoice"
      );
      const saved = await tx.invoice.update({
        where: { id },
        data: { status: "Cancelled", updated_by: user.employeeId }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "invoices",
        entityId: id,
        patientId: existing.patient_id,
        billingId: id,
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
