import React, { useCallback, useEffect, useState } from "react";
import {
  Building2,
  ChevronDown,
  ChevronUp,
  Info,
  Plus,
  ShieldCheck,
  Smartphone,
  Star,
  Trash2,
  Wallet as WalletIcon,
} from "lucide-react";
import { api, ApiError } from "../api";
import { useToast } from "../context/AuthContext";
import type { TabId, Wallet, WalletType } from "../types";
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

export interface WalletPageProps {
  onNavigate?: (tab: TabId, section?: string) => void;
}

const PROVIDERS = [
  "Google Pay",
  "PhonePe",
  "Paytm",
  "BHIM",
  "Bank Transfer",
  "Amazon Pay",
] as const;

const UPI_REGEX = /^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9]{2,}$/;
const IFSC_REGEX = /^[A-Z]{4}0[A-Z0-9]{6}$/;

export function WalletPage(_props: WalletPageProps) {
  const { showToast } = useToast();

  const [wallets, setWallets] = useState<Wallet[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Add account modal state
  const [addOpen, setAddOpen] = useState(false);
  const [type, setType] = useState<WalletType>("upi");
  const [provider, setProvider] = useState<string>("Google Pay");
  const [label, setLabel] = useState("");
  const [holderName, setHolderName] = useState("");
  const [identifier, setIdentifier] = useState("");
  const [ifsc, setIfsc] = useState("");
  const [isDefault, setIsDefault] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<Wallet | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Collapsible safety guide
  const [guideOpen, setGuideOpen] = useState(false);

  const loadWallets = useCallback(async () => {
    try {
      const res = await api.getWallets();
      setWallets(res.wallets ?? []);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to load payout accounts.";
      showToast(msg, "error");
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void loadWallets();
  }, [loadWallets]);

  const resetForm = () => {
    setType("upi");
    setProvider("Google Pay");
    setLabel("");
    setHolderName("");
    setIdentifier("");
    setIfsc("");
    setIsDefault(wallets.length === 0);
    setFormError(null);
  };

  const openAddModal = () => {
    resetForm();
    setAddOpen(true);
  };

  const handleTypeSelect = (nextType: WalletType) => {
    setType(nextType);
    setFormError(null);
    if (nextType === "bank") {
      setProvider("Bank Transfer");
    } else if (nextType === "wallet" && provider === "Bank Transfer") {
      setProvider("Paytm");
    } else if (nextType === "upi" && provider === "Bank Transfer") {
      setProvider("Google Pay");
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLabel = label.trim();
    const cleanHolder = holderName.trim();
    const cleanIdentifier = identifier.trim();
    const cleanIfsc = ifsc.trim().toUpperCase();

    if (!cleanHolder) {
      setFormError("Enter the account holder name.");
      return;
    }

    if (type === "upi" && !UPI_REGEX.test(cleanIdentifier)) {
      setFormError("Enter a valid UPI ID (example: yourname@okicici or 9876543210@ybl).");
      return;
    }

    if (type === "bank") {
      if (!/^\d{9,18}$/.test(cleanIdentifier)) {
        setFormError("Enter a valid bank account number (9 to 18 digits).");
        return;
      }
      if (cleanIfsc && !IFSC_REGEX.test(cleanIfsc)) {
        setFormError("IFSC code must be 11 characters (example: HDFC0001234).");
        return;
      }
    }

    if (type === "wallet" && cleanIdentifier.length < 4) {
      setFormError("Enter a wallet mobile number or reference handle.");
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const resolvedLabel =
        cleanLabel ||
        (type === "upi"
          ? `${provider} UPI`
          : type === "bank"
            ? "Bank Account"
            : `${provider} Wallet`);

      await api.addWallet({
        type,
        provider,
        label: resolvedLabel,
        identifier: cleanIdentifier,
        holderName: cleanHolder,
        ifsc: type === "bank" && cleanIfsc ? cleanIfsc : undefined,
        isDefault,
      });

      showToast("Payout reference added securely.", "success");
      setAddOpen(false);
      await loadWallets();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not save payout account.";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetDefault = async (wallet: Wallet) => {
    setBusyId(wallet.id);
    try {
      await api.updateWallet(wallet.id, { isDefault: true });
      showToast(`${wallet.label} set as default payout account.`, "success");
      await loadWallets();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to update default account.";
      showToast(msg, "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEnabled = async (wallet: Wallet) => {
    setBusyId(wallet.id);
    try {
      await api.updateWallet(wallet.id, { enabled: !wallet.enabled });
      showToast(
        !wallet.enabled ? `${wallet.label} enabled.` : `${wallet.label} paused.`,
        "info"
      );
      await loadWallets();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not update account status.";
      showToast(msg, "error");
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteWallet(deleteTarget.id);
      showToast(`${deleteTarget.label} removed.`, "success");
      setDeleteTarget(null);
      await loadWallets();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Failed to delete payout account.";
      showToast(msg, "error");
    } finally {
      setDeleting(false);
    }
  };

  const getTypeIcon = (walletType: WalletType) => {
    if (walletType === "bank") return Building2;
    if (walletType === "wallet") return WalletIcon;
    return Smartphone;
  };

  return (
    <div className="min-h-full">
      <PageHeader
        title="Payout Wallets"
        subtitle="Saved UPI, bank & wallet references"
        rightAction={
          <Button
            size="sm"
            variant="primary"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={openAddModal}
          >
            Add
          </Button>
        }
      />

      <div className="space-y-4 px-4 py-4 animate-fade-in">
        {/* Hero Info Card */}
        <Card className="border-[#fb923c]/35 bg-gradient-to-br from-[#fff7ed] to-[#ffedd5]">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f97316] text-white shadow-xs">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold text-[#4b2a16]">
                Reference-Only Payout Accounts
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-[#8b6b58]">
                Accounts are stored strictly as payout references (UPI ID, bank number, or
                wallet label). PayShakti never asks for third-party wallet logins, OTPs, or
                banking passwords.
              </p>
            </div>
          </div>
        </Card>

        {/* Saved Payout Accounts List */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-extrabold tracking-wide text-[#8b6b58] uppercase">
              Saved Accounts ({wallets.length})
            </h3>
            {wallets.length > 0 && (
              <button
                type="button"
                onClick={openAddModal}
                className="text-xs font-bold text-[#f97316] hover:text-[#ea580c]"
              >
                + New Reference
              </button>
            )}
          </div>

          {loading ? (
            <div className="space-y-2.5">
              <Skeleton className="h-28 w-full rounded-2xl" />
              <Skeleton className="h-28 w-full rounded-2xl" />
            </div>
          ) : wallets.length === 0 ? (
            <EmptyState
              icon={<WalletIcon className="h-5 w-5" />}
              title="No payout accounts saved"
              description="Add a UPI ID, bank account, or wallet label to use when creating sandbox payout orders."
              action={
                <Button
                  size="sm"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={openAddModal}
                >
                  Add Payout Account
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {wallets.map((wallet) => {
                const Icon = getTypeIcon(wallet.type);
                const isBusy = busyId === wallet.id;

                return (
                  <Card
                    key={wallet.id}
                    className={`transition-opacity ${!wallet.enabled ? "opacity-75" : ""}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#fff7ed] text-[#f97316] border border-[#f3e4d4]">
                          <Icon className="h-5 w-5" />
                        </div>

                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="truncate text-sm font-extrabold text-[#4b2a16]">
                              {wallet.label}
                            </p>
                            <Badge variant="primary" className="text-[10px]">
                              {wallet.provider}
                            </Badge>
                            {wallet.isDefault && (
                              <Badge variant="success" className="text-[10px]">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                Default
                              </Badge>
                            )}
                          </div>

                          <p className="mt-1 truncate font-mono text-xs font-semibold text-[#4b2a16]">
                            {wallet.identifier}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[#8b6b58]">
                            Holder: {wallet.holderName}
                            {wallet.ifsc ? ` • IFSC: ${wallet.ifsc}` : ""}
                          </p>
                        </div>
                      </div>

                      {/* Enable/Disable toggle */}
                      <button
                        type="button"
                        role="switch"
                        aria-checked={wallet.enabled}
                        aria-label={`Toggle ${wallet.label}`}
                        disabled={isBusy}
                        onClick={() => void handleToggleEnabled(wallet)}
                        className={`relative mt-0.5 inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                          wallet.enabled ? "bg-[#0f8f5f]" : "bg-[#e5d3c0]"
                        }`}
                      >
                        <span
                          className={`inline-block h-4.5 w-4.5 transform rounded-full bg-white shadow-xs transition-transform ${
                            wallet.enabled ? "translate-x-5.5" : "translate-x-1"
                          }`}
                        />
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-between border-t border-[#f3e4d4] pt-2.5">
                      <span className="text-[11px] font-semibold text-[#8b6b58] uppercase">
                        {wallet.type} &bull; {wallet.enabled ? "Active" : "Paused"}
                      </span>

                      <div className="flex items-center gap-2">
                        {!wallet.isDefault && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={isBusy}
                            onClick={() => void handleSetDefault(wallet)}
                            className="h-7.5 px-2.5 text-[11px]"
                          >
                            Set Default
                          </Button>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setDeleteTarget(wallet)}
                          aria-label={`Delete ${wallet.label}`}
                          className="inline-flex h-7.5 items-center gap-1 rounded-xl border border-[#fecaca] bg-[#fef2f2] px-2.5 text-[11px] font-semibold text-[#ef4444] transition hover:bg-[#fee2e2]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Delete</span>
                        </button>
                      </div>
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>

        {/* Collapsible Wallet Safety Guide */}
        <Card padding="none" className="overflow-hidden">
          <button
            type="button"
            onClick={() => setGuideOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-4 py-3.5 text-left transition hover:bg-[#fff7ed]"
          >
            <div className="flex items-center gap-2.5">
              <Info className="h-4 w-4 text-[#f97316]" />
              <span className="text-xs font-extrabold text-[#4b2a16]">
                Wallet Safety Guide
              </span>
            </div>
            {guideOpen ? (
              <ChevronUp className="h-4 w-4 text-[#8b6b58]" />
            ) : (
              <ChevronDown className="h-4 w-4 text-[#8b6b58]" />
            )}
          </button>

          {guideOpen && (
            <div className="space-y-2 border-t border-[#f3e4d4] bg-[#fffaf5] px-4 py-3 text-xs leading-relaxed text-[#8b6b58]">
              <p>
                <strong className="text-[#4b2a16]">1. Verify UPI handle spelling:</strong>{" "}
                Ensure your VPA matches <span className="font-mono">name@bank</span> before
                requesting a payout.
              </p>
              <p>
                <strong className="text-[#4b2a16]">2. Zero password policy:</strong>{" "}
                PayShakti never embeds third-party WebViews or requests your Google Pay,
                PhonePe, Paytm, or net-banking PINs.
              </p>
              <p>
                <strong className="text-[#4b2a16]">3. Pause anytime:</strong> Toggle an
                account off without deleting it if you temporarily want to disable payouts to
                that reference.
              </p>
            </div>
          )}
        </Card>
      </div>

      {/* Add Payout Account Bottom-Sheet Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Payout Account"
        subtitle="Saved strictly as a payout reference — no credentials needed."
      >
        <form onSubmit={handleAddSubmit} className="space-y-4">
          {/* Type Tabs */}
          <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-1">
            {[
              { id: "upi" as WalletType, label: "UPI ID" },
              { id: "bank" as WalletType, label: "Bank Account" },
              { id: "wallet" as WalletType, label: "Wallet Label" },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => handleTypeSelect(tab.id)}
                className={`rounded-xl py-2 text-xs font-bold transition ${
                  type === tab.id
                    ? "bg-[#f97316] text-white shadow-xs"
                    : "text-[#8b6b58] hover:text-[#4b2a16]"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Provider Chips */}
          <div className="space-y-1.5">
            <p className="text-xs font-semibold text-[#4b2a16]">Provider</p>
            <div className="flex flex-wrap gap-1.5">
              {PROVIDERS.map((p) => {
                const selected = provider === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setProvider(p)}
                    className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                      selected
                        ? "border-[#f97316] bg-[#ffedd5] text-[#ea580c]"
                        : "border-[#f3e4d4] bg-white text-[#8b6b58] hover:border-[#fb923c]"
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
          </div>

          <Input
            label="Account Holder Name"
            placeholder="e.g. Raghav Sharma"
            value={holderName}
            onChange={(e) => setHolderName(e.target.value)}
            required
          />

          <Input
            label={
              type === "upi"
                ? "UPI ID"
                : type === "bank"
                  ? "Bank Account Number"
                  : "Wallet Phone / Handle"
            }
            placeholder={
              type === "upi"
                ? "e.g. raghav@ybl"
                : type === "bank"
                  ? "9-18 digit account number"
                  : "e.g. 9876543210 or wallet-id"
            }
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
            required
          />

          {type === "bank" && (
            <Input
              label="IFSC Code (Optional)"
              placeholder="e.g. HDFC0001234"
              maxLength={11}
              value={ifsc}
              onChange={(e) => setIfsc(e.target.value.toUpperCase())}
            />
          )}

          <Input
            label="Nickname / Label (Optional)"
            placeholder={`e.g. Primary ${provider}`}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
          />

          <label className="flex cursor-pointer items-center justify-between rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] px-3.5 py-2.5">
            <span className="text-xs font-bold text-[#4b2a16]">
              Set as Default Payout Account
            </span>
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 accent-[#f97316]"
            />
          </label>

          {formError && (
            <div className="rounded-xl border border-[#ef4444]/25 bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#ef4444]">
              {formError}
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setAddOpen(false)}
              disabled={submitting}
            >
              Cancel
            </Button>
            <Button type="submit" variant="primary" fullWidth loading={submitting}>
              Save Reference
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Remove Payout Account?"
        subtitle="Existing completed orders remain in your ledger history."
      >
        <div className="space-y-4">
          {deleteTarget && (
            <div className="rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-3.5">
              <p className="text-sm font-bold text-[#4b2a16]">{deleteTarget.label}</p>
              <p className="mt-0.5 font-mono text-xs text-[#8b6b58]">
                {deleteTarget.identifier}
              </p>
            </div>
          )}

          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              fullWidth
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Keep Account
            </Button>
            <Button
              variant="danger"
              fullWidth
              loading={deleting}
              onClick={() => void handleConfirmDelete()}
            >
              Confirm Delete
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
