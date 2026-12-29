import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "./config.js";

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });

export const db = new DatabaseSync(config.databasePath);
db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    phone TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    password_hash TEXT,
    pin_hash TEXT,
    balance_paise INTEGER NOT NULL DEFAULT 0,
    frozen_paise INTEGER NOT NULL DEFAULT 0,
    points INTEGER NOT NULL DEFAULT 0,
    invite_code TEXT UNIQUE NOT NULL,
    referred_by_user_id TEXT,
    referred_by_code TEXT,
    newcomer_reward_claimed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id);

  CREATE TABLE IF NOT EXISTS otp_codes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL,
    purpose TEXT NOT NULL,
    code_hash TEXT NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0,
    expires_at TEXT NOT NULL,
    consumed INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_otp_phone_purpose ON otp_codes(phone, purpose, id DESC);

  CREATE TABLE IF NOT EXISTS wallets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    provider TEXT NOT NULL,
    label TEXT NOT NULL,
    identifier TEXT NOT NULL,
    holder_name TEXT NOT NULL,
    ifsc TEXT,
    is_default INTEGER NOT NULL DEFAULT 0,
    enabled INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_wallets_user_id ON wallets(user_id);

  CREATE TABLE IF NOT EXISTS orders (
    id TEXT PRIMARY KEY,
    order_no TEXT UNIQUE NOT NULL,
    user_id TEXT NOT NULL,
    type TEXT NOT NULL,
    method TEXT NOT NULL,
    amount_paise INTEGER NOT NULL,
    fee_paise INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL,
    reference_utr TEXT,
    wallet_id TEXT,
    wallet_label TEXT,
    wallet_identifier TEXT,
    note TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    settled_at TEXT,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS ledger_entries (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    kind TEXT NOT NULL,
    delta_points INTEGER NOT NULL DEFAULT 0,
    delta_paise INTEGER NOT NULL DEFAULT 0,
    title TEXT NOT NULL,
    order_id TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_ledger_user_created ON ledger_entries(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS tasks (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    reward_points INTEGER NOT NULL,
    bonus_paise INTEGER NOT NULL DEFAULT 0,
    action_type TEXT NOT NULL,
    target_count INTEGER NOT NULL,
    sort_order INTEGER NOT NULL
  );

  CREATE TABLE IF NOT EXISTS task_claims (
    user_id TEXT NOT NULL,
    task_id TEXT NOT NULL,
    claimed_at TEXT NOT NULL,
    PRIMARY KEY (user_id, task_id),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (task_id) REFERENCES tasks(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS notices (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS messages (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    category TEXT NOT NULL,
    is_read INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_messages_user_created ON messages(user_id, created_at DESC);

  CREATE TABLE IF NOT EXISTS support_tickets (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    subject TEXT NOT NULL,
    category TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'open',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS crypto_tx_claims (
    tx_hash TEXT PRIMARY KEY,
    network TEXT NOT NULL,
    order_id TEXT NOT NULL,
    user_id TEXT NOT NULL,
    verified_amount TEXT NOT NULL,
    token_symbol TEXT NOT NULL,
    explorer_url TEXT NOT NULL,
    credited_paise INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_crypto_claims_user ON crypto_tx_claims(user_id, created_at DESC);
`);

function seedInitialData(): void {
  const seedTasks = [
    {
      id: "add_wallet",
      title: "Add a payout account",
      description:
        "Link a UPI ID, bank account, or mobile wallet to enable payouts.",
      reward_points: 50,
      bonus_paise: 0,
      action_type: "add_wallet",
      target_count: 1,
      sort_order: 1,
    },
    {
      id: "first_deposit",
      title: "Complete first deposit",
      description:
        "Submit a deposit with UTR and settle it to unlock a ₹50 bonus.",
      reward_points: 100,
      bonus_paise: 5000,
      action_type: "first_deposit",
      target_count: 1,
      sort_order: 2,
    },
    {
      id: "set_pin",
      title: "Enable 6-digit security PIN",
      description:
        "Protect payout requests with a 6-digit PIN in your security settings.",
      reward_points: 75,
      bonus_paise: 0,
      action_type: "set_pin",
      target_count: 1,
      sort_order: 3,
    },
    {
      id: "invite_friend",
      title: "Invite 1 friend with your code",
      description:
        "Share your invite code and earn points when a friend registers.",
      reward_points: 150,
      bonus_paise: 0,
      action_type: "invite_friend",
      target_count: 1,
      sort_order: 4,
    },
  ];

  const insertTask = db.prepare(`
    INSERT INTO tasks (id, title, description, reward_points, bonus_paise, action_type, target_count, sort_order)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      title = excluded.title,
      description = excluded.description,
      reward_points = excluded.reward_points,
      bonus_paise = excluded.bonus_paise,
      action_type = excluded.action_type,
      target_count = excluded.target_count,
      sort_order = excluded.sort_order
  `);

  for (const task of seedTasks) {
    insertTask.run(
      task.id,
      task.title,
      task.description,
      task.reward_points,
      task.bonus_paise,
      task.action_type,
      task.target_count,
      task.sort_order
    );
  }

  const now = new Date().toISOString();
  const seedNotices = [
    {
      id: "notice_welcome",
      title: "Welcome to PayShakti",
      body: "Manage your wallet, orders, payout accounts, referrals, and reward points all in one place.",
      category: "system",
      created_at: now,
    },
    {
      id: "notice_otp_security",
      title: "Keep Your OTP & 6-Digit PIN Private",
      body: "Never share your 6-digit OTP or payout security PIN with anyone. PayShakti support will never ask for your credentials.",
      category: "security",
      created_at: now,
    },
    {
      id: "notice_rewards_program",
      title: "Earn Points on Tasks & Referrals",
      body: "Claim your ₹100 newcomer welcome credit, complete starter tasks, and grow your referral tier up to 0.75% commission.",
      category: "rewards",
      created_at: now,
    },
  ];

  const insertNotice = db.prepare(`
    INSERT OR IGNORE INTO notices (id, title, body, category, created_at)
    VALUES (?, ?, ?, ?, ?)
  `);

  // Remove legacy sandbox mode notice from existing databases
  db.prepare("DELETE FROM notices WHERE id = 'notice_sandbox_mode'").run();

  for (const notice of seedNotices) {
    insertNotice.run(
      notice.id,
      notice.title,
      notice.body,
      notice.category,
      notice.created_at
    );
  }
}

seedInitialData();

export interface UserRow {
  id: string;
  phone: string;
  name: string;
  password_hash: string | null;
  pin_hash: string | null;
  balance_paise: number;
  frozen_paise: number;
  points: number;
  invite_code: string;
  referred_by_user_id: string | null;
  referred_by_code: string | null;
  newcomer_reward_claimed: number;
  created_at: string;
}

export interface FormattedUser {
  id: string;
  phone: string;
  name: string;
  avatarInitials: string;
  balancePaise: number;
  frozenPaise: number;
  points: number;
  inviteCode: string;
  referredByCode: string | null;
  hasPin: boolean;
  tierLevel: number;
  commissionRate: number;
  newcomerRewardClaimed: boolean;
  createdAt: string;
}

export const TIERS = [
  { level: 1, minReferrals: 0, commissionRate: 0.2, label: "Starter" },
  { level: 2, minReferrals: 3, commissionRate: 0.35, label: "Silver" },
  { level: 3, minReferrals: 10, commissionRate: 0.5, label: "Gold" },
  { level: 4, minReferrals: 25, commissionRate: 0.75, label: "Platinum" },
] as const;

export function getTierForReferralCount(referralCount: number): {
  tierLevel: number;
  commissionRate: number;
} {
  let tierLevel = 1;
  let commissionRate = 0.2;
  for (const tier of TIERS) {
    if (referralCount >= tier.minReferrals) {
      tierLevel = tier.level;
      commissionRate = tier.commissionRate;
    }
  }
  return { tierLevel, commissionRate };
}

function computeAvatarInitials(name: string): string {
  const words = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return "PS";
  if (words.length === 1) {
    return words[0].slice(0, 2).toUpperCase();
  }
  return `${words[0][0]}${words[1][0]}`.toUpperCase();
}

export function formatUser(row: UserRow): FormattedUser {
  const countRow = db
    .prepare(
      "SELECT COUNT(*) AS cnt FROM users WHERE referred_by_user_id = ?"
    )
    .get(row.id) as { cnt: number } | undefined;

  const referralCount = Number(countRow?.cnt ?? 0);
  const { tierLevel, commissionRate } = getTierForReferralCount(referralCount);

  return {
    id: row.id,
    phone: row.phone,
    name: row.name,
    avatarInitials: computeAvatarInitials(row.name),
    balancePaise: Number(row.balance_paise),
    frozenPaise: Number(row.frozen_paise),
    points: Number(row.points),
    inviteCode: row.invite_code,
    referredByCode: row.referred_by_code,
    hasPin: Boolean(row.pin_hash),
    tierLevel,
    commissionRate,
    newcomerRewardClaimed: Boolean(row.newcomer_reward_claimed),
    createdAt: row.created_at,
  };
}

export function getUserById(userId: string): UserRow | undefined {
  return db
    .prepare("SELECT * FROM users WHERE id = ?")
    .get(userId) as UserRow | undefined;
}

export function createUserMessage(
  userId: string,
  title: string,
  body: string,
  category = "system"
): void {
  db.prepare(
    `INSERT INTO messages (id, user_id, title, body, category, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`
  ).run(randomUUID(), userId, title, body, category, new Date().toISOString());
}

let txDepth = 0;

export function runInTransaction<T>(fn: () => T): T {
  const depth = txDepth;
  const savepoint = `sp_${depth}`;
  if (depth === 0) {
    db.exec("BEGIN IMMEDIATE");
  } else {
    db.exec(`SAVEPOINT ${savepoint}`);
  }
  txDepth += 1;
  try {
    const result = fn();
    if (depth === 0) {
      db.exec("COMMIT");
    } else {
      db.exec(`RELEASE SAVEPOINT ${savepoint}`);
    }
    return result;
  } catch (err) {
    try {
      if (depth === 0) {
        db.exec("ROLLBACK");
      } else {
        db.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        db.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
    } catch {
      // Ignore rollback cleanup failure so original error propagates.
    }
    throw err;
  } finally {
    txDepth -= 1;
  }
}
