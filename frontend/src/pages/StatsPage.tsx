import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Check,
  Copy,
  Link2,
  Share2,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
} from "lucide-react";
import { api, ApiError, formatDate, formatINR } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import type { StatsResponse, TeamMember, TeamResponse } from "../types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
} from "../components/UI";

type StatsTabMode = "statistics" | "team";

interface ExtendedStatsTotals {
  depositPaise: number;
  payoutPaise: number;
  netPaise?: number;
  volumePaise?: number;
  pointsEarned?: number;
  completedCount: number;
  pendingCount: number;
  cancelledCount?: number;
  totalOrders?: number;
  completionRate?: number;
}

interface ExtendedStatsResponse extends Omit<StatsResponse, "totals"> {
  totals: ExtendedStatsTotals;
}

interface TierSpec {
  level: number;
  minReferrals: number;
  commissionRate: number;
  label: string;
}

interface ExtendedTeamMember extends TeamMember {
  completedOrders?: number;
}

interface ExtendedTeamResponse extends Omit<TeamResponse, "summary" | "members"> {
  tierLevel?: number;
  commissionRate?: number;
  tiers?: TierSpec[];
  summary: {
    totalMembers: number;
    activeMembers: number;
    totalRewardPoints?: number;
    totalBonusPoints?: number;
    totalCommissionPaise?: number;
  };
  members: ExtendedTeamMember[];
}

const DEFAULT_TIERS: TierSpec[] = [
  { level: 1, minReferrals: 0, commissionRate: 0.2, label: "Starter" },
  { level: 2, minReferrals: 3, commissionRate: 0.35, label: "Silver" },
  { level: 3, minReferrals: 10, commissionRate: 0.5, label: "Gold" },
  { level: 4, minReferrals: 25, commissionRate: 0.75, label: "Platinum" },
];

function formatShortDay(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return isoDate.slice(5);
  return new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    month: "short",
  }).format(d);
}

function formatCompactINR(paise: number): string {
  const rupees = Math.round(paise / 100);
  if (rupees >= 100000) return `₹${(rupees / 100000).toFixed(1)}L`;
  if (rupees >= 1000) return `₹${(rupees / 1000).toFixed(rupees >= 10000 ? 0 : 1)}k`;
  return `₹${rupees}`;
}

export function StatsPage() {
  const { user } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<StatsTabMode>("statistics");
  const [days, setDays] = useState<7 | 30>(7);

  const [stats, setStats] = useState<ExtendedStatsResponse | null>(null);
  const [team, setTeam] = useState<ExtendedTeamResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);
  const [loadingTeam, setLoadingTeam] = useState(true);

  const [activeBarIdx, setActiveBarIdx] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadStats = useCallback(
    async (rangeDays: 7 | 30) => {
      setLoadingStats(true);
      try {
        const res = (await api.getStats(rangeDays)) as ExtendedStatsResponse;
        setStats(res);
        setActiveBarIdx(null);
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : "Failed to load statistics.";
        showToast(msg, "error");
      } finally {
        setLoadingStats(false);
      }
    },
    [showToast]
  );

  const loadTeam = useCallback(async () => {
    setLoadingTeam(true);
    try {
      const res = (await api.getTeam()) as ExtendedTeamResponse;
      setTeam(res);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load referral team.";
      showToast(msg, "error");
    } finally {
      setLoadingTeam(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadStats(days);
  }, [days, loadStats]);

  useEffect(() => {
    void loadTeam();
  }, [loadTeam]);

  const totals = stats?.totals;
  const depositPaise = totals?.depositPaise ?? 0;
  const payoutPaise = totals?.payoutPaise ?? 0;
  const totalVolumePaise = totals?.volumePaise ?? depositPaise + payoutPaise;
  const completedCount = totals?.completedCount ?? 0;
  const pendingCount = totals?.pendingCount ?? 0;
  const cancelledCount = totals?.cancelledCount ?? 0;
  const totalOrdersCount =
    totals?.totalOrders ?? completedCount + pendingCount + cancelledCount;
  const completionRate =
    totals?.completionRate ??
    (totalOrdersCount > 0
      ? Math.round((completedCount / totalOrdersCount) * 1000) / 10
      : 0);
  const pointsEarned = totals?.pointsEarned ?? 0;

  const series = useMemo(() => stats?.series ?? [], [stats]);

  const maxBarPaise = useMemo(() => {
    let max = 0;
    for (const pt of series) {
      if (pt.depositPaise > max) max = pt.depositPaise;
      if (pt.payoutPaise > max) max = pt.payoutPaise;
    }
    return max > 0 ? max : 10000;
  }, [series]);

  const activePoint =
    activeBarIdx !== null && series[activeBarIdx]
      ? series[activeBarIdx]
      : null;

  const inviteCode = team?.inviteCode || user?.inviteCode || "SHAKTI";
  const shareUrl = `${window.location.origin}/?ref=${encodeURIComponent(inviteCode)}`;

  const copyValue = async (key: string, value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      showToast(`${label} copied!`, "success");
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      showToast("Could not access clipboard.", "error");
    }
  };

  const handleShareInvite = async () => {
    const shareText = `Join PayShakti Sandbox Wallet using my invite code ${inviteCode}: ${shareUrl}`;
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "Join PayShakti",
          text: `Use my PayShakti invite code ${inviteCode}`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        // Ignore user cancel; fallback only on unsupported errors
        if (err instanceof Error && err.name === "AbortError") return;
      }
    }
    await copyValue("share", shareText, "Invite message");
  };

  const tiers = team?.tiers && team.tiers.length > 0 ? team.tiers : DEFAULT_TIERS;
  const activeTierLevel = team?.tierLevel ?? 1;
  const bonusPoints =
    team?.summary.totalBonusPoints ?? team?.summary.totalRewardPoints ?? 0;

  return (
    <div className="min-h-full">
      <PageHeader
        title={mode === "statistics" ? "Statistics" : "Team & Referrals"}
        subtitle={
          mode === "statistics"
            ? "Ledger volume & completion metrics"
            : "Invite friends & track commission tiers"
        }
      />

      <div className="space-y-4 px-4 py-4 animate-fade-in">
        {/* Segmented Top Switch */}
        <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-1">
          <button
            type="button"
            onClick={() => setMode("statistics")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
              mode === "statistics"
                ? "bg-[#f97316] text-white shadow-xs"
                : "text-[#8b6b58] hover:text-[#4b2a16]"
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>Statistics</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("team")}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
              mode === "team"
                ? "bg-[#f97316] text-white shadow-xs"
                : "text-[#8b6b58] hover:text-[#4b2a16]"
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>Team &amp; Referrals</span>
          </button>
        </div>

        {mode === "statistics" ? (
          <>
            {/* Range Toggle */}
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold text-[#8b6b58]">
                Activity Window
              </p>
              <div className="inline-flex rounded-xl border border-[#f3e4d4] bg-white p-0.5">
                {([7, 30] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setDays(d)}
                    className={`rounded-lg px-3 py-1.5 text-xs font-bold transition ${
                      days === d
                        ? "bg-[#ffedd5] text-[#ea580c]"
                        : "text-[#8b6b58] hover:text-[#4b2a16]"
                    }`}
                  >
                    {d} Days
                  </button>
                ))}
              </div>
            </div>

            {loadingStats && !stats ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <Skeleton className="h-24 rounded-2xl" />
                  <Skeleton className="h-24 rounded-2xl" />
                  <Skeleton className="h-24 rounded-2xl" />
                  <Skeleton className="h-24 rounded-2xl" />
                </div>
                <Skeleton className="h-56 w-full rounded-2xl" />
              </div>
            ) : (
              <>
                {/* 4 KPI Cards */}
                <div className="grid grid-cols-2 gap-2.5">
                  <Card padding="sm">
                    <p className="text-[11px] font-semibold text-[#8b6b58]">
                      Total Volume
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#4b2a16]">
                      {formatINR(totalVolumePaise)}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                      Last {days} days settled
                    </p>
                  </Card>

                  <Card padding="sm">
                    <p className="text-[11px] font-semibold text-[#8b6b58]">
                      Deposits
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#0f8f5f]">
                      {formatINR(depositPaise)}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                      Sandbox credits
                    </p>
                  </Card>

                  <Card padding="sm">
                    <p className="text-[11px] font-semibold text-[#8b6b58]">
                      Payouts
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#ea580c]">
                      {formatINR(payoutPaise)}
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                      Settled withdrawals
                    </p>
                  </Card>

                  <Card padding="sm">
                    <p className="text-[11px] font-semibold text-[#8b6b58]">
                      Completion Rate
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#4b2a16]">
                      {completionRate}%
                    </p>
                    <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                      {completedCount} of {totalOrdersCount} orders
                    </p>
                  </Card>
                </div>

                {/* Responsive Hand-Coded SVG Bar Chart */}
                <Card>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-sm font-extrabold text-[#4b2a16]">
                        Daily Deposit vs Payout
                      </h2>
                      <p className="text-[11px] text-[#8b6b58]">
                        Tap or hover any day column for exact INR totals
                      </p>
                    </div>
                    <div className="flex items-center gap-3 text-[11px] font-semibold">
                      <span className="inline-flex items-center gap-1.5 text-[#4b2a16]">
                        <span className="h-2.5 w-2.5 rounded-xs bg-[#f97316]" />
                        Deposit
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-[#4b2a16]">
                        <span className="h-2.5 w-2.5 rounded-xs bg-[#4b2a16]" />
                        Payout
                      </span>
                    </div>
                  </div>

                  {/* Interactive Tooltip Readout */}
                  <div className="mt-3 flex min-h-10 items-center justify-between rounded-xl border border-[#f3e4d4] bg-[#fff7ed] px-3 py-2 text-xs">
                    {activePoint ? (
                      <>
                        <span className="font-bold text-[#4b2a16]">
                          {formatShortDay(activePoint.date)}
                        </span>
                        <div className="flex items-center gap-3 font-semibold">
                          <span className="text-[#f97316]">
                            In: {formatINR(activePoint.depositPaise)}
                          </span>
                          <span className="text-[#4b2a16]">
                            Out: {formatINR(activePoint.payoutPaise)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <span className="text-[11px] text-[#8b6b58]">
                        Showing {series.length} days &bull; Tap a bar to inspect daily volume
                      </span>
                    )}
                  </div>

                  <div className="mt-3 w-full">
                    {series.length === 0 ? (
                      <p className="py-8 text-center text-xs text-[#8b6b58]">
                        No chart data available for this window.
                      </p>
                    ) : (
                      <svg
                        viewBox="0 0 360 190"
                        className="h-48 w-full select-none"
                        role="img"
                        aria-label="Daily deposit and payout bar chart"
                        onMouseLeave={() => setActiveBarIdx(null)}
                      >
                        {(() => {
                          const padLeft = 42;
                          const padRight = 10;
                          const padTop = 14;
                          const padBottom = 26;
                          const chartW = 360 - padLeft - padRight;
                          const chartH = 190 - padTop - padBottom;
                          const slotW = chartW / Math.max(series.length, 1);
                          const ticks = [0, 0.5, 1];
                          const labelEvery = series.length > 10 ? 5 : 1;

                          return (
                            <>
                              {/* Horizontal Gridlines & Y Labels */}
                              {ticks.map((t) => {
                                const y = padTop + chartH * (1 - t);
                                const val = Math.round(maxBarPaise * t);
                                return (
                                  <g key={t}>
                                    <line
                                      x1={padLeft}
                                      y1={y}
                                      x2={360 - padRight}
                                      y2={y}
                                      stroke="#f3e4d4"
                                      strokeDasharray={t === 0 ? undefined : "3 3"}
                                      strokeWidth={1}
                                    />
                                    <text
                                      x={padLeft - 6}
                                      y={y + 3}
                                      textAnchor="end"
                                      fill="#8b6b58"
                                      fontSize="9"
                                      fontWeight="600"
                                    >
                                      {t === 0 ? "₹0" : formatCompactINR(val)}
                                    </text>
                                  </g>
                                );
                              })}

                              {/* Bars per Day */}
                              {series.map((pt, idx) => {
                                const xSlot = padLeft + idx * slotW;
                                const isActive = activeBarIdx === idx;
                                const innerW = Math.max(slotW * 0.74, 4);
                                const barW = Math.max(innerW / 2 - 1, 2);
                                const groupStartX = xSlot + (slotW - innerW) / 2;

                                const depH =
                                  pt.depositPaise > 0
                                    ? Math.max(
                                        (pt.depositPaise / maxBarPaise) * chartH,
                                        3
                                      )
                                    : 0;
                                const payH =
                                  pt.payoutPaise > 0
                                    ? Math.max(
                                        (pt.payoutPaise / maxBarPaise) * chartH,
                                        3
                                      )
                                    : 0;

                                const showXLabel =
                                  idx % labelEvery === 0 ||
                                  idx === series.length - 1;

                                return (
                                  <g
                                    key={pt.date}
                                    className="cursor-pointer"
                                    onMouseEnter={() => setActiveBarIdx(idx)}
                                    onClick={() => setActiveBarIdx(idx)}
                                  >
                                    {/* Highlight column background */}
                                    <rect
                                      x={xSlot}
                                      y={padTop}
                                      width={slotW}
                                      height={chartH}
                                      rx={4}
                                      fill={
                                        isActive
                                          ? "rgba(249, 115, 22, 0.1)"
                                          : "transparent"
                                      }
                                    />

                                    {/* Deposit bar */}
                                    <rect
                                      x={groupStartX}
                                      y={padTop + chartH - depH}
                                      width={barW}
                                      height={depH}
                                      rx={2}
                                      fill="#f97316"
                                      opacity={
                                        activeBarIdx === null || isActive ? 1 : 0.45
                                      }
                                    />

                                    {/* Payout bar */}
                                    <rect
                                      x={groupStartX + barW + 2}
                                      y={padTop + chartH - payH}
                                      width={barW}
                                      height={payH}
                                      rx={2}
                                      fill="#4b2a16"
                                      opacity={
                                        activeBarIdx === null || isActive ? 1 : 0.45
                                      }
                                    />

                                    {/* X-axis label */}
                                    {showXLabel && (
                                      <text
                                        x={xSlot + slotW / 2}
                                        y={190 - 8}
                                        textAnchor="middle"
                                        fill={isActive ? "#f97316" : "#8b6b58"}
                                        fontSize="8.5"
                                        fontWeight={isActive ? "700" : "600"}
                                      >
                                        {formatShortDay(pt.date)}
                                      </text>
                                    )}
                                  </g>
                                );
                              })}
                            </>
                          );
                        })()}
                      </svg>
                    )}
                  </div>
                </Card>

                {/* Rewards Summary Strip */}
                <Card className="border-[#fb923c]/30 bg-[#fff7ed]" padding="sm">
                  <div className="grid grid-cols-4 divide-x divide-[#f3e4d4] text-center">
                    <div className="px-1">
                      <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                        Points
                      </p>
                      <p className="mt-0.5 text-sm font-extrabold text-[#f97316]">
                        +{pointsEarned}
                      </p>
                    </div>
                    <div className="px-1">
                      <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                        Completed
                      </p>
                      <p className="mt-0.5 text-sm font-extrabold text-[#0f8f5f]">
                        {completedCount}
                      </p>
                    </div>
                    <div className="px-1">
                      <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                        Pending
                      </p>
                      <p className="mt-0.5 text-sm font-extrabold text-[#d97706]">
                        {pendingCount}
                      </p>
                    </div>
                    <div className="px-1">
                      <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                        Cancelled
                      </p>
                      <p className="mt-0.5 text-sm font-extrabold text-[#8b6b58]">
                        {cancelledCount}
                      </p>
                    </div>
                  </div>
                </Card>
              </>
            )}
          </>
        ) : (
          /* Team & Referrals View */
          <>
            {/* Warm Gradient Invite Card */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#fb923c] via-[#f97316] to-[#ea580c] p-5 text-white shadow-lg shadow-[#f97316]/25">
              <div
                className="pointer-events-none absolute -top-10 -right-10 h-32 w-32 rounded-full bg-white/15 blur-xl"
                aria-hidden="true"
              />
              <div className="relative z-10 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-white/18 px-3 py-1 text-[11px] font-bold">
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Invite &amp; Earn Points</span>
                  </div>
                  <span className="text-xs font-bold text-white/90">
                    Tier {activeTierLevel}
                  </span>
                </div>

                <div>
                  <p className="text-[11px] font-medium text-white/80">
                    Your Invite Code
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2 rounded-2xl border border-white/25 bg-black/15 px-3.5 py-2.5">
                    <span className="font-mono text-lg font-extrabold tracking-[0.18em]">
                      {inviteCode}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void copyValue("code", inviteCode, "Invite code")
                      }
                      className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-[#ea580c] transition hover:bg-[#fff7ed]"
                    >
                      {copiedKey === "code" ? (
                        <Check className="h-3.5 w-3.5 text-[#0f8f5f]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      <span>Copy</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={() =>
                      void copyValue("link", shareUrl, "Invite link")
                    }
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/30 bg-white/15 px-3 py-2.5 text-xs font-bold text-white transition hover:bg-white/25"
                  >
                    {copiedKey === "link" ? (
                      <Check className="h-3.5 w-3.5" />
                    ) : (
                      <Link2 className="h-3.5 w-3.5" />
                    )}
                    <span>Copy Invite Link</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleShareInvite()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-white px-3 py-2.5 text-xs font-bold text-[#ea580c] shadow-xs transition hover:bg-[#fff7ed]"
                  >
                    <Share2 className="h-3.5 w-3.5" />
                    <span>Share Invite</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Summary Metrics */}
            {loadingTeam && !team ? (
              <div className="space-y-2.5">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-36 w-full rounded-2xl" />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <Card padding="sm" className="text-center">
                    <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                      Total Members
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#4b2a16]">
                      {team?.summary.totalMembers ?? 0}
                    </p>
                  </Card>
                  <Card padding="sm" className="text-center">
                    <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                      Active
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#0f8f5f]">
                      {team?.summary.activeMembers ?? 0}
                    </p>
                  </Card>
                  <Card padding="sm" className="text-center">
                    <p className="text-[10.5px] font-semibold text-[#8b6b58]">
                      Bonus Points
                    </p>
                    <p className="mt-1 text-lg font-extrabold text-[#f97316]">
                      {bonusPoints}
                    </p>
                  </Card>
                </div>

                {/* Tier & Commission Ladder */}
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-[#f97316]" />
                    <h2 className="text-sm font-extrabold text-[#4b2a16]">
                      Tier &amp; Commission Ladder
                    </h2>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {tiers.map((tier) => {
                      const isActive = tier.level === activeTierLevel;
                      return (
                        <Card
                          key={tier.level}
                          padding="sm"
                          className={
                            isActive
                              ? "border-[#f97316] bg-[#fff7ed] ring-1 ring-[#f97316]/25"
                              : ""
                          }
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-extrabold text-[#4b2a16]">
                              Tier {tier.level} &bull; {tier.label}
                            </span>
                            {isActive && (
                              <Badge variant="primary" className="px-1.5 py-0 text-[9.5px]">
                                Active
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1.5 text-sm font-extrabold text-[#f97316]">
                            {tier.commissionRate}% Rate
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#8b6b58]">
                            {tier.minReferrals === 0
                              ? "Starter tier (0+ referrals)"
                              : `${tier.minReferrals}+ referred members`}
                          </p>
                        </Card>
                      );
                    })}
                  </div>
                </div>

                {/* Referred Members List */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Award className="h-4 w-4 text-[#f97316]" />
                      <h2 className="text-sm font-extrabold text-[#4b2a16]">
                        Referred Members
                      </h2>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void loadTeam()}
                      className="h-7 px-2 text-[11px]"
                    >
                      Refresh
                    </Button>
                  </div>

                  {!team || team.members.length === 0 ? (
                    <EmptyState
                      icon={<Users className="h-5 w-5" />}
                      title="No team members yet"
                      description="Share your invite code or referral link with friends to unlock higher commission tiers and earn +50 bonus points per signup."
                    />
                  ) : (
                    <div className="space-y-2">
                      {team.members.map((member) => {
                        const completed = member.completedOrders ?? 0;
                        const isActiveMember =
                          completed > 0 || (member.rewardEarnedPoints ?? 0) > 0;
                        return (
                          <Card key={member.id} padding="sm">
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex items-center gap-2">
                                  <p className="truncate text-xs font-extrabold text-[#4b2a16]">
                                    {member.name}
                                  </p>
                                  <Badge
                                    variant={isActiveMember ? "success" : "neutral"}
                                    className="px-2 py-0 text-[10px]"
                                  >
                                    {isActiveMember ? "Active" : "Joined"}
                                  </Badge>
                                </div>
                                <p className="mt-0.5 font-mono text-[11px] text-[#8b6b58]">
                                  {member.maskedPhone}
                                </p>
                                <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                                  Joined {formatDate(member.joinedAt)}
                                </p>
                              </div>

                              <div className="shrink-0 text-right">
                                <p className="inline-flex items-center gap-1 text-xs font-extrabold text-[#f97316]">
                                  <Trophy className="h-3.5 w-3.5" />
                                  <span>
                                    +{member.rewardEarnedPoints ?? 50} pts
                                  </span>
                                </p>
                                <p className="mt-0.5 text-[10.5px] text-[#8b6b58]">
                                  {completed} orders settled
                                </p>
                              </div>
                            </div>
                          </Card>
                        );
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
