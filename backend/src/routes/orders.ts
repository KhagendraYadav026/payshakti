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
import { config } from "../config.js";
import { requireAuth } from "../middleware/auth.js";
import { generateOrderNo, HttpError, verifySecret } from "../security.js";
import {
  createRazorpayOrder,
  isRazorpayConfigured,
  verifyRazorpaySignature,
} from "../services/payments.js";

export interface OrderRow {
  id: string;
  order_no: string;
  user_id: string;
  type: "deposit" | "payout";
  method: "upi" | "bank" | "wallet";
  amount_paise: number;
  fee_paise: number;
  status: "pending" | "submitted" | "completed" | "cancelled";
  reference_utr: string | null;
  wallet_id: string | null;
  wallet_label: string | null;
  wallet_identifier: string | null;
  note: string | null;
  created_at: string;
  updated_at: string;
  settled_at: string | null;
}

interface WalletLookupRow {
  id: string;
  user_id: string;
  label: string;
  identifier: string;
  enabled: number;
}

export function formatOrder(row: OrderRow) {
  return {
    id: row.id,
    orderNo: row.order_no,
    userId: row.user_id,
    type: row.type,
    method: row.method,
    amountPaise: Number(row.amount_paise),
    feePaise: Number(row.fee_paise),
    status: row.status,
    referenceUtr: row.reference_utr,
    walletId: row.wallet_id,
    walletLabel: row.wallet_label,
    walletIdentifier: row.wallet_identifier,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    settledAt: row.settled_at,
  };
}

const createOrderSchema = z.object({
  type: z.enum(["deposit", "payout"]),
  amountPaise: z
    .number()
    .int()
    .min(1000, "Minimum amount is ₹10")
    .max(100000000, "Maximum amount is ₹10,00,000"),
  walletId: z.string().trim().min(1).optional(),
  method: z.enum(["upi", "bank", "wallet"]),
  note: z.string().trim().max(200).optional(),
  pin: z.string().trim().optional(),
});

const submitOrderSchema = z.object({
  referenceUtr: z
    .string()
    .trim()
    .min(4, "Reference UTR must be at least 4 characters")
    .max(40, "Reference UTR must be at most 40 characters"),
  settleNow: z.boolean().optional(),
});

const ALLOWED_STATUSES = new Set([
  "all",
  "pending",
  "submitted",
  "completed",
  "cancelled",
]);
const ALLOWED_TYPES = new Set(["all", "deposit", "payout"]);

export const ordersRouter = Router();
ordersRouter.use(requireAuth);

ordersRouter.get("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.userId!;
    const rawStatus =
      typeof req.query.status === "string" ? req.query.status.trim() : "all";
    const rawType =
      typeof req.query.type === "string" ? req.query.type.trim() : "all";

    const statusFilter = ALLOWED_STATUSES.has(rawStatus) ? rawStatus : "all";
    const typeFilter = ALLOWED_TYPES.has(rawType) ? rawType : "all";

    const conditions = ["user_id = ?"];
    const params: Array<string | number | null> = [userId];

    if (statusFilter !== "all") {
      conditions.push("status = ?");
      params.push(statusFilter);
    }
    if (typeFilter !== "all") {
      conditions.push("type = ?");
      params.push(typeFilter);
    }

    const orders = db
      .prepare(
        `SELECT * FROM orders WHERE ${conditions.join(
          " AND "
        )} ORDER BY created_at DESC`
      )
      .all(...params) as unknown as OrderRow[];

    const countRows = db
      .prepare(
        `SELECT status, COUNT(*) AS cnt
         FROM orders
         WHERE user_id = ?
         GROUP BY status`
      )
      .all(userId) as unknown as Array<{ status: string; cnt: number }>;

    const counts = {
      all: 0,
      pending: 0,
      submitted: 0,
      completed: 0,
      cancelled: 0,
    };

    for (const row of countRows) {
      const n = Number(row.cnt);
      counts.all += n;
      if (row.status === "pending") counts.pending = n;
      else if (row.status === "submitted") counts.submitted = n;
      else if (row.status === "completed") counts.completed = n;
      else if (row.status === "cancelled") counts.cancelled = n;
    }

    res.json({
      orders: orders.map(formatOrder),
      counts,
    });
  } catch (err) {
    next(err);
  }
});

ordersRouter.get("/:id", (req: Request, res: Response, next: NextFunction) => {
  try {
    const order = db
      .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
      .get(String(req.params.id), req.userId!) as OrderRow | undefined;

    if (!order) {
      throw new HttpError(404, "Order not found");
    }

    res.json({ order: formatOrder(order) });
  } catch (err) {
    next(err);
  }
});

ordersRouter.post("/", (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = createOrderSchema.parse(req.body);

    const result = runInTransaction(() => {
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      let wallet: WalletLookupRow | undefined;
      if (parsed.type === "payout") {
        if (parsed.walletId) {
          wallet = db
            .prepare(
              "SELECT id, user_id, label, identifier, enabled FROM wallets WHERE id = ? AND user_id = ?"
            )
            .get(parsed.walletId, user.id) as WalletLookupRow | undefined;
          if (!wallet) {
            throw new HttpError(404, "Selected payout account not found");
          }
          if (!wallet.enabled) {
            throw new HttpError(
              400,
              "Selected payout account is currently disabled"
            );
          }
        } else {
          wallet = db
            .prepare(
              `SELECT id, user_id, label, identifier, enabled
               FROM wallets
               WHERE user_id = ? AND enabled = 1
               ORDER BY is_default DESC, created_at DESC
               LIMIT 1`
            )
            .get(user.id) as WalletLookupRow | undefined;
          if (!wallet) {
            throw new HttpError(
              400,
              "Please add and enable a payout account before requesting a payout"
            );
          }
        }

        if (user.pin_hash) {
          if (!parsed.pin || !verifySecret(parsed.pin, user.pin_hash)) {
            throw new HttpError(403, "Invalid 6-digit security PIN");
          }
        }

        const freezeUpdate = db
          .prepare(
            `UPDATE users
             SET balance_paise = balance_paise - ?,
                 frozen_paise = frozen_paise + ?
             WHERE id = ? AND balance_paise >= ?`
          )
          .run(
            parsed.amountPaise,
            parsed.amountPaise,
            user.id,
            parsed.amountPaise
          );

        if (freezeUpdate.changes === 0) {
          throw new HttpError(400, "Insufficient available balance for payout");
        }
      } else if (parsed.walletId) {
        wallet = db
          .prepare(
            "SELECT id, user_id, label, identifier, enabled FROM wallets WHERE id = ? AND user_id = ?"
          )
          .get(parsed.walletId, user.id) as WalletLookupRow | undefined;
        if (!wallet) {
          throw new HttpError(404, "Selected account not found");
        }
      }

      const orderId = randomUUID();
      const orderNo = generateOrderNo(parsed.type);
      const nowIso = new Date().toISOString();

      db.prepare(
        `INSERT INTO orders (
          id, order_no, user_id, type, method, amount_paise, fee_paise,
          status, reference_utr, wallet_id, wallet_label, wallet_identifier,
          note, created_at, updated_at, settled_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, 'pending', NULL, ?, ?, ?, ?, ?, ?, NULL)`
      ).run(
        orderId,
        orderNo,
        user.id,
        parsed.type,
        parsed.method,
        parsed.amountPaise,
        wallet ? wallet.id : null,
        wallet ? wallet.label : null,
        wallet ? wallet.identifier : null,
        parsed.note?.trim() || null,
        nowIso,
        nowIso
      );

      if (parsed.type === "payout") {
        db.prepare(
          `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
           VALUES (?, ?, 'payout_freeze', 0, ?, ?, ?, ?)`
        ).run(
          randomUUID(),
          user.id,
          -parsed.amountPaise,
          `Payout reserved (${orderNo})`,
          orderId,
          nowIso
        );
      }

      const createdOrder = db
        .prepare("SELECT * FROM orders WHERE id = ?")
        .get(orderId) as unknown as OrderRow;
      const updatedUser = getUserById(user.id)!;

      return {
        order: formatOrder(createdOrder),
        user: formatUser(updatedUser),
      };
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

ordersRouter.post(
  "/:id/submit",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = submitOrderSchema.parse(req.body);
      const orderId = String(req.params.id);

      const result = runInTransaction(() => {
        const order = db
          .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
          .get(orderId, req.userId!) as OrderRow | undefined;

        if (!order) {
          throw new HttpError(404, "Order not found");
        }

        if (order.status !== "pending") {
          throw new HttpError(
            409,
            "Only pending orders can be submitted with a UTR reference"
          );
        }

        const nowIso = new Date().toISOString();

        if (parsed.settleNow === true) {
          if (config.paymentMode === "razorpay" && order.type === "deposit") {
            throw new HttpError(
              400,
              "Live Razorpay mode is enabled. Complete payment verification via Razorpay instead of manual settlement."
            );
          }

          const settleUpdate = db
            .prepare(
              `UPDATE orders
               SET status = 'completed',
                   reference_utr = ?,
                   updated_at = ?,
                   settled_at = ?
               WHERE id = ? AND user_id = ? AND status = 'pending'`
            )
            .run(parsed.referenceUtr, nowIso, nowIso, order.id, req.userId!);

          if (settleUpdate.changes === 0) {
            throw new HttpError(409, "Order is no longer pending");
          }

          if (order.type === "deposit") {
            const rewardPoints = Math.max(
              5,
              Math.floor(order.amount_paise / 10000)
            );
            db.prepare(
              `UPDATE users
               SET balance_paise = balance_paise + ?,
                   points = points + ?
               WHERE id = ?`
            ).run(order.amount_paise, rewardPoints, req.userId!);

            db.prepare(
              `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
               VALUES (?, ?, 'deposit_credit', ?, ?, ?, ?, ?)`
            ).run(
              randomUUID(),
              req.userId!,
              rewardPoints,
              order.amount_paise,
              `Deposit settled (${order.order_no})`,
              order.id,
              nowIso
            );

            createUserMessage(
              req.userId!,
              "Sandbox Deposit Settled",
              `Order ${order.order_no} for ₹${(
                order.amount_paise / 100
              ).toFixed(2)} is settled. You earned +${rewardPoints} points!`,
              "order"
            );
          } else {
            const unfreeze = db
              .prepare(
                `UPDATE users
                 SET frozen_paise = frozen_paise - ?
                 WHERE id = ? AND frozen_paise >= ?`
              )
              .run(order.amount_paise, req.userId!, order.amount_paise);

            if (unfreeze.changes === 0) {
              throw new HttpError(
                409,
                "Frozen balance mismatch while settling payout"
              );
            }

            db.prepare(
              `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
               VALUES (?, ?, 'payout_settled', 0, 0, ?, ?, ?)`
            ).run(
              randomUUID(),
              req.userId!,
              `Payout completed (${order.order_no})`,
              order.id,
              nowIso
            );

            createUserMessage(
              req.userId!,
              "Sandbox Payout Completed",
              `Payout order ${order.order_no} for ₹${(
                order.amount_paise / 100
              ).toFixed(2)} has been marked settled (UTR: ${
                parsed.referenceUtr
              }).`,
              "order"
            );
          }
        } else {
          const submitUpdate = db
            .prepare(
              `UPDATE orders
               SET status = 'submitted',
                   reference_utr = ?,
                   updated_at = ?
               WHERE id = ? AND user_id = ? AND status = 'pending'`
            )
            .run(parsed.referenceUtr, nowIso, order.id, req.userId!);

          if (submitUpdate.changes === 0) {
            throw new HttpError(409, "Order is no longer pending");
          }
        }

        const updatedOrder = db
          .prepare("SELECT * FROM orders WHERE id = ?")
          .get(order.id) as unknown as OrderRow;
        const updatedUser = getUserById(req.userId!)!;

        return {
          order: formatOrder(updatedOrder),
          user: formatUser(updatedUser),
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  "/:id/razorpay-order",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isRazorpayConfigured()) {
        throw new HttpError(
          400,
          "Razorpay is not configured. Set PAYMENT_MODE=razorpay, RAZORPAY_KEY_ID, and RAZORPAY_KEY_SECRET in .env."
        );
      }

      const orderId = String(req.params.id);
      const order = db
        .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
        .get(orderId, req.userId!) as OrderRow | undefined;

      if (!order) {
        throw new HttpError(404, "Order not found");
      }
      if (order.type !== "deposit") {
        throw new HttpError(400, "Razorpay checkout only supports deposit orders");
      }
      if (order.status !== "pending") {
        throw new HttpError(409, "Only pending orders can initiate Razorpay payment");
      }

      const rzpOrder = await createRazorpayOrder(order.amount_paise, order.order_no);
      res.json({
        razorpayOrderId: rzpOrder.id,
        amountPaise: rzpOrder.amount,
        currency: rzpOrder.currency,
        keyId: config.razorpayKeyId,
        orderNo: order.order_no,
      });
    } catch (err) {
      next(err);
    }
  }
);

const verifyRazorpaySchema = z.object({
  razorpayOrderId: z.string().trim().min(4),
  razorpayPaymentId: z.string().trim().min(4),
  razorpaySignature: z.string().trim().min(16),
});

ordersRouter.post(
  "/:id/verify-razorpay",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      if (!isRazorpayConfigured()) {
        throw new HttpError(400, "Razorpay is not configured on this server.");
      }

      const parsed = verifyRazorpaySchema.parse(req.body);
      const valid = verifyRazorpaySignature(
        parsed.razorpayOrderId,
        parsed.razorpayPaymentId,
        parsed.razorpaySignature
      );
      if (!valid) {
        throw new HttpError(400, "Invalid Razorpay payment signature");
      }

      const orderId = String(req.params.id);
      const result = runInTransaction(() => {
        const order = db
          .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
          .get(orderId, req.userId!) as OrderRow | undefined;
        if (!order) {
          throw new HttpError(404, "Order not found");
        }
        if (order.type !== "deposit" || order.status !== "pending") {
          throw new HttpError(409, "Order is not a pending deposit");
        }

        const nowIso = new Date().toISOString();
        const settleUpdate = db
          .prepare(
            `UPDATE orders
             SET status = 'completed',
                 reference_utr = ?,
                 updated_at = ?,
                 settled_at = ?
             WHERE id = ? AND user_id = ? AND status = 'pending'`
          )
          .run(parsed.razorpayPaymentId, nowIso, nowIso, order.id, req.userId!);
        if (settleUpdate.changes === 0) {
          throw new HttpError(409, "Order was already processed");
        }

        const rewardPoints = Math.max(5, Math.floor(order.amount_paise / 10000));
        db.prepare(
          `UPDATE users
           SET balance_paise = balance_paise + ?,
               points = points + ?
           WHERE id = ?`
        ).run(order.amount_paise, rewardPoints, req.userId!);

        db.prepare(
          `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
           VALUES (?, ?, 'deposit_credit', ?, ?, ?, ?, ?)`
        ).run(
          randomUUID(),
          req.userId!,
          rewardPoints,
          order.amount_paise,
          `Razorpay deposit (${order.order_no})`,
          order.id,
          nowIso
        );

        createUserMessage(
          req.userId!,
          "Deposit Confirmed",
          `Order ${order.order_no} for ₹${(order.amount_paise / 100).toFixed(2)} was verified via Razorpay (Payment ID: ${parsed.razorpayPaymentId}).`,
          "order"
        );

        const updatedOrder = db
          .prepare("SELECT * FROM orders WHERE id = ?")
          .get(order.id) as unknown as OrderRow;
        const updatedUser = getUserById(req.userId!)!;
        return { order: formatOrder(updatedOrder), user: formatUser(updatedUser) };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

ordersRouter.post(
  "/:id/cancel",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const orderId = String(req.params.id);

      const result = runInTransaction(() => {
        const order = db
          .prepare("SELECT * FROM orders WHERE id = ? AND user_id = ?")
          .get(orderId, req.userId!) as OrderRow | undefined;

        if (!order) {
          throw new HttpError(404, "Order not found");
        }

        if (order.status !== "pending" && order.status !== "submitted") {
          throw new HttpError(
            409,
            "Only pending or submitted orders can be cancelled"
          );
        }

        const nowIso = new Date().toISOString();
        const cancelUpdate = db
          .prepare(
            `UPDATE orders
             SET status = 'cancelled',
                 updated_at = ?
             WHERE id = ? AND user_id = ? AND status IN ('pending', 'submitted')`
          )
          .run(nowIso, order.id, req.userId!);

        if (cancelUpdate.changes === 0) {
          throw new HttpError(409, "Order cannot be cancelled in its current state");
        }

        if (order.type === "payout") {
          const refund = db
            .prepare(
              `UPDATE users
               SET frozen_paise = frozen_paise - ?,
                   balance_paise = balance_paise + ?
               WHERE id = ? AND frozen_paise >= ?`
            )
            .run(
              order.amount_paise,
              order.amount_paise,
              req.userId!,
              order.amount_paise
            );

          if (refund.changes === 0) {
            throw new HttpError(
              409,
              "Frozen balance mismatch while refunding cancelled payout"
            );
          }

          db.prepare(
            `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
             VALUES (?, ?, 'payout_refund', 0, ?, ?, ?, ?)`
          ).run(
            randomUUID(),
            req.userId!,
            order.amount_paise,
            `Payout cancelled & refunded (${order.order_no})`,
            order.id,
            nowIso
          );
        }

        const updatedOrder = db
          .prepare("SELECT * FROM orders WHERE id = ?")
          .get(order.id) as unknown as OrderRow;
        const updatedUser = getUserById(req.userId!)!;

        return {
          order: formatOrder(updatedOrder),
          user: formatUser(updatedUser),
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
