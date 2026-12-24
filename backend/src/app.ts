import cors from "cors";
import express from "express";
import rateLimit from "express-rate-limit";
import helmet from "helmet";
import { checkDatabasesHealth } from "./config/databases";
import { env } from "./config/env";
import { attachRequestId } from "./middleware/auth.middleware";
import apiRouter from "./routes";
import { AppError, errorHandler } from "./utils/errors";

export function createApp() {
  const app = express();

  app.use(helmet());
  const allowedOrigins = Array.from(
    new Set([
      ...env.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean),
      "http://localhost:5174",
      "http://127.0.0.1:5174"
    ])
  );
  app.use(
    cors({
      origin: allowedOrigins,
      credentials: true
    })
  );
  app.use(express.json({ limit: "10mb" }));
  app.use(attachRequestId);

  app.use(
    "/api/auth/login",
    rateLimit({
      windowMs: 15 * 60 * 1000,
      max: 60,
      standardHeaders: true,
      legacyHeaders: false
    })
  );

  app.get("/api/health", async (_req, res) => {
    const db = await checkDatabasesHealth();
    const ok = db.postgres && db.mongodb;
    res.status(ok ? 200 : 503).json({
      status: ok ? "ok" : "degraded",
      databases: db,
      timestamp: new Date().toISOString()
    });
  });

  app.use("/api", apiRouter);

  app.use((_req, _res, next) => {
    next(new AppError("Route not found", 404));
  });

  app.use(errorHandler);
  return app;
}
