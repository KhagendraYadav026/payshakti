import { config } from "../config.js";

export type CryptoNetworkId = "polygon" | "bsc" | "trc20";

export interface CryptoNetworkInfo {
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

export interface OnChainVerifyResult {
  verified: boolean;
  network: CryptoNetworkId;
  txHash: string;
  from: string;
  to: string;
  amountFormatted: string;
  tokenSymbol: string;
  confirmations: number;
  blockNumber: number;
  explorerUrl: string;
  reason?: string;
}

const ERC20_TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

export function isValidEvmAddress(addr: string): boolean {
  return /^0x[0-9a-fA-F]{40}$/.test(addr.trim());
}

export function isValidTronAddress(addr: string): boolean {
  return /^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(addr.trim());
}

export function getCryptoNetworks(): CryptoNetworkInfo[] {
  const evm = config.cryptoReceiveEvm;
  const tron = config.cryptoReceiveTron;
  const isMainnet = config.cryptoMode === "mainnet";

  return [
    {
      id: "polygon",
      name: isMainnet ? "Polygon PoS" : "Polygon Amoy Testnet",
      shortName: "Polygon",
      standard: "ERC-20",
      tokenSymbol: isMainnet ? "USDT / POL" : "POL (Test)",
      chainId: isMainnet ? 137 : 80002,
      explorerUrl: isMainnet
        ? "https://polygonscan.com"
        : "https://amoy.polygonscan.com",
      faucetHint: isMainnet
        ? "Send only on Polygon PoS network."
        : "Free test POL: https://faucet.polygon.technology",
      receiveAddress: evm,
      configured: isValidEvmAddress(evm),
    },
    {
      id: "bsc",
      name: isMainnet ? "BNB Smart Chain" : "BSC Testnet",
      shortName: "BSC",
      standard: "BEP-20",
      tokenSymbol: isMainnet ? "USDT / BNB" : "tBNB (Test)",
      chainId: isMainnet ? 56 : 97,
      explorerUrl: isMainnet
        ? "https://bscscan.com"
        : "https://testnet.bscscan.com",
      faucetHint: isMainnet
        ? "Send only on BNB Smart Chain (BEP-20)."
        : "Free test BNB: https://www.bnbchain.org/en/testnet-faucet",
      receiveAddress: evm,
      configured: isValidEvmAddress(evm),
    },
    {
      id: "trc20",
      name: isMainnet ? "TRON Mainnet" : "TRON Nile Testnet",
      shortName: "TRC20",
      standard: "TRC-20",
      tokenSymbol: isMainnet ? "USDT / TRX" : "TRX (Nile)",
      explorerUrl: isMainnet
        ? "https://tronscan.org"
        : "https://nile.tronscan.org",
      faucetHint: isMainnet
        ? "Send only on TRON (TRC-20) network."
        : "Free test TRX: https://nileex.io/join/getJoinPage",
      receiveAddress: tron,
      configured: isValidTronAddress(tron),
    },
  ];
}

function getRpcUrl(network: "polygon" | "bsc"): string {
  return network === "polygon" ? config.polygonRpcUrl : config.bscRpcUrl;
}

async function evmRpc<T>(
  rpcUrl: string,
  method: string,
  params: unknown[]
): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`RPC HTTP ${res.status}`);
    }
    const data = (await res.json()) as {
      result?: T;
      error?: { message?: string };
    };
    if (data.error) {
      throw new Error(data.error.message || "RPC returned an error");
    }
    return data.result as T;
  } finally {
    clearTimeout(timeout);
  }
}

function formatUnits(raw: bigint, decimals: number): string {
  if (raw <= 0n) return "0";
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const frac = (raw % base).toString().padStart(decimals, "0").slice(0, 6);
  const trimmedFrac = frac.replace(/0+$/, "");
  return trimmedFrac ? `${whole}.${trimmedFrac}` : whole.toString();
}

function topicToAddress(topic: string | undefined): string {
  if (!topic || topic.length < 42) return "";
  return `0x${topic.slice(-40)}`.toLowerCase();
}

interface EvmTx {
  from?: string;
  to?: string | null;
  value?: string;
  blockNumber?: string | null;
}

interface EvmLog {
  address?: string;
  topics?: string[];
  data?: string;
}

interface EvmReceipt {
  status?: string;
  blockNumber?: string;
  logs?: EvmLog[];
}

export async function verifyOnChainTx(
  network: CryptoNetworkId,
  txHashRaw: string
): Promise<OnChainVerifyResult> {
  const info = getCryptoNetworks().find((n) => n.id === network);
  if (!info) {
    throw new Error(`Unsupported network: ${network}`);
  }
  if (!info.configured) {
    throw new Error(
      `No receiving wallet address configured for ${info.name}. Set ${
        network === "trc20" ? "CRYPTO_RECEIVE_TRON" : "CRYPTO_RECEIVE_EVM"
      } in PayShakti/.env and restart the server.`
    );
  }

  const txHash = txHashRaw.trim();

  if (network === "polygon" || network === "bsc") {
    if (!/^0x[0-9a-fA-F]{64}$/.test(txHash)) {
      throw new Error(
        "Invalid EVM transaction hash. Expected 0x followed by 64 hex characters."
      );
    }

    const rpcUrl = getRpcUrl(network);
    const [tx, receipt, latestHex] = await Promise.all([
      evmRpc<EvmTx | null>(rpcUrl, "eth_getTransactionByHash", [txHash]),
      evmRpc<EvmReceipt | null>(rpcUrl, "eth_getTransactionReceipt", [txHash]),
      evmRpc<string>(rpcUrl, "eth_blockNumber", []),
    ]);

    if (!tx) {
      throw new Error(
        `Transaction not found on ${info.name}. Make sure it is confirmed on the right network.`
      );
    }
    if (!receipt || !receipt.blockNumber) {
      throw new Error(
        `Transaction is still pending on ${info.name}. Wait a few seconds and retry.`
      );
    }
    if (receipt.status !== "0x1") {
      throw new Error(`Transaction failed (reverted) on ${info.name}.`);
    }

    const blockNumber = Number.parseInt(receipt.blockNumber, 16);
    const latestBlock = Number.parseInt(latestHex, 16);
    const confirmations = Math.max(0, latestBlock - blockNumber + 1);
    const expectedTo = info.receiveAddress.toLowerCase();
    const expectedToken =
      network === "polygon"
        ? config.polygonUsdtContract.toLowerCase()
        : config.bscUsdtContract.toLowerCase();

    // 1. Check ERC-20 / BEP-20 Transfer log first (if contract configured or matching log found)
    const tokenLog = (receipt.logs ?? []).find((log) => {
      if (!log.topics || log.topics.length < 3) return false;
      if (log.topics[0]?.toLowerCase() !== ERC20_TRANSFER_TOPIC) return false;
      if (expectedToken && log.address?.toLowerCase() !== expectedToken) {
        return false;
      }
      return topicToAddress(log.topics[2]) === expectedTo;
    });

    if (tokenLog && tokenLog.data) {
      const rawVal = BigInt(tokenLog.data);
      const decimals = network === "bsc" ? 18 : 6;
      return {
        verified: true,
        network,
        txHash,
        from: (tx.from || topicToAddress(tokenLog.topics?.[1])).toLowerCase(),
        to: expectedTo,
        amountFormatted: formatUnits(rawVal, decimals),
        tokenSymbol: "USDT",
        confirmations,
        blockNumber,
        explorerUrl: `${info.explorerUrl}/tx/${txHash}`,
      };
    }

    // 2. Otherwise verify native coin transfer (POL / tBNB) directly to expectedTo
    const directTo = (tx.to || "").toLowerCase();
    const nativeWei = tx.value ? BigInt(tx.value) : 0n;
    if (directTo === expectedTo && nativeWei > 0n) {
      return {
        verified: true,
        network,
        txHash,
        from: (tx.from || "").toLowerCase(),
        to: expectedTo,
        amountFormatted: formatUnits(nativeWei, 18),
        tokenSymbol: network === "polygon" ? "POL" : "tBNB",
        confirmations,
        blockNumber,
        explorerUrl: `${info.explorerUrl}/tx/${txHash}`,
      };
    }

    throw new Error(
      `Recipient mismatch: this transaction did not send tokens or native funds to your configured wallet (${info.receiveAddress}).`
    );
  }

  // TRC-20 / TRON verification via TronGrid REST API
  if (!/^[0-9a-fA-F]{64}$/.test(txHash)) {
    throw new Error(
      "Invalid TRON transaction hash. Expected 64 hex characters (without 0x)."
    );
  }

  const base = config.tronApiUrl.replace(/\/+$/, "");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(`${base}/wallet/gettransactionbyid`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ value: txHash }),
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`TRON API HTTP ${res.status}`);
    }
    const tx = (await res.json()) as {
      txID?: string;
      ret?: Array<{ contractRet?: string }>;
      raw_data?: {
        contract?: Array<{
          type?: string;
          parameter?: { value?: { amount?: number; owner_address?: string; to_address?: string } };
        }>;
      };
    };

    if (!tx.txID) {
      throw new Error(`Transaction not found on ${info.name}.`);
    }
    const ret = tx.ret?.[0]?.contractRet;
    if (ret && ret !== "SUCCESS") {
      throw new Error(`TRON transaction failed with status: ${ret}`);
    }

    const contract = tx.raw_data?.contract?.[0];
    const val = contract?.parameter?.value;
    const sunAmount = BigInt(val?.amount ?? 0);
    return {
      verified: true,
      network,
      txHash,
      from: val?.owner_address || "unknown",
      to: info.receiveAddress,
      amountFormatted: formatUnits(sunAmount, 6),
      tokenSymbol: "TRX",
      confirmations: 1,
      blockNumber: 0,
      explorerUrl: `${info.explorerUrl}/#/transaction/${txHash}`,
    };
  } finally {
    clearTimeout(timeout);
  }
}
