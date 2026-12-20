import { createApp } from "./app";
import { connectDatabases, disconnectDatabases } from "./config/databases";
import { env } from "./config/env";
import { startOutboxWorker } from "./services/audit.service";

async function bootstrap() {
  await connectDatabases();
  console.log("Connected to PostgreSQL (Prisma) and MongoDB (Mongoose)");

  const app = createApp();
  const outboxTimer = startOutboxWorker();

  const server = app.listen(env.PORT, () => {
    console.log(`Hospital ERP API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async () => {
    clearInterval(outboxTimer);
    server.close(async () => {
      await disconnectDatabases();
      process.exit(0);
    });
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

bootstrap().catch((err) => {
  console.error("Failed to start Hospital ERP server:", err);
  process.exit(1);
});
