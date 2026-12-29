import { useCallback, useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import {
  CheckCircle2,
  Coins,
  Copy,
  ExternalLink,
  Info,
  ShieldCheck,
} from "lucide-react";
import { api, ApiError, formatDate, formatINR } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import { Badge, Button, Card, Input, Modal } from "./UI";

type CryptoNetworkId = "polygon" | "bsc" | "trc20";

interface CryptoNetwork {
  id: CryptoNetworkId;
  name: string;
  shortName: string;
  standard: string;
  tokenSymbol: string;
  chainId?: number;
  explorerUrl: string;
  faucetHint: string;
  receiveAddress: string;
  configured: boolean;
}

interface CryptoClaim {
  txHash: string;
  network: CryptoNetworkId;
  orderId: string;
  verifiedAmount: string;
  tokenSymbol: string;
  explorerUrl: string;
  creditedPaise: number;
  createdAt: string;
}

export interface CryptoDepositModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export function CryptoDepositModal({
  open,
  onClose,
  onSuccess,
}: CryptoDepositModalProps) {
  const { refreshUser } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"testnet" | "mainnet">("testnet");
  const [inrRate, setInrRate] = useState<number>(85);
  const [networks, setNetworks] = useState<CryptoNetwork[]>([]);
  const [claims, setClaims] = useState<CryptoClaim[]>([]);
  const [selectedId, setSelectedId] = useState<CryptoNetworkId>("polygon");
  const [txHash, setTxHash] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [verifying, setVerifying] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [verifiedMsg, setVerifiedMsg] = useState<{
    text: string;
    explorerUrl: string;
  } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cfg, claimRes] = await Promise.all([
        api.getCryptoConfig(),
        api.getCryptoClaims(),
      ]);
      setMode(cfg.mode);
      setInrRate(cfg.inrRate);
      setNetworks(cfg.networks);
      setClaims(claimRes.claims);
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Could not load crypto settings.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setError(null);
      setVerifiedMsg(null);
      void loadData();
    }
  }, [open, loadData]);

  const activeNet = networks.find((n) => n.id === selectedId) ?? networks[0];

  const handleCopy = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      showToast(`${label} copied!`, "success");
    } catch {
      showToast("Copy failed on this device.", "error");
    }
  };

  const handleVerify = async () => {
    const trimmed = txHash.trim();
    if (trimmed.length < 20) {
      setError("Paste a valid transaction hash (txHash) from your wallet or explorer.");
      return;
    }

    setError(null);
    setVerifiedMsg(null);
    setVerifying(true);
    try {
      const res = await api.verifyCryptoTx(selectedId, trimmed);
      setTxHash("");
      setVerifiedMsg({
        text: `Verified ${res.verification.amountFormatted} ${res.verification.tokenSymbol} (${res.verification.confirmations} conf). Credited ${formatINR(res.creditedPaise)} + ${res.rewardPoints} pts!`,
        explorerUrl: res.verification.explorerUrl,
      });
      showToast(`Crypto deposit verified! +${formatINR(res.creditedPaise)}`, "success");
      await Promise.all([refreshUser(), loadData()]);
      onSuccess?.();
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "On-chain verification failed.";
      setError(msg);
      showToast(msg, "error");
    } finally {
      setVerifying(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Crypto Deposit"
      subtitle={
        mode === "mainnet"
          ? "Live on-chain verification"
          : "Testnet on-chain verification (₹0 real money)"
      }
    >
      <div className="space-y-4">
        {/* Network Selector */}
        <div className="grid grid-cols-3 gap-2">
          {(networks.length > 0
            ? networks
            : [
                { id: "polygon" as const, shortName: "Polygon", standard: "ERC-20" },
                { id: "bsc" as const, shortName: "BSC", standard: "BEP-20" },
                { id: "trc20" as const, shortName: "TRC20", standard: "TRC-20" },
              ]
          ).map((net) => {
            const isActive = net.id === selectedId;
            return (
              <button
                key={net.id}
                type="button"
                onClick={() => {
                  setSelectedId(net.id);
                  setError(null);
                  setVerifiedMsg(null);
                }}
                className={`rounded-2xl border px-2.5 py-2.5 text-center transition ${
                  isActive
                    ? "border-[#f97316] bg-[#fff7ed] text-[#4b2a16] shadow-xs"
                    : "border-[#f3e4d4] bg-white text-[#8b6b58] hover:border-[#fb923c]"
                }`}
              >
                <p className="text-xs font-extrabold">{net.shortName}</p>
                <p className="text-[10px] font-medium opacity-80">{net.standard}</p>
              </button>
            );
          })}
        </div>

        {/* Network Address & QR Card */}
        {loading && !activeNet ? (
          <Card padding="md" className="text-center text-xs text-[#8b6b58]">
            Loading network configuration...
          </Card>
        ) : activeNet ? (
          <Card padding="md" className="space-y-3 bg-[#fffaf5]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Coins className="h-4 w-4 text-[#f97316]" />
                <p className="text-xs font-bold text-[#4b2a16]">{activeNet.name}</p>
              </div>
              <Badge variant={mode === "mainnet" ? "success" : "sandbox"} className="text-[10px]">
                {mode === "mainnet" ? "Mainnet" : "Testnet"}
              </Badge>
            </div>

            {activeNet.configured ? (
              <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#f3e4d4] bg-white p-4">
                <QRCodeSVG
                  value={activeNet.receiveAddress}
                  size={156}
                  bgColor="#ffffff"
                  fgColor="#4b2a16"
                  level="M"
                />
                <div className="w-full space-y-1.5 text-center">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-[#8b6b58]">
                    Public Receiving Address ({activeNet.tokenSymbol})
                  </p>
                  <p className="break-all rounded-xl bg-[#fff7ed] px-2.5 py-2 font-mono text-[11px] font-semibold text-[#4b2a16]">
                    {activeNet.receiveAddress}
                  </p>
                  <div className="flex items-center justify-center gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void handleCopy(activeNet.receiveAddress, "Address")}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copy Address
                    </Button>
                    <a
                      href={`${activeNet.explorerUrl}/address/${activeNet.receiveAddress}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-[#f3e4d4] bg-white px-3 py-1.5 text-xs font-semibold text-[#8b6b58] transition hover:border-[#fb923c] hover:text-[#4b2a16]"
                    >
                      Explorer
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-start gap-2.5 rounded-2xl border border-[#f59e0b]/30 bg-[#fffbeb] p-3 text-xs leading-relaxed text-[#92400e]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#f59e0b]" />
                <div>
                  <p className="font-bold text-[#78350f]">Public wallet address not set yet</p>
                  <p className="mt-0.5 text-[11px]">
                    Add{" "}
                    <code className="rounded bg-white/80 px-1 font-mono font-bold">
                      {activeNet.id === "trc20" ? "CRYPTO_RECEIVE_TRON" : "CRYPTO_RECEIVE_EVM"}
                    </code>{" "}
                    to <code className="font-mono">PayShakti/.env</code> (public address only —
                    never a private key) and restart the server.
                  </p>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 text-[11px] text-[#8b6b58]">
              <span>Rate: 1 unit ≈ {formatINR(Math.round(inrRate * 100))}</span>
              <span className="truncate font-medium">{activeNet.faucetHint}</span>
            </div>
          </Card>
        ) : null}

        {/* On-Chain txHash Verification Form */}
        <div className="space-y-2.5">
          <Input
            label="Transaction Hash (txHash)"
            placeholder={
              selectedId === "trc20"
                ? "Paste 64-character TRON txHash"
                : "Paste 0x... transaction hash"
            }
            value={txHash}
            onChange={(e) => setTxHash(e.target.value)}
            hint="Backend verifies receipt, confirmations, recipient & blocks duplicate txHash replay."
          />

          {error && (
            <div className="rounded-xl border border-[#ef4444]/25 bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#ef4444]">
              {error}
            </div>
          )}

          {verifiedMsg && (
            <div className="flex items-start gap-2 rounded-xl border border-[#0f8f5f]/25 bg-[#ecfdf5] px-3 py-2.5 text-xs text-[#065f46]">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#0f8f5f]" />
              <div className="flex-1 space-y-1">
                <p className="font-semibold">{verifiedMsg.text}</p>
                <a
                  href={verifiedMsg.explorerUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-bold underline"
                >
                  View on Block Explorer
                  <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            </div>
          )}

          <Button
            variant="primary"
            size="lg"
            fullWidth
            loading={verifying}
            onClick={() => void handleVerify()}
          >
            <ShieldCheck className="h-4 w-4" />
            Verify On-Chain &amp; Credit
          </Button>
        </div>

        {/* Recent Verified Claims */}
        {claims.length > 0 && (
          <div className="space-y-2 pt-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-[#8b6b58]">
              Recent Verified Crypto Deposits
            </p>
            <div className="space-y-1.5">
              {claims.slice(0, 5).map((claim) => (
                <div
                  key={claim.txHash}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[#f3e4d4] bg-white px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-[#4b2a16]">
                      {claim.verifiedAmount} {claim.tokenSymbol} ({claim.network.toUpperCase()})
                    </p>
                    <p className="truncate font-mono text-[10px] text-[#8b6b58]">
                      {claim.txHash.slice(0, 14)}...{claim.txHash.slice(-8)} •{" "}
                      {formatDate(claim.createdAt)}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-xs font-bold text-[#0f8f5f]">
                      +{formatINR(claim.creditedPaise)}
                    </span>
                    <a
                      href={claim.explorerUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[#f97316] hover:text-[#ea580c]"
                      aria-label="Open block explorer"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
