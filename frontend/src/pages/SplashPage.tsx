import { useEffect } from "react";
import { ShieldCheck, Zap } from "lucide-react";

export interface SplashPageProps {
  onDone?: () => void;
  durationMs?: number;
}

export function SplashPage({ onDone, durationMs = 800 }: SplashPageProps) {
  useEffect(() => {
    if (!onDone) return;
    const timer = window.setTimeout(() => {
      onDone();
    }, durationMs);
    return () => window.clearTimeout(timer);
  }, [onDone, durationMs]);

  return (
    <div className="min-h-dvh w-full">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[440px] flex-col items-center justify-between overflow-hidden bg-gradient-to-br from-[#fb923c] via-[#f97316] to-[#ea580c] px-6 py-12 text-white sm:shadow-2xl">
        {/* Decorative warm glow */}
        <div
          className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-white/15 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-[#4b2a16]/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="h-6" />

        {/* Center Brand Emblem */}
        <div className="relative z-10 flex flex-col items-center text-center animate-slide-up">
          <div className="relative mb-5 flex h-24 w-24 items-center justify-center rounded-[28px] border border-white/30 bg-white/18 shadow-xl backdrop-blur-md">
            <ShieldCheck className="h-12 w-12 text-white stroke-[1.75]" />
            <Zap className="absolute h-5 w-5 fill-white text-white" />
          </div>

          <h1 className="text-3xl font-extrabold tracking-tight text-white">
            PayShakti
          </h1>
          <p className="mt-1.5 text-sm font-medium text-white/90">
            Smart Wallet &amp; Payout Ledger
          </p>

          <div className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-3 py-1 text-[11px] font-semibold tracking-wide text-white">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
            Fast • Secure • Mobile Ready
          </div>
        </div>

        {/* Loading indicator */}
        <div className="relative z-10 flex w-full max-w-[220px] flex-col items-center gap-3 safe-bottom">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/25">
            <div className="h-full w-1/2 rounded-full bg-white animate-splash-bar" />
          </div>
          <p className="text-[11px] font-medium tracking-wide text-white/80">
            Securing your workspace...
          </p>
        </div>
      </div>
    </div>
  );
}
