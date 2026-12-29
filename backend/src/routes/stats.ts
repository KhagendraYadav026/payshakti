import { Router, type NextFunction, type Request, type Response } from "express";
import { db, getTierForReferralCount, getUserById, TIERS } from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../security.js";

function maskPhone(phone: string): string {
  const digits = phone.replace(/\s+/g, "");
  if (digits.startsWith("+91") && digits.length === 13) {
    return `+91 ${digits.slice(3, 5)}****${digits.slice(-4)}`;
  }
  if (digits.length > 6) {
    return `${digits.slice(0, 4)}****${digits.slice(-3)}`;
  }
  return "****";
}

interface OrderStatsRow {
  type: "deposit" | "payout";
  status: "pending" | "submitted" | "completed" | "cancelled";
  amount_paise: number;
  created_at: string;
}

interface TeamMemberRow {
  id: string;
  name: string;
  phone: string;
  points: number;
  created_at: string;
  completed_orders: number;
}

export const statsRouter = Router();
statsRouter.use(requireAuth);

statsRouter.get("/stats", (req: Request, res: Response) => {
  const days = req.query.days === "30" ? 30 : 7;
  const userId = req.userId!;

  const todayUtc = new Date();
  todayUtc.setUTCHours(0, 0, 0, 0);

  const dateKeys: string[] = [];
  const seriesMap = new Map<
    string,
    { date: string; depositPaise: number; payoutPaise: number; count: number }
  >();

  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(todayUtc.getTime() - offset * 24 * 60 * 60 * 1000);
    const key = d.toISOString().slice(0, 10);
    dateKeys.push(key);
    seriesMap.set(key, {
      date: key,
      depositPaise: 0,
      payoutPaise: 0,
      count: 0,
    });
  }

  const windowStartIso = `${dateKeys[0]}T00:00:00.000Z`;

  const orderRows = db
    .prepare(
      `SELECT type, status, amount_paise, created_at
       FROM orders
       WHERE user_id = ? AND created_at >= ?
       ORDER BY created_at ASC`
    )
    .all(userId, windowStartIso) as unknown as OrderStatsRow[];

  let depositPaise = 0;
  let payoutPaise = 0;
  let completedCount = 0;
  let pendingCount = 0;
  let cancelledCount = 0;

  for (const row of orderRows) {
    const amount = Number(row.amount_paise);
    const dayKey = row.created_at.slice(0, 10);
    const bucket = seriesMap.get(dayKey);

    if (bucket) {
      bucket.count += 1;
    }

    if (row.status === "completed") {
      completedCount += 1;
      if (row.type === "deposit") {
        depositPaise += amount;
        if (bucket) bucket.depositPaise += amount;
      } else {
        payoutPaise += amount;
        if (bucket) bucket.payoutPaise += amount;
      }
    } else if (row.status === "pending" || row.status === "submitted") {
      pendingCount += 1;
    } else if (row.status === "cancelled") {
      cancelledCount += 1;
    }
  }

  const pointsRow = db
    .prepare(
      `SELECT COALESCE(SUM(delta_points), 0) AS total
       FROM ledger_entries
       WHERE user_id = ? AND delta_points > 0 AND created_at >= ?`
    )
    .get(userId, windowStartIso) as { total: number } | undefined;

  const totalOrders = completedCount + pendingCount + cancelledCount;
  const completionRate =
    totalOrders > 0
      ? Math.round((completedCount / totalOrders) * 1000) / 10
      : 0;

  res.json({
    days,
    totals: {
      depositPaise,
      payoutPaise,
      volumePaise: depositPaise + payoutPaise,
      pointsEarned: Number(pointsRow?.total ?? 0),
      completedCount,
      pendingCount,
      cancelledCount,
      completionRate,
    },
    series: dateKeys.map((key) => seriesMap.get(key)!),
  });
});

statsRouter.get(
  "/team",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      const memberRows = db
        .prepare(
          `SELECT u.id, u.name, u.phone, u.points, u.created_at,
                  (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id AND o.status = 'completed') AS completed_orders
           FROM users u
           WHERE u.referred_by_user_id = ?
           ORDER BY u.created_at DESC`
        )
        .all(user.id) as unknown as TeamMemberRow[];

      const bonusRow = db
        .prepare(
          `SELECT COALESCE(SUM(delta_points), 0) AS total
           FROM ledger_entries
           WHERE user_id = ? AND kind = 'referral_bonus'`
        )
        .get(user.id) as { total: number } | undefined;

      const totalMembers = memberRows.length;
      const activeMembers = memberRows.filter(
        (m) => Number(m.completed_orders) > 0 || Number(m.points) > 0
      ).length;
      const { tierLevel, commissionRate } =
        getTierForReferralCount(totalMembers);

      res.json({
        inviteCode: user.invite_code,
        inviteLink: `/?invite=${encodeURIComponent(user.invite_code)}`,
        tierLevel,
        commissionRate,
        tiers: TIERS,
        summary: {
          totalMembers,
          activeMembers,
          totalBonusPoints: Number(bonusRow?.total ?? 0),
        },
        members: memberRows.map((m) => ({
          id: m.id,
          name: m.name,
          maskedPhone: maskPhone(m.phone),
          completedOrders: Number(m.completed_orders),
          joinedAt: m.created_at,
        })),
      });
    } catch (err) {
      next(err);
    }
  }
);
