import { Prisma } from "@prisma/client";

/**
 * Generates sequential clinic document numbers safely within a Prisma client or transaction.
 */
export async function generateNextCode(
  tx: Prisma.TransactionClient,
  table:
    | "employees"
    | "patients"
    | "appointments"
    | "opd_visits"
    | "ipd_admissions"
    | "physio_treatments"
    | "physio_treatment_plans"
    | "invoices"
    | "payments"
    | "refunds"
    | "financial_transactions",
  column: string,
  prefix: string,
  padWidth = 6,
  startNum = 100001,
  hospitalId?: string
): Promise<string> {
  const rows = hospitalId
    ? await tx.$queryRawUnsafe<Array<{ max_code: string | null }>>(
        `SELECT MAX(${column}) AS max_code FROM physio_erp.${table} WHERE hospital_id = $1::uuid AND ${column} LIKE $2`,
        hospitalId,
        `${prefix}-%`
      )
    : await tx.$queryRawUnsafe<Array<{ max_code: string | null }>>(
        `SELECT MAX(${column}) AS max_code FROM physio_erp.${table} WHERE ${column} LIKE $1`,
        `${prefix}-%`
      );
  const maxCode = rows[0]?.max_code;
  let nextNumber = startNum;
  if (maxCode) {
    const parts = maxCode.split("-");
    const parsed = Number(parts[parts.length - 1]);
    if (Number.isFinite(parsed) && parsed >= startNum) {
      nextNumber = parsed + 1;
    }
  }
  return `${prefix}-${String(nextNumber).padStart(padWidth, "0")}`;
}
