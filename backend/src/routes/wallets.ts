import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { db, runInTransaction } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../security.js";

interface WalletRow {
  id: string;
  user_id: string;
  type: "upi" | "bank" | "wallet";
  provider: string;
  label: string;
  identifier: string;
  holder_name: string;
  ifsc: string | null;
  is_default: number;
  enabled: number;
  created_at: string;
}

function formatWallet(row: WalletRow) {
  return {
    id: row.id,
    userId: row.user_id,
    type: row.type,
    provider: row.provider,
    label: row.label,
    identifier: row.identifier,
    holderName: row.holder_name,
    ifsc: row.ifsc,
    isDefault: Boolean(row.is_default),
    enabled: Boolean(row.enabled),
    createdAt: row.created_at,
  };
}

const createWalletSchema = z.object({
  type: z.enum(["upi", "bank", "wallet"]),
  provider: z.string().trim().min(1, "Provider is required").max(40),
  label: z.string().trim().min(1, "Label is required").max(60),
  identifier: z.string().trim().min(3, "Account identifier is required").max(80),
  holderName: z.string().trim().min(2, "Holder name is required").max(80),
  ifsc: z.string().trim().max(20).optional(),
  isDefault: z.boolean().optional(),
});

const patchWalletSchema = z
  .object({
    isDefault: z.boolean().optional(),
    enabled: z.boolean().optional(),
    label: z.string().trim().min(1).max(60).optional(),
  })
  .refine(
    (data) =>
      data.isDefault !== undefined ||
      data.enabled !== undefined ||
      data.label !== undefined,
    { message: "At least one field must be provided to update" }
  );

export const walletsRouter = Router();
walletsRouter.use(requireAuth);

walletsRouter.get("/", (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT * FROM wallets
       WHERE user_id = ?
       ORDER BY is_default DESC, created_at DESC`
    )
    .all(req.userId!) as unknown as WalletRow[];

  res.json({ wallets: rows.map(formatWallet) });
});

walletsRouter.post("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createWalletSchema.parse(req.body);
    if (parsed.type === "upi" && !parsed.identifier.includes("@")) {
      throw new HttpError(400, "UPI ID must contain '@'");
    }

    const wallet = runInTransaction(() => {
      const countRow = db
        .prepare("SELECT COUNT(*) AS cnt FROM wallets WHERE user_id = ?")
        .get(req.userId!) as { cnt: number } | undefined;
      const existingCount = Number(countRow?.cnt ?? 0);
      const shouldBeDefault = existingCount === 0 || parsed.isDefault === true;

      if (shouldBeDefault) {
        db.prepare("UPDATE wallets SET is_default = 0 WHERE user_id = ?").run(
          req.userId!
        );
      }

      const id = randomUUID();
      const nowIso = new Date().toISOString();
      const normalizedIfsc = parsed.ifsc?.trim()
        ? parsed.ifsc.trim().toUpperCase()
        : null;

      db.prepare(
        `INSERT INTO wallets (
          id, user_id, type, provider, label, identifier, holder_name, ifsc, is_default, enabled, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        id,
        req.userId!,
        parsed.type,
        parsed.provider,
        parsed.label,
        parsed.identifier,
        parsed.holderName,
        normalizedIfsc,
        shouldBeDefault ? 1 : 0,
        nowIso
      );

      const created = db
        .prepare("SELECT * FROM wallets WHERE id = ?")
        .get(id) as unknown as WalletRow;
      return formatWallet(created);
    });

    res.status(201).json({ wallet });
  } catch (err) {
    next(err);
  }
});

walletsRouter.patch(
  "/:id",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = patchWalletSchema.parse(req.body);
      const walletId = String(req.params.id);

      const wallet = runInTransaction(() => {
        const existing = db
          .prepare("SELECT * FROM wallets WHERE id = ? AND user_id = ?")
          .get(walletId, req.userId!) as WalletRow | undefined;

        if (!existing) {
          throw new HttpError(404, "Wallet not found");
        }

        if (parsed.isDefault === true) {
          db.prepare("UPDATE wallets SET is_default = 0 WHERE user_id = ?").run(
            req.userId!
          );
        }

        const nextIsDefault =
          parsed.isDefault !== undefined
            ? parsed.isDefault
              ? 1
              : 0
            : existing.is_default;
        const nextEnabled =
          parsed.enabled !== undefined
            ? parsed.enabled
              ? 1
              : 0
            : existing.enabled;
        const nextLabel =
          parsed.label !== undefined ? parsed.label : existing.label;

        db.prepare(
          `UPDATE wallets
           SET is_default = ?, enabled = ?, label = ?
           WHERE id = ? AND user_id = ?`
        ).run(nextIsDefault, nextEnabled, nextLabel, walletId, req.userId!);

        const updated = db
          .prepare("SELECT * FROM wallets WHERE id = ?")
          .get(walletId) as unknown as WalletRow;
        return formatWallet(updated);
      });

      res.json({ wallet });
    } catch (err) {
      next(err);
    }
  }
);

walletsRouter.delete(
  "/:id",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const walletId = String(req.params.id);

      runInTransaction(() => {
        const existing = db
          .prepare("SELECT * FROM wallets WHERE id = ? AND user_id = ?")
          .get(walletId, req.userId!) as WalletRow | undefined;

        if (!existing) {
          throw new HttpError(404, "Wallet not found");
        }

        const activeRef = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM orders
             WHERE wallet_id = ? AND user_id = ? AND status IN ('pending', 'submitted')`
          )
          .get(walletId, req.userId!) as { cnt: number } | undefined;

        if (Number(activeRef?.cnt ?? 0) > 0) {
          throw new HttpError(
            409,
            "Cannot delete an account with pending or submitted orders"
          );
        }

        db.prepare("DELETE FROM wallets WHERE id = ? AND user_id = ?").run(
          walletId,
          req.userId!
        );

        if (existing.is_default) {
          const fallback = db
            .prepare(
              `SELECT id FROM wallets
               WHERE user_id = ?
               ORDER BY created_at DESC LIMIT 1`
            )
            .get(req.userId!) as { id: string } | undefined;
          if (fallback) {
            db.prepare("UPDATE wallets SET is_default = 1 WHERE id = ?").run(
              fallback.id
            );
          }
        }
      });

      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  }
);
