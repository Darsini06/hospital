import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  await prisma.$connect();

  // 1. Add self-reporting CHECK constraint on employees (idempotent)
  await prisma.$executeRawUnsafe(`
    DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint
        WHERE conname = 'chk_employees_no_self_reporting'
      ) THEN
        ALTER TABLE physio_erp.employees
        ADD CONSTRAINT chk_employees_no_self_reporting
        CHECK (reporting_manager_id IS NULL OR reporting_manager_id <> id);
      END IF;
    END $$;
  `);

  // 2. Add partial unique indexes for global system roles (hospital_id IS NULL)
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_global_code_unique
    ON physio_erp.roles (code)
    WHERE hospital_id IS NULL;
  `);

  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_roles_global_name_unique
    ON physio_erp.roles (name)
    WHERE hospital_id IS NULL;
  `);

  console.log("PostgreSQL CHECK constraint and partial unique indexes verified.");
}

main()
  .catch((err) => {
    console.error("PG constraints failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
