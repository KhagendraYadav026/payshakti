import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  createUserMessage,
  db,
  formatUser,
  getUserById,
  runInTransaction,
  type UserRow,
} from "../db.js";
import { rateLimit, requireAuth } from "../middleware/auth.js";
import {
  generateInviteCode,
  generateOtp,
  generateToken,
  hashOtp,
  hashSecret,
  hashToken,
  HttpError,
  normalizePhone,
  safeEqualHex,
  verifySecret,
} from "../security.js";
import { sendOtpSms, type OtpPurpose } from "../services/sms.js";

const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_RESEND_COOLDOWN_MS = 30 * 1000;
const OTP_MAX_ATTEMPTS = 5;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const sendOtpSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  purpose: z.enum(["login", "register", "reset"]),
  email: z.string().trim().email("Enter a valid email address").optional(),
});

const loginOtpSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit code"),
});

const registerSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  password: z
    .string()
    .min(6, "Password must be at least 6 characters")
    .max(128),
  name: z.string().trim().min(2).max(40).optional(),
  inviteCode: z.string().trim().max(16).optional(),
});

const loginSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  password: z.string().min(1, "Password is required").max(128),
});

const forgotPasswordSchema = z.object({
  phone: z.string().trim().min(6).max(24),
  otp: z.string().trim().regex(/^\d{6}$/, "OTP must be a 6-digit code"),
  newPassword: z
    .string()
    .min(6, "New password must be at least 6 characters")
    .max(128),
});

interface OtpRow {
  id: number;
  phone: string;
  purpose: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
  consumed: number;
  created_at: string;
}

function generateUniqueInviteCode(): string {
  for (let i = 0; i < 12; i += 1) {
    const candidate = generateInviteCode();
    const existing = db
      .prepare("SELECT id FROM users WHERE invite_code = ?")
      .get(candidate) as { id: string } | undefined;
    if (!existing) {
      return candidate;
    }
  }
  return `${generateInviteCode()}${randomUUID().slice(0, 2).toUpperCase()}`;
}

function createSession(userId: string): string {
  const token = generateToken();
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + SESSION_TTL_MS).toISOString();

  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)"
  ).run(tokenHash, userId, expiresAt, now.toISOString());

  return token;
}

export function verifyOtpRecord(
  phone: string,
  purpose: OtpPurpose,
  otp: string
): void {
  const nowIso = new Date().toISOString();
  const row = db
    .prepare(
      `SELECT * FROM otp_codes
       WHERE phone = ? AND purpose = ? AND consumed = 0
       ORDER BY id DESC LIMIT 1`
    )
    .get(phone, purpose) as OtpRow | undefined;

  if (!row) {
    throw new HttpError(400, "No active OTP found. Please request a new code.");
  }

  if (row.expires_at <= nowIso) {
    throw new HttpError(400, "OTP has expired. Please request a new code.");
  }

  if (row.attempts >= OTP_MAX_ATTEMPTS) {
    throw new HttpError(
      429,
      "Too many failed OTP attempts. Please request a new code."
    );
  }

  const candidateHash = hashOtp(phone, purpose, otp);
  if (!safeEqualHex(candidateHash, row.code_hash)) {
    db.prepare(
      "UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?"
    ).run(row.id);
    throw new HttpError(400, "Invalid OTP code.");
  }

  db.prepare("UPDATE otp_codes SET consumed = 1 WHERE id = ?").run(row.id);
}

const sendOtpRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  message: "Too many OTP requests. Please wait a minute before trying again.",
});

const authAttemptRateLimit = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  message: "Too many authentication attempts. Please wait a minute.",
});

export const authRouter = Router();

authRouter.post(
  "/send-otp",
  sendOtpRateLimit,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = sendOtpSchema.parse(req.body);
      const phone = normalizePhone(parsed.phone);
      const purpose = parsed.purpose;
      const now = new Date();

      const latest = db
        .prepare(
          `SELECT created_at FROM otp_codes
           WHERE phone = ? AND purpose = ?
           ORDER BY id DESC LIMIT 1`
        )
        .get(phone, purpose) as { created_at: string } | undefined;

      if (latest) {
        const elapsedMs = now.getTime() - new Date(latest.created_at).getTime();
        if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
          const retryAfterSec = Math.max(
            1,
            Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000)
          );
          res.status(429).json({
            error: `Please wait ${retryAfterSec}s before requesting another OTP.`,
            retryAfterSec,
          });
          return;
        }
      }

      const otp = generateOtp();
      const codeHash = hashOtp(phone, purpose, otp);
      const expiresAt = new Date(now.getTime() + OTP_TTL_MS).toISOString();

      const insertResult = db
        .prepare(
          `INSERT INTO otp_codes (phone, purpose, code_hash, attempts, expires_at, consumed, created_at)
           VALUES (?, ?, ?, 0, ?, 0, ?)`
        )
        .run(phone, purpose, codeHash, expiresAt, now.toISOString());

      try {
        const smsResult = await sendOtpSms(phone, otp, purpose, parsed.email);
        res.json({
          ok: true,
          phone,
          expiresInSec: OTP_TTL_MS / 1000,
          expiresInSeconds: OTP_TTL_MS / 1000,
          resendAfterSec: OTP_RESEND_COOLDOWN_MS / 1000,
          cooldownSeconds: OTP_RESEND_COOLDOWN_MS / 1000,
          provider: smsResult.provider,
          channel: smsResult.channel,
          ...(smsResult.devOtp ? { devOtp: smsResult.devOtp } : {}),
        });
      } catch (smsErr) {
        db.prepare("DELETE FROM otp_codes WHERE id = ?").run(
          Number(insertResult.lastInsertRowid)
        );
        throw smsErr;
      }
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/login-otp",
  authAttemptRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginOtpSchema.parse(req.body);
      const phone = normalizePhone(parsed.phone);
      verifyOtpRecord(phone, "login", parsed.otp);

      const { token, user, isNewUser } = runInTransaction(() => {
        let userRow = db
          .prepare("SELECT * FROM users WHERE phone = ?")
          .get(phone) as UserRow | undefined;

        let created = false;
        if (!userRow) {
          created = true;
          const userId = randomUUID();
          const inviteCode = generateUniqueInviteCode();
          const defaultName = `User ${phone.slice(-4)}`;
          const nowIso = new Date().toISOString();

          db.prepare(
            `INSERT INTO users (
              id, phone, name, password_hash, pin_hash,
              balance_paise, frozen_paise, points,
              invite_code, referred_by_user_id, referred_by_code,
              newcomer_reward_claimed, created_at
            ) VALUES (?, ?, ?, NULL, NULL, 0, 0, 0, ?, NULL, NULL, 0, ?)`
          ).run(userId, phone, defaultName, inviteCode, nowIso);

          createUserMessage(
            userId,
            "Welcome to PayShakti",
            "Your PayShakti wallet is ready. Claim your ₹100 newcomer reward from the Home dashboard.",
            "welcome"
          );

          userRow = getUserById(userId);
        }

        if (!userRow) {
          throw new HttpError(500, "Failed to load user account");
        }

        const sessionToken = createSession(userRow.id);
        return {
          token: sessionToken,
          user: formatUser(userRow),
          isNewUser: created,
        };
      });

      res.json({ token, user, isNewUser });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/register",
  authAttemptRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = registerSchema.parse(req.body);
      const phone = normalizePhone(parsed.phone);
      verifyOtpRecord(phone, "register", parsed.otp);

      const { token, user } = runInTransaction(() => {
        const existing = db
          .prepare("SELECT id FROM users WHERE phone = ?")
          .get(phone) as { id: string } | undefined;

        if (existing) {
          throw new HttpError(
            409,
            "This phone number is already registered. Please sign in."
          );
        }

        let referrer: UserRow | undefined;
        const normalizedInvite = parsed.inviteCode?.trim().toUpperCase();
        if (normalizedInvite) {
          referrer = db
            .prepare("SELECT * FROM users WHERE invite_code = ?")
            .get(normalizedInvite) as UserRow | undefined;
        }

        const userId = randomUUID();
        const inviteCode = generateUniqueInviteCode();
        const name = parsed.name?.trim() || `User ${phone.slice(-4)}`;
        const passwordHash = hashSecret(parsed.password);
        const nowIso = new Date().toISOString();

        db.prepare(
          `INSERT INTO users (
            id, phone, name, password_hash, pin_hash,
            balance_paise, frozen_paise, points,
            invite_code, referred_by_user_id, referred_by_code,
            newcomer_reward_claimed, created_at
          ) VALUES (?, ?, ?, ?, NULL, 0, 0, 0, ?, ?, ?, 0, ?)`
        ).run(
          userId,
          phone,
          name,
          passwordHash,
          inviteCode,
          referrer ? referrer.id : null,
          referrer ? referrer.invite_code : null,
          nowIso
        );

        createUserMessage(
          userId,
          "Welcome to PayShakti",
          "Account created! Claim your ₹100 newcomer welcome bonus and complete starter tasks to earn points.",
          "welcome"
        );

        if (referrer) {
          db.prepare("UPDATE users SET points = points + 50 WHERE id = ?").run(
            referrer.id
          );
          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
             VALUES (?, ?, 'referral_bonus', 50, 0, ?, NULL, ?)`
          ).run(
            randomUUID(),
            referrer.id,
            `Referral signup bonus (${name})`,
            nowIso
          );
          createUserMessage(
            referrer.id,
            "New Referral Joined (+50 pts)",
            `${name} joined PayShakti using your invite code ${referrer.invite_code}. You earned 50 reward points!`,
            "referral"
          );
        }

        const newUser = getUserById(userId);
        if (!newUser) {
          throw new HttpError(500, "Failed to create user account");
        }

        const sessionToken = createSession(newUser.id);
        return { token: sessionToken, user: formatUser(newUser) };
      });

      res.status(201).json({ token, user });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/login",
  authAttemptRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = loginSchema.parse(req.body);
      const phone = normalizePhone(parsed.phone);

      const userRow = db
        .prepare("SELECT * FROM users WHERE phone = ?")
        .get(phone) as UserRow | undefined;

      if (
        !userRow ||
        !userRow.password_hash ||
        !verifySecret(parsed.password, userRow.password_hash)
      ) {
        throw new HttpError(401, "Invalid phone number or password.");
      }

      const token = createSession(userRow.id);
      res.json({ token, user: formatUser(userRow) });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post(
  "/forgot-password",
  authAttemptRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = forgotPasswordSchema.parse(req.body);
      const phone = normalizePhone(parsed.phone);
      verifyOtpRecord(phone, "reset", parsed.otp);

      runInTransaction(() => {
        const userRow = db
          .prepare("SELECT * FROM users WHERE phone = ?")
          .get(phone) as UserRow | undefined;

        if (!userRow) {
          throw new HttpError(404, "No account found with this phone number.");
        }

        const passwordHash = hashSecret(parsed.newPassword);
        db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
          passwordHash,
          userRow.id
        );
        db.prepare("DELETE FROM sessions WHERE user_id = ?").run(userRow.id);
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

authRouter.post("/logout", requireAuth, (req: Request, res: Response) => {
  if (req.tokenHash) {
    db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(req.tokenHash);
  }
  res.json({ ok: true });
});

authRouter.get("/me", requireAuth, (req: Request, res: Response, next: NextFunction) => {
  try {
    const userRow = getUserById(req.userId!);
    if (!userRow) {
      throw new HttpError(404, "User not found");
    }
    res.json({ user: formatUser(userRow) });
  } catch (err) {
    next(err);
  }
});
