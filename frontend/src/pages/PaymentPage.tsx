import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Building2,
  Check,
  CheckCircle2,
  Clock,
  Coins,
  Copy,
  FileText,
  Plus,
  ReceiptText,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Wallet as WalletIcon,
  XCircle,
} from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { api, ApiError, formatDate, formatINR } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import type { Order, OrderMethod, OrderStatus, OrderType, Wallet } from "../types";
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
import { CryptoDepositModal } from "../components/CryptoDepositModal";

export interface PaymentPageProps {
  initialAction?: "deposit" | "payout" | null;
  onActionConsumed?: () => void;
}

type StatusFilter = "all" | "pending" | "submitted" | "completed" | "cancelled";
type TypeFilter = "all" | "deposit" | "payout";

type OrderCounts = Record<StatusFilter, number>;

const QUICK_AMOUNTS_INR = [100, 500, 1000, 2500, 5000] as const;

const STATUS_TABS: Array<{ id: StatusFilter; label: string }> = [
  { id: "all", label: "All" },
  { id: "pending", label: "Pending" },
  { id: "submitted", label: "Submitted" },
  { id: "completed", label: "Completed" },
  { id: "cancelled", label: "Cancelled" },
];

const METHODS: Array<{
  id: OrderMethod;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "upi", label: "UPI", Icon: Smartphone },
  { id: "bank", label: "Bank", Icon: Building2 },
  { id: "wallet", label: "Wallet", Icon: WalletIcon },
];

interface OrderExtended extends Order {
  settledAt?: string | null;
}

export function PaymentPage({ initialAction, onActionConsumed }: PaymentPageProps) {
  const { user, refreshUser, paymentQrValue } = useAuth();
  const { showToast } = useToast();

  const [orders, setOrders] = useState<OrderExtended[]>([]);
  const [counts, setCounts] = useState<OrderCounts>({
    all: 0,
    pending: 0,
    submitted: 0,
    completed: 0,
    cancelled: 0,
  });
  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");

  // Create order modal state
  const [createOpen, setCreateOpen] = useState(false);
  const [cryptoOpen, setCryptoOpen] = useState(false);
  const [orderType, setOrderType] = useState<OrderType>("deposit");
  const [amountInput, setAmountInput] = useState("500");
  const [method, setMethod] = useState<OrderMethod>("upi");
  const [selectedWalletId, setSelectedWalletId] = useState<string>("");
  const [note, setNote] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  // PIN verification state for payouts
  const [pinOpen, setPinOpen] = useState(false);
  const [pinError, setPinError] = useState<string | null>(null);
  const [pendingOrderPayload, setPendingOrderPayload] = useState<{
    type: OrderType;
    method: OrderMethod;
    amountPaise: number;
    walletId?: string;
    note?: string;
  } | null>(null);

  // Order detail modal state
  const [selectedOrder, setSelectedOrder] = useState<OrderExtended | null>(null);
  const [utrInput, setUtrInput] = useState("");
  const [detailError, setDetailError] = useState<string | null>(null);
  const [submittingRef, setSubmittingRef] = useState(false);
  const [settlingOrder, setSettlingOrder] = useState(false);
  const [cancellingOrder, setCancellingOrder] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const enabledWallets = useMemo(
    () => wallets.filter((w) => w.enabled),
    [wallets]
  );

  const loadOrders = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      try {
        const res = (await api.getOrders(
          statusFilter === "all" ? "all" : (statusFilter as OrderStatus),
          typeFilter
        )) as { orders: OrderExtended[]; counts?: Partial<OrderCounts> };

        const list = res.orders ?? [];
        setOrders(list);

        if (res.counts) {
          setCounts({
            all: Number(res.counts.all ?? list.length),
            pending: Number(res.counts.pending ?? 0),
            submitted: Number(res.counts.submitted ?? 0),
            completed: Number(res.counts.completed ?? 0),
            cancelled: Number(res.counts.cancelled ?? 0),
          });
        } else if (statusFilter === "all" && typeFilter === "all") {
          setCounts({
            all: list.length,
            pending: list.filter((o) => o.status === "pending").length,
            submitted: list.filter((o) => o.status === "submitted").length,
            completed: list.filter((o) => o.status === "completed").length,
            cancelled: list.filter((o) => o.status === "cancelled").length,
          });
        }
      } catch (err) {
        const msg =
          err instanceof ApiError ? err.message : "Failed to load orders.";
        showToast(msg, "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [statusFilter, typeFilter, showToast]
  );

  const loadWallets = useCallback(async () => {
    try {
      const res = await api.getWallets();
      const list = res.wallets ?? [];
      setWallets(list);
      const active = list.filter((w) => w.enabled);
      const def = active.find((w) => w.isDefault) ?? active[0];
      if (def) {
        setSelectedWalletId((prev) => prev || def.id);
      }
    } catch {
      // Non-blocking: wallet hint will guide the user if needed
    }
  }, []);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  useEffect(() => {
    void loadWallets();
  }, [loadWallets]);

  const openCreateModal = useCallback(
    (initialType: OrderType = "deposit") => {
      setOrderType(initialType);
      setAmountInput("500");
      setNote("");
      setCreateError(null);
      const defWallet =
        enabledWallets.find((w) => w.isDefault) ?? enabledWallets[0];
      if (defWallet) {
        setSelectedWalletId(defWallet.id);
        if (initialType === "payout") {
          setMethod(defWallet.type);
        } else {
          setMethod("upi");
        }
      } else {
        setSelectedWalletId("");
        setMethod("upi");
      }
      setCreateOpen(true);
    },
    [enabledWallets]
  );

  useEffect(() => {
    if (initialAction === "deposit" || initialAction === "payout") {
      openCreateModal(initialAction);
      onActionConsumed?.();
    }
  }, [initialAction, onActionConsumed, openCreateModal]);

  const handleSelectWallet = (walletId: string) => {
    setSelectedWalletId(walletId);
    const matched = enabledWallets.find((w) => w.id === walletId);
    if (matched) {
      setMethod(matched.type);
    }
  };

  const executeCreateOrder = async (
    payload: {
      type: OrderType;
      method: OrderMethod;
      amountPaise: number;
      walletId?: string;
      note?: string;
    },
    pin?: string
  ) => {
    setCreating(true);
    setPinError(null);
    setCreateError(null);
    try {
      const res = await api.createOrder({
        ...payload,
        pin,
      });
      setPinOpen(false);
      setCreateOpen(false);
      setPendingOrderPayload(null);
      showToast(
        `${payload.type === "deposit" ? "Deposit" : "Payout"} order ${res.order.orderNo ?? ""} created!`,
        "success"
      );
      await Promise.all([loadOrders(true), refreshUser()]);
      openOrderDetail(res.order);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not create order.";
      if (err instanceof ApiError && err.status === 403 && pinOpen) {
        setPinError(msg);
      } else {
        setPinOpen(false);
        setCreateOpen(true);
        setCreateError(msg);
      }
      showToast(msg, "error");
    } finally {
      setCreating(false);
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const rupees = Number(amountInput);
    if (!Number.isFinite(rupees) || rupees < 10) {
      setCreateError("Minimum order amount is ₹10.");
      return;
    }
    if (rupees > 1000000) {
      setCreateError("Maximum order amount is ₹10,00,000.");
      return;
    }

    const amountPaise = Math.round(rupees * 100);

    if (orderType === "payout") {
      if (enabledWallets.length === 0 || !selectedWalletId) {
        setCreateError(
          "Please add and enable a payout wallet in the Wallet tab before requesting a payout."
        );
        return;
      }
      if (user && amountPaise > user.balancePaise) {
        setCreateError(
          `Insufficient available balance (${formatINR(user.balancePaise)}).`
        );
        return;
      }
    }

    const payload = {
      type: orderType,
      method,
      amountPaise,
      walletId:
        orderType === "payout"
          ? selectedWalletId
          : selectedWalletId || undefined,
      note: note.trim() || undefined,
    };

    if (orderType === "payout" && user?.hasPin) {
      setPendingOrderPayload(payload);
      setPinError(null);
      setCreateOpen(false);
      setPinOpen(true);
      return;
    }

    await executeCreateOrder(payload);
  };

  const openOrderDetail = (order: OrderExtended) => {
    setSelectedOrder(order);
    setUtrInput(order.referenceUtr ?? "");
    setDetailError(null);
  };

  const copyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      showToast(`${label} copied!`, "success");
      window.setTimeout(() => {
        setCopiedKey((prev) => (prev === key ? null : prev));
      }, 1800);
    } catch {
      showToast("Clipboard permission unavailable.", "error");
    }
  };

  const handleSubmitReference = async (settleNow: boolean) => {
    if (!selectedOrder) return;
    const trimmedUtr = utrInput.trim();
    const resolvedUtr =
      settleNow && !trimmedUtr
        ? `SBX${Date.now().toString().slice(-9)}`
        : trimmedUtr;

    if (resolvedUtr.length < 4 || resolvedUtr.length > 40) {
      setDetailError("Reference / UTR must be between 4 and 40 characters.");
      return;
    }

    setDetailError(null);
    if (settleNow) setSettlingOrder(true);
    else setSubmittingRef(true);

    try {
      const res = await api.submitOrder(selectedOrder.id, resolvedUtr, settleNow);
      setSelectedOrder(res.order);
      setUtrInput(res.order.referenceUtr ?? resolvedUtr);
      showToast(
        settleNow
          ? selectedOrder.type === "deposit"
            ? "Deposit settled & credited!"
            : "Payout marked completed!"
          : "Reference UTR submitted for verification.",
        "success"
      );
      await Promise.all([loadOrders(true), refreshUser()]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to update order.";
      setDetailError(msg);
      showToast(msg, "error");
    } finally {
      setSettlingOrder(false);
      setSubmittingRef(false);
    }
  };

  const handleCancelOrder = async () => {
    if (!selectedOrder) return;
    setDetailError(null);
    setCancellingOrder(true);
    try {
      const res = await api.cancelOrder(selectedOrder.id);
      setSelectedOrder(res.order);
      showToast(
        selectedOrder.type === "payout"
          ? "Payout cancelled & frozen balance refunded."
          : "Order cancelled.",
        "info"
      );
      await Promise.all([loadOrders(true), refreshUser()]);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to cancel order.";
      setDetailError(msg);
      showToast(msg, "error");
    } finally {
      setCancellingOrder(false);
    }
  };

  return (
    <div className="min-h-full">
      <PageHeader
        title="Payments"
        subtitle="Create & track your orders"
        rightAction={
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadOrders(true)}
              aria-label="Refresh orders"
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#f3e4d4] bg-white text-[#8b6b58] transition hover:border-[#fb923c] hover:text-[#f97316]"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshing ? "animate-spin" : ""}`}
              />
            </button>
            <Button
              size="sm"
              variant="secondary"
              leftIcon={<Coins className="h-3.5 w-3.5 text-[#f97316]" />}
              onClick={() => setCryptoOpen(true)}
            >
              Crypto
            </Button>
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => openCreateModal("deposit")}
            >
              New Order
            </Button>
          </div>
        }
      />

      <div className="space-y-3.5 px-4 py-4 animate-fade-in">
        {/* Type Toggle: All | Deposit | Payout */}
        <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-1">
          {(
            [
              { id: "all", label: "All Types" },
              { id: "deposit", label: "Deposit" },
              { id: "payout", label: "Payout" },
            ] as const
          ).map((item) => {
            const active = typeFilter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTypeFilter(item.id)}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  active
                    ? "bg-[#f97316] text-white shadow-xs"
                    : "text-[#8b6b58] hover:text-[#4b2a16]"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {/* Status Filter Pills with Counts */}
        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {STATUS_TABS.map((tab) => {
            const active = statusFilter === tab.id;
            const count = counts[tab.id] ?? 0;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  active
                    ? "border-[#f97316] bg-[#ffedd5] text-[#ea580c]"
                    : "border-[#f3e4d4] bg-white text-[#8b6b58] hover:border-[#fb923c]"
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.2 text-[10px] font-extrabold ${
                    active
                      ? "bg-[#f97316] text-white"
                      : "bg-[#fff7ed] text-[#8b6b58]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Order List */}
        {loading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
            <Skeleton className="h-24 w-full rounded-2xl" />
          </div>
        ) : orders.length === 0 ? (
          <EmptyState
            icon={<ReceiptText className="h-5 w-5" />}
            title="No matching orders"
            description="Create a deposit to top up your balance or submit a payout request to a saved wallet."
            action={
              <Button
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() =>
                  openCreateModal(
                    typeFilter === "payout" ? "payout" : "deposit"
                  )
                }
              >
                + New Order
              </Button>
            }
          />
        ) : (
          <div className="space-y-2.5">
            {orders.map((order) => {
              const isDeposit = order.type === "deposit";
              return (
                <Card
                  key={order.id}
                  padding="sm"
                  onClick={() => openOrderDetail(order)}
                  className="cursor-pointer transition hover:border-[#fb923c] active:scale-[0.995]"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
                          isDeposit
                            ? "bg-[#ecfdf5] text-[#0f8f5f]"
                            : "bg-[#ffedd5] text-[#ea580c]"
                        }`}
                      >
                        {isDeposit ? (
                          <ArrowDownLeft className="h-5 w-5" />
                        ) : (
                          <ArrowUpRight className="h-5 w-5" />
                        )}
                      </div>

                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-extrabold text-[#4b2a16]">
                            {order.orderNo || order.id.slice(0, 8)}
                          </span>
                          <Badge variant="sandbox" className="px-2 py-0 text-[10px]">
                            {order.method.toUpperCase()}
                          </Badge>
                        </div>

                        <p className="mt-0.5 truncate text-xs font-semibold text-[#4b2a16]">
                          {isDeposit ? "Deposit" : "Payout"}
                          {order.walletLabel ? ` • ${order.walletLabel}` : ""}
                        </p>

                        {order.walletIdentifier && (
                          <p className="truncate font-mono text-[11px] text-[#8b6b58]">
                            {order.walletIdentifier}
                          </p>
                        )}

                        <p className="mt-1 flex items-center gap-1 text-[10.5px] text-[#8b6b58]">
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>{formatDate(order.createdAt)}</span>
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <p
                        className={`text-sm font-extrabold ${
                          isDeposit ? "text-[#0f8f5f]" : "text-[#4b2a16]"
                        }`}
                      >
                        {isDeposit ? "+" : "-"}
                        {formatINR(order.amountPaise)}
                      </p>
                      <Badge status={order.status} className="mt-1.5" />
                      {order.referenceUtr && (
                        <p className="mt-1 font-mono text-[10px] text-[#8b6b58]">
                          UTR: {order.referenceUtr}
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

      {/* Create Order Bottom-Sheet Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Order"
        subtitle={
          user
            ? `Available Balance: ${formatINR(user.balancePaise)}`
            : "Simulated INR ledger order"
        }
      >
        <form onSubmit={handleCreateSubmit} className="space-y-4">
          {/* Deposit vs Payout Toggle */}
          <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-1">
            <button
              type="button"
              onClick={() => {
                setOrderType("deposit");
                setCreateError(null);
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
                orderType === "deposit"
                  ? "bg-[#0f8f5f] text-white shadow-xs"
                  : "text-[#8b6b58] hover:text-[#4b2a16]"
              }`}
            >
              <ArrowDownLeft className="h-3.5 w-3.5" />
              <span>Deposit (Add Funds)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setOrderType("payout");
                setCreateError(null);
                const def =
                  enabledWallets.find((w) => w.isDefault) ?? enabledWallets[0];
                if (def) {
                  setSelectedWalletId(def.id);
                  setMethod(def.type);
                }
              }}
              className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
                orderType === "payout"
                  ? "bg-[#f97316] text-white shadow-xs"
                  : "text-[#8b6b58] hover:text-[#4b2a16]"
              }`}
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              <span>Payout (Withdraw)</span>
            </button>
          </div>

          {/* Quick Amount Chips */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#4b2a16]">Quick Amount</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_AMOUNTS_INR.map((amt) => {
                const selected = Number(amountInput) === amt;
                return (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => {
                      setAmountInput(String(amt));
                      setCreateError(null);
                    }}
                    className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                      selected
                        ? "border-[#f97316] bg-[#ffedd5] text-[#ea580c]"
                        : "border-[#f3e4d4] bg-white text-[#4b2a16] hover:border-[#fb923c]"
                    }`}
                  >
                    ₹{amt.toLocaleString("en-IN")}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom INR Amount */}
          <Input
            label="Amount (INR)"
            type="number"
            min={10}
            max={1000000}
            step="1"
            inputMode="decimal"
            placeholder="Enter amount in ₹"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            leftAddon={<span>₹</span>}
            hint={
              orderType === "deposit"
                ? "Funds are credited once the order is settled."
                : "Amount is reserved in Frozen Balance until settled or cancelled."
            }
          />

          {/* Method Selector */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#4b2a16]">Payment Rail</p>
            <div className="grid grid-cols-3 gap-2">
              {METHODS.map(({ id, label, Icon }) => {
                const active = method === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setMethod(id)}
                    className={`flex items-center justify-center gap-1.5 rounded-xl border py-2.5 text-xs font-bold transition ${
                      active
                        ? "border-[#f97316] bg-[#ffedd5] text-[#ea580c]"
                        : "border-[#f3e4d4] bg-white text-[#8b6b58] hover:border-[#fb923c]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Saved Wallet Selector (Required for Payout, optional for Deposit) */}
          {orderType === "payout" && (
            <div className="space-y-1.5">
              <label
                htmlFor="payout-wallet-select"
                className="block text-xs font-semibold text-[#4b2a16]"
              >
                Destination Payout Wallet
              </label>

              {enabledWallets.length === 0 ? (
                <div className="rounded-2xl border border-[#f59e0b]/35 bg-[#fffbeb] p-3 text-xs leading-relaxed text-[#92400e]">
                  No enabled payout wallet saved yet. Open the{" "}
                  <strong className="text-[#4b2a16]">Wallet</strong> tab at the bottom
                  to save your UPI ID, bank account, or wallet reference first.
                </div>
              ) : (
                <select
                  id="payout-wallet-select"
                  value={selectedWalletId}
                  onChange={(e) => handleSelectWallet(e.target.value)}
                  className="h-11 w-full rounded-xl border border-[#f3e4d4] bg-white px-3 text-sm font-medium text-[#4b2a16] focus:border-[#f97316] focus:ring-2 focus:ring-[#f97316]/15 focus:outline-none"
                >
                  {enabledWallets.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.label} ({w.provider}) — {w.identifier}
                    </option>
                  ))}
                </select>
              )}
            </div>
          )}

          {orderType === "payout" && user?.hasPin && (
            <div className="flex items-center gap-2 rounded-xl border border-[#f3e4d4] bg-[#fff7ed] px-3 py-2 text-[11px] font-medium text-[#8b6b58]">
              <ShieldCheck className="h-4 w-4 shrink-0 text-[#f97316]" />
              <span>6-digit Security PIN will be requested to authorize this payout.</span>
            </div>
          )}

          <Input
            label="Note (Optional)"
            placeholder="e.g. Monthly test transfer"
            maxLength={200}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            leftAddon={<FileText className="h-3.5 w-3.5 text-[#f97316]" />}
          />

          {createError && (
            <div className="rounded-xl border border-[#ef4444]/25 bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#ef4444]">
              {createError}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setCreateOpen(false)}
              disabled={creating}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              fullWidth
              loading={creating}
              disabled={orderType === "payout" && enabledWallets.length === 0}
            >
              {orderType === "deposit" ? "Create Deposit" : "Request Payout"}
            </Button>
          </div>
        </form>
      </Modal>

      {/* PIN Modal for Payout Authorization */}
      <PinModal
        open={pinOpen}
        onClose={() => {
          setPinOpen(false);
          setPinError(null);
          setCreateOpen(true);
        }}
        mode="verify"
        title="Authorize Payout"
        subtitle={
          pendingOrderPayload
            ? `Enter your 6-digit PIN to reserve ${formatINR(pendingOrderPayload.amountPaise)}.`
            : undefined
        }
        loading={creating}
        error={pinError}
        onSubmit={async (pin) => {
          if (!pendingOrderPayload) return;
          await executeCreateOrder(pendingOrderPayload, pin);
        }}
      />

      {/* Order Detail Modal */}
      <Modal
        open={Boolean(selectedOrder)}
        onClose={() => setSelectedOrder(null)}
        title={selectedOrder?.orderNo || "Order Details"}
        subtitle={
          selectedOrder
            ? `${selectedOrder.type === "deposit" ? "Deposit" : "Payout"} • ${selectedOrder.method.toUpperCase()}`
            : undefined
        }
      >
        {selectedOrder && (
          <div className="space-y-4">
            {/* Summary Banner */}
            <div className="flex items-center justify-between rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-4">
              <div>
                <p className="text-[11px] font-semibold text-[#8b6b58] uppercase">
                  Order Amount
                </p>
                <p
                  className={`mt-0.5 text-2xl font-extrabold ${
                    selectedOrder.type === "deposit"
                      ? "text-[#0f8f5f]"
                      : "text-[#4b2a16]"
                  }`}
                >
                  {selectedOrder.type === "deposit" ? "+" : "-"}
                  {formatINR(selectedOrder.amountPaise)}
                </p>
              </div>
              <Badge status={selectedOrder.status} className="px-3 py-1 text-xs" />
            </div>

            {/* Metadata Rows */}
            <div className="space-y-2 rounded-2xl border border-[#f3e4d4] bg-white p-3.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8b6b58]">Order ID</span>
                <button
                  type="button"
                  onClick={() =>
                    void copyText(
                      "orderId",
                      selectedOrder.orderNo || selectedOrder.id,
                      "Order ID"
                    )
                  }
                  className="inline-flex items-center gap-1.5 font-mono font-bold text-[#4b2a16] hover:text-[#f97316]"
                >
                  <span>{selectedOrder.orderNo || selectedOrder.id}</span>
                  {copiedKey === "orderId" ? (
                    <Check className="h-3.5 w-3.5 text-[#0f8f5f]" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-[#8b6b58]" />
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[#8b6b58]">Created</span>
                <span className="font-semibold text-[#4b2a16]">
                  {formatDate(selectedOrder.createdAt)}
                </span>
              </div>

              {(selectedOrder.settledAt || selectedOrder.completedAt) && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8b6b58]">Settled</span>
                  <span className="font-semibold text-[#0f8f5f]">
                    {formatDate(
                      (selectedOrder.settledAt || selectedOrder.completedAt)!
                    )}
                  </span>
                </div>
              )}

              {selectedOrder.walletLabel && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8b6b58]">Wallet</span>
                  <span className="truncate font-semibold text-[#4b2a16]">
                    {selectedOrder.walletLabel}
                    {selectedOrder.walletIdentifier
                      ? ` (${selectedOrder.walletIdentifier})`
                      : ""}
                  </span>
                </div>
              )}

              {selectedOrder.referenceUtr && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[#8b6b58]">Reference / UTR</span>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        "utr",
                        selectedOrder.referenceUtr!,
                        "Reference UTR"
                      )
                    }
                    className="inline-flex items-center gap-1.5 font-mono font-bold text-[#4b2a16] hover:text-[#f97316]"
                  >
                    <span>{selectedOrder.referenceUtr}</span>
                    {copiedKey === "utr" ? (
                      <Check className="h-3.5 w-3.5 text-[#0f8f5f]" />
                    ) : (
                      <Copy className="h-3.5 w-3.5 text-[#8b6b58]" />
                    )}
                  </button>
                </div>
              )}

              {selectedOrder.note && (
                <div className="border-t border-[#f3e4d4] pt-2">
                  <span className="block text-[#8b6b58]">Note</span>
                  <p className="mt-0.5 font-medium text-[#4b2a16]">
                    {selectedOrder.note}
                  </p>
                </div>
              )}
            </div>

            {/* Payment QR Code (Pending Deposit Orders) */}
            {selectedOrder.status === "pending" &&
              selectedOrder.type === "deposit" && (
                <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#f3e4d4] bg-white p-4 text-center shadow-xs">
                  <div>
                    <p className="text-xs font-extrabold text-[#4b2a16]">
                      Scan QR to Pay {formatINR(selectedOrder.amountPaise)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#8b6b58]">
                      Scan using any UPI / QR scanner app
                    </p>
                  </div>

                  <div className="rounded-2xl border border-[#f3e4d4] bg-white p-3">
                    <QRCodeSVG
                      value={paymentQrValue}
                      size={180}
                      bgColor="#ffffff"
                      fgColor="#4b2a16"
                      level="M"
                    />
                  </div>

                  <div className="w-full space-y-1.5">
                    <p className="break-words rounded-xl bg-[#fff7ed] px-3 py-2 font-mono text-[11px] font-semibold text-[#4b2a16]">
                      {paymentQrValue}
                    </p>
                    <button
                      type="button"
                      onClick={() => void copyText("qr", paymentQrValue, "QR text")}
                      className="inline-flex items-center gap-1 rounded-xl border border-[#f3e4d4] bg-white px-3 py-1.5 text-[11px] font-semibold text-[#8b6b58] transition hover:border-[#fb923c] hover:text-[#4b2a16]"
                    >
                      {copiedKey === "qr" ? (
                        <Check className="h-3 w-3 text-[#0f8f5f]" />
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                      <span>{copiedKey === "qr" ? "Copied" : "Copy QR Text"}</span>
                    </button>
                  </div>
                </div>
              )}

            {/* Pending Actions */}
            {selectedOrder.status === "pending" && (
              <div className="space-y-3 rounded-2xl border border-[#fb923c]/35 bg-[#fff7ed] p-3.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-extrabold text-[#4b2a16]">
                    Submit UTR / Reference
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setUtrInput(`SBX${Date.now().toString().slice(-9)}`)
                    }
                    className="text-[11px] font-bold text-[#f97316] hover:text-[#ea580c]"
                  >
                    Generate Sample UTR
                  </button>
                </div>

                <Input
                  placeholder="Enter 4-40 char UTR / Ref (e.g. 429811023456)"
                  maxLength={40}
                  value={utrInput}
                  onChange={(e) => {
                    setUtrInput(e.target.value);
                    setDetailError(null);
                  }}
                />

                {detailError && (
                  <p className="text-xs font-medium text-[#ef4444]">
                    {detailError}
                  </p>
                )}

                <div className="grid grid-cols-1 gap-2">
                  <Button
                    variant="primary"
                    fullWidth
                    loading={settlingOrder}
                    disabled={submittingRef || cancellingOrder}
                    leftIcon={<CheckCircle2 className="h-4 w-4" />}
                    onClick={() => void handleSubmitReference(true)}
                  >
                    Confirm &amp; Settle
                  </Button>

                  <Button
                    variant="secondary"
                    fullWidth
                    loading={submittingRef}
                    disabled={settlingOrder || cancellingOrder}
                    onClick={() => void handleSubmitReference(false)}
                  >
                    Submit Reference
                  </Button>

                  <Button
                    variant="danger"
                    fullWidth
                    loading={cancellingOrder}
                    disabled={settlingOrder || submittingRef}
                    leftIcon={<XCircle className="h-4 w-4" />}
                    onClick={() => void handleCancelOrder()}
                  >
                    {selectedOrder.type === "payout"
                      ? "Cancel Order & Refund Balance"
                      : "Cancel Order"}
                  </Button>
                </div>
              </div>
            )}

            {/* Submitted Actions */}
            {selectedOrder.status === "submitted" && (
              <div className="space-y-2.5 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-3.5">
                <p className="text-xs leading-relaxed text-[#8b6b58]">
                  This order reference is submitted and awaiting review. You can
                  still cancel it{" "}
                  {selectedOrder.type === "payout"
                    ? "to refund the frozen payout balance back to Available Balance."
                    : "if needed."}
                </p>
                {detailError && (
                  <p className="text-xs font-medium text-[#ef4444]">
                    {detailError}
                  </p>
                )}
                <Button
                  variant="danger"
                  fullWidth
                  loading={cancellingOrder}
                  leftIcon={<XCircle className="h-4 w-4" />}
                  onClick={() => void handleCancelOrder()}
                >
                  {selectedOrder.type === "payout"
                    ? "Cancel Order & Refund Balance"
                    : "Cancel Order"}
                </Button>
              </div>
            )}
          </div>
        )}
      </Modal>

      <CryptoDepositModal
        open={cryptoOpen}
        onClose={() => setCryptoOpen(false)}
        onSuccess={() => void loadOrders(true)}
      />
    </div>
  );
}
