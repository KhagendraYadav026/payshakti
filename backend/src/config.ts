import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type SmsProvider =
  | "dev"
  | "twilio"
  | "msg91"
  | "whatsapp_meta"
  | "whatsapp_twilio"
  | "email_resend"
  | "email_smtp"
  | "email_brevo";

export type PaymentMode = "sandbox" | "razorpay";
export type CryptoMode = "testnet" | "mainnet";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(currentDir, "..");

function parseEnvValue(rawValue: string): string {
  const trimmed = rawValue.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function loadEnvFiles(): void {
  const candidates = [
    path.resolve(backendRoot, "../.env"),
    path.resolve(backendRoot, ".env"),
    path.resolve(process.cwd(), "../.env"),
    path.resolve(process.cwd(), ".env"),
  ];

  const seen = new Set<string>();
  for (const filePath of candidates) {
    if (seen.has(filePath)) continue;
    seen.add(filePath);
    if (!fs.existsSync(filePath)) continue;

    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;

      const normalized = trimmed.startsWith("export ")
        ? trimmed.slice("export ".length).trim()
        : trimmed;

      const eqIndex = normalized.indexOf("=");
      if (eqIndex <= 0) continue;

      const key = normalized.slice(0, eqIndex).trim();
      const val = parseEnvValue(normalized.slice(eqIndex + 1));

      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

loadEnvFiles();

const nodeEnv = (process.env.NODE_ENV || "development").trim();

function resolvePort(raw: string | undefined): number {
  const parsed = Number.parseInt(raw || "3000", 10);
  if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 65535) {
    return 3000;
  }
  return parsed;
}

function resolveDatabasePath(raw: string | undefined): string {
  const configured = (raw || "./data/payshakti.sqlite").trim();
  if (path.isAbsolute(configured)) {
    return configured;
  }
  return path.resolve(backendRoot, configured);
}

function resolveTokenSecret(raw: string | undefined): string {
  const value = (raw || "").trim();
  if (!value) {
    const generated = randomBytes(32).toString("hex");
    console.warn(
      "[PayShakti] WARNING: TOKEN_SECRET is not set. Using an ephemeral in-memory secret; sessions will reset on restart."
    );
    return generated;
  }
  if (value === "change-me-to-a-long-random-secret-in-production") {
    console.warn(
      "[PayShakti] WARNING: TOKEN_SECRET is using the example placeholder. Set a strong random secret for production."
    );
  }
  return value;
}

function resolveSmsProvider(raw: string | undefined): SmsProvider {
  const value = (raw || "dev").trim().toLowerCase();
  if (
    value === "twilio" ||
    value === "msg91" ||
    value === "whatsapp_meta" ||
    value === "whatsapp_twilio" ||
    value === "email_resend" ||
    value === "email_smtp" ||
    value === "email_brevo" ||
    value === "dev"
  ) {
    return value;
  }
  console.warn(
    `[PayShakti] Unknown SMS_PROVIDER "${value}", falling back to "dev".`
  );
  return "dev";
}

function resolvePaymentMode(raw: string | undefined): PaymentMode {
  const value = (raw || "sandbox").trim().toLowerCase();
  if (value === "razorpay" || value === "sandbox") {
    return value;
  }
  console.warn(
    `[PayShakti] Unknown PAYMENT_MODE "${value}", falling back to "sandbox".`
  );
  return "sandbox";
}

function resolveCryptoMode(raw: string | undefined): CryptoMode {
  return (raw || "testnet").trim().toLowerCase() === "mainnet"
    ? "mainnet"
    : "testnet";
}

function resolvePositiveNumber(raw: string | undefined, fallback: number): number {
  const parsed = Number.parseFloat(raw || "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function resolveCorsOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export const config = {
  port: resolvePort(process.env.PORT),
  host: (process.env.HOST || "0.0.0.0").trim(),
  nodeEnv,
  databasePath: resolveDatabasePath(process.env.DATABASE_PATH),
  tokenSecret: resolveTokenSecret(process.env.TOKEN_SECRET),
  smsProvider: resolveSmsProvider(process.env.SMS_PROVIDER),
  paymentMode: resolvePaymentMode(process.env.PAYMENT_MODE),
  // Meta WhatsApp Cloud API (free 1,000 service conversations/month)
  whatsappAccessToken: (process.env.WHATSAPP_ACCESS_TOKEN || "").trim(),
  whatsappPhoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || "").trim(),
  whatsappTemplateName: (process.env.WHATSAPP_TEMPLATE_NAME || "").trim(),
  whatsappTemplateLang: (process.env.WHATSAPP_TEMPLATE_LANG || "en_US").trim(),
  whatsappTemplateHasButton:
    (process.env.WHATSAPP_TEMPLATE_HAS_BUTTON || "false").trim().toLowerCase() ===
    "true",
  whatsappApiVersion: (process.env.WHATSAPP_API_VERSION || "v21.0").trim(),
  // Twilio SMS & WhatsApp
  twilioAccountSid: (process.env.TWILIO_ACCOUNT_SID || "").trim(),
  twilioAuthToken: (process.env.TWILIO_AUTH_TOKEN || "").trim(),
  twilioFromNumber: (process.env.TWILIO_FROM_NUMBER || "").trim(),
  twilioWhatsappFrom: (process.env.TWILIO_WHATSAPP_FROM || "").trim(),
  // MSG91 Indian SMS
  msg91AuthKey: (process.env.MSG91_AUTH_KEY || "").trim(),
  msg91TemplateId: (process.env.MSG91_TEMPLATE_ID || "").trim(),
  // Resend Email OTP (free 3,000 emails/month, zero WhatsApp/Facebook needed)
  resendApiKey: (process.env.RESEND_API_KEY || "").trim(),
  emailFrom: (
    process.env.EMAIL_FROM || "PayShakti <onboarding@resend.dev>"
  ).trim(),
  // Gmail / Generic SMTP Email OTP (free up to 500 emails/day; note Render Free blocks ports 465/587)
  smtpHost: (process.env.SMTP_HOST || "smtp.gmail.com").trim(),
  smtpPort: resolvePort(process.env.SMTP_PORT || "465"),
  smtpSecure: (process.env.SMTP_SECURE || "true").trim().toLowerCase() !== "false",
  smtpUser: (process.env.SMTP_USER || "").trim(),
  smtpPass: (process.env.SMTP_PASS || "").replace(/\s+/g, "").trim(),
  // Brevo HTTP Email API (FREE 300/day to ANY email, NO domain needed, works on Render HTTPS port 443!)
  brevoApiKey: (process.env.BREVO_API_KEY || "").trim(),
  brevoSenderEmail: (process.env.BREVO_SENDER_EMAIL || "").trim(),
  // Razorpay live/test payment gateway
  razorpayKeyId: (process.env.RAZORPAY_KEY_ID || "").trim(),
  razorpayKeySecret: (process.env.RAZORPAY_KEY_SECRET || "").trim(),
  // Payment QR payload shown on pending deposit orders (replace with bank/merchant UPI URI when ready)
  paymentQrValue: (
    process.env.PAYMENT_QR_VALUE || "HELLO THIS IS DEMO FOR PAYMENT"
  ).trim(),
  // Crypto deposit verification (public receive addresses ONLY — never private keys!)
  cryptoMode: resolveCryptoMode(process.env.CRYPTO_MODE),
  cryptoReceiveEvm: (process.env.CRYPTO_RECEIVE_EVM || "").trim(),
  cryptoReceiveTron: (process.env.CRYPTO_RECEIVE_TRON || "").trim(),
  cryptoInrRate: resolvePositiveNumber(process.env.CRYPTO_INR_RATE, 85),
  polygonRpcUrl: (
    process.env.POLYGON_RPC_URL || "https://rpc-amoy.polygon.technology"
  ).trim(),
  bscRpcUrl: (
    process.env.BSC_RPC_URL ||
    "https://data-seed-prebsc-1-s1.binance.org:8545"
  ).trim(),
  tronApiUrl: (process.env.TRON_API_URL || "https://nile.trongrid.io").trim(),
  polygonUsdtContract: (process.env.POLYGON_USDT_CONTRACT || "").trim(),
  bscUsdtContract: (process.env.BSC_USDT_CONTRACT || "").trim(),
  // Optional AI LLM synthesis (works 100% free via grounded_local RAG + SQL tools if unset!)
  geminiApiKey: (process.env.GEMINI_API_KEY || "").trim(),
  geminiModel: (process.env.GEMINI_MODEL || "gemini-2.0-flash").trim(),
  openaiApiKey: (process.env.OPENAI_API_KEY || "").trim(),
  openaiModel: (process.env.OPENAI_MODEL || "gpt-4o-mini").trim(),
  corsOrigins: resolveCorsOrigins(process.env.CORS_ORIGINS),
} as const;
