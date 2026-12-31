import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { config } from "../config.js";
import { rateLimit, requireAuth } from "../middleware/auth.js";
import { askAiAssistant } from "../services/aiAssistant.js";
import { toolComputeRiskInsights } from "../services/aiTools.js";

const chatSchema = z.object({
  message: z
    .string()
    .trim()
    .min(1, "Please enter a question.")
    .max(500, "Message must be under 500 characters."),
});

const aiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 25,
  message: "Too many AI requests. Please wait a minute and try again.",
});

export const aiRouter = Router();
aiRouter.use(requireAuth);

aiRouter.get("/status", (_req: Request, res: Response) => {
  const provider = config.geminiApiKey
    ? "gemini"
    : config.openaiApiKey
      ? "openai"
      : "grounded_local";
  res.json({
    ok: true,
    provider,
    capabilities: [
      "rag_faq",
      "user_scoped_sql_tools",
      "anomaly_risk_scoring",
      "prompt_injection_guardrail",
    ],
  });
});

aiRouter.get("/risk-insights", (req: Request, res: Response) => {
  const risk = toolComputeRiskInsights(req.userId!);
  res.json({ ok: true, risk });
});

aiRouter.post(
  "/chat",
  aiRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = chatSchema.parse(req.body);
      const reply = await askAiAssistant(req.userId!, parsed.message);
      res.json({ ok: true, ...reply });
    } catch (err) {
      next(err);
    }
  }
);
