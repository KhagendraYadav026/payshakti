import { db, formatUser, getTierForReferralCount, getUserById } from "../db.js";

function formatINR(paise: number): string {
  const safe = Number.isFinite(paise) ? paise : 0;
  return `₹${(safe / 100).toLocaleString("en-IN", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export interface RiskInsight {
  score: number;
  level: "low" | "medium" | "high";
  factors: string[];
  analyzedOrders: number;
}

export interface OrderSummaryRow {
  order_no: string;
  type: "deposit" | "payout";
  method: string;
  amount_paise: number;
  status: string;
  created_at: string;
}

export function toolGetBalance(userId: string) {
  const row = getUserById(userId);
  if (!row) return null;
  const u = formatUser(row);
  return {
    name: u.name,
    balancePaise: u.balancePaise,
    balanceFormatted: formatINR(u.balancePaise),
    frozenPaise: u.frozenPaise,
    frozenFormatted: formatINR(u.frozenPaise),
    points: u.points,
    hasPin: u.hasPin,
    tierLevel: u.tierLevel,
    commissionRate: u.commissionRate,
    newcomerRewardClaimed: u.newcomerRewardClaimed,
  };
}

export function toolGetRecentOrders(
  userId: string,
  options: { limit?: number; status?: string; type?: string } = {}
) {
  const limit = Math.min(Math.max(options.limit ?? 5, 1), 10);
  const conditions = ["user_id = ?"];
  const params: Array<string | number> = [userId];

  if (options.status && ["pending", "submitted", "completed", "cancelled"].includes(options.status)) {
    conditions.push("status = ?");
    params.push(options.status);
  }
  if (options.type && ["deposit", "payout"].includes(options.type)) {
    conditions.push("type = ?");
    params.push(options.type);
  }

  params.push(limit);
  const rows = db
    .prepare(
      `SELECT order_no, type, method, amount_paise, status, created_at
       FROM orders
       WHERE ${conditions.join(" AND ")}
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(...params) as unknown as OrderSummaryRow[];

  return rows.map((r) => ({
    orderNo: r.order_no,
    type: r.type,
    method: r.method,
    amountPaise: Number(r.amount_paise),
    amountFormatted: formatINR(Number(r.amount_paise)),
    status: r.status,
    createdAt: r.created_at,
  }));
}

export function toolGetStats(userId: string, days: 7 | 30 = 7) {
  const start = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const rows = db
    .prepare(
      `SELECT type, status, amount_paise
       FROM orders
       WHERE user_id = ? AND created_at >= ?`
    )
    .all(userId, start) as unknown as Array<{
    type: "deposit" | "payout";
    status: string;
    amount_paise: number;
  }>;

  let depositPaise = 0;
  let payoutPaise = 0;
  let completed = 0;
  let pending = 0;
  let cancelled = 0;

  for (const r of rows) {
    const amt = Number(r.amount_paise);
    if (r.status === "completed") {
      completed += 1;
      if (r.type === "deposit") depositPaise += amt;
      else payoutPaise += amt;
    } else if (r.status === "pending" || r.status === "submitted") {
      pending += 1;
    } else if (r.status === "cancelled") {
      cancelled += 1;
    }
  }

  const total = completed + pending + cancelled;
  return {
    days,
    depositFormatted: formatINR(depositPaise),
    payoutFormatted: formatINR(payoutPaise),
    totalVolumeFormatted: formatINR(depositPaise + payoutPaise),
    completedCount: completed,
    pendingCount: pending,
    cancelledCount: cancelled,
    completionRate: total > 0 ? Math.round((completed / total) * 1000) / 10 : 0,
  };
}

export function toolGetWallets(userId: string) {
  const rows = db
    .prepare(
      `SELECT type, provider, label, is_default, enabled
       FROM wallets
       WHERE user_id = ?
       ORDER BY is_default DESC, created_at DESC`
    )
    .all(userId) as unknown as Array<{
    type: string;
    provider: string;
    label: string;
    is_default: number;
    enabled: number;
  }>;

  return {
    count: rows.length,
    wallets: rows.map((w) => ({
      type: w.type,
      provider: w.provider,
      label: w.label,
      isDefault: Boolean(w.is_default),
      enabled: Boolean(w.enabled),
    })),
  };
}

export function toolGetTeamSummary(userId: string) {
  const user = getUserById(userId);
  if (!user) return null;

  const countRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM users WHERE referred_by_user_id = ?")
    .get(userId) as { cnt: number } | undefined;
  const bonusRow = db
    .prepare(
      "SELECT COALESCE(SUM(delta_points), 0) AS total FROM ledger_entries WHERE user_id = ? AND kind = 'referral_bonus'"
    )
    .get(userId) as { total: number } | undefined;

  const totalMembers = Number(countRow?.cnt ?? 0);
  const { tierLevel, commissionRate } = getTierForReferralCount(totalMembers);
  return {
    inviteCode: user.invite_code,
    totalMembers,
    tierLevel,
    commissionRate,
    bonusPointsEarned: Number(bonusRow?.total ?? 0),
  };
}

export function toolGetTasksProgress(userId: string) {
  const user = getUserById(userId);
  if (!user) return null;

  const tasks = db
    .prepare("SELECT id, title, reward_points, bonus_paise, action_type, target_count FROM tasks ORDER BY sort_order ASC")
    .all() as unknown as Array<{
    id: string;
    title: string;
    reward_points: number;
    bonus_paise: number;
    action_type: string;
    target_count: number;
  }>;
  const claims = db
    .prepare("SELECT task_id FROM task_claims WHERE user_id = ?")
    .all(userId) as unknown as Array<{ task_id: string }>;
  const claimedSet = new Set(claims.map((c) => c.task_id));

  const walletCnt = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM wallets WHERE user_id = ?")
        .get(userId) as { cnt: number }
    ).cnt
  );
  const depCnt = Number(
    (
      db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ? AND type = 'deposit' AND status = 'completed'"
        )
        .get(userId) as { cnt: number }
    ).cnt
  );
  const refCnt = Number(
    (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE referred_by_user_id = ?")
        .get(userId) as { cnt: number }
    ).cnt
  );

  return tasks.map((t) => {
    let progress = 0;
    if (t.action_type === "add_wallet") progress = walletCnt;
    else if (t.action_type === "first_deposit") progress = depCnt;
    else if (t.action_type === "set_pin") progress = user.pin_hash ? 1 : 0;
    else if (t.action_type === "invite_friend") progress = refCnt;
    const completed = progress >= t.target_count;
    const claimed = claimedSet.has(t.id);
    return {
      title: t.title,
      rewardPoints: Number(t.reward_points),
      bonusFormatted: t.bonus_paise > 0 ? formatINR(Number(t.bonus_paise)) : null,
      status: claimed ? "claimed" : completed ? "ready_to_claim" : "in_progress",
    };
  });
}

export function toolComputeRiskInsights(userId: string): RiskInsight {
  const user = getUserById(userId);
  const orders = db
    .prepare(
      `SELECT type, status, amount_paise, created_at
       FROM orders
       WHERE user_id = ?
       ORDER BY created_at DESC
       LIMIT 30`
    )
    .all(userId) as unknown as Array<{
    type: "deposit" | "payout";
    status: string;
    amount_paise: number;
    created_at: string;
  }>;

  let score = 5;
  const factors: string[] = [];

  if (user && !user.pin_hash) {
    score += 22;
    factors.push("6-digit payout Security PIN is not enabled yet (+22).");
  }

  if (orders.length > 0) {
    const amounts = orders.map((o) => Number(o.amount_paise));
    const avg = amounts.reduce((a, b) => a + b, 0) / amounts.length;
    const max = Math.max(...amounts);
    if (orders.length >= 3 && max > avg * 2.5) {
      score += 25;
      factors.push(
        `Amount outlier detected: largest order (${formatINR(max)}) is over 2.5x your average (${formatINR(avg)}) (+25).`
      );
    }

    const tenMinAgo = Date.now() - 10 * 60 * 1000;
    const burstCount = orders.filter(
      (o) => new Date(o.created_at).getTime() >= tenMinAgo
    ).length;
    if (burstCount >= 3) {
      score += 25;
      factors.push(
        `Velocity spike: ${burstCount} orders created within the last 10 minutes (+25).`
      );
    }

    const cancelled = orders.filter((o) => o.status === "cancelled").length;
    if (orders.length >= 3 && cancelled / orders.length >= 0.4) {
      score += 18;
      factors.push(
        `Elevated cancellation rate: ${cancelled}/${orders.length} recent orders cancelled (+18).`
      );
    }
  }

  if (factors.length === 0) {
    factors.push("No unusual activity patterns detected across your recent orders.");
  }

  const clamped = Math.min(100, Math.max(0, score));
  const level: RiskInsight["level"] =
    clamped >= 60 ? "high" : clamped >= 30 ? "medium" : "low";

  return {
    score: clamped,
    level,
    factors,
    analyzedOrders: orders.length,
  };
}
