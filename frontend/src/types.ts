export type TabId = "home" | "payment" | "wallet" | "stats" | "my";

export type OtpPurpose = "login" | "register" | "forgot" | "reset";

export interface User {
  id: string;
  phone: string;
  name: string;
  balancePaise: number;
  frozenPaise: number;
  points: number;
  hasPin: boolean;
  inviteCode: string;
  referredByCode?: string | null;
  newcomerRewardClaimed: boolean;
  createdAt: string;
}

export interface Notice {
  id: string;
  title: string;
  content: string;
  category?: string;
  pinned?: boolean;
  createdAt: string;
}

export interface Task {
  id: string;
  title: string;
  description: string;
  rewardPoints: number;
  rewardPaise?: number;
  progress: number;
  target: number;
  completed: boolean;
  claimed: boolean;
}

export type OrderType = "deposit" | "payout";
export type OrderMethod = "upi" | "bank" | "wallet";
export type OrderStatus =
  | "pending"
  | "submitted"
  | "processing"
  | "completed"
  | "cancelled"
  | "failed";

export interface Order {
  id: string;
  orderNo?: string;
  type: OrderType;
  method: OrderMethod | string;
  amountPaise: number;
  feePaise?: number;
  status: OrderStatus;
  walletId?: string | null;
  walletLabel?: string | null;
  walletIdentifier?: string | null;
  walletProvider?: string | null;
  referenceUtr?: string | null;
  note?: string | null;
  createdAt: string;
  updatedAt?: string;
  completedAt?: string | null;
}

export type WalletType = "upi" | "bank" | "wallet";

export interface Wallet {
  id: string;
  type: WalletType;
  provider: string;
  label: string;
  identifier: string;
  holderName: string;
  ifsc?: string | null;
  isDefault: boolean;
  enabled: boolean;
  createdAt: string;
}

export interface HomeSummary {
  user: User;
  notices: Notice[];
  tasks: Task[];
  recentOrders: Order[];
  newcomerReward: {
    eligible: boolean;
    claimed: boolean;
    amountPaise: number;
    points: number;
  };
  unreadMessages?: number;
}

export interface StatsSeriesPoint {
  date: string;
  label?: string;
  depositPaise: number;
  payoutPaise: number;
  count?: number;
}

export interface StatsResponse {
  days: number;
  totals: {
    depositPaise: number;
    payoutPaise: number;
    netPaise: number;
    completedCount: number;
    pendingCount: number;
    cancelledCount?: number;
    totalOrders?: number;
  };
  series: StatsSeriesPoint[];
  byMethod?: Array<{
    method: string;
    amountPaise: number;
    count: number;
  }>;
}

export interface TeamMember {
  id: string;
  name: string;
  maskedPhone: string;
  joinedAt: string;
  totalVolumePaise?: number;
  rewardEarnedPoints?: number;
}

export interface TeamResponse {
  inviteCode: string;
  inviteLink?: string;
  summary: {
    totalMembers: number;
    activeMembers: number;
    totalRewardPoints: number;
    totalCommissionPaise?: number;
  };
  members: TeamMember[];
}

export interface LedgerEntry {
  id: string;
  kind: "credit" | "debit" | string;
  deltaPoints?: number;
  deltaPaise?: number;
  balanceAfter?: number;
  reason: string;
  createdAt: string;
}

export interface MessageItem {
  id: string;
  title: string;
  body: string;
  category?: string;
  isRead: boolean;
  createdAt: string;
}

export interface SupportTicket {
  id: string;
  subject: string;
  category: string;
  message: string;
  status: "open" | "in_progress" | "resolved" | "closed" | string;
  reply?: string | null;
  createdAt: string;
  updatedAt?: string;
}
