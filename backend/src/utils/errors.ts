import crypto from "crypto";
import type { NextFunction, Request, Response } from "express";
import mongoose from "mongoose";
import { ZodError } from "zod";
import { ErrorLogModel } from "../models/mongo.models";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<void>
) {
  return (req: Request, res: Response, next: NextFunction): void => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export async function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction
): Promise<void> {
  let statusCode = 500;
  let message = "Internal server error";
  let details: unknown;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
    details = err.details;
  } else if (err instanceof ZodError) {
    statusCode = 400;
    const fieldErrors = err.flatten().fieldErrors;
    const firstIssues = Object.entries(fieldErrors)
      .filter(([, msgs]) => Array.isArray(msgs) && msgs.length > 0)
      .map(([field, msgs]) => `${field}: ${(msgs as string[])[0]}`);
    message = firstIssues.length > 0 ? `Validation failed — ${firstIssues.join("; ")}` : "Validation failed";
    details = fieldErrors;
  } else if (
    typeof err === "object" &&
    err !== null &&
    "code" in err &&
    (err as { code?: string }).code === "P2002"
  ) {
    statusCode = 409;
    message = "Duplicate record violates a unique constraint";
  } else if (err instanceof Error) {
    message = err.message;
  }

  if (statusCode >= 500 && mongoose.connection.readyState === 1) {
    try {
      await ErrorLogModel.create({
        event_id: crypto.randomUUID(),
        user_id: req.user?.userId ?? null,
        actor_role: req.user?.actorRole ?? "System",
        entity_type: "http_api",
        action: "OPERATION_FAILED",
        timestamp: new Date(),
        request_id: req.requestId ?? null,
        additional_metadata: {
          method: req.method,
          path: req.originalUrl,
          statusCode,
          errorMessage: message
        }
      });
    } catch {
      // Never mask original error response if logging fails
    }
  }

  res.status(statusCode).json({
    error: message,
    ...(details ? { details } : {}),
    requestId: req.requestId
  });
}
