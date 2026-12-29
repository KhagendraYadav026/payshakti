import { useCallback, useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Gift,
  ListChecks,
  ReceiptText,
  RefreshCw,
  Sparkles,
  Trophy,
} from "lucide-react";
import { api, ApiError, formatDate, formatINR } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import type { HomeSummary, TabId } from "../types";
import { Badge, Button, Card, EmptyState, Skeleton } from "../components/UI";

export interface HomePageProps {
  onNavigate?: (tab: TabId, section?: string) => void;
}

export function HomePage({ onNavigate }: HomePageProps) {
  const { user, unreadCount, setUnreadCount, refreshUser, appMode } = useAuth();
  const { showToast } = useToast();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [hideBalance, setHideBalance] = useState(false);
  const [noticeIndex, setNoticeIndex] = useState(0);
  const [claimingNewcomer, setClaimingNewcomer] = useState(false);
  const [claimingTaskId, setClaimingTaskId] = useState<string | null>(null);

  const loadSummary = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    try {
      const data = await api.getHomeSummary();
      setSummary(data);
      if (typeof data.unreadMessages === "number") {
        setUnreadCount(data.unreadMessages);
      }
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load home dashboard.";
      showToast(msg, "error");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [setUnreadCount, showToast]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary]);

  const activeUser = summary?.user ?? user;
  const notices = summary?.notices ?? [];
  const currentNotice = notices.length > 0 ? notices[noticeIndex % notices.length] : null;
  const tasks = summary?.tasks ?? [];
  const recentOrders = summary?.recentOrders ?? [];

  const newcomerClaimed =
    summary?.newcomerReward?.claimed ?? activeUser?.newcomerRewardClaimed ?? false;
  const newcomerAmount = summary?.newcomerReward?.amountPaise ?? 10000;
  const newcomerPoints = summary?.newcomerReward?.points ?? 100;

  const handleClaimNewcomer = async () => {
    setClaimingNewcomer(true);
    try {
      const res = await api.claimNewcomerReward();
      showToast(
        `Credited ${formatINR(newcomerAmount)} + ${newcomerPoints} pts welcome bonus!`,
        "success"
      );
      if (res.user) {
        setSummary((prev) =>
          prev
            ? {
                ...prev,
                user: res.user!,
                newcomerReward: { ...prev.newcomerReward, claimed: true, eligible: false },
              }
            : prev
        );
      }
      await Promise.all([loadSummary(true), refreshUser()]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not claim welcome bonus.";
      showToast(msg, "error");
    } finally {
      setClaimingNewcomer(false);
    }
  };

  const handleClaimTask = async (taskId: string) => {
    setClaimingTaskId(taskId);
    try {
      const res = await api.claimTask(taskId);
      const pts = res.rewardPoints ?? 0;
      showToast(
        pts > 0 ? `Task reward claimed (+${pts} pts)!` : "Task reward claimed!",
        "success"
      );
      await Promise.all([loadSummary(true), refreshUser()]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not claim task reward.";
      showToast(msg, "error");
    } finally {
      setClaimingTaskId(null);
    }
  };

  const initials = (activeUser?.name || "PS")
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");

  return (
    <div className="space-y-4 px-4 pt-4 pb-4 animate-fade-in">
      {/* Top Greeting Header */}
      <header className="flex items-center justify-between gap-3 safe-top">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-sm font-extrabold text-white shadow-sm shadow-[#f97316]/25">
            {initials || "PS"}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <p className="truncate text-sm font-bold text-[#4b2a16]">
                Namaste, {activeUser?.name || "PayShakti User"}
              </p>
            </div>
            <div className="mt-0.5 flex items-center gap-1.5">
              <Badge
                variant={appMode === "razorpay" ? "success" : "sandbox"}
                className="px-2 py-0 text-[10px]"
              >
                {appMode === "razorpay" ? "Live Mode" : "Sandbox Mode"}
              </Badge>
              <span className="text-[11px] text-[#8b6b58]">
                {activeUser?.phone ? `+91 ${activeUser.phone}` : ""}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => void loadSummary(true)}
            aria-label="Refresh dashboard"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f3e4d4] bg-white text-[#8b6b58] transition hover:border-[#fb923c] hover:text-[#f97316]"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`} />
          </button>

          <button
            type="button"
            onClick={() => onNavigate?.("my", "messages")}
            aria-label="Open messages and notices"
            className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-[#f3e4d4] bg-white text-[#4b2a16] transition hover:border-[#fb923c] hover:text-[#f97316]"
          >
            <Bell className="h-4 w-4" />
            {unreadCount > 0 && (
              <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#ef4444] px-1 text-[9px] font-bold text-white">
                {unreadCount > 9 ? "9+" : unreadCount}
              </span>
            )}
          </button>
        </div>
      </header>

      {/* Hero Gradient Balance Card */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#f97316] via-[#f97316] to-[#ea580c] p-5 text-white shadow-lg shadow-[#f97316]/25">
        <div
          className="pointer-events-none absolute -top-10 -right-10 h-36 w-36 rounded-full bg-white/15 blur-xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-12 left-8 h-28 w-28 rounded-full bg-[#4b2a16]/15 blur-xl"
          aria-hidden="true"
        />

        <div className="relative z-10">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold tracking-wide text-white/85">
              Available Balance
            </span>
            <button
              type="button"
              onClick={() => setHideBalance((prev) => !prev)}
              className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white transition hover:bg-white/25"
            >
              {hideBalance ? (
                <>
                  <Eye className="h-3.5 w-3.5" />
                  <span>Show</span>
                </>
              ) : (
                <>
                  <EyeOff className="h-3.5 w-3.5" />
                  <span>Hide</span>
                </>
              )}
            </button>
          </div>

          {loading && !activeUser ? (
            <div className="mt-2 h-9 w-44 animate-pulse rounded-xl bg-white/25" />
          ) : (
            <p className="mt-1.5 text-3xl font-extrabold tracking-tight">
              {hideBalance ? "₹ ••••••" : formatINR(activeUser?.balancePaise ?? 0)}
            </p>
          )}

          <div className="mt-4 grid grid-cols-2 gap-2.5 rounded-2xl bg-black/10 p-3 backdrop-blur-xs">
            <div>
              <p className="text-[10.5px] font-medium text-white/75">
                Frozen / Pending
              </p>
              <p className="mt-0.5 text-sm font-bold">
                {hideBalance ? "₹ ••••" : formatINR(activeUser?.frozenPaise ?? 0)}
              </p>
            </div>
            <div className="border-l border-white/15 pl-3">
              <p className="text-[10.5px] font-medium text-white/75">
                Reward Points
              </p>
              <p className="mt-0.5 flex items-center gap-1 text-sm font-bold">
                <Trophy className="h-3.5 w-3.5 text-amber-200" />
                <span>{activeUser?.points ?? 0} pts</span>
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* 4 Quick Actions */}
      <div className="grid grid-cols-4 gap-2">
        {[
          {
            label: "Deposit",
            Icon: ArrowDownLeft,
            iconBg: "bg-[#ecfdf5] text-[#0f8f5f]",
            onClick: () => onNavigate?.("payment", "deposit"),
          },
          {
            label: "Withdraw",
            Icon: ArrowUpRight,
            iconBg: "bg-[#ffedd5] text-[#ea580c]",
            onClick: () => onNavigate?.("payment", "payout"),
          },
          {
            label: "Orders",
            Icon: ReceiptText,
            iconBg: "bg-[#fff7ed] text-[#f97316]",
            onClick: () => onNavigate?.("payment", "orders"),
          },
          {
            label: "Rewards",
            Icon: Gift,
            iconBg: "bg-[#fffbeb] text-[#d97706]",
            onClick: () => {
              document
                .getElementById("task-rewards-section")
                ?.scrollIntoView({ behavior: "smooth" });
            },
          },
        ].map(({ label, Icon, iconBg, onClick }) => (
          <button
            key={label}
            type="button"
            onClick={onClick}
            className="flex flex-col items-center gap-1.5 rounded-2xl border border-[#f3e4d4] bg-white px-2 py-3 text-center shadow-2xs transition hover:border-[#fb923c] active:scale-[0.98]"
          >
            <div className={`flex h-10 w-10 items-center justify-center rounded-xl ${iconBg}`}>
              <Icon className="h-5 w-5" />
            </div>
            <span className="text-[11.5px] font-bold text-[#4b2a16]">{label}</span>
          </button>
        ))}
      </div>

      {/* Notice Banner Carousel */}
      {loading && !summary ? (
        <Skeleton className="h-20 w-full rounded-2xl" />
      ) : (
        currentNotice && (
          <Card className="border-[#fb923c]/30 bg-[#fff7ed]" padding="sm">
            <div className="flex items-start gap-3">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#ffedd5] text-[#f97316]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="truncate text-xs font-bold text-[#4b2a16]">
                    {currentNotice.title}
                  </p>
                  {notices.length > 1 && (
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label="Previous notice"
                        onClick={() =>
                          setNoticeIndex((i) => (i - 1 + notices.length) % notices.length)
                        }
                        className="rounded-lg p-0.5 text-[#8b6b58] hover:bg-[#ffedd5] hover:text-[#4b2a16]"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="text-[10px] font-semibold text-[#8b6b58]">
                        {(noticeIndex % notices.length) + 1}/{notices.length}
                      </span>
                      <button
                        type="button"
                        aria-label="Next notice"
                        onClick={() => setNoticeIndex((i) => (i + 1) % notices.length)}
                        className="rounded-lg p-0.5 text-[#8b6b58] hover:bg-[#ffedd5] hover:text-[#4b2a16]"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                </div>
                <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#8b6b58]">
                  {currentNotice.content}
                </p>
              </div>
            </div>
          </Card>
        )
      )}

      {/* One-Time Newcomer Welcome Bonus */}
      {!loading && !newcomerClaimed && (
        <Card className="relative overflow-hidden border-[#f97316]/35 bg-gradient-to-r from-[#fff7ed] via-[#ffedd5] to-[#fff7ed]">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <Gift className="h-4 w-4 text-[#f97316]" />
                <span className="text-[11px] font-extrabold tracking-wide text-[#ea580c] uppercase">
                  Newcomer Welcome Bonus
                </span>
              </div>
              <h2 className="mt-1 text-sm font-extrabold text-[#4b2a16]">
                Claim {formatINR(newcomerAmount)} + {newcomerPoints} pts
              </h2>
              <p className="mt-0.5 text-xs text-[#8b6b58]">
                One-time starter sandbox credit to try deposits, payouts &amp; analytics.
              </p>
            </div>
            <Button
              variant="primary"
              size="sm"
              loading={claimingNewcomer}
              onClick={() => void handleClaimNewcomer()}
              className="shrink-0"
            >
              Claim Now
            </Button>
          </div>
        </Card>
      )}

      {/* Task Rewards */}
      <section id="task-rewards-section" className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ListChecks className="h-4 w-4 text-[#f97316]" />
            <h2 className="text-sm font-extrabold text-[#4b2a16]">Task Rewards</h2>
          </div>
          <span className="text-[11px] font-semibold text-[#8b6b58]">
            {tasks.filter((t) => t.claimed).length}/{tasks.length} claimed
          </span>
        </div>

        {loading && !summary ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full rounded-2xl" />
            <Skeleton className="h-20 w-full rounded-2xl" />
          </div>
        ) : tasks.length === 0 ? (
          <EmptyState
            icon={<Trophy className="h-5 w-5" />}
            title="No active tasks"
            description="Check back later for new sandbox reward milestones."
          />
        ) : (
          <div className="space-y-2.5">
            {tasks.map((task) => {
              const target = Math.max(task.target || 1, 1);
              const pct = Math.min(100, Math.round((task.progress / target) * 100));

              return (
                <Card key={task.id} padding="sm">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="text-xs font-bold text-[#4b2a16]">{task.title}</p>
                        <Badge variant="primary" className="px-2 py-0 text-[10px]">
                          +{task.rewardPoints} pts
                        </Badge>
                        {typeof task.rewardPaise === "number" && task.rewardPaise > 0 && (
                          <Badge variant="success" className="px-2 py-0 text-[10px]">
                            +{formatINR(task.rewardPaise)}
                          </Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-[11px] text-[#8b6b58]">
                        {task.description}
                      </p>

                      <div className="mt-2 flex items-center gap-2">
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#fff7ed]">
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              task.completed ? "bg-[#0f8f5f]" : "bg-[#f97316]"
                            }`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <span className="text-[10.5px] font-semibold text-[#8b6b58]">
                          {Math.min(task.progress, target)}/{target}
                        </span>
                      </div>
                    </div>

                    <div className="shrink-0 pt-0.5">
                      {task.claimed ? (
                        <span className="inline-flex items-center gap-1 rounded-xl bg-[#ecfdf5] px-2.5 py-1.5 text-[11px] font-bold text-[#0f8f5f]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          Claimed
                        </span>
                      ) : task.completed ? (
                        <Button
                          size="sm"
                          variant="primary"
                          loading={claimingTaskId === task.id}
                          onClick={() => void handleClaimTask(task.id)}
                        >
                          Claim
                        </Button>
                      ) : (
                        <span className="inline-block rounded-xl bg-[#fff7ed] px-2.5 py-1.5 text-[11px] font-semibold text-[#8b6b58]">
                          In Progress
                        </span>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Orders Preview */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold text-[#4b2a16]">Recent Orders</h2>
          <button
            type="button"
            onClick={() => onNavigate?.("payment")}
            className="text-xs font-bold text-[#f97316] hover:text-[#ea580c]"
          >
            View All &rarr;
          </button>
        </div>

        {loading && !summary ? (
          <Skeleton className="h-24 w-full rounded-2xl" />
        ) : recentOrders.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-5 w-5" />}
            title="No orders yet"
            description="Create a sandbox deposit or payout order to track it right here."
            action={
              <Button size="sm" onClick={() => onNavigate?.("payment", "deposit")}>
                Make First Deposit
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            {recentOrders.slice(0, 4).map((order) => {
              const isDeposit = order.type === "deposit";
              return (
                <Card
                  key={order.id}
                  padding="sm"
                  onClick={() => onNavigate?.("payment")}
                  className="cursor-pointer transition hover:border-[#fb923c]"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                          isDeposit
                            ? "bg-[#ecfdf5] text-[#0f8f5f]"
                            : "bg-[#ffedd5] text-[#ea580c]"
                        }`}
                      >
                        {isDeposit ? (
                          <ArrowDownLeft className="h-4 w-4" />
                        ) : (
                          <ArrowUpRight className="h-4 w-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#4b2a16] capitalize">
                          {order.type} &bull; {order.method.toUpperCase()}
                        </p>
                        <p className="truncate text-[10.5px] text-[#8b6b58]">
                          {formatDate(order.createdAt)}
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={`text-xs font-extrabold ${
                          isDeposit ? "text-[#0f8f5f]" : "text-[#4b2a16]"
                        }`}
                      >
                        {isDeposit ? "+" : "-"}
                        {formatINR(order.amountPaise)}
                      </p>
                      <Badge status={order.status} className="mt-1 px-2 py-0 text-[10px]" />
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
