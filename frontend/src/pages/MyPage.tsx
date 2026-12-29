import React, { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Award,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Copy,
  Download,
  FileText,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  LogOut,
  Pencil,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trophy,
  User as UserIcon,
} from "lucide-react";
import { api, ApiError, formatDate, formatINR } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import type { LedgerEntry, MessageItem, SupportTicket, User } from "../types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Modal,
  PageHeader,
  Skeleton,
} from "../components/UI";
import { PinModal } from "../components/PinModal";

export type MySection =
  | "main"
  | "profile"
  | "messages"
  | "pin"
  | "points"
  | "support"
  | "tutorial";

export interface MyPageProps {
  initialSection?:
    | "main"
    | "messages"
    | "pin"
    | "points"
    | "support"
    | "tutorial"
    | null;
  onSectionConsumed?: () => void;
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

let deferredInstallPrompt: BeforeInstallPromptEvent | null = null;
const installListeners = new Set<() => void>();

if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferredInstallPrompt = e as BeforeInstallPromptEvent;
    installListeners.forEach((cb) => cb());
  });
  window.addEventListener("appinstalled", () => {
    deferredInstallPrompt = null;
    installListeners.forEach((cb) => cb());
  });
}

const FAQ_ITEMS = [
  {
    q: "How does Mobile OTP Login work?",
    a: "Enter your 10-digit Indian mobile number and tap Send OTP. In local development / sandbox mode, a 6-digit Dev OTP banner appears directly on screen with a 1-tap auto-fill button. New numbers are registered automatically.",
  },
  {
    q: "How do Sandbox Deposits work?",
    a: "Open Payment → + New Order → Deposit, pick a quick amount (₹100–₹5,000) or enter a custom INR value, and create the order. Then open the order card, enter any sample UTR/reference, and tap Confirm & Settle (Sandbox) to credit your available balance and earn reward points.",
  },
  {
    q: "How do Payouts & Frozen Balance work?",
    a: "First save an enabled UPI ID, bank account, or wallet label in the Wallet tab. When you create a Payout order, the amount moves from Available Balance into Frozen Balance (and verifies your 6-digit Security PIN if set). Settling completes the payout; cancelling refunds the frozen funds immediately.",
  },
  {
    q: "Are third-party bank or UPI passwords stored?",
    a: "Never. PayShakti Wallet stores only reference identifiers (such as your UPI VPA, masked bank number, or wallet label). No third-party credentials, banking passwords, or external WebViews are ever used.",
  },
  {
    q: "How do Team Referrals & Tiers work?",
    a: "Share your personal invite code or link from Statistics → Team & Referrals. When friends register with your code, you earn +50 bonus points per signup and climb from Tier 1 (Starter) up to Tier 4 (Platinum).",
  },
  {
    q: "How can I install PayShakti on my phone?",
    a: "PayShakti is a Progressive Web App (PWA). On Android Chrome, tap the Install App button below or Chrome Menu → Install app. On iPhone Safari, tap Share (square with up arrow) → Add to Home Screen.",
  },
];

interface LedgerEntryExtended extends LedgerEntry {
  title?: string;
}

export function MyPage({ initialSection, onSectionConsumed }: MyPageProps) {
  const { user, unreadCount, setUnreadCount, refreshUser, logout } = useAuth();
  const { showToast } = useToast();

  const [section, setSection] = useState<MySection>("main");
  const [copiedCode, setCopiedCode] = useState(false);

  // Edit profile state
  const [profileName, setProfileName] = useState(user?.name ?? "");
  const [savingProfile, setSavingProfile] = useState(false);

  // PIN modal state
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [savingPin, setSavingPin] = useState(false);

  // Points ledger state
  const [pointsBalance, setPointsBalance] = useState<number>(user?.points ?? 0);
  const [ledger, setLedger] = useState<LedgerEntryExtended[]>([]);
  const [loadingPoints, setLoadingPoints] = useState(false);

  // Messages state
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);

  // Support tickets state
  const [tickets, setTickets] = useState<SupportTicket[]>([]);
  const [loadingTickets, setLoadingTickets] = useState(false);
  const [ticketCategory, setTicketCategory] = useState("Deposits & Ledger");
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketMessage, setTicketMessage] = useState("");
  const [submittingTicket, setSubmittingTicket] = useState(false);

  // Tutorial FAQ accordion state
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);

  // Privacy & Terms modal
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // PWA install prompt availability
  const [canInstallPwa, setCanInstallPwa] = useState(() =>
    Boolean(deferredInstallPrompt)
  );
  const [installingPwa, setInstallingPwa] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    const sync = () => setCanInstallPwa(Boolean(deferredInstallPrompt));
    installListeners.add(sync);
    return () => {
      installListeners.delete(sync);
    };
  }, []);

  useEffect(() => {
    if (user?.name) {
      setProfileName(user.name);
    }
    if (typeof user?.points === "number") {
      setPointsBalance(user.points);
    }
  }, [user?.name, user?.points]);

  const loadPoints = useCallback(async () => {
    setLoadingPoints(true);
    try {
      const res = await api.getPoints();
      setPointsBalance(res.balancePoints);
      setLedger((res.entries ?? []) as LedgerEntryExtended[]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load points ledger.";
      showToast(msg, "error");
    } finally {
      setLoadingPoints(false);
    }
  }, [showToast]);

  const loadMessages = useCallback(async () => {
    setLoadingMessages(true);
    try {
      const res = await api.getMessages();
      const list = res.messages ?? [];
      setMessages(list);
      setUnreadCount(
        typeof res.unreadCount === "number"
          ? res.unreadCount
          : list.filter((m) => !m.isRead).length
      );
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load messages.";
      showToast(msg, "error");
    } finally {
      setLoadingMessages(false);
    }
  }, [setUnreadCount, showToast]);

  const loadTickets = useCallback(async () => {
    setLoadingTickets(true);
    try {
      const res = await api.getSupportTickets();
      setTickets(res.tickets ?? []);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load support tickets.";
      showToast(msg, "error");
    } finally {
      setLoadingTickets(false);
    }
  }, [showToast]);

  const openSection = useCallback(
    (target: MySection) => {
      setSection(target);
      if (target === "points") void loadPoints();
      else if (target === "messages") void loadMessages();
      else if (target === "support") void loadTickets();
    },
    [loadMessages, loadPoints, loadTickets]
  );

  useEffect(() => {
    if (initialSection) {
      openSection(initialSection);
      onSectionConsumed?.();
    }
  }, [initialSection, onSectionConsumed, openSection]);

  const handleCopyInviteCode = async () => {
    if (!user?.inviteCode) return;
    try {
      await navigator.clipboard.writeText(user.inviteCode);
      setCopiedCode(true);
      showToast("Invite code copied!", "success");
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      showToast("Clipboard permission unavailable.", "error");
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = profileName.trim();
    if (trimmed.length < 2) {
      showToast("Name must be at least 2 characters.", "error");
      return;
    }
    setSavingProfile(true);
    try {
      await api.updateProfile(trimmed);
      await refreshUser();
      showToast("Profile updated!", "success");
      setSection("main");
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to update profile.";
      showToast(msg, "error");
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSavePin = async (pin: string, currentPin?: string) => {
    setSavingPin(true);
    setPinError(null);
    try {
      await api.setPin(pin, currentPin);
      await refreshUser();
      setPinModalOpen(false);
      showToast(
        user?.hasPin ? "Security PIN updated!" : "6-digit Security PIN enabled!",
        "success"
      );
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not save Security PIN.";
      setPinError(msg);
      showToast(msg, "error");
    } finally {
      setSavingPin(false);
    }
  };

  const handleMarkMessageRead = async (msg: MessageItem) => {
    if (msg.isRead) return;
    try {
      await api.markMessageRead(msg.id);
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, isRead: true } : m))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // Ignore silent read error
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllMessagesRead();
      setMessages((prev) => prev.map((m) => ({ ...m, isRead: true })));
      setUnreadCount(0);
      showToast("All messages marked as read.", "success");
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to mark messages read.";
      showToast(msg, "error");
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ticketSubject.trim().length < 3) {
      showToast("Please enter a subject (min 3 characters).", "error");
      return;
    }
    if (ticketMessage.trim().length < 5) {
      showToast("Please describe your question (min 5 characters).", "error");
      return;
    }
    setSubmittingTicket(true);
    try {
      const res = await api.createSupportTicket({
        category: ticketCategory,
        subject: ticketSubject.trim(),
        message: ticketMessage.trim(),
      });
      setTickets((prev) => [res.ticket, ...prev]);
      setTicketSubject("");
      setTicketMessage("");
      showToast("Support ticket submitted!", "success");
      await refreshUser();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not submit ticket.";
      showToast(msg, "error");
    } finally {
      setSubmittingTicket(false);
    }
  };

  const handleInstallPwa = async () => {
    if (!deferredInstallPrompt) return;
    setInstallingPwa(true);
    try {
      await deferredInstallPrompt.prompt();
      const choice = await deferredInstallPrompt.userChoice;
      if (choice.outcome === "accepted") {
        showToast("PayShakti installed on your device!", "success");
        deferredInstallPrompt = null;
        setCanInstallPwa(false);
      }
    } catch {
      showToast("Installation prompt was cancelled.", "info");
    } finally {
      setInstallingPwa(false);
    }
  };

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      showToast("Signed out safely.", "info");
    } finally {
      setSigningOut(false);
    }
  };

  const extendedUser = user as (User & { tierLevel?: number }) | null;
  const tierLevel = extendedUser?.tierLevel ?? 1;
  const initials = (user?.name || "PS")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");

  const sectionTitle: Record<MySection, string> = {
    main: "My Account",
    profile: "Edit Profile",
    messages: "Messages & Notices",
    pin: "Security PIN",
    points: "Points Ledger",
    support: "Support Tickets",
    tutorial: "Tutorial & FAQ",
  };

  return (
    <div className="min-h-full">
      <PageHeader
        title={sectionTitle[section]}
        subtitle={
          section === "main"
            ? "Profile, security, points & app settings"
            : undefined
        }
        leftAction={
          section !== "main" ? (
            <button
              type="button"
              onClick={() => setSection("main")}
              aria-label="Back to My Account"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f3e4d4] bg-white text-[#4b2a16] transition hover:bg-[#fff7ed]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : undefined
        }
        rightAction={
          section === "messages" && unreadCount > 0 ? (
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<CheckCheck className="h-3.5 w-3.5" />}
              onClick={() => void handleMarkAllRead()}
            >
              Read All
            </Button>
          ) : undefined
        }
      />

      <div className="space-y-4 px-4 py-4 animate-fade-in">
        {section === "main" && (
          <>
            {/* Profile Header Card */}
            <Card className="relative overflow-hidden border-[#fb923c]/35 bg-gradient-to-br from-[#fff7ed] via-white to-[#ffedd5]">
              <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3.5">
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-lg font-extrabold text-white shadow-sm shadow-[#f97316]/25">
                    {initials || "PS"}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h2 className="truncate text-base font-extrabold text-[#4b2a16]">
                        {user?.name || "PayShakti User"}
                      </h2>
                      <button
                        type="button"
                        onClick={() => openSection("profile")}
                        aria-label="Edit display name"
                        className="rounded-lg p-1 text-[#8b6b58] transition hover:bg-[#ffedd5] hover:text-[#f97316]"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <p className="text-xs font-medium text-[#8b6b58]">
                      {user?.phone ? `+91 ${user.phone}` : ""}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <Badge variant="primary" className="text-[10px]">
                        <Award className="h-3 w-3" />
                        Tier {tierLevel}
                      </Badge>
                      {user?.inviteCode && (
                        <button
                          type="button"
                          onClick={() => void handleCopyInviteCode()}
                          className="inline-flex items-center gap-1 rounded-full border border-[#f3e4d4] bg-white px-2.5 py-0.5 font-mono text-[10.5px] font-bold text-[#4b2a16] transition hover:border-[#fb923c]"
                        >
                          <span>{user.inviteCode}</span>
                          {copiedCode ? (
                            <Check className="h-3 w-3 text-[#0f8f5f]" />
                          ) : (
                            <Copy className="h-3 w-3 text-[#8b6b58]" />
                          )}
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <p className="text-[10px] font-semibold text-[#8b6b58] uppercase">
                    Points
                  </p>
                  <p className="mt-0.5 flex items-center justify-end gap-1 text-sm font-extrabold text-[#f97316]">
                    <Trophy className="h-3.5 w-3.5" />
                    <span>{user?.points ?? 0}</span>
                  </p>
                </div>
              </div>
            </Card>

            {/* Menu List */}
            <Card padding="none" className="divide-y divide-[#f3e4d4] overflow-hidden">
              {[
                {
                  id: "profile" as MySection,
                  label: "Edit Profile",
                  desc: "Update your display name",
                  Icon: UserIcon,
                },
                {
                  id: "pin" as MySection,
                  label: "Security PIN",
                  desc: user?.hasPin
                    ? "6-digit payout PIN is active"
                    : "Set a 6-digit PIN for payouts",
                  Icon: KeyRound,
                  badge: user?.hasPin ? (
                    <Badge variant="success" className="text-[10px]">
                      Active
                    </Badge>
                  ) : (
                    <Badge variant="warning" className="text-[10px]">
                      Not Set
                    </Badge>
                  ),
                },
                {
                  id: "points" as MySection,
                  label: "Points Ledger",
                  desc: `${user?.points ?? 0} pts & transaction history`,
                  Icon: Trophy,
                },
                {
                  id: "messages" as MySection,
                  label: "Messages & Notices",
                  desc: "System alerts & settlement receipts",
                  Icon: Bell,
                  badge:
                    unreadCount > 0 ? (
                      <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-[#ef4444] px-1.5 text-[10px] font-bold text-white">
                        {unreadCount}
                      </span>
                    ) : undefined,
                },
                {
                  id: "tutorial" as MySection,
                  label: "Tutorial & FAQ",
                  desc: "Learn deposits, payouts & wallets",
                  Icon: HelpCircle,
                },
                {
                  id: "support" as MySection,
                  label: "Support Tickets",
                  desc: "Submit & track sandbox help requests",
                  Icon: LifeBuoy,
                },
              ].map(({ id, label, desc, Icon, badge }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => openSection(id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#fff7ed]"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff7ed] text-[#f97316]">
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-extrabold text-[#4b2a16]">
                        {label}
                      </p>
                      <p className="truncate text-[11px] text-[#8b6b58]">
                        {desc}
                      </p>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    {badge}
                    <ChevronRight className="h-4 w-4 text-[#8b6b58]" />
                  </div>
                </button>
              ))}

              <button
                type="button"
                onClick={() => setPrivacyOpen(true)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#fff7ed]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#fff7ed] text-[#f97316]">
                    <FileText className="h-4.5 w-4.5" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-[#4b2a16]">
                      Privacy &amp; Terms
                    </p>
                    <p className="truncate text-[11px] text-[#8b6b58]">
                      Local sandbox mode &amp; zero-credential policy
                    </p>
                  </div>
                </div>
                <ChevronRight className="h-4 w-4 text-[#8b6b58]" />
              </button>
            </Card>

            {/* Install on Phone Card */}
            <Card className="border-[#fb923c]/35 bg-[#fff7ed]">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f97316] text-white">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-sm font-extrabold text-[#4b2a16]">
                    Install PayShakti on Phone
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#8b6b58]">
                    Add PayShakti to your home screen for full-screen mobile app
                    experience and offline shell caching.
                  </p>

                  {canInstallPwa && (
                    <div className="mt-3">
                      <Button
                        size="sm"
                        variant="primary"
                        loading={installingPwa}
                        leftIcon={<Download className="h-3.5 w-3.5" />}
                        onClick={() => void handleInstallPwa()}
                      >
                        Install App Now
                      </Button>
                    </div>
                  )}

                  <div className="mt-3 space-y-1.5 rounded-xl border border-[#f3e4d4] bg-white p-3 text-[11px] leading-relaxed text-[#8b6b58]">
                    <p>
                      <strong className="text-[#4b2a16]">iPhone (Safari):</strong>{" "}
                      Tap the <strong>Share</strong> icon &rarr;{" "}
                      <strong>Add to Home Screen</strong>.
                    </p>
                    <p>
                      <strong className="text-[#4b2a16]">Android (Chrome):</strong>{" "}
                      Tap the <strong>&#8942; Menu</strong> &rarr;{" "}
                      <strong>Install app</strong> or{" "}
                      <strong>Add to Home screen</strong>.
                    </p>
                  </div>
                </div>
              </div>
            </Card>

            {/* Sign Out Button */}
            <Button
              variant="danger"
              size="lg"
              fullWidth
              loading={signingOut}
              leftIcon={<LogOut className="h-4 w-4" />}
              onClick={() => void handleSignOut()}
            >
              Sign Out
            </Button>
          </>
        )}

        {/* Sub-view: Edit Profile */}
        {section === "profile" && (
          <Card>
            <form onSubmit={handleSaveProfile} className="space-y-4">
              <Input
                label="Display Name"
                placeholder="Enter your name"
                maxLength={40}
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                required
              />
              <Input
                label="Registered Mobile"
                value={user?.phone ? `+91 ${user.phone}` : ""}
                disabled
                hint="Mobile numbers cannot be changed in sandbox mode."
              />
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  fullWidth
                  onClick={() => setSection("main")}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  loading={savingProfile}
                >
                  Save Changes
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* Sub-view: Security PIN */}
        {section === "pin" && (
          <Card className="space-y-4">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#fff7ed] text-[#f97316]">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-extrabold text-[#4b2a16]">
                    6-Digit Transaction PIN
                  </h2>
                  <Badge variant={user?.hasPin ? "success" : "warning"}>
                    {user?.hasPin ? "Configured" : "Not Set"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-[#8b6b58]">
                  When enabled, every sandbox payout order requires your 6-digit
                  Security PIN before funds are moved to Frozen Balance.
                </p>
              </div>
            </div>

            <Button
              variant="primary"
              fullWidth
              leftIcon={<KeyRound className="h-4 w-4" />}
              onClick={() => {
                setPinError(null);
                setPinModalOpen(true);
              }}
            >
              {user?.hasPin ? "Change 6-Digit PIN" : "Set 6-Digit PIN"}
            </Button>
          </Card>
        )}

        {/* Sub-view: Points Ledger */}
        {section === "points" && (
          <div className="space-y-3">
            <Card className="border-[#fb923c]/35 bg-gradient-to-r from-[#f97316] to-[#ea580c] text-white">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs font-medium text-white/80">
                    Current Reward Points
                  </p>
                  <p className="mt-0.5 text-3xl font-extrabold">
                    {pointsBalance} pts
                  </p>
                </div>
                <Trophy className="h-10 w-10 text-amber-200" />
              </div>
            </Card>

            {loadingPoints ? (
              <div className="space-y-2">
                <Skeleton className="h-16 w-full rounded-2xl" />
                <Skeleton className="h-16 w-full rounded-2xl" />
              </div>
            ) : ledger.length === 0 ? (
              <EmptyState
                icon={<Sparkles className="h-5 w-5" />}
                title="No ledger activity yet"
                description="Claim your newcomer bonus, complete tasks, or settle deposits to see points & balance entries."
              />
            ) : (
              <div className="space-y-2">
                {ledger.map((entry) => {
                  const pts = entry.deltaPoints ?? 0;
                  const paise = entry.deltaPaise ?? 0;
                  return (
                    <Card key={entry.id} padding="sm">
                      <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-[#4b2a16]">
                            {entry.title || entry.reason}
                          </p>
                          <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                            {formatDate(entry.createdAt)}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          {pts !== 0 && (
                            <p
                              className={`text-xs font-extrabold ${
                                pts > 0 ? "text-[#f97316]" : "text-[#8b6b58]"
                              }`}
                            >
                              {pts > 0 ? `+${pts}` : pts} pts
                            </p>
                          )}
                          {paise !== 0 && (
                            <p
                              className={`text-[11px] font-bold ${
                                paise > 0 ? "text-[#0f8f5f]" : "text-[#4b2a16]"
                              }`}
                            >
                              {paise > 0 ? "+" : ""}
                              {formatINR(paise)}
                            </p>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Sub-view: Messages & Notices */}
        {section === "messages" && (
          <div className="space-y-2.5">
            {loadingMessages ? (
              <div className="space-y-2">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ) : messages.length === 0 ? (
              <EmptyState
                icon={<Bell className="h-5 w-5" />}
                title="Inbox is empty"
                description="Settlement receipts, support confirmations, and system notices will appear here."
              />
            ) : (
              messages.map((msg) => (
                <Card
                  key={msg.id}
                  padding="sm"
                  onClick={() => void handleMarkMessageRead(msg)}
                  className={`cursor-pointer transition ${
                    !msg.isRead
                      ? "border-[#f97316]/45 bg-[#fff7ed]"
                      : "hover:border-[#fb923c]"
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {!msg.isRead && (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-[#f97316]" />
                        )}
                        <p className="truncate text-xs font-extrabold text-[#4b2a16]">
                          {msg.title}
                        </p>
                      </div>
                      <p className="mt-1 text-xs leading-relaxed text-[#8b6b58]">
                        {msg.body}
                      </p>
                      <p className="mt-1.5 text-[10.5px] text-[#8b6b58]">
                        {formatDate(msg.createdAt)}
                      </p>
                    </div>
                    {msg.category && (
                      <Badge variant="sandbox" className="shrink-0 text-[10px] capitalize">
                        {msg.category}
                      </Badge>
                    )}
                  </div>
                </Card>
              ))
            )}
          </div>
        )}

        {/* Sub-view: Tutorial & FAQ */}
        {section === "tutorial" && (
          <div className="space-y-2.5">
            {FAQ_ITEMS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <Card key={item.q} padding="none" className="overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-[#fff7ed]"
                  >
                    <div className="flex items-center gap-2.5">
                      <BookOpen className="h-4 w-4 shrink-0 text-[#f97316]" />
                      <span className="text-xs font-extrabold text-[#4b2a16]">
                        {item.q}
                      </span>
                    </div>
                    {isOpen ? (
                      <ChevronUp className="h-4 w-4 shrink-0 text-[#8b6b58]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 shrink-0 text-[#8b6b58]" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="border-t border-[#f3e4d4] bg-[#fffaf5] px-4 py-3 text-xs leading-relaxed text-[#8b6b58]">
                      {item.a}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        )}

        {/* Sub-view: Support Tickets */}
        {section === "support" && (
          <div className="space-y-4">
            <Card>
              <form onSubmit={handleCreateTicket} className="space-y-3.5">
                <h2 className="text-sm font-extrabold text-[#4b2a16]">
                  New Support Request
                </h2>

                <div className="space-y-1.5">
                  <label
                    htmlFor="ticket-category"
                    className="block text-xs font-semibold text-[#4b2a16]"
                  >
                    Category
                  </label>
                  <select
                    id="ticket-category"
                    value={ticketCategory}
                    onChange={(e) => setTicketCategory(e.target.value)}
                    className="h-11 w-full rounded-xl border border-[#f3e4d4] bg-white px-3 text-sm text-[#4b2a16] focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/15 focus:outline-none"
                  >
                    <option value="Deposits & Ledger">Deposits &amp; Ledger</option>
                    <option value="Payouts & Wallets">Payouts &amp; Wallets</option>
                    <option value="Rewards & Referrals">Rewards &amp; Referrals</option>
                    <option value="Account & Security">Account &amp; Security</option>
                  </select>
                </div>

                <Input
                  label="Subject"
                  placeholder="Brief summary of your question"
                  maxLength={120}
                  value={ticketSubject}
                  onChange={(e) => setTicketSubject(e.target.value)}
                  required
                />

                <div className="space-y-1.5">
                  <label
                    htmlFor="ticket-message"
                    className="block text-xs font-semibold text-[#4b2a16]"
                  >
                    Details
                  </label>
                  <textarea
                    id="ticket-message"
                    rows={3}
                    maxLength={2000}
                    placeholder="Share order ID or details..."
                    value={ticketMessage}
                    onChange={(e) => setTicketMessage(e.target.value)}
                    required
                    className="w-full rounded-xl border border-[#f3e4d4] bg-white p-3 text-sm text-[#4b2a16] placeholder:text-[#8b6b58]/60 focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/15 focus:outline-none"
                  />
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  fullWidth
                  loading={submittingTicket}
                >
                  Submit Ticket
                </Button>
              </form>
            </Card>

            <div className="space-y-2">
              <h3 className="text-xs font-extrabold tracking-wide text-[#8b6b58] uppercase">
                Submitted Tickets ({tickets.length})
              </h3>

              {loadingTickets ? (
                <Skeleton className="h-20 w-full rounded-2xl" />
              ) : tickets.length === 0 ? (
                <EmptyState
                  icon={<LifeBuoy className="h-5 w-5" />}
                  title="No support tickets yet"
                  description="Any sandbox support requests you submit will appear here with their status."
                />
              ) : (
                tickets.map((t) => (
                  <Card key={t.id} padding="sm">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate text-xs font-extrabold text-[#4b2a16]">
                          {t.subject}
                        </p>
                        <p className="mt-0.5 text-[11px] font-semibold text-[#f97316]">
                          {t.category}
                        </p>
                      </div>
                      <Badge
                        variant={
                          t.status === "resolved" || t.status === "closed"
                            ? "success"
                            : "primary"
                        }
                        className="shrink-0 capitalize"
                      >
                        {t.status.replace(/_/g, " ")}
                      </Badge>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-[#8b6b58]">
                      {t.message}
                    </p>
                    <p className="mt-1.5 text-[10.5px] text-[#8b6b58]">
                      {formatDate(t.createdAt)}
                    </p>
                  </Card>
                ))
              )}
            </div>
          </div>
        )}
      </div>

      {/* Set / Change Security PIN Modal */}
      <PinModal
        open={pinModalOpen}
        onClose={() => {
          setPinModalOpen(false);
          setPinError(null);
        }}
        mode={user?.hasPin ? "change" : "set"}
        loading={savingPin}
        error={pinError}
        onSubmit={handleSavePin}
      />

      {/* Privacy & Terms Modal */}
      <Modal
        open={privacyOpen}
        onClose={() => setPrivacyOpen(false)}
        title="Privacy & Sandbox Terms"
        subtitle="Honest local sandbox architecture"
      >
        <div className="space-y-3 text-xs leading-relaxed text-[#8b6b58]">
          <p>
            <strong className="text-[#4b2a16]">1. Local Sandbox Ledger:</strong>{" "}
            All INR balances, frozen payout amounts, reward points, and UTR
            references inside PayShakti are simulated in a local SQLite database
            for testing and demonstration.
          </p>
          <p>
            <strong className="text-[#4b2a16]">
              2. Zero Third-Party Credentials:
            </strong>{" "}
            PayShakti never asks for, transmits, or stores Google Pay, PhonePe,
            Paytm, or bank login passwords, ATM PINs, or real financial
            credentials. Saved wallets are reference labels only.
          </p>
          <p>
            <strong className="text-[#4b2a16]">3. Security Controls:</strong>{" "}
            Sessions use hashed bearer tokens, passwords and 6-digit payout PINs
            are salted and hashed with scrypt, and OTP requests are rate-limited.
          </p>
          <Button
            variant="primary"
            fullWidth
            onClick={() => setPrivacyOpen(false)}
          >
            Got It
          </Button>
        </div>
      </Modal>
    </div>
  );
}
