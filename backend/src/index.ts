import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { ZodError } from "zod";
import { config } from "./config.js";
import "./db.js";
import { getOtpChannel } from "./services/sms.js";
import { isRazorpayConfigured } from "./services/payments.js";
import { aiRouter } from "./routes/ai.js";
import { authRouter } from "./routes/auth.js";
import { cryptoRouter } from "./routes/crypto.js";
import { homeRouter } from "./routes/home.js";
import { ordersRouter } from "./routes/orders.js";
import { statsRouter } from "./routes/stats.js";
import { userRouter } from "./routes/user.js";
import { walletsRouter } from "./routes/wallets.js";
import { HttpError } from "./security.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const frontendDistDir = path.resolve(currentDir, "../../frontend/dist");

const app = express();

app.disable("x-powered-by");

app.use((_req: Request, res: Response, next: NextFunction) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

app.use(
  cors({
    origin: (origin, callback) => {
      if (!origin) {
        callback(null, true);
        return;
      }
      if (config.corsOrigins.length > 0) {
        callback(null, config.corsOrigins.includes(origin));
        return;
      }
      if (
        origin === "http://localhost" ||
        origin === "https://localhost" ||
        origin === "capacitor://localhost"
      ) {
        callback(null, true);
        return;
      }
      if (config.nodeEnv !== "production") {
        callback(null, true);
        return;
      }
      callback(null, false);
    },
    credentials: true,
  })
);

app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req: Request, res: Response) => {
  res.json({
    ok: true,
    name: "PayShakti",
    service: "payshakti-backend",
    mode: config.paymentMode,
    paymentMode: config.paymentMode,
    paymentQrValue: config.paymentQrValue,
    razorpayConfigured: isRazorpayConfigured(),
    razorpayKeyId: isRazorpayConfigured() ? config.razorpayKeyId : null,
    smsProvider: config.smsProvider,
    otpChannel: getOtpChannel(),
    timestamp: new Date().toISOString(),
  });
});

app.use("/api/ai", aiRouter);
app.use("/api/auth", authRouter);
app.use("/api/crypto", cryptoRouter);
app.use("/api/home", homeRouter);
app.use("/api/orders", ordersRouter);
app.use("/api/wallets", walletsRouter);
app.use("/api", statsRouter);
app.use("/api/user", userRouter);

app.use("/api", (_req: Request, res: Response) => {
  res.status(404).json({ error: "API endpoint not found" });
});

if (fs.existsSync(frontendDistDir)) {
  app.use(express.static(frontendDistDir));
  app.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
    res.sendFile(path.join(frontendDistDir, "index.html"));
  });
}

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof ZodError) {
    const firstIssue = err.issues[0];
    res.status(400).json({
      error: firstIssue?.message || "Invalid request payload",
      issues: err.issues.map((issue) => ({
        path: issue.path.join("."),
        message: issue.message,
      })),
    });
    return;
  }

  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }

  if (
    err instanceof SyntaxError &&
    "status" in err &&
    (err as { status?: number }).status === 400
  ) {
    res.status(400).json({ error: "Malformed JSON request body" });
    return;
  }

  const message =
    err instanceof Error ? err.message : "Internal server error";
  console.error("[PayShakti] Unhandled error:", err);

  res.status(500).json({
    error:
      config.nodeEnv === "production"
        ? "Internal server error"
        : message,
  });
});

app.listen(config.port, config.host, () => {
  console.log(
    `[PayShakti] Server listening on http://${config.host}:${config.port} (SMS: ${config.smsProvider})`
  );
});
