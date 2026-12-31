import nodemailer from "nodemailer";
import { config, type SmsProvider } from "../config.js";
import { HttpError } from "../security.js";

export type OtpPurpose = "login" | "register" | "reset";
export type OtpChannel = "dev" | "sms" | "whatsapp" | "email";

export interface SendOtpResult {
  provider: SmsProvider;
  channel: OtpChannel;
  devOtp?: string;
}

export function getOtpChannel(provider: SmsProvider = config.smsProvider): OtpChannel {
  if (
    provider === "email_resend" ||
    provider === "email_smtp" ||
    provider === "email_brevo"
  ) {
    return "email";
  }
  if (provider === "whatsapp_meta" || provider === "whatsapp_twilio") {
    return "whatsapp";
  }
  if (provider === "twilio" || provider === "msg91") {
    return "sms";
  }
  return "dev";
}

function normalizeWhatsappNumber(phone: string): string {
  // Meta Cloud API expects digits only with country code (no leading '+')
  return phone.replace(/[^\d]/g, "");
}

function ensureWhatsappPrefix(phone: string): string {
  const trimmed = phone.trim();
  return trimmed.startsWith("whatsapp:") ? trimmed : `whatsapp:${trimmed}`;
}

export async function sendOtpSms(
  phone: string,
  otp: string,
  purpose: OtpPurpose,
  email?: string
): Promise<SendOtpResult> {
  if (config.smsProvider === "dev") {
    console.log(
      `[PayShakti DEV OTP] Phone: ${phone} | Purpose: ${purpose} | OTP: ${otp}`
    );
    return { provider: "dev", channel: "dev", devOtp: otp };
  }

  if (config.smsProvider === "email_resend") {
    if (!config.resendApiKey) {
      throw new HttpError(
        503,
        "Email OTP is not configured yet: RESEND_API_KEY is missing in Render Environment."
      );
    }
    const recipient = (email || "").trim();
    if (!recipient || !recipient.includes("@")) {
      throw new HttpError(
        400,
        "Please enter a valid email address to receive your OTP."
      );
    }

    const label =
      purpose === "register"
        ? "account registration"
        : purpose === "reset"
          ? "password reset"
          : "login";

    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.resendApiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: config.emailFrom,
        to: [recipient],
        subject: `Your PayShakti OTP: ${otp}`,
        text: `Your PayShakti ${label} OTP for mobile ${phone} is ${otp}. Valid for 5 minutes. Do not share this code with anyone.`,
        html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:24px;border:1px solid #f3e4d4;border-radius:16px;background:#fffaf5;">
          <h2 style="margin:0 0 8px;color:#4b2a16;">PayShakti Verification</h2>
          <p style="margin:0 0 16px;color:#8b6b58;font-size:14px;">Use this 6-digit OTP to complete your ${label} for <strong>${phone}</strong>:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#f97316;background:#ffffff;border:1px solid #f3e4d4;border-radius:12px;padding:14px;text-align:center;">${otp}</div>
          <p style="margin:16px 0 0;color:#8b6b58;font-size:12px;">Valid for 5 minutes. Never share this code with anyone.</p>
        </div>`,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      let detail = errorText || response.statusText;
      try {
        const parsed = JSON.parse(errorText) as { message?: string; name?: string };
        if (parsed?.message) detail = parsed.message;
      } catch {
        // keep raw text
      }
      console.error(`[PayShakti Email OTP] Resend HTTP ${response.status}: ${detail}`);
      throw new HttpError(
        response.status >= 400 && response.status < 500 ? 400 : 502,
        `Email OTP failed (${response.status}): ${detail}`
      );
    }

    return { provider: "email_resend", channel: "email" };
  }

  if (config.smsProvider === "email_smtp") {
    if (!config.smtpUser || !config.smtpPass) {
      throw new HttpError(
        503,
        "SMTP Email OTP is not configured yet: SMTP_USER or SMTP_PASS is missing in Render Environment."
      );
    }
    const recipient = (email || "").trim();
    if (!recipient || !recipient.includes("@")) {
      throw new HttpError(
        400,
        "Please enter a valid email address to receive your OTP."
      );
    }

    const label =
      purpose === "register"
        ? "account registration"
        : purpose === "reset"
          ? "password reset"
          : "login";

    const transporter = nodemailer.createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      secure: config.smtpSecure,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 10000,
      auth: {
        user: config.smtpUser,
        pass: config.smtpPass,
      },
    });

    const fromHeader =
      config.emailFrom && !config.emailFrom.includes("onboarding@resend.dev")
        ? config.emailFrom
        : `PayShakti <${config.smtpUser}>`;

    try {
      await transporter.sendMail({
        from: fromHeader,
        to: recipient,
        subject: `Your PayShakti OTP: ${otp}`,
        text: `Your PayShakti ${label} OTP for mobile ${phone} is ${otp}. Valid for 5 minutes. Do not share this code with anyone.`,
        html: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:24px;border:1px solid #f3e4d4;border-radius:16px;background:#fffaf5;">
          <h2 style="margin:0 0 8px;color:#4b2a16;">PayShakti Verification</h2>
          <p style="margin:0 0 16px;color:#8b6b58;font-size:14px;">Use this 6-digit OTP to complete your ${label} for <strong>${phone}</strong>:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#f97316;background:#ffffff;border:1px solid #f3e4d4;border-radius:12px;padding:14px;text-align:center;">${otp}</div>
          <p style="margin:16px 0 0;color:#8b6b58;font-size:12px;">Valid for 5 minutes. Never share this code with anyone.</p>
        </div>`,
      });
    } catch (smtpErr) {
      const msg =
        smtpErr instanceof Error ? smtpErr.message : "SMTP delivery failed";
      console.error(`[PayShakti SMTP OTP] Error: ${msg}`);
      throw new HttpError(502, `Email OTP SMTP failed: ${msg}`);
    }

    return { provider: "email_smtp", channel: "email" };
  }

  if (config.smsProvider === "email_brevo") {
    if (!config.brevoApiKey || !config.brevoSenderEmail) {
      throw new HttpError(
        503,
        "Brevo Email OTP is not configured yet: BREVO_API_KEY or BREVO_SENDER_EMAIL is missing in Render Environment."
      );
    }
    const recipient = (email || "").trim();
    if (!recipient || !recipient.includes("@")) {
      throw new HttpError(
        400,
        "Please enter a valid email address to receive your OTP."
      );
    }

    const label =
      purpose === "register"
        ? "account registration"
        : purpose === "reset"
          ? "password reset"
          : "login";

    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": config.brevoApiKey,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: "PayShakti", email: config.brevoSenderEmail },
        to: [{ email: recipient }],
        subject: `Your PayShakti OTP: ${otp}`,
        textContent: `Your PayShakti ${label} OTP for mobile ${phone} is ${otp}. Valid for 5 minutes. Do not share this code with anyone.`,
        htmlContent: `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:420px;margin:0 auto;padding:24px;border:1px solid #f3e4d4;border-radius:16px;background:#fffaf5;">
          <h2 style="margin:0 0 8px;color:#4b2a16;">PayShakti Verification</h2>
          <p style="margin:0 0 16px;color:#8b6b58;font-size:14px;">Use this 6-digit OTP to complete your ${label} for <strong>${phone}</strong>:</p>
          <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#f97316;background:#ffffff;border:1px solid #f3e4d4;border-radius:12px;padding:14px;text-align:center;">${otp}</div>
          <p style="margin:16px 0 0;color:#8b6b58;font-size:12px;">Valid for 5 minutes. Never share this code with anyone.</p>
        </div>`,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      let detail = errorText || response.statusText;
      try {
        const parsed = JSON.parse(errorText) as { message?: string };
        if (parsed?.message) detail = parsed.message;
      } catch {
        // keep raw text
      }
      console.error(`[PayShakti Brevo OTP] HTTP ${response.status}: ${detail}`);
      throw new HttpError(
        response.status >= 400 && response.status < 500 ? 400 : 502,
        `Email OTP (Brevo) failed (${response.status}): ${detail}`
      );
    }

    return { provider: "email_brevo", channel: "email" };
  }

  if (config.smsProvider === "whatsapp_meta") {
    if (!config.whatsappAccessToken || !config.whatsappPhoneNumberId) {
      throw new Error(
        "WhatsApp Cloud API selected, but WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing in .env."
      );
    }

    const to = normalizeWhatsappNumber(phone);
    const endpoint = `https://graph.facebook.com/${encodeURIComponent(
      config.whatsappApiVersion
    )}/${encodeURIComponent(config.whatsappPhoneNumberId)}/messages`;

    const templateComponents: Array<Record<string, unknown>> = [
      {
        type: "body",
        parameters: [{ type: "text", text: otp }],
      },
    ];
    if (config.whatsappTemplateHasButton) {
      templateComponents.push({
        type: "button",
        sub_type: "url",
        index: "0",
        parameters: [{ type: "text", text: otp }],
      });
    }

    const payload = config.whatsappTemplateName
      ? {
          messaging_product: "whatsapp",
          to,
          type: "template",
          template: {
            name: config.whatsappTemplateName,
            language: { code: config.whatsappTemplateLang },
            components: templateComponents,
          },
        }
      : {
          messaging_product: "whatsapp",
          to,
          type: "text",
          text: {
            preview_url: false,
            body: `Your PayShakti ${purpose} verification OTP is *${otp}*. Valid for 5 minutes. Do not share this code with anyone.`,
          },
        };

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${config.whatsappAccessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `Meta WhatsApp API failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    return { provider: "whatsapp_meta", channel: "whatsapp" };
  }

  if (config.smsProvider === "whatsapp_twilio") {
    if (
      !config.twilioAccountSid ||
      !config.twilioAuthToken ||
      !config.twilioWhatsappFrom
    ) {
      throw new Error(
        "Twilio WhatsApp selected, but TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_WHATSAPP_FROM is missing in .env."
      );
    }

    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      config.twilioAccountSid
    )}/Messages.json`;
    const auth = Buffer.from(
      `${config.twilioAccountSid}:${config.twilioAuthToken}`
    ).toString("base64");

    const body = new URLSearchParams({
      To: ensureWhatsappPrefix(phone),
      From: ensureWhatsappPrefix(config.twilioWhatsappFrom),
      Body: `Your PayShakti ${purpose} verification OTP is *${otp}*. Valid for 5 minutes. Do not share this code.`,
    });

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `Twilio WhatsApp request failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    return { provider: "whatsapp_twilio", channel: "whatsapp" };
  }

  if (config.smsProvider === "twilio") {
    if (
      !config.twilioAccountSid ||
      !config.twilioAuthToken ||
      !config.twilioFromNumber
    ) {
      throw new Error(
        "Twilio SMS provider selected, but TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, or TWILIO_FROM_NUMBER is missing."
      );
    }

    const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(
      config.twilioAccountSid
    )}/Messages.json`;
    const auth = Buffer.from(
      `${config.twilioAccountSid}:${config.twilioAuthToken}`
    ).toString("base64");

    const body = new URLSearchParams({
      To: phone,
      From: config.twilioFromNumber,
      Body: `Your PayShakti ${purpose} verification OTP is ${otp}. Valid for 5 minutes.`,
    });

    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Basic ${auth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: body.toString(),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `Twilio SMS request failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    return { provider: "twilio", channel: "sms" };
  }

  if (config.smsProvider === "msg91") {
    if (!config.msg91AuthKey || !config.msg91TemplateId) {
      throw new Error(
        "MSG91 SMS provider selected, but MSG91_AUTH_KEY or MSG91_TEMPLATE_ID is missing."
      );
    }

    const response = await fetch("https://control.msg91.com/api/v5/otp", {
      method: "POST",
      headers: {
        authkey: config.msg91AuthKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        template_id: config.msg91TemplateId,
        mobile: phone.replace(/^\+/, ""),
        otp,
      }),
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      throw new Error(
        `MSG91 SMS request failed (${response.status}): ${errorText || response.statusText}`
      );
    }

    const payload = (await response.json().catch(() => null)) as {
      type?: string;
      message?: string;
    } | null;
    if (payload && payload.type === "error") {
      throw new Error(
        `MSG91 SMS API error: ${payload.message || "Unknown MSG91 error"}`
      );
    }

    return { provider: "msg91", channel: "sms" };
  }

  throw new Error(`Unsupported SMS provider: ${String(config.smsProvider)}`);
}
