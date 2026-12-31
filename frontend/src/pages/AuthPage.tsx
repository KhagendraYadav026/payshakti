import React, { useEffect, useState } from "react";
import {
  ArrowRight,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldCheck,
  Sparkles,
  UserPlus,
  Zap,
} from "lucide-react";
import { api, ApiError, getApiBase, setApiBase } from "../api";
import { useAuth, useToast } from "../context/AuthContext";
import { Badge, Button, Card, Input } from "../components/UI";

type AuthMode = "otp" | "password" | "register" | "forgot";

export interface AuthPageProps {
  initialInviteCode?: string;
  onSuccess?: () => void;
}

const MODES: Array<{ id: AuthMode; label: string }> = [
  { id: "otp", label: "OTP Login" },
  { id: "password", label: "Password" },
  { id: "register", label: "Register" },
  { id: "forgot", label: "Reset PIN/PW" },
];

function normalizePhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  if (digits.length === 12 && digits.startsWith("91")) {
    return digits.slice(2);
  }
  return digits;
}

export function AuthPage({ initialInviteCode, onSuccess }: AuthPageProps) {
  const { setSession, appMode, otpChannel, refreshAppConfig } = useAuth();
  const { showToast } = useToast();

  const [mode, setMode] = useState<AuthMode>(() =>
    initialInviteCode ? "register" : "otp"
  );
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [inviteCode, setInviteCode] = useState(() =>
    (initialInviteCode ?? "").toUpperCase()
  );

  const [devOtp, setDevOtp] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState<number>(0);
  const [showServerConfig, setShowServerConfig] = useState<boolean>(false);
  const [serverUrlInput, setServerUrlInput] = useState<string>(() => getApiBase());
  const [sendingOtp, setSendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setFormError(null);
    setOtp("");
    setDevOtp(null);
  };

  const handleSendOtp = async () => {
    const cleanPhone = normalizePhone(phone);
    if (cleanPhone.length < 10 || cleanPhone.length > 15) {
      setFormError("Enter a valid 10-digit mobile number.");
      return;
    }

    if (otpChannel === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFormError("Enter a valid email address to receive your OTP.");
      return;
    }

    setFormError(null);
    setSendingOtp(true);
    try {
      const purpose =
        mode === "register" ? "register" : mode === "forgot" ? "reset" : "login";
      const res = await api.sendOtp(
        cleanPhone,
        purpose,
        otpChannel === "email" ? email.trim() : undefined
      );
      setCooldown(res.cooldownSeconds ?? 30);
      if (res.devOtp) {
        setDevOtp(res.devOtp);
        showToast(`Dev OTP generated: ${res.devOtp}`, "info");
      } else if (res.channel === "email") {
        setDevOtp(null);
        showToast(`OTP sent to ${email.trim()}. Check your inbox!`, "success");
      } else if (res.channel === "whatsapp") {
        setDevOtp(null);
        showToast(`OTP sent to your WhatsApp (${cleanPhone}).`, "success");
      } else {
        setDevOtp(null);
        showToast(`OTP sent to your mobile number (${cleanPhone}).`, "success");
      }
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : `Could not reach server (${getApiBase() || window.location.origin}). Check internet or Backend Server Settings.`;
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setSendingOtp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanPhone = normalizePhone(phone);
    if (cleanPhone.length < 10 || cleanPhone.length > 15) {
      setFormError("Enter a valid 10-digit mobile number.");
      return;
    }

    setFormError(null);
    setSubmitting(true);

    try {
      if (mode === "otp") {
        if (!/^\d{6}$/.test(otp.trim())) {
          setFormError("Enter the 6-digit OTP.");
          setSubmitting(false);
          return;
        }
        const res = await api.loginOtp(cleanPhone, otp.trim());
        setSession(res.token, res.user);
        showToast(`Welcome to PayShakti, ${res.user.name || "Friend"}!`, "success");
        onSuccess?.();
      } else if (mode === "password") {
        if (password.length < 6) {
          setFormError("Password must be at least 6 characters.");
          setSubmitting(false);
          return;
        }
        const res = await api.login(cleanPhone, password);
        setSession(res.token, res.user);
        showToast(`Welcome back, ${res.user.name || "Friend"}!`, "success");
        onSuccess?.();
      } else if (mode === "register") {
        if (!/^\d{6}$/.test(otp.trim())) {
          setFormError("Enter the 6-digit OTP first.");
          setSubmitting(false);
          return;
        }
        if (password.length < 6) {
          setFormError("Choose a password of at least 6 characters.");
          setSubmitting(false);
          return;
        }
        const res = await api.register({
          phone: cleanPhone,
          otp: otp.trim(),
          password,
          name: name.trim() || undefined,
          inviteCode: inviteCode.trim() || undefined,
        });
        setSession(res.token, res.user);
        showToast("Account created! Welcome to PayShakti.", "success");
        onSuccess?.();
      } else if (mode === "forgot") {
        if (!/^\d{6}$/.test(otp.trim())) {
          setFormError("Enter the 6-digit OTP sent to your phone.");
          setSubmitting(false);
          return;
        }
        if (password.length < 6) {
          setFormError("New password must be at least 6 characters.");
          setSubmitting(false);
          return;
        }
        await api.forgotPassword(cleanPhone, otp.trim(), password);
        showToast("Password updated! Sign in with your new password.", "success");
        setPassword("");
        switchMode("password");
      }
    } catch (err) {
      const msg =
        err instanceof ApiError ? err.message : "Authentication failed. Please try again.";
      setFormError(msg);
      showToast(msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const needsOtp = mode === "otp" || mode === "register" || mode === "forgot";

  return (
    <div className="min-h-dvh w-full">
      <div className="mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-[#fffaf5] sm:border-x sm:border-[#f3e4d4] sm:shadow-2xl">
        {/* Warm Saffron Header Banner */}
        <div className="relative overflow-hidden rounded-b-[2rem] bg-gradient-to-br from-[#fb923c] via-[#f97316] to-[#ea580c] px-5 pt-9 pb-7 text-white safe-top">
          <div
            className="pointer-events-none absolute -top-16 -right-12 h-44 w-44 rounded-full bg-white/15 blur-2xl"
            aria-hidden="true"
          />
          <div className="relative z-10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl border border-white/30 bg-white/20 backdrop-blur-sm">
                <ShieldCheck className="h-6 w-6 text-white" />
                <Zap className="absolute h-3 w-3 fill-white text-white" />
              </div>
              <div>
                <h1 className="text-xl font-extrabold tracking-tight">PayShakti</h1>
                <p className="text-xs text-white/85">
                  Smart Digital Wallet &amp; Payments
                </p>
              </div>
            </div>
            {appMode === "razorpay" && (
              <span className="rounded-full border border-white/30 bg-white/15 px-2.5 py-1 text-[10px] font-bold tracking-wide text-white">
                Live Mode
              </span>
            )}
          </div>

          <p className="relative z-10 mt-4 text-xs leading-relaxed text-white/90">
            {otpChannel === "email"
              ? "Sign in securely with a 6-digit OTP sent straight to your email inbox."
              : otpChannel === "whatsapp"
                ? "Sign in securely with a 6-digit OTP sent directly to your registered WhatsApp number."
                : "Sign in with mobile OTP or password to manage deposits, payout accounts, analytics, and rewards."}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="px-4 pt-4">
          <div className="grid grid-cols-4 gap-1 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] p-1">
            {MODES.map((m) => {
              const active = mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => switchMode(m.id)}
                  className={`rounded-xl px-1.5 py-2 text-[11px] font-bold transition-all ${
                    active
                      ? "bg-[#f97316] text-white shadow-xs"
                      : "text-[#8b6b58] hover:text-[#4b2a16]"
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Form Card */}
        <div className="flex-1 px-4 py-4">
          <Card className="animate-fade-in">
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-[#4b2a16]">
                    {mode === "otp" && "Quick OTP Sign In"}
                    {mode === "password" && "Password Sign In"}
                    {mode === "register" && "Create PayShakti Account"}
                    {mode === "forgot" && "Reset Account Password"}
                  </h2>
                  <p className="mt-0.5 text-xs text-[#8b6b58]">
                    {mode === "otp" && "New numbers are registered automatically."}
                    {mode === "password" && "Use your registered mobile number & password."}
                    {mode === "register" && "Verify mobile OTP & add an optional invite code."}
                    {mode === "forgot" && "Verify mobile OTP to set a fresh password."}
                  </p>
                </div>
                <Badge variant="primary" className="shrink-0">
                  {mode === "otp" ? "Instant" : mode === "register" ? "Bonus" : "Secure"}
                </Badge>
              </div>

              {/* Mobile Number Input */}
              <Input
                label="Mobile Number"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                placeholder="98765 43210"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                leftAddon={
                  <span className="flex items-center gap-1">
                    <Phone className="h-3.5 w-3.5 text-[#f97316]" />
                    <span>+91</span>
                  </span>
                }
                rightAddon={
                  needsOtp && (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      loading={sendingOtp}
                      disabled={cooldown > 0}
                      onClick={() => void handleSendOtp()}
                      className="h-8 px-2.5 text-[11px]"
                    >
                      {cooldown > 0
                        ? `Resend ${cooldown}s`
                        : otpChannel === "email"
                          ? "Email OTP"
                          : otpChannel === "whatsapp"
                            ? "WhatsApp OTP"
                            : "Send OTP"}
                    </Button>
                  )
                }
              />

              {/* Email Input (shown when backend uses Email OTP) */}
              {needsOtp && otpChannel === "email" && (
                <Input
                  label="Email Address (for OTP)"
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  leftAddon={<Mail className="h-3.5 w-3.5 text-[#f97316]" />}
                  hint="We send your 6-digit verification code to this inbox."
                />
              )}

              {/* DEV MODE OTP Card */}
              {needsOtp && devOtp && (
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-[#f59e0b]/40 bg-[#fffbeb] px-3.5 py-2.5 animate-slide-up">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[#d97706]" />
                      <span className="text-[10.5px] font-extrabold tracking-wider text-[#b45309] uppercase">
                        Dev Mode OTP
                      </span>
                    </div>
                    <p className="mt-0.5 font-mono text-base font-extrabold tracking-[0.22em] text-[#4b2a16]">
                      {devOtp}
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setOtp(devOtp);
                      setFormError(null);
                    }}
                  >
                    Tap to auto-fill OTP
                  </Button>
                </div>
              )}

              {/* OTP Input */}
              {needsOtp && (
                <Input
                  label="6-Digit OTP"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="Enter 6-digit OTP"
                  value={otp}
                  onChange={(e) => setOtp(e.target.value.replace(/\D/g, "").slice(0, 6))}
                  leftAddon={<KeyRound className="h-3.5 w-3.5 text-[#f97316]" />}
                />
              )}

              {/* Name (Register only) */}
              {mode === "register" && (
                <Input
                  label="Full Name (Optional)"
                  type="text"
                  autoComplete="name"
                  placeholder="e.g. Aarav Sharma"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  leftAddon={<UserPlus className="h-3.5 w-3.5 text-[#f97316]" />}
                />
              )}

              {/* Password (Password / Register / Forgot) */}
              {mode !== "otp" && (
                <Input
                  label={mode === "forgot" ? "New Password" : "Password"}
                  type="password"
                  autoComplete={mode === "password" ? "current-password" : "new-password"}
                  placeholder="Minimum 6 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  leftAddon={<Lock className="h-3.5 w-3.5 text-[#f97316]" />}
                />
              )}

              {/* Invite Code (Register only) */}
              {mode === "register" && (
                <Input
                  label="Invite / Referral Code (Optional)"
                  type="text"
                  placeholder="e.g. SHAKTI42"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value.toUpperCase())}
                />
              )}

              {formError && (
                <div className="rounded-xl border border-[#ef4444]/25 bg-[#fef2f2] px-3 py-2 text-xs font-medium text-[#ef4444]">
                  {formError}
                </div>
              )}

              <Button
                type="submit"
                variant="primary"
                size="lg"
                fullWidth
                loading={submitting}
              >
                <span>
                  {mode === "otp" && "Verify & Continue"}
                  {mode === "password" && "Sign In"}
                  {mode === "register" && "Create Account"}
                  {mode === "forgot" && "Reset Password"}
                </span>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </form>
          </Card>

          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={() => {
                setServerUrlInput(getApiBase());
                setShowServerConfig((v) => !v);
              }}
              className="text-[11px] font-semibold text-[#8b6b58] underline-offset-2 hover:text-[#4b2a16] hover:underline"
            >
              {showServerConfig ? "Hide Server Settings" : "Backend Server Settings"}
            </button>
            {showServerConfig && (
              <Card padding="sm" className="mt-2 text-left">
                <Input
                  label="API Server URL"
                  type="url"
                  placeholder="https://your-payshakti-server.com"
                  value={serverUrlInput}
                  onChange={(e) => setServerUrlInput(e.target.value)}
                />
                <div className="mt-2 flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setApiBase(serverUrlInput);
                      void refreshAppConfig();
                      showToast(
                        serverUrlInput.trim()
                          ? `Server set to ${serverUrlInput.trim()}`
                          : "Reset to default server",
                        "success"
                      );
                      setShowServerConfig(false);
                    }}
                  >
                    Save
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setApiBase(null);
                      setServerUrlInput(getApiBase());
                      showToast("Reset to default server", "info");
                    }}
                  >
                    Reset
                  </Button>
                </div>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
