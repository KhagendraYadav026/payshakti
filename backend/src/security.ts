import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from "node:crypto";
import { config } from "./config.js";

const INVITE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export class HttpError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

/**
 * Normalizes Indian 10-digit/91-prefixed numbers to +91XXXXXXXXXX
 * and validates general E.164 +... phone numbers.
 */
export function normalizePhone(raw: string): string {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  if (/^\d{10}$/.test(cleaned)) {
    return `+91${cleaned}`;
  }
  if (/^0\d{10}$/.test(cleaned)) {
    return `+91${cleaned.slice(1)}`;
  }
  if (/^91\d{10}$/.test(cleaned)) {
    return `+${cleaned}`;
  }
  if (/^\+91\d{10}$/.test(cleaned)) {
    return cleaned;
  }
  if (/^\+[1-9]\d{7,14}$/.test(cleaned)) {
    return cleaned;
  }
  throw new HttpError(
    400,
    "Invalid phone number. Enter a 10-digit Indian mobile number or E.164 format (+...)."
  );
}

export function hashSecret(plain: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(plain, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifySecret(
  plain: string,
  stored: string | null | undefined
): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex || !/^[0-9a-f]+$/i.test(expectedHex)) {
    return false;
  }

  const expectedBuf = Buffer.from(expectedHex, "hex");
  const derivedBuf = scryptSync(plain, salt, 64);
  if (expectedBuf.length !== derivedBuf.length) {
    return false;
  }
  return timingSafeEqual(derivedBuf, expectedBuf);
}

export function hashOtp(phone: string, purpose: string, otp: string): string {
  return createHmac("sha256", config.tokenSecret)
    .update(`${phone}:${purpose}:${otp}`)
    .digest("hex");
}

export function safeEqualHex(a: string, b: string): boolean {
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) {
    return false;
  }
  const bufA = Buffer.from(a, "hex");
  const bufB = Buffer.from(b, "hex");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

export function generateOtp(): string {
  return randomInt(100000, 1000000).toString();
}

export function generateToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256")
    .update(`${config.tokenSecret}:${token}`)
    .digest("hex");
}

export function generateInviteCode(): string {
  let code = "";
  for (let i = 0; i < 6; i += 1) {
    code += INVITE_ALPHABET[randomInt(0, INVITE_ALPHABET.length)];
  }
  return code;
}

export function generateOrderNo(type: "deposit" | "payout"): string {
  const prefix = type === "deposit" ? "DEP" : "PAY";
  const ts = Date.now().toString(36).toUpperCase();
  const suffix = randomInt(1000, 10000).toString();
  return `${prefix}${ts}${suffix}`;
}
