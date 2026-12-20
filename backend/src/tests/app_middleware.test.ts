import assert from "node:assert/strict";
import http from "node:http";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";

// Ensure env validation passes during unit/middleware tests before importing app modules
process.env.DATABASE_URL ??= "postgresql://postgres:test@localhost:5432/hospital_erp";
process.env.MONGODB_URI ??= "mongodb://127.0.0.1:27017/hospital_erp";
process.env.JWT_SECRET ??= "unit-test-secret-key-at-least-32-chars";

const { createApp } = require("../app") as typeof import("../app");
const { authenticate, requirePermission } = require("../middleware/auth.middleware") as typeof import("../middleware/auth.middleware");

async function withServer(fn: (baseUrl: string) => Promise<void>) {
  const app = createApp();
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address() as { port: number };
  try {
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test("Express app rejects unauthenticated protected routes with 401 and sets x-request-id", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/patients`);
    assert.equal(res.status, 401);
    assert.ok(res.headers.get("x-request-id"));
    const body = (await res.json()) as { error: string };
    assert.match(body.error, /token/i);
  });
});

test("Express app validates login payload with Zod and returns 400 on invalid input", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identifier: "", password: "12" })
    });
    assert.equal(res.status, 400);
    const body = (await res.json()) as { error: string; details?: unknown };
    assert.equal(body.error, "Validation failed");
    assert.ok(body.details);
  });
});

test("Express app returns 404 JSON for unknown routes outside /api", async () => {
  await withServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/non-existent-endpoint`);
    assert.equal(res.status, 404);
    const body = (await res.json()) as { error: string; requestId?: string };
    assert.equal(body.error, "Route not found");
    assert.ok(body.requestId);
  });
});

test("requirePermission enforces module and action access accurately", () => {
  const guard = requirePermission("billing", "discount");
  const req = {
    user: {
      userId: "u1",
      employeeId: "e1",
      employeeCode: "EMP-01",
      fullName: "Priya",
      username: "nurse.priya",
      email: "p@local",
      roleId: "r1",
      roleCode: "NURSE",
      roleName: "Nurse",
      actorRole: "Nurse",
      departmentName: "Nursing",
      designation: "Nurse",
      permissions: { billing: ["view"] },
      extraPermissions: { billing: ["view"] },
      revokedPermissions: {}
    }
  } as unknown as Request;

  let capturedError: unknown;
  guard(req, {} as Response, ((err?: unknown) => {
    capturedError = err;
  }) as NextFunction);

  assert.ok(capturedError instanceof Error);
  assert.match(capturedError.message, /billing:discount/i);

  let allowedError: unknown = "unset";
  const viewGuard = requirePermission("billing", "view");
  viewGuard(req, {} as Response, ((err?: unknown) => {
    allowedError = err;
  }) as NextFunction);
  assert.equal(allowedError, undefined);
});

test("authenticate calls next with 401 AppError when Bearer header is malformed", async () => {
  const req = { header: () => "Basic abc" } as unknown as Request;
  const captured = await new Promise<unknown>((resolve) => {
    authenticate(req, {} as Response, ((err?: unknown) => {
      resolve(err);
    }) as NextFunction);
  });
  assert.ok(captured instanceof Error);
});
