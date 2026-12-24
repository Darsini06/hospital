import { Prisma } from "@prisma/client";
import { generateNextCode } from "../utils/codes";

export interface LedgerPostInput {
  hospitalId: string;
  transactionType: "Income" | "Expense" | "Transfer";
  accountCode: string;
  departmentCode?: string;
  amount: number;
  paymentMode: string;
  category: string;
  invoiceId?: string | null;
  paymentId?: string | null;
  refundId?: string | null;
  payrollRunId?: string | null;
  recordedBy?: string | null;
}

/**
 * Shared helper for creating balanced financial_transactions rows across Billing, Refunds, Payroll & Finance.
 */
export async function postFinancialTransaction(
  tx: Prisma.TransactionClient,
  input: LedgerPostInput
) {
  const account =
    (await tx.financialAccount.findFirst({
      where: { hospital_id: input.hospitalId, account_code: input.accountCode }
    })) ??
    (await tx.financialAccount.findFirst({
      where: { hospital_id: input.hospitalId, account_type: input.transactionType }
    }));

  if (!account) {
    throw new Error(`Financial account not found for code ${input.accountCode}`);
  }

  const department = input.departmentCode
    ? await tx.department.findFirst({
        where: { hospital_id: input.hospitalId, code: input.departmentCode }
      })
    : null;

  const year = new Date().getUTCFullYear();
  const txNumber = await generateNextCode(
    tx,
    "financial_transactions",
    "transaction_number",
    `TX-${year}`,
    4,
    1,
    input.hospitalId
  );

  const normalizedMode =
    input.paymentMode === "Bank-Transfer" || input.paymentMode === "Insurance"
      ? "Bank"
      : ["Cash", "Bank", "Card", "UPI", "Cheque", "Internal"].includes(input.paymentMode)
      ? input.paymentMode
      : "Bank";

  return tx.financialTransaction.create({
    data: {
      hospital_id: input.hospitalId,
      transaction_number: txNumber,
      transaction_type: input.transactionType,
      account_id: account.id,
      department_id: department?.id ?? null,
      amount: input.amount,
      payment_mode: normalizedMode,
      category: input.category,
      invoice_id: input.invoiceId ?? null,
      payment_id: input.paymentId ?? null,
      refund_id: input.refundId ?? null,
      payroll_run_id: input.payrollRunId ?? null,
      recorded_by: input.recordedBy ?? null
    }
  });
}
