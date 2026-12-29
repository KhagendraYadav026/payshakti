import { useEffect, useState } from "react";
import { Delete, ShieldCheck } from "lucide-react";
import { Button, Modal } from "./UI";

export type PinModalMode = "verify" | "set" | "change";

export interface PinModalProps {
  open: boolean;
  onClose: () => void;
  mode?: PinModalMode;
  title?: string;
  subtitle?: string;
  loading?: boolean;
  error?: string | null;
  onSubmit: (pin: string, currentPin?: string) => Promise<void> | void;
}

type Step = "current" | "new" | "confirm";

const KEYPAD_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "clear", "0", "back"] as const;

export function PinModal({
  open,
  onClose,
  mode = "verify",
  title,
  subtitle,
  loading = false,
  error = null,
  onSubmit,
}: PinModalProps) {
  const [step, setStep] = useState<Step>(mode === "change" ? "current" : "new");
  const [digits, setDigits] = useState<string>("");
  const [currentPin, setCurrentPin] = useState<string>("");
  const [pendingNewPin, setPendingNewPin] = useState<string>("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setStep(mode === "change" ? "current" : "new");
      setDigits("");
      setCurrentPin("");
      setPendingNewPin("");
      setLocalError(null);
    }
  }, [open, mode]);

  const handleDigit = (d: string) => {
    if (loading) return;
    setLocalError(null);
    setDigits((prev) => (prev.length < 6 ? prev + d : prev));
  };

  const handleBackspace = () => {
    if (loading) return;
    setLocalError(null);
    setDigits((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (loading) return;
    setLocalError(null);
    setDigits("");
  };

  const handleAdvanceOrSubmit = async (entered: string) => {
    if (entered.length !== 6 || loading) return;

    if (mode === "verify") {
      await onSubmit(entered);
      return;
    }

    if (step === "current") {
      setCurrentPin(entered);
      setDigits("");
      setStep("new");
      return;
    }

    if (step === "new") {
      setPendingNewPin(entered);
      setDigits("");
      setStep("confirm");
      return;
    }

    if (step === "confirm") {
      if (entered !== pendingNewPin) {
        setLocalError("PINs do not match. Please re-enter your new 6-digit PIN.");
        setDigits("");
        return;
      }
      await onSubmit(entered, mode === "change" ? currentPin : undefined);
    }
  };

  useEffect(() => {
    if (digits.length === 6) {
      void handleAdvanceOrSubmit(digits);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digits]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (/^\d$/.test(e.key)) {
        e.preventDefault();
        handleDigit(e.key);
      } else if (e.key === "Backspace") {
        e.preventDefault();
        handleBackspace();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, loading]);

  const resolvedTitle =
    title ??
    (mode === "verify"
      ? "Enter Security PIN"
      : mode === "change"
        ? "Change Security PIN"
        : "Set 6-Digit PIN");

  const resolvedSubtitle =
    subtitle ??
    (mode === "verify"
      ? "Enter your 6-digit transaction PIN to authorize this action."
      : step === "current"
        ? "Step 1 of 3: Enter your current 6-digit PIN."
        : step === "new"
          ? mode === "change"
            ? "Step 2 of 3: Choose a new 6-digit PIN."
            : "Step 1 of 2: Choose a 6-digit PIN for payouts."
          : mode === "change"
            ? "Step 3 of 3: Re-enter your new 6-digit PIN to confirm."
            : "Step 2 of 2: Re-enter your 6-digit PIN to confirm.");

  const activeError = localError || error;

  return (
    <Modal open={open} onClose={onClose} title={resolvedTitle} subtitle={resolvedSubtitle}>
      <div className="space-y-5">
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] px-4 py-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-[#8b6b58]">
            <ShieldCheck className="h-4 w-4 text-[#f97316]" />
            <span>6-Digit PayShakti PIN</span>
          </div>

          <div className="flex items-center gap-2.5">
            {Array.from({ length: 6 }).map((_, idx) => {
              const filled = idx < digits.length;
              const isCurrent = idx === digits.length;
              return (
                <div
                  key={idx}
                  className={`flex h-11 w-10 items-center justify-center rounded-xl border-2 transition-all ${
                    filled
                      ? "border-[#f97316] bg-white shadow-xs"
                      : isCurrent
                        ? "border-[#fb923c] bg-white/80"
                        : "border-[#f3e4d4] bg-[#fffaf5]"
                  }`}
                >
                  {filled ? (
                    <span className="h-3 w-3 rounded-full bg-[#4b2a16]" />
                  ) : (
                    <span className="h-1.5 w-1.5 rounded-full bg-[#e5d3c0]" />
                  )}
                </div>
              );
            })}
          </div>

          {activeError && (
            <p className="text-center text-xs font-medium text-[#ef4444]">
              {activeError}
            </p>
          )}
        </div>

        {/* Numeric Keypad */}
        <div className="grid grid-cols-3 gap-2.5">
          {KEYPAD_KEYS.map((key) => {
            if (key === "clear") {
              return (
                <button
                  key={key}
                  type="button"
                  disabled={loading || digits.length === 0}
                  onClick={handleClear}
                  className="flex h-13 items-center justify-center rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] text-xs font-bold text-[#8b6b58] transition hover:bg-[#ffedd5] hover:text-[#4b2a16] active:scale-95 disabled:opacity-45"
                >
                  Clear
                </button>
              );
            }
            if (key === "back") {
              return (
                <button
                  key={key}
                  type="button"
                  disabled={loading || digits.length === 0}
                  onClick={handleBackspace}
                  aria-label="Backspace"
                  className="flex h-13 items-center justify-center rounded-2xl border border-[#f3e4d4] bg-[#fff7ed] text-[#4b2a16] transition hover:bg-[#ffedd5] active:scale-95 disabled:opacity-45"
                >
                  <Delete className="h-5 w-5" />
                </button>
              );
            }
            return (
              <button
                key={key}
                type="button"
                disabled={loading}
                onClick={() => handleDigit(key)}
                className="flex h-13 items-center justify-center rounded-2xl border border-[#f3e4d4] bg-white text-xl font-bold text-[#4b2a16] shadow-2xs transition hover:border-[#fb923c] hover:bg-[#fff7ed] active:scale-95 disabled:opacity-50"
              >
                {key}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" fullWidth onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button
            variant="primary"
            fullWidth
            loading={loading}
            disabled={digits.length !== 6}
            onClick={() => void handleAdvanceOrSubmit(digits)}
          >
            {mode === "verify"
              ? "Confirm PIN"
              : step === "confirm"
                ? "Save PIN"
                : "Next"}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
