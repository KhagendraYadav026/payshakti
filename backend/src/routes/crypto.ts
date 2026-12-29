import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { config } from "../config.js";
import {
  createUserMessage,
  db,
  formatUser,
  getUserById,
  runInTransaction,
} from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { generateOrderNo, HttpError } from "../security.js";
import {
  getCryptoNetworks,
  verifyOnChainTx,
  type CryptoNetworkId,
} from "../services/crypto.js";

const verifySchema = z.object({
  network: z.enum(["polygon", "bsc", "trc20"]),
  txHash: z.string().trim().min(20).max(128),
  creditedInrOverride: z.number().positive().max(1000000).optional(),
});

interface CryptoClaimRow {
  tx_hash: string;
  network: CryptoNetworkId;
  order_id: string;
  user_id: string;
  verified_amount: string;
  token_symbol: string;
  explorer_url: string;
  credited_paise: number;
  created_at: string;
}

export const cryptoRouter = Router();
cryptoRouter.use(requireAuth);

cryptoRouter.get("/config", (_req: Request, res: Response) => {
  res.json({
    mode: config.cryptoMode,
    inrRate: config.cryptoInrRate,
    networks: getCryptoNetworks(),
  });
});

cryptoRouter.get("/claims", (req: Request, res: Response) => {
  const rows = db
    .prepare(
      `SELECT * FROM crypto_tx_claims
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all(req.userId!) as unknown as CryptoClaimRow[];

  res.json({
    claims: rows.map((r) => ({
      txHash: r.tx_hash,
      network: r.network,
      orderId: r.order_id,
      verifiedAmount: r.verified_amount,
      tokenSymbol: r.token_symbol,
      explorerUrl: r.explorer_url,
      creditedPaise: Number(r.credited_paise),
      createdAt: r.created_at,
    })),
  });
});

cryptoRouter.post(
  "/verify",
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const parsed = verifySchema.parse(req.body);
      const normalizedHash = parsed.txHash.toLowerCase();

      // Replay check before hitting RPC
      const existing = db
        .prepare("SELECT tx_hash FROM crypto_tx_claims WHERE tx_hash = ?")
        .get(normalizedHash) as { tx_hash: string } | undefined;
      if (existing) {
        throw new HttpError(
          409,
          "This transaction hash has already been verified and credited."
        );
      }

      let verified;
      try {
        verified = await verifyOnChainTx(parsed.network, parsed.txHash);
      } catch (err) {
        throw new HttpError(
          400,
          err instanceof Error ? err.message : "On-chain verification failed"
        );
      }

      const amountNum = Number.parseFloat(verified.amountFormatted);
      const inrRate = config.cryptoInrRate;
      const computedPaise = Math.max(
        100,
        Math.round((Number.isFinite(amountNum) && amountNum > 0 ? amountNum : 1) * inrRate * 100)
      );

      const result = runInTransaction(() => {
        const dup = db
          .prepare("SELECT tx_hash FROM crypto_tx_claims WHERE tx_hash = ?")
          .get(normalizedHash) as { tx_hash: string } | undefined;
        if (dup) {
          throw new HttpError(
            409,
            "This transaction hash has already been verified and credited."
          );
        }

        const nowIso = new Date().toISOString();
        const orderId = randomUUID();
        const orderNo = generateOrderNo("deposit");

        db.prepare(
          `INSERT INTO orders (
             id, order_no, user_id, type, method, amount_paise, fee_paise,
             status, reference_utr, wallet_id, wallet_label, wallet_identifier,
             note, created_at, updated_at, settled_at
           ) VALUES (?, ?, ?, 'deposit', 'wallet', ?, 0, 'completed', ?, NULL, ?, ?, ?, ?, ?, ?)`
        ).run(
          orderId,
          orderNo,
          req.userId!,
          computedPaise,
          verified.txHash,
          `Crypto (${verified.network.toUpperCase()})`,
          verified.to,
          `Verified ${verified.amountFormatted} ${verified.tokenSymbol} on-chain (${verified.confirmations} conf)`,
          nowIso,
          nowIso,
          nowIso
        );

        db.prepare(
          `INSERT INTO crypto_tx_claims (
             tx_hash, network, order_id, user_id, verified_amount, token_symbol,
             explorer_url, credited_paise, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          normalizedHash,
          verified.network,
          orderId,
          req.userId!,
          verified.amountFormatted,
          verified.tokenSymbol,
          verified.explorerUrl,
          computedPaise,
          nowIso
        );

        const rewardPoints = Math.max(10, Math.floor(computedPaise / 10000));
        db.prepare(
          `UPDATE users
           SET balance_paise = balance_paise + ?,
               points = points + ?
           WHERE id = ?`
        ).run(computedPaise, rewardPoints, req.userId!);

        db.prepare(
          `INSERT INTO ledger_entries (
             id, user_id, kind, delta_points, delta_paise, title, order_id, created_at
           ) VALUES (?, ?, 'crypto_deposit', ?, ?, ?, ?, ?)`
        ).run(
          randomUUID(),
          req.userId!,
          rewardPoints,
          computedPaise,
          `Crypto deposit verified (${verified.amountFormatted} ${verified.tokenSymbol})`,
          orderId,
          nowIso
        );

        createUserMessage(
          req.userId!,
          "Crypto Deposit Verified",
          `Verified ${verified.amountFormatted} ${verified.tokenSymbol} on ${verified.network.toUpperCase()} (${verified.confirmations} confirmations). Credited ₹${(
            computedPaise / 100
          ).toFixed(2)} and +${rewardPoints} points.`,
          "order"
        );

        const updatedUser = getUserById(req.userId!)!;
        return {
          ok: true,
          orderNo,
          creditedPaise: computedPaise,
          rewardPoints,
          verification: verified,
          user: formatUser(updatedUser),
        };
      });

      res.status(201).json(result);
    } catch (err) {
      next(err);
    }
  }
);
