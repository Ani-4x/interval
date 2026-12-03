import express, { type Express, type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import helmet from "helmet";
import compression from "compression";
import type { ApiErrorBody } from "@interval/shared";
import { env } from "./config/env";
import { logger } from "./lib/logger";
import { apiRouter, HttpError } from "./api/routes";
import { accountRouter } from "./api/account-routes";
import { parseTrustProxy } from "./api/rate-limit";

/** Builds the Express app (no listening, no scheduler), so tests can serve it on an ephemeral port. */
export function createApp(): Express {
  const app = express();
  app.disable("x-powered-by");
  // Client IPs (rate limiting, logs) come from X-Forwarded-For only via trusted proxies; see TRUST_PROXY.
  app.set("trust proxy", parseTrustProxy(env.TRUST_PROXY));
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(cors({ origin: env.CORS_ORIGIN.split(",").map((o) => o.trim()), methods: ["GET", "POST"] }));
  app.use(compression());
  app.use(express.json({ limit: "50kb" }));

  app.use("/api", apiRouter());
  // Optional accounts; mounted after apiRouter so its global rate limit also covers these routes.
  app.use("/api", accountRouter());

  app.use((_req: Request, res: Response) => {
    const body: ApiErrorBody = { error: { code: "not_found", message: "Route not found" } };
    res.status(404).json(body);
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      const body: ApiErrorBody = { error: { code: err.code, message: err.message } };
      res.status(err.status).json(body);
      return;
    }
    logger.error("Unhandled API error", err);
    const body: ApiErrorBody = { error: { code: "internal_error", message: "Something went wrong" } };
    res.status(500).json(body);
  });
  return app;
}
