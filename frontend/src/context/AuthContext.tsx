import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { CheckCircle2, Info, AlertCircle, X } from "lucide-react";
import { api, ApiError, getStoredToken, setStoredToken } from "../api";
import type { User } from "../types";

export type ToastType = "success" | "error" | "info";

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

interface AuthContextValue {
  user: User | null;
  token: string | null;
  loading: boolean;
  unreadCount: number;
  appMode: "sandbox" | "razorpay";
  paymentQrValue: string;
  otpChannel: "dev" | "sms" | "whatsapp" | "email";
  smsProvider: string;
  refreshAppConfig: () => Promise<void>;
  setUnreadCount: React.Dispatch<React.SetStateAction<number>>;
  refreshUser: () => Promise<void>;
  setSession: (token: string, user: User) => void;
  logout: () => Promise<void>;
  showToast: (message: string, type?: ToastType) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(() => Boolean(getStoredToken()));
  const [unreadCount, setUnreadCount] = useState<number>(0);
  const [appMode, setAppMode] = useState<"sandbox" | "razorpay">("sandbox");
  const [paymentQrValue, setPaymentQrValue] = useState<string>(
    "HELLO THIS IS DEMO FOR PAYMENT"
  );
  const [otpChannel, setOtpChannel] = useState<
    "dev" | "sms" | "whatsapp" | "email"
  >("dev");
  const [smsProvider, setSmsProvider] = useState<string>("dev");
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const refreshAppConfig = useCallback(async () => {
    try {
      const h = await api.health();
      if (h.paymentMode === "razorpay" || h.mode === "razorpay") {
        setAppMode("razorpay");
      } else {
        setAppMode("sandbox");
      }
      if (typeof h.paymentQrValue === "string" && h.paymentQrValue.trim()) {
        setPaymentQrValue(h.paymentQrValue.trim());
      }
      if (
        h.otpChannel === "whatsapp" ||
        h.otpChannel === "sms" ||
        h.otpChannel === "email" ||
        h.otpChannel === "dev"
      ) {
        setOtpChannel(h.otpChannel);
      }
      if (h.smsProvider) {
        setSmsProvider(h.smsProvider);
      }
    } catch {
      // Keep safe default state if backend is unreachable
    }
  }, []);

  const dismissToast = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const showToast = useCallback((message: string, type: ToastType = "info") => {
    const id = Date.now() + Math.floor(Math.random() * 1000);
    setToasts((prev) => [...prev.slice(-2), { id, message, type }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  }, []);

  const refreshUser = useCallback(async () => {
    const currentToken = getStoredToken();
    if (!currentToken) {
      setUser(null);
      setToken(null);
      setUnreadCount(0);
      setLoading(false);
      return;
    }

    try {
      const meRes = await api.me();
      setUser(meRes.user);
      setToken(currentToken);
      if (typeof meRes.unreadMessages === "number") {
        setUnreadCount(meRes.unreadMessages);
      } else {
        try {
          const msgRes = await api.getMessages();
          setUnreadCount(
            typeof msgRes.unreadCount === "number"
              ? msgRes.unreadCount
              : msgRes.messages.filter((m) => !m.isRead).length
          );
        } catch {
          // Ignore non-critical unread count failure
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setStoredToken(null);
        setToken(null);
        setUser(null);
        setUnreadCount(0);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAppConfig();
    void refreshUser();
  }, [refreshAppConfig, refreshUser]);

  const setSession = useCallback((newToken: string, newUser: User) => {
    setStoredToken(newToken);
    setToken(newToken);
    setUser(newUser);
    setLoading(false);
    api
      .getMessages()
      .then((res) => {
        setUnreadCount(
          typeof res.unreadCount === "number"
            ? res.unreadCount
            : res.messages.filter((m) => !m.isRead).length
        );
      })
      .catch(() => undefined);
  }, []);

  const logout = useCallback(async () => {
    try {
      if (getStoredToken()) {
        await api.logout();
      }
    } catch {
      // Clear local session regardless of network outcome
    } finally {
      setStoredToken(null);
      setToken(null);
      setUser(null);
      setUnreadCount(0);
    }
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      token,
      loading,
      unreadCount,
      appMode,
      paymentQrValue,
      otpChannel,
      smsProvider,
      refreshAppConfig,
      setUnreadCount,
      refreshUser,
      setSession,
      logout,
      showToast,
    }),
    [
      user,
      token,
      loading,
      unreadCount,
      appMode,
      paymentQrValue,
      otpChannel,
      smsProvider,
      refreshAppConfig,
      refreshUser,
      setSession,
      logout,
      showToast,
    ]
  );

  return (
    <AuthContext.Provider value={value}>
      {children}
      {/* Global Toast Stack */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed top-4 left-1/2 z-[100] flex w-[calc(100%-2rem)] max-w-[408px] -translate-x-1/2 flex-col gap-2 safe-top"
      >
        {toasts.map((toast) => {
          const styles =
            toast.type === "success"
              ? "border-[#0f8f5f]/25 bg-[#ecfdf5] text-[#065f46]"
              : toast.type === "error"
                ? "border-[#ef4444]/25 bg-[#fef2f2] text-[#991b1b]"
                : "border-[#f3e4d4] bg-[#ffffff] text-[#4b2a16]";
          const Icon =
            toast.type === "success"
              ? CheckCircle2
              : toast.type === "error"
                ? AlertCircle
                : Info;
          const iconColor =
            toast.type === "success"
              ? "text-[#0f8f5f]"
              : toast.type === "error"
                ? "text-[#ef4444]"
                : "text-[#f97316]";

          return (
            <div
              key={toast.id}
              className={`pointer-events-auto flex items-start gap-2.5 rounded-2xl border px-3.5 py-3 shadow-lg shadow-[#4b2a16]/10 backdrop-blur-md animate-slide-up ${styles}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
              <p className="flex-1 text-xs font-medium leading-relaxed">{toast.message}</p>
              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="rounded-lg p-0.5 opacity-60 transition hover:opacity-100"
                aria-label="Dismiss notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return ctx;
}

export function useToast() {
  const { showToast } = useAuth();
  return { showToast };
}
