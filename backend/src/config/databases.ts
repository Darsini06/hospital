import { PrismaClient } from "@prisma/client";
import mongoose from "mongoose";
import { env } from "./env";

const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
    transactionOptions: {
      maxWait: 10000,
      timeout: 30000
    }
  });

if (env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}

async function connectPrismaWithRetry(retries = 3): Promise<void> {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      await prisma.$connect();
      return;
    } catch (err) {
      if (attempt === retries) throw err;
      await new Promise((resolve) => setTimeout(resolve, 1500 * attempt));
    }
  }
}

export async function connectDatabases(): Promise<void> {
  await connectPrismaWithRetry();
  await mongoose.connect(env.MONGODB_URI, {
    serverSelectionTimeoutMS: 5000
  });
}

export async function disconnectDatabases(): Promise<void> {
  await Promise.allSettled([prisma.$disconnect(), mongoose.disconnect()]);
}

export async function checkDatabasesHealth(): Promise<{
  postgres: boolean;
  mongodb: boolean;
}> {
  let postgres = false;
  try {
    await prisma.$queryRaw`SELECT 1`;
    postgres = true;
  } catch {
    postgres = false;
  }

  const mongodb = mongoose.connection.readyState === 1;
  return { postgres, mongodb };
}
