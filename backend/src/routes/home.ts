import { randomUUID } from "node:crypto";
import { Router, type NextFunction, type Request, type Response } from "express";
import {
  createUserMessage,
  db,
  formatUser,
  getUserById,
  runInTransaction,
  type UserRow,
} from "../db.js";
import { requireAuth } from "../middleware/auth.js";
import { HttpError } from "../security.js";
import { formatOrder, type OrderRow } from "./orders.js";

interface TaskRow {
  id: string;
  title: string;
  description: string;
  reward_points: number;
  bonus_paise: number;
  action_type: string;
  target_count: number;
  sort_order: number;
}

interface NoticeRow {
  id: string;
  title: string;
  body: string;
  category: string;
  created_at: string;
}

function getTaskProgressCount(user: UserRow, actionType: string): number {
  switch (actionType) {
    case "add_wallet": {
      const row = db
        .prepare("SELECT COUNT(*) AS cnt FROM wallets WHERE user_id = ?")
        .get(user.id) as { cnt: number } | undefined;
      return Number(row?.cnt ?? 0);
    }
    case "first_deposit": {
      const row = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM orders WHERE user_id = ? AND type = 'deposit' AND status = 'completed'"
        )
        .get(user.id) as { cnt: number } | undefined;
      return Number(row?.cnt ?? 0);
    }
    case "set_pin":
      return user.pin_hash ? 1 : 0;
    case "invite_friend": {
      const row = db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM users WHERE referred_by_user_id = ?"
        )
        .get(user.id) as { cnt: number } | undefined;
      return Number(row?.cnt ?? 0);
    }
    default:
      return 0;
  }
}

export const homeRouter = Router();
homeRouter.use(requireAuth);

homeRouter.get(
  "/summary",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const user = getUserById(req.userId!);
      if (!user) {
        throw new HttpError(404, "User not found");
      }

      const todayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;

      const todayVolumeRow = db
        .prepare(
          `SELECT COALESCE(SUM(amount_paise), 0) AS total
           FROM orders
           WHERE user_id = ? AND status = 'completed'
             AND COALESCE(settled_at, created_at) >= ?`
        )
        .get(user.id, todayStart) as { total: number } | undefined;

      const todayRewardsRow = db
        .prepare(
          `SELECT COALESCE(SUM(delta_points), 0) AS total
           FROM ledger_entries
           WHERE user_id = ? AND delta_points > 0 AND created_at >= ?`
        )
        .get(user.id, todayStart) as { total: number } | undefined;

      const pendingRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM orders
           WHERE user_id = ? AND status IN ('pending', 'submitted')`
        )
        .get(user.id) as { cnt: number } | undefined;

      const completedRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM orders
           WHERE user_id = ? AND status = 'completed'`
        )
        .get(user.id) as { cnt: number } | undefined;

      const activeWalletsRow = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM wallets
           WHERE user_id = ? AND enabled = 1`
        )
        .get(user.id) as { cnt: number } | undefined;

      const notices = db
        .prepare("SELECT * FROM notices ORDER BY created_at DESC")
        .all() as unknown as NoticeRow[];

      const taskRows = db
        .prepare("SELECT * FROM tasks ORDER BY sort_order ASC")
        .all() as unknown as TaskRow[];

      const claimedRows = db
        .prepare("SELECT task_id FROM task_claims WHERE user_id = ?")
        .all(user.id) as unknown as Array<{ task_id: string }>;
      const claimedSet = new Set(claimedRows.map((row) => row.task_id));

      const tasks = taskRows.map((task) => {
        const rawProgress = getTaskProgressCount(user, task.action_type);
        const progress = Math.min(rawProgress, task.target_count);
        return {
          id: task.id,
          title: task.title,
          description: task.description,
          rewardPoints: Number(task.reward_points),
          bonusPaise: Number(task.bonus_paise),
          rewardPaise: Number(task.bonus_paise),
          actionType: task.action_type,
          targetCount: Number(task.target_count),
          target: Number(task.target_count),
          progress,
          completed: rawProgress >= task.target_count,
          claimed: claimedSet.has(task.id),
        };
      });

      const recentOrderRows = db
        .prepare(
          "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 5"
        )
        .all(user.id) as unknown as OrderRow[];

      res.json({
        user: formatUser(user),
        newcomerReward: {
          eligible: !user.newcomer_reward_claimed,
          claimed: Boolean(user.newcomer_reward_claimed),
          amountPaise: 10000,
          points: 100,
        },
        stats: {
          todayVolumePaise: Number(todayVolumeRow?.total ?? 0),
          todayRewardsPoints: Number(todayRewardsRow?.total ?? 0),
          pendingOrders: Number(pendingRow?.cnt ?? 0),
          completedOrders: Number(completedRow?.cnt ?? 0),
          activeWallets: Number(activeWalletsRow?.cnt ?? 0),
        },
        notices: notices.map((n) => ({
          id: n.id,
          title: n.title,
          body: n.body,
          content: n.body,
          category: n.category,
          createdAt: n.created_at,
        })),
        tasks,
        recentOrders: recentOrderRows.map(formatOrder),
      });
    } catch (err) {
      next(err);
    }
  }
);

homeRouter.post(
  "/tasks/:taskId/claim",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const taskId = String(req.params.taskId || "").trim();
      const result = runInTransaction(() => {
        const user = getUserById(req.userId!);
        if (!user) {
          throw new HttpError(404, "User not found");
        }

        const task = db
          .prepare("SELECT * FROM tasks WHERE id = ?")
          .get(taskId) as TaskRow | undefined;
        if (!task) {
          throw new HttpError(404, "Task not found");
        }

        const existingClaim = db
          .prepare(
            "SELECT task_id FROM task_claims WHERE user_id = ? AND task_id = ?"
          )
          .get(user.id, task.id) as { task_id: string } | undefined;
        if (existingClaim) {
          throw new HttpError(409, "Task reward already claimed");
        }

        const progress = getTaskProgressCount(user, task.action_type);
        if (progress < task.target_count) {
          throw new HttpError(
            400,
            "Complete the task requirements before claiming this reward."
          );
        }

        const nowIso = new Date().toISOString();
        db.prepare(
          "INSERT INTO task_claims (user_id, task_id, claimed_at) VALUES (?, ?, ?)"
        ).run(user.id, task.id, nowIso);

        db.prepare(
          "UPDATE users SET points = points + ?, balance_paise = balance_paise + ? WHERE id = ?"
        ).run(task.reward_points, task.bonus_paise, user.id);

        db.prepare(
          `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
           VALUES (?, ?, 'task_reward', ?, ?, ?, NULL, ?)`
        ).run(
          randomUUID(),
          user.id,
          task.reward_points,
          task.bonus_paise,
          `Task reward: ${task.title}`,
          nowIso
        );

        const bonusText =
          task.bonus_paise > 0
            ? ` and ₹${(task.bonus_paise / 100).toFixed(0)} sandbox credit`
            : "";
        createUserMessage(
          user.id,
          "Task Reward Claimed",
          `You claimed "${task.title}" and received +${task.reward_points} points${bonusText}.`,
          "reward"
        );

        const updatedUser = getUserById(user.id)!;
        const formattedUser = formatUser(updatedUser);
        return {
          ok: true,
          rewardPoints: Number(task.reward_points),
          pointsAwarded: Number(task.reward_points),
          bonusPaise: Number(task.bonus_paise),
          rewardPaise: Number(task.bonus_paise),
          balancePaise: formattedUser.balancePaise,
          points: formattedUser.points,
          user: formattedUser,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);

homeRouter.post(
  "/newcomer-reward/claim",
  (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = runInTransaction(() => {
        const userId = req.userId!;
        const bonusPaise = 10000;
        const rewardPoints = 100;

        const update = db
          .prepare(
            `UPDATE users
             SET newcomer_reward_claimed = 1,
                 balance_paise = balance_paise + ?,
                 points = points + ?
             WHERE id = ? AND newcomer_reward_claimed = 0`
          )
          .run(bonusPaise, rewardPoints, userId);

        if (update.changes === 0) {
          throw new HttpError(409, "Newcomer reward has already been claimed");
        }

        const nowIso = new Date().toISOString();
        db.prepare(
          `INSERT INTO ledger_entries (id, user_id, kind, delta_points, delta_paise, title, order_id, created_at)
           VALUES (?, ?, 'newcomer_reward', ?, ?, 'Newcomer Welcome Reward', NULL, ?)`
        ).run(randomUUID(), userId, rewardPoints, bonusPaise, nowIso);

        createUserMessage(
          userId,
          "Newcomer Reward Credited",
          "₹100.00 sandbox balance and +100 reward points have been added to your account.",
          "reward"
        );

        const updatedUser = getUserById(userId);
        if (!updatedUser) {
          throw new HttpError(404, "User not found");
        }

        const formattedUser = formatUser(updatedUser);
        return {
          ok: true,
          bonusPaise,
          rewardPoints,
          pointsAwarded: rewardPoints,
          balancePaise: formattedUser.balancePaise,
          points: formattedUser.points,
          user: formattedUser,
        };
      });

      res.json(result);
    } catch (err) {
      next(err);
    }
  }
);
