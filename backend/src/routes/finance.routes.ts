import { Router } from "express";
import { z } from "zod";
import { prisma } from "../config/databases";
import { requirePermission } from "../middleware/auth.middleware";
import { validateBody } from "../middleware/validate.middleware";
import { attachLastActivity, flushOutboxBatch, queueOutboxEvent } from "../services/audit.service";
import { postFinancialTransaction } from "../services/finance.service";
import { AppError, asyncHandler } from "../utils/errors";
import { buildPaginatedResponse, parsePagination, resolveTotalCount } from "../utils/pagination";
import { assertSameHospital } from "../utils/tenant";

const router = Router();

const createAccountSchema = z.object({
  account_code: z.string().min(2).max(20).trim(),
  account_name: z.string().min(2).max(120).trim(),
  account_type: z.enum(["Asset", "Liability", "Income", "Expense", "Equity"])
});

const createTxSchema = z.object({
  transaction_type: z.enum(["Income", "Expense", "Transfer"]),
  account_id: z.string().uuid(),
  department_id: z.string().uuid().optional().nullable(),
  amount: z.coerce.number().positive(),
  payment_mode: z.enum(["Cash", "Bank", "Card", "UPI", "Cheque", "Internal"]),
  category: z.string().min(2).max(60).trim()
});

router.get(
  "/accounts",
  requirePermission("finance", "view"),
  asyncHandler(async (req, res) => {
    const accounts = await prisma.financialAccount.findMany({
      where: { hospital_id: req.user!.hospitalId, is_active: true },
      orderBy: { account_code: "asc" }
    });
    const enrichedAccounts = await attachLastActivity("financial_accounts", accounts);
    res.json({ items: enrichedAccounts });
  })
);

router.post(
  "/accounts",
  requirePermission("finance", "manage"),
  validateBody(createAccountSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createAccountSchema>;
    const user = req.user!;
    const created = await prisma.$transaction(async (tx) => {
      const acc = await tx.financialAccount.create({
        data: {
          hospital_id: user.hospitalId,
          account_code: body.account_code,
          account_name: body.account_name,
          account_type: body.account_type,
          is_active: true
        }
      });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "financial_accounts",
        entityId: acc.id,
        action: "CREATE",
        changedFields: ["account_code", "account_name", "account_type"],
        newValues: body,
        requestId: req.requestId
      });
      return acc;
    });
    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.get(
  "/transactions",
  requirePermission("finance", "view"),
  asyncHandler(async (req, res) => {
    const pg = parsePagination(req.query as Record<string, unknown>, 10);
    const typeFilter = typeof req.query.type === "string" ? req.query.type : "ALL";

    const where = {
      hospital_id: req.user!.hospitalId,
      ...(typeFilter !== "ALL" ? { transaction_type: typeFilter } : {}),
      ...(pg.search
        ? {
            OR: [
              { transaction_number: { contains: pg.search, mode: "insensitive" as const } },
              { category: { contains: pg.search, mode: "insensitive" as const } },
              { payment_mode: { contains: pg.search, mode: "insensitive" as const } }
            ]
          }
        : {})
    };

    const [items, allSummary] = await Promise.all([
      prisma.financialTransaction.findMany({
        relationLoadStrategy: "join",
        where,
        include: { account: true, department: true, recorder: true },
        orderBy: { transaction_date: "desc" },
        skip: pg.skip,
        take: pg.pageSize
      }),
      prisma.financialTransaction.groupBy({
        by: ["transaction_type"],
        where: { hospital_id: req.user!.hospitalId },
        _sum: { amount: true }
      })
    ]);
    const total = await resolveTotalCount(pg, items.length, () =>
      prisma.financialTransaction.count({ where })
    );

    const summary = { income: 0, expense: 0, netBalance: 0 };
    for (const row of allSummary) {
      if (row.transaction_type === "Income") summary.income = Number(row._sum.amount ?? 0);
      if (row.transaction_type === "Expense") summary.expense = Number(row._sum.amount ?? 0);
    }
    summary.netBalance = Number((summary.income - summary.expense).toFixed(2));

    const enriched = await attachLastActivity("financial_transactions", items, (t) => t.recorded_by);
    res.json({ ...buildPaginatedResponse(enriched, total, pg), summary });
  })
);

router.post(
  "/transactions",
  requirePermission("finance", "manage"),
  validateBody(createTxSchema),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createTxSchema>;
    const user = req.user!;

    const created = await prisma.$transaction(async (tx) => {
      const account = assertSameHospital(
        await tx.financialAccount.findUnique({ where: { id: body.account_id } }),
        user.hospitalId,
        "Account"
      );

      const dept = body.department_id
        ? assertSameHospital(
            await tx.department.findUnique({ where: { id: body.department_id } }),
            user.hospitalId,
            "Department"
          )
        : null;

      const entry = await postFinancialTransaction(tx, {
        hospitalId: user.hospitalId,
        transactionType: body.transaction_type,
        accountCode: account.account_code,
        departmentCode: dept?.code,
        amount: body.amount,
        paymentMode: body.payment_mode,
        category: body.category,
        recordedBy: user.employeeId
      });

      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "financial_transactions",
        entityId: entry.id,
        action: "CREATE",
        changedFields: ["transaction_type", "amount", "category"],
        newValues: {
          transaction_number: entry.transaction_number,
          amount: body.amount,
          category: body.category
        },
        requestId: req.requestId
      });

      return entry;
    });

    void flushOutboxBatch();
    res.status(201).json(created);
  })
);

router.delete(
  "/accounts/:id",
  requirePermission("finance", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = assertSameHospital(
        await tx.financialAccount.findUnique({ where: { id } }),
        user.hospitalId,
        "Account"
      );
      const txCount = await tx.financialTransaction.count({ where: { account_id: id } });
      const saved =
        txCount === 0
          ? await tx.financialAccount.delete({ where: { id } })
          : await tx.financialAccount.update({ where: { id }, data: { is_active: false } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "financial_accounts",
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
  "/transactions/:id",
  requirePermission("finance", "manage"),
  asyncHandler(async (req, res) => {
    const id = req.params.id;
    const user = req.user!;
    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.financialTransaction.findUnique({ where: { id } });
      if (!existing) throw new AppError("Transaction not found", 404);
      if (existing.invoice_id || existing.payment_id || existing.refund_id) {
        throw new AppError("Cannot delete an automated billing ledger entry", 409);
      }
      await tx.financialTransaction.delete({ where: { id } });
      await queueOutboxEvent(tx, {
        actor: user,
        entityType: "financial_transactions",
        entityId: id,
        action: "DELETE",
        changedFields: ["transaction_number"],
        oldValues: { transaction_number: existing.transaction_number, amount: existing.amount },
        requestId: req.requestId
      });
      return existing;
    });
    void flushOutboxBatch();
    res.json({ ok: true, id: result.id });
  })
);

export default router;
