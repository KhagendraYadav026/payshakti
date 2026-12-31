import type {
  HomeSummary,
  LedgerEntry,
  MessageItem,
  Order,
  OrderMethod,
  OrderStatus,
  OrderType,
  OtpPurpose,
  StatsResponse,
  SupportTicket,
  TeamResponse,
  User,
  Wallet,
  WalletType,
} from "./types";

export const TOKEN_STORAGE_KEY = "payshakti_token";
export const API_BASE_STORAGE_KEY = "payshakti_api_base";
const DEFAULT_NATIVE_API_BASE = "https://payshakti.onrender.com";

function isCapacitorNative(): boolean {
  if (typeof window === "undefined") return false;
  const w = window as unknown as {
    Capacitor?: { isNativePlatform?: () => boolean };
  };
  if (typeof w.Capacitor?.isNativePlatform === "function") {
    return w.Capacitor.isNativePlatform();
  }
  return (
    window.location.protocol === "capacitor:" ||
    (window.location.hostname === "localhost" && window.location.port === "")
  );
}

export function getApiBase(): string {
  try {
    const saved = localStorage.getItem(API_BASE_STORAGE_KEY)?.trim();
    if (saved) return saved.replace(/\/+$/, "");
  } catch {
    // Ignore storage errors
  }
  if (isCapacitorNative()) {
    return DEFAULT_NATIVE_API_BASE;
  }
  return "";
}

export function setApiBase(url: string | null): void {
  try {
    const cleaned = (url ?? "").trim().replace(/\/+$/, "");
    if (cleaned) {
      localStorage.setItem(API_BASE_STORAGE_KEY, cleaned);
    } else {
      localStorage.removeItem(API_BASE_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export class ApiError extends Error {
  status: number;
  data?: unknown;

  constructor(status: number, message: string, data?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.data = data;
  }
}

export function getStoredToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export function formatINR(paise: number): string {
  const safePaise = Number.isFinite(paise) ? paise : 0;
  const rupees = safePaise / 100;
  const formatted = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(rupees));
  return safePaise < 0 ? `-${formatted}` : formatted;
}

export function formatDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(d);
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  requiresAuth = true
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has("Content-Type") && options.body !== undefined) {
    headers.set("Content-Type", "application/json");
  }

  if (requiresAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const apiBase = getApiBase();
  const url = path.startsWith("http") ? path : `${apiBase}${path}`;
  const res = await fetch(url, {
    ...options,
    headers,
  });

  const rawText = await res.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    if (parsed && typeof parsed === "object") {
      const obj = parsed as Record<string, unknown>;
      if (typeof obj.error === "string" && obj.error) {
        message = obj.error;
      } else if (typeof obj.message === "string" && obj.message) {
        message = obj.message;
      }
    } else if (typeof parsed === "string" && parsed.trim()) {
      message = parsed.trim();
    }
    throw new ApiError(res.status, message, parsed);
  }

  return parsed as T;
}

export interface RegisterPayload {
  phone: string;
  otp: string;
  password: string;
  name?: string;
  inviteCode?: string;
}

export interface CreateOrderPayload {
  type: OrderType;
  method: OrderMethod | string;
  amountPaise: number;
  walletId?: string;
  pin?: string;
  note?: string;
}

export interface AddWalletPayload {
  type: WalletType;
  provider: string;
  label: string;
  identifier: string;
  holderName: string;
  ifsc?: string;
  isDefault?: boolean;
}

export interface UpdateWalletPayload {
  label?: string;
  provider?: string;
  holderName?: string;
  ifsc?: string | null;
  isDefault?: boolean;
  enabled?: boolean;
}

export interface CreateSupportTicketPayload {
  subject: string;
  category: string;
  message: string;
}

export const api = {
  health() {
    return request<{
      ok: boolean;
      name: string;
      mode?: "sandbox" | "razorpay";
      paymentMode?: "sandbox" | "razorpay";
      paymentQrValue?: string;
      razorpayConfigured?: boolean;
      razorpayKeyId?: string | null;
      smsProvider?: string;
      otpChannel?: "dev" | "sms" | "whatsapp" | "email";
      env?: string;
      timestamp?: string;
    }>("/api/health", { method: "GET" }, false);
  },

  sendOtp(phone: string, purpose: OtpPurpose | string = "login", email?: string) {
    return request<{
      ok: boolean;
      devOtp?: string;
      provider?: string;
      channel?: "dev" | "sms" | "whatsapp" | "email";
      cooldownSeconds?: number;
      expiresInSeconds?: number;
      message?: string;
    }>(
      "/api/auth/send-otp",
      {
        method: "POST",
        body: JSON.stringify(email ? { phone, purpose, email } : { phone, purpose }),
      },
      false
    );
  },

  loginOtp(phone: string, otp: string) {
    return request<{ token: string; user: User }>(
      "/api/auth/login-otp",
      {
        method: "POST",
        body: JSON.stringify({ phone, otp }),
      },
      false
    );
  },

  register(payload: RegisterPayload) {
    return request<{ token: string; user: User }>(
      "/api/auth/register",
      {
        method: "POST",
        body: JSON.stringify(payload),
      },
      false
    );
  },

  login(phone: string, password: string) {
    return request<{ token: string; user: User }>(
      "/api/auth/login",
      {
        method: "POST",
        body: JSON.stringify({ phone, password }),
      },
      false
    );
  },

  forgotPassword(phone: string, otp: string, newPassword: string) {
    return request<{ ok: boolean; message?: string }>(
      "/api/auth/forgot-password",
      {
        method: "POST",
        body: JSON.stringify({ phone, otp, newPassword }),
      },
      false
    );
  },

  logout() {
    return request<{ ok: boolean }>("/api/auth/logout", {
      method: "POST",
    });
  },

  me() {
    return request<{ user: User; unreadMessages?: number }>("/api/auth/me", {
      method: "GET",
    });
  },

  getHomeSummary() {
    return request<HomeSummary>("/api/home/summary", { method: "GET" });
  },

  claimTask(taskId: string) {
    return request<{
      ok: boolean;
      user?: User;
      rewardPoints?: number;
      rewardPaise?: number;
      task?: HomeSummary["tasks"][number];
    }>(`/api/home/tasks/${encodeURIComponent(taskId)}/claim`, {
      method: "POST",
    });
  },

  claimNewcomerReward() {
    return request<{
      ok: boolean;
      balancePaise: number;
      points?: number;
      user?: User;
    }>("/api/home/newcomer-reward/claim", {
      method: "POST",
    });
  },

  getOrders(status?: OrderStatus | "all", type?: OrderType | "all") {
    const params = new URLSearchParams();
    if (status && status !== "all") params.set("status", status);
    if (type && type !== "all") params.set("type", type);
    const qs = params.toString();
    return request<{ orders: Order[] }>(`/api/orders${qs ? `?${qs}` : ""}`, {
      method: "GET",
    });
  },

  getOrder(id: string) {
    return request<{ order: Order }>(`/api/orders/${encodeURIComponent(id)}`, {
      method: "GET",
    });
  },

  createOrder(body: CreateOrderPayload) {
    return request<{ order: Order; user: User }>("/api/orders", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  submitOrder(id: string, referenceUtr: string, settleNow = true) {
    return request<{ order: Order; user: User }>(
      `/api/orders/${encodeURIComponent(id)}/submit`,
      {
        method: "POST",
        body: JSON.stringify({ referenceUtr, settleNow }),
      }
    );
  },

  cancelOrder(id: string) {
    return request<{ order: Order; user: User }>(
      `/api/orders/${encodeURIComponent(id)}/cancel`,
      {
        method: "POST",
      }
    );
  },

  createRazorpayOrder(id: string) {
    return request<{
      razorpayOrderId: string;
      amountPaise: number;
      currency: string;
      keyId: string;
      orderNo: string;
    }>(`/api/orders/${encodeURIComponent(id)}/razorpay-order`, {
      method: "POST",
    });
  },

  verifyRazorpayOrder(
    id: string,
    body: {
      razorpayOrderId: string;
      razorpayPaymentId: string;
      razorpaySignature: string;
    }
  ) {
    return request<{ order: Order; user: User }>(
      `/api/orders/${encodeURIComponent(id)}/verify-razorpay`,
      {
        method: "POST",
        body: JSON.stringify(body),
      }
    );
  },

  getWallets() {
    return request<{ wallets: Wallet[] }>("/api/wallets", { method: "GET" });
  },

  addWallet(body: AddWalletPayload) {
    return request<{ wallet: Wallet }>("/api/wallets", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  updateWallet(id: string, body: UpdateWalletPayload) {
    return request<{ wallet: Wallet }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: "PATCH",
      body: JSON.stringify(body),
    });
  },

  deleteWallet(id: string) {
    return request<{ ok: boolean }>(`/api/wallets/${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
  },

  getStats(days = 7) {
    return request<StatsResponse>(`/api/stats?days=${encodeURIComponent(String(days))}`, {
      method: "GET",
    });
  },

  getTeam() {
    return request<TeamResponse>("/api/team", { method: "GET" });
  },

  updateProfile(name: string) {
    return request<{ user: User }>("/api/user/profile", {
      method: "PATCH",
      body: JSON.stringify({ name }),
    });
  },

  setPin(pin: string, currentPin?: string) {
    return request<{ ok: boolean; user?: User }>("/api/user/pin/set", {
      method: "POST",
      body: JSON.stringify(currentPin ? { pin, currentPin } : { pin }),
    });
  },

  verifyPin(pin: string) {
    return request<{ valid: boolean }>("/api/user/pin/verify", {
      method: "POST",
      body: JSON.stringify({ pin }),
    });
  },

  getPoints() {
    return request<{ balancePoints: number; entries: LedgerEntry[] }>("/api/user/points", {
      method: "GET",
    });
  },

  getMessages() {
    return request<{ unreadCount: number; messages: MessageItem[] }>("/api/user/messages", {
      method: "GET",
    });
  },

  markMessageRead(id: string) {
    return request<{ ok: boolean; unreadCount?: number }>(
      `/api/user/messages/${encodeURIComponent(id)}/read`,
      { method: "POST" }
    );
  },

  markAllMessagesRead() {
    return request<{ ok: boolean }>("/api/user/messages/read-all", {
      method: "POST",
    });
  },

  getSupportTickets() {
    return request<{ tickets: SupportTicket[] }>("/api/user/support", {
      method: "GET",
    });
  },

  createSupportTicket(body: CreateSupportTicketPayload) {
    return request<{ ticket: SupportTicket }>("/api/user/support", {
      method: "POST",
      body: JSON.stringify(body),
    });
  },

  getCryptoConfig() {
    return request<{
      mode: "testnet" | "mainnet";
      inrRate: number;
      networks: Array<{
        id: "polygon" | "bsc" | "trc20";
        name: string;
        shortName: string;
        standard: string;
        tokenSymbol: string;
        chainId?: number;
        explorerUrl: string;
        faucetHint: string;
        receiveAddress: string;
        configured: boolean;
      }>;
    }>("/api/crypto/config", { method: "GET" });
  },

  getCryptoClaims() {
    return request<{
      claims: Array<{
        txHash: string;
        network: "polygon" | "bsc" | "trc20";
        orderId: string;
        verifiedAmount: string;
        tokenSymbol: string;
        explorerUrl: string;
        creditedPaise: number;
        createdAt: string;
      }>;
    }>("/api/crypto/claims", { method: "GET" });
  },

  verifyCryptoTx(network: "polygon" | "bsc" | "trc20", txHash: string) {
    return request<{
      ok: boolean;
      orderNo: string;
      creditedPaise: number;
      rewardPoints: number;
      verification: {
        network: string;
        txHash: string;
        from: string;
        to: string;
        amountFormatted: string;
        tokenSymbol: string;
        confirmations: number;
        blockNumber: number;
        explorerUrl: string;
      };
      user: User;
    }>("/api/crypto/verify", {
      method: "POST",
      body: JSON.stringify({ network, txHash }),
    });
  },

  aiStatus() {
    return request<{
      ok: boolean;
      provider: "gemini" | "openai" | "grounded_local";
      capabilities: string[];
    }>("/api/ai/status", { method: "GET" });
  },

  aiChat(message: string) {
    return request<{
      ok: boolean;
      answer: string;
      provider: "gemini" | "openai" | "grounded_local";
      toolsUsed: string[];
      citations: Array<{ id: string; title: string; score: number }>;
      guardrailTriggered: boolean;
      latencyMs: number;
    }>("/api/ai/chat", {
      method: "POST",
      body: JSON.stringify({ message }),
    });
  },
};
