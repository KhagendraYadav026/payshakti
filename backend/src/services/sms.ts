import { config, type SmsProvider } from "../config.js";

export type OtpPurpose = "login" | "register" | "reset";
export type OtpChannel = "dev" | "sms" | "whatsapp";

export interface SendOtpResult {
  provider: SmsProvider;
  channel: OtpChannel;
  devOtp?: string;
}

export function getOtpChannel(provider: SmsProvider = config.smsProvider): OtpChannel {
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
  purpose: OtpPurpose
): Promise<SendOtpResult> {
  if (config.smsProvider === "dev") {
    console.log(
      `[PayShakti DEV OTP] Phone: ${phone} | Purpose: ${purpose} | OTP: ${otp}`
    );
    return { provider: "dev", channel: "dev", devOtp: otp };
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
