import { createHmac, timingSafeEqual } from "node:crypto";
import { config } from "../config.js";

export interface RazorpayOrderResult {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: string;
}

export function isRazorpayConfigured(): boolean {
  return Boolean(
    config.paymentMode === "razorpay" &&
      config.razorpayKeyId &&
      config.razorpayKeySecret
  );
}

export async function createRazorpayOrder(
  amountPaise: number,
  receipt: string
): Promise<RazorpayOrderResult> {
  if (!config.razorpayKeyId || !config.razorpayKeySecret) {
    throw new Error(
      "PAYMENT_MODE=razorpay selected, but RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET is missing in .env."
    );
  }

  const auth = Buffer.from(
    `${config.razorpayKeyId}:${config.razorpayKeySecret}`
  ).toString("base64");

  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: {
      Authorization: `Basic ${auth}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Math.round(amountPaise),
      currency: "INR",
      receipt,
    }),
  });

  if (!response.ok) {
    const errorText = await response.text().catch(() => "");
    throw new Error(
      `Razorpay order creation failed (${response.status}): ${errorText || response.statusText}`
    );
  }

  return (await response.json()) as RazorpayOrderResult;
}

export function verifyRazorpaySignature(
  razorpayOrderId: string,
  razorpayPaymentId: string,
  razorpaySignature: string
): boolean {
  if (!config.razorpayKeySecret) return false;
  const expected = createHmac("sha256", config.razorpayKeySecret)
    .update(`${razorpayOrderId}|${razorpayPaymentId}`)
    .digest("hex");

  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(razorpaySignature.trim(), "utf8");
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
