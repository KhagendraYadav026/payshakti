export interface KnowledgeChunk {
  id: string;
  title: string;
  content: string;
  keywords: string[];
}

export interface RetrievedChunk {
  id: string;
  title: string;
  content: string;
  score: number;
}

export const KNOWLEDGE_BASE: KnowledgeChunk[] = [
  {
    id: "faq_otp",
    title: "OTP Login & Email Verification",
    content:
      "PayShakti supports mobile + 6-digit OTP login, password login, registration with invite codes, and OTP-based password reset. OTPs are CSPRNG-generated, hashed with HMAC-SHA256, expire in 5 minutes, enforce a 30-second resend cooldown, and allow up to 5 attempts. When Email OTP (Brevo HTTPS API) is active, enter your email address below your mobile number to receive the 6-digit code in your inbox.",
    keywords: [
      "otp",
      "login",
      "email",
      "brevo",
      "resend",
      "signin",
      "code",
      "verify",
      "password",
      "reset",
      "forgot",
      "expire",
      "cooldown",
      "inbox",
      "spam",
    ],
  },
  {
    id: "faq_deposits_qr",
    title: "Deposits & Payment QR",
    content:
      "To deposit funds: open Payment → New Order → Deposit, pick a quick amount (₹100–₹5,000) or enter a custom INR amount, and create the order. The checkout screen displays the Payment QR code (currently the demo QR configured via PAYMENT_QR_VALUE). Submit your UTR/reference and confirm settlement to update your balance and earn reward points.",
    keywords: [
      "deposit",
      "add money",
      "topup",
      "top up",
      "qr",
      "scan",
      "utr",
      "reference",
      "settle",
      "payment",
      "upi",
      "razorpay",
      "credit",
    ],
  },
  {
    id: "faq_payouts",
    title: "Payouts & Frozen Balance",
    content:
      "To create a payout, first add an enabled UPI ID, bank account, or wallet label in the Wallet tab. When you request a payout, the amount moves atomically from Available Balance into Frozen Balance (verified with your 6-digit Security PIN if configured). Settling marks the payout completed; cancelling refunds the frozen funds back to Available Balance immediately.",
    keywords: [
      "payout",
      "withdraw",
      "withdrawal",
      "frozen",
      "cancel",
      "refund",
      "balance",
      "bank",
      "transfer",
      "atomic",
      "lock",
      "pending",
    ],
  },
  {
    id: "faq_pin_security",
    title: "Security PIN & Account Protection",
    content:
      "Your 6-digit Transaction PIN protects every payout request. PINs and passwords are stored as salted scrypt hashes and compared using constant-time verification. Sessions use SHA-256 hashed opaque tokens that are revoked immediately on logout or password reset. PIN verification is rate-limited to 10 attempts per 15 minutes per user.",
    keywords: [
      "pin",
      "security",
      "safe",
      "safety",
      "hash",
      "scrypt",
      "session",
      "token",
      "logout",
      "protect",
      "rate limit",
      "brute",
      "hack",
    ],
  },
  {
    id: "faq_wallets",
    title: "Saved Payout Accounts",
    content:
      "PayShakti stores only reference identifiers (UPI ID like name@upi, bank account number + IFSC, or wallet label). It never asks for or stores bank passwords, ATM PINs, or third-party wallet login credentials (Paytm/PhonePe/Google Pay).",
    keywords: [
      "wallet",
      "upi",
      "ifsc",
      "account",
      "default",
      "paytm",
      "phonepe",
      "gpay",
      "google pay",
      "credential",
      "linked",
      "add wallet",
    ],
  },
  {
    id: "faq_crypto",
    title: "Crypto Deposit & On-Chain Verification",
    content:
      "PayShakti supports testnet crypto deposit verification on Polygon Amoy, BSC Testnet, and TRON Nile using your public receiving address only (never private keys or seed phrases). After sending coins from your wallet, paste the txHash inside Payment → Crypto. The backend verifies transaction success, confirmations, recipient address, and stores tx_hash as a SQLite PRIMARY KEY to prevent replay attacks.",
    keywords: [
      "crypto",
      "usdt",
      "polygon",
      "bsc",
      "trc20",
      "tron",
      "txhash",
      "hash",
      "blockchain",
      "testnet",
      "metamask",
      "replay",
      "qr",
      "on-chain",
    ],
  },
  {
    id: "faq_referrals_rewards",
    title: "Referrals, Tiers & Reward Points",
    content:
      "Share your unique invite code or link from Statistics → Team & Referrals to earn +50 bonus points per friend signup. Commission tiers unlock automatically: Tier 1 Starter (0+, 0.2%), Tier 2 Silver (3+, 0.35%), Tier 3 Gold (10+, 0.5%), and Tier 4 Platinum (25+, 0.75%). You can also claim the one-time ₹100 + 100 pts Newcomer Bonus and starter tasks from the Home tab.",
    keywords: [
      "referral",
      "invite",
      "team",
      "tier",
      "commission",
      "reward",
      "point",
      "points",
      "task",
      "bonus",
      "newcomer",
      "silver",
      "gold",
      "platinum",
      "earn",
    ],
  },
  {
    id: "faq_support_install",
    title: "Installing the App & Support",
    content:
      "PayShakti runs as an installable Progressive Web App (PWA) on Android Chrome (Install app / Add to Home screen) and iPhone Safari (Share → Add to Home Screen), plus an auto-updating Android APK pointing live to HTTPS. For help, open My → Support Tickets to submit and track requests.",
    keywords: [
      "install",
      "apk",
      "android",
      "iphone",
      "pwa",
      "update",
      "support",
      "ticket",
      "help",
      "contact",
      "download",
      "share",
    ],
  },
];

const STOP_WORDS = new Set([
  "the",
  "is",
  "are",
  "a",
  "an",
  "to",
  "for",
  "of",
  "in",
  "on",
  "my",
  "me",
  "how",
  "do",
  "does",
  "can",
  "i",
  "what",
  "where",
  "and",
  "or",
  "with",
  "this",
  "that",
  "it",
  "about",
  "tell",
  "give",
  "show",
  "please",
]);

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function retrieveKnowledge(query: string, topK = 2): RetrievedChunk[] {
  const lower = query.toLowerCase();
  const tokens = tokenize(query);
  if (tokens.length === 0) return [];

  const scored: RetrievedChunk[] = [];
  for (const chunk of KNOWLEDGE_BASE) {
    let score = 0;

    // Strong boost for exact keyword / phrase match
    for (const kw of chunk.keywords) {
      if (lower.includes(kw)) {
        score += kw.includes(" ") ? 3.5 : 2.2;
      }
    }

    // Token overlap against title and body (TF-style weighting)
    const titleLow = chunk.title.toLowerCase();
    const contentLow = chunk.content.toLowerCase();
    for (const tok of tokens) {
      if (titleLow.includes(tok)) score += 1.4;
      if (contentLow.includes(tok)) score += 0.6;
    }

    if (score >= 1.2) {
      scored.push({
        id: chunk.id,
        title: chunk.title,
        content: chunk.content,
        score: Math.round(score * 100) / 100,
      });
    }
  }

  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}
