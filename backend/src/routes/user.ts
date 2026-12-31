import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  createUserMessage,
  db,
  formatUser,
  getUserById,
  runInTransaction,
} from "../db.js";
import { rateLimit, requireAuth } from "../middleware/auth.js";
import { hashSecret, HttpError, verifySecret } from "../security.js";

const updateProfileSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be at least 2 characters")
    .max(40, "Name must be at most 40 characters"),
});

const setPinSchema = z.object({
  pin: z.string().trim().regex(/^\d{6}$/, "PIN must be exactly 6 digits"),
  currentPin: z.string().trim().optional(),
});

const verifyPinSchema = z.object({
  pin: z.string().trim().regex(/^\d{6}$/, "PIN must be exactly 6 digits"),
});

const createSupportSchema = z.object({
  subject: z.string().trim().min(3, "Subject is too short").max(120),
  category: z.string().trim().min(2).max(40),
  message: z.string().trim().min(5, "Message is too short").max(2000),
});

interface LedgerRow {
  id: string;
  user_id: string;
  kind: string;
  delta_points: number;
  delta_paise: number;
  title: string;
  order_id: string | null;
  created_at: string;
}

interface MessageRow {
  id: string;
  user_id: string;
  title: string;
  body: string;
  category: string;
  is_read: number;
  created_at: string;
}

interface SupportTicketRow {
  id: string;
  user_id: string;
  subject: string;
  category: string;
  message: string;
  status: string;
  created_at: string;
}

export const userRouter = Router();
userRouter.use(requireAuth);

userRouter.patch(
  "/profile",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = updateProfileSchema.parse(req.body);
      db.prepare("UPDATE users SET name = ? WHERE id = ?").run(
        parsed.name,
        req.userId!
      );

      const updated = getUserById(req.userId!);
      if (!updated) {
        throw new HttpError(404, "User not found");
      }
      res.json({ user: formatUser(updated) });
    } catch (err) {
      next(err);
    }
  }
);

const pinRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many PIN attempts. Please wait 15 minutes before trying again.",
});

userRouter.post(
  "/pin/set",
  pinRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = setPinSchema.parse(req.body);
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      if (user.pin_hash) {
        if (
          !parsed.currentPin ||
          !verifySecret(parsed.currentPin, user.pin_hash)
        ) {
          throw new HttpError(403, "Current 6-digit PIN is incorrect");
        }
      }

      const pinHash = hashSecret(parsed.pin);
      db.prepare("UPDATE users SET pin_hash = ? WHERE id = ?").run(
        pinHash,
        user.id
      );

      const updated = getUserById(user.id)!;
      res.json({ ok: true, user: formatUser(updated) });
    } catch (err) {
      next(err);
    }
  }
);

userRouter.post(
  "/pin/verify",
  pinRateLimit,
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = verifyPinSchema.parse(req.body);
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      const valid = Boolean(
        user.pin_hash && verifySecret(parsed.pin, user.pin_hash)
      );
      res.json({ valid });
    } catch (err) {
      next(err);
    }
  }
);

userRouter.get(
  "/points",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      const rows = db
        .prepare(
          `SELECT * FROM ledger_entries
           WHERE user_id = ?
           ORDER BY created_at DESC
           LIMIT 100`
        )
        .all(user.id) as unknown as LedgerRow[];

      res.json({
        balancePoints: Number(user.points),
        entries: rows.map((row) => ({
          id: row.id,
          kind: row.kind,
          deltaPoints: Number(row.delta_points),
          deltaPaise: Number(row.delta_paise),
          title: row.title,
          orderId: row.order_id,
          createdAt: row.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);

userRouter.get("/messages", (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT * FROM messages
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 100`
    )
    .all(req.userId!) as unknown as MessageRow[];

  const unreadRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt FROM messages
       WHERE user_id = ? AND is_read = 0`
    )
    .get(req.userId!) as { cnt: number } | undefined;

  res.json({
    unreadCount: Number(unreadRow?.cnt ?? 0),
    messages: rows.map((m) => ({
      id: m.id,
      title: m.title,
      body: m.body,
      category: m.category,
      isRead: Boolean(m.is_read),
      createdAt: m.created_at,
    })),
  });
});

userRouter.post(
  "/messages/read-all",
  (req: Request, res: Response) => {
    db.prepare(
      "UPDATE messages SET is_read = 1 WHERE user_id = ? AND is_read = 0"
    ).run(req.userId!);
    res.json({ ok: true });
  }
);

userRouter.post(
  "/messages/:id/read",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const msgId = String(req.params.id);
      const update = db
        .prepare(
          "UPDATE messages SET is_read = 1 WHERE id = ? AND user_id = ?"
        )
        .run(msgId, req.userId!);

      if (update.changes === 0) {
        throw new HttpError(404, "Message not found");
      }

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);

userRouter.get("/support", (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT * FROM support_tickets
       WHERE user_id = ?
       ORDER BY created_at DESC`
    )
    .all(req.userId!) as unknown as SupportTicketRow[];

  res.json({
    tickets: rows.map((t) => ({
      id: t.id,
      subject: t.subject,
      category: t.category,
      message: t.message,
      status: t.status,
      createdAt: t.created_at,
    })),
  });
});

userRouter.post(
  "/support",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = createSupportSchema.parse(req.body);

      const ticket = runInTransaction(() => {
        const id = randomUUID();
        const nowIso = new Date().toISOString();

        db.prepare(
          `INSERT INTO support_tickets (id, user_id, subject, category, message, status, created_at)
           VALUES (?, ?, ?, ?, ?, 'open', ?)`
        ).run(
          id,
          req.userId!,
          parsed.subject,
          parsed.category,
          parsed.message,
          nowIso
        );

        createUserMessage(
          req.userId!,
          "Support Ticket Received",
          `Your ticket "${parsed.subject}" (${parsed.category}) has been logged under Support.`,
          "support"
        );

        return {
          id,
          subject: parsed.subject,
          category: parsed.category,
          message: parsed.message,
          status: "open",
          createdAt: nowIso,
        };
      });

      res.status(201).json({ ticket });
    } catch (err) {
      next(err);
    }
  }
);
