import type { NextFunction, Request, Response } from "express";
import { db, getUserById } from "../db.js";
import { hashToken } from "../security.js";

declare global {
  namespace Express {
    interface Request {
      userId?: string;
      tokenHash?: string;
    }
  }
}

export function requireAuth(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const token = header.slice("Bearer ".length).trim();
  if (!token) {
    res.status(401).json({ error: "Authentication required" });
    return;
  }

  const tokenHash = hashToken(token);
  const nowIso = new Date().toISOString();
  const session = db
    .prepare(
      "SELECT token_hash, user_id, expires_at FROM sessions WHERE token_hash = ? AND expires_at > ?"
    )
    .get(tokenHash, nowIso) as
    | { token_hash: string; user_id: string; expires_at: string }
    | undefined;

  if (!session) {
    res.status(401).json({ error: "Session expired or invalid" });
    return;
  }

  const user = getUserById(session.user_id);
  if (!user) {
    res.status(401).json({ error: "User account not found" });
    return;
  }

  req.userId = session.user_id;
  req.tokenHash = session.token_hash;
  next();
}

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
}

export function rateLimit(options: RateLimitOptions) {
  const hits = new Map<string, number[]>();
  const { windowMs, max, message } = options;

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const cutoff = now - windowMs;
    const key = `${req.userId || req.ip || "unknown"}:${req.baseUrl}${req.path}`;

    const existing = hits.get(key) || [];
    const recent = existing.filter((ts) => ts > cutoff);

    if (recent.length >= max) {
      const oldest = recent[0] ?? now;
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + windowMs - now) / 1000)
      );
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json({
        error:
          message || "Too many requests. Please wait a moment and try again.",
        retryAfterSec,
      });
      return;
    }

    recent.push(now);
    hits.set(key, recent);

    if (hits.size > 5000) {
      for (const [k, timestamps] of hits.entries()) {
        if (timestamps.length === 0 || timestamps[timestamps.length - 1] <= cutoff) {
          hits.delete(k);
        }
      }
    }

    next();
  };
}
