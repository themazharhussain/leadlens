import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { env } from "./config/env.js";
import { AppModule } from "./app.module.js";
import { requireAccessKey } from "./common/access-key.js";
import { rateLimit } from "./common/rate-limit.js";

export async function createApp() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: ["error", "warn", "log"],
    // Close open keep-alive connections (e.g. a LeadLens tab) on shutdown. Without this, a restart
    // in watch mode waits for the browser to drop its connection and the API can stay down.
    forceCloseConnections: true,
  });
  app.enableCors({ origin: [env.webOrigin, "http://127.0.0.1:3000"], exposedHeaders: ["Content-Disposition", "X-Saved-To"] });
  if (env.accessKey) {
    // Hosted only: a generous per-IP cap (the web app's own traffic stays well under it) that blunts
    // abuse and key-guessing, in front of the shared-key check.
    app.use(rateLimit({ windowMs: 60_000, max: 600 }));
    app.use(requireAccessKey(env.accessKey));
  }
  app.useBodyParser("json", { limit: "6mb" });
  app.enableShutdownHooks();
  app.disable("x-powered-by");
  return app;
}

async function bootstrap() {
  const app = await createApp();
  // Bound to localhost by default: this is a personal tool, not a public server.
  await app.listen(env.port, env.host);
  Logger.log(`LeadLens API listening on http://${env.host}:${env.port}`, "Bootstrap");
}

if (process.env.NODE_ENV !== "test") await bootstrap();
