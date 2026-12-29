import React, { useEffect } from "react";
import { Loader2, X } from "lucide-react";
import type { OrderStatus } from "../types";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  padding?: "none" | "sm" | "md" | "lg";
}

export function Card({
  children,
  className = "",
  padding = "md",
  ...props
}: CardProps) {
  const padClass =
    padding === "none"
      ? ""
      : padding === "sm"
        ? "p-3"
        : padding === "lg"
          ? "p-5"
          : "p-4";

  return (
    <div
      className={`rounded-2xl border border-[#f3e4d4] bg-white shadow-[0_2px_10px_rgba(75,42,22,0.035)] ${padClass} ${className}`}
      {...props}
    >
      {children}
    </div>
  );
}

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md" | "lg";
  loading?: boolean;
  fullWidth?: boolean;
  leftIcon?: React.ReactNode;
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  loading = false,
  fullWidth = false,
  leftIcon,
  disabled,
  className = "",
  type = "button",
  ...props
}: ButtonProps) {
  const variantClasses =
    variant === "primary"
      ? "bg-[#f97316] text-white hover:bg-[#ea580c] active:scale-[0.99] shadow-sm shadow-[#f97316]/25"
      : variant === "secondary"
        ? "bg-[#ffedd5] text-[#4b2a16] hover:bg-[#fed7aa] active:scale-[0.99]"
        : variant === "danger"
          ? "bg-[#fef2f2] text-[#ef4444] border border-[#fecaca] hover:bg-[#fee2e2] active:scale-[0.99]"
          : "bg-transparent text-[#8b6b58] hover:bg-[#fff7ed] hover:text-[#4b2a16]";

  const sizeClasses =
    size === "sm"
      ? "h-9 px-3 text-xs rounded-xl gap-1.5"
      : size === "lg"
        ? "h-12 px-5 text-sm rounded-2xl gap-2"
        : "h-10.5 px-4 text-sm rounded-xl gap-2";

  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-all duration-150 disabled:pointer-events-none disabled:opacity-55 ${variantClasses} ${sizeClasses} ${
        fullWidth ? "w-full" : ""
      } ${className}`}
      {...props}
    >
      {loading ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        leftIcon && <span className="shrink-0">{leftIcon}</span>
      )}
      <span>{children}</span>
    </button>
  );
}

export interface InputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  hint?: string;
  leftAddon?: React.ReactNode;
  rightAddon?: React.ReactNode;
  containerClassName?: string;
}

export function Input({
  label,
  error,
  hint,
  leftAddon,
  rightAddon,
  containerClassName = "",
  className = "",
  id,
  ...props
}: InputProps) {
  const inputId = id || (label ? label.toLowerCase().replace(/\s+/g, "-") : undefined);

  return (
    <div className={`space-y-1.5 ${containerClassName}`}>
      {label && (
        <label
          htmlFor={inputId}
          className="block text-xs font-semibold tracking-wide text-[#4b2a16]"
        >
          {label}
        </label>
      )}
      <div
        className={`flex items-center overflow-hidden rounded-xl border bg-white transition-colors focus-within:ring-2 ${
          error
            ? "border-[#ef4444] focus-within:border-[#ef4444] focus-within:ring-[#ef4444]/15"
            : "border-[#f3e4d4] focus-within:border-[#f97316] focus-within:ring-[#f97316]/15"
        }`}
      >
        {leftAddon && (
          <div className="flex shrink-0 items-center border-r border-[#f3e4d4] bg-[#fff7ed] px-3 py-2.5 text-xs font-semibold text-[#4b2a16]">
            {leftAddon}
          </div>
        )}
        <input
          id={inputId}
          className={`h-11 w-full bg-transparent px-3.5 text-sm text-[#4b2a16] placeholder:text-[#8b6b58]/60 focus:outline-none ${className}`}
          {...props}
        />
        {rightAddon && <div className="shrink-0 pr-2.5">{rightAddon}</div>}
      </div>
      {error ? (
        <p className="text-xs font-medium text-[#ef4444]">{error}</p>
      ) : (
        hint && <p className="text-[11px] text-[#8b6b58]">{hint}</p>
      )}
    </div>
  );
}

export type BadgeVariant =
  | "sandbox"
  | "success"
  | "warning"
  | "danger"
  | "neutral"
  | "primary";

export interface BadgeProps {
  children?: React.ReactNode;
  variant?: BadgeVariant;
  status?: OrderStatus;
  className?: string;
}

const STATUS_MAP: Record<OrderStatus, { label: string; variant: BadgeVariant }> = {
  pending: { label: "Pending", variant: "warning" },
  submitted: { label: "Submitted", variant: "primary" },
  processing: { label: "Processing", variant: "warning" },
  completed: { label: "Completed", variant: "success" },
  cancelled: { label: "Cancelled", variant: "neutral" },
  failed: { label: "Failed", variant: "danger" },
};

export function Badge({
  children,
  variant,
  status,
  className = "",
}: BadgeProps) {
  const resolvedVariant: BadgeVariant =
    variant ?? (status ? STATUS_MAP[status]?.variant ?? "neutral" : "neutral");
  const content = children ?? (status ? STATUS_MAP[status]?.label ?? status : null);

  const variantClasses =
    resolvedVariant === "success"
      ? "bg-[#ecfdf5] text-[#0f8f5f] border-[#0f8f5f]/20"
      : resolvedVariant === "warning"
        ? "bg-[#fffbeb] text-[#d97706] border-[#f59e0b]/25"
        : resolvedVariant === "danger"
          ? "bg-[#fef2f2] text-[#ef4444] border-[#ef4444]/20"
          : resolvedVariant === "primary"
            ? "bg-[#ffedd5] text-[#ea580c] border-[#f97316]/25"
            : resolvedVariant === "sandbox"
              ? "bg-[#fff7ed] text-[#8b6b58] border-[#f3e4d4]"
              : "bg-[#f8f4ef] text-[#8b6b58] border-[#e7dcd0]";

  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${variantClasses} ${className}`}
    >
      {content}
    </span>
  );
}

export interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  footer,
}: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#4b2a16]/45 backdrop-blur-[2px] animate-fade-in sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[440px] rounded-t-3xl border border-[#f3e4d4] bg-[#fffaf5] shadow-2xl animate-sheet-up sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-center pt-2.5 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-[#e5d3c0]" />
        </div>
        {(title || subtitle) && (
          <div className="flex items-start justify-between gap-3 border-b border-[#f3e4d4] px-5 pt-4 pb-3.5">
            <div>
              {title && (
                <h2 className="text-base font-bold text-[#4b2a16]">{title}</h2>
              )}
              {subtitle && (
                <p className="mt-0.5 text-xs text-[#8b6b58]">{subtitle}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl p-1.5 text-[#8b6b58] transition hover:bg-[#ffedd5] hover:text-[#4b2a16]"
              aria-label="Close modal"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        <div className="max-h-[75dvh] overflow-y-auto px-5 py-4">{children}</div>
        {footer && (
          <div className="border-t border-[#f3e4d4] px-5 py-3.5 safe-bottom">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}

export interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = "",
}: EmptyStateProps) {
  return (
    <div
      className={`flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#ead7c3] bg-[#fff7ed]/60 px-5 py-8 text-center ${className}`}
    >
      {icon && (
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#ffedd5] text-[#f97316]">
          {icon}
        </div>
      )}
      <h3 className="text-sm font-bold text-[#4b2a16]">{title}</h3>
      {description && (
        <p className="mt-1 max-w-[260px] text-xs leading-relaxed text-[#8b6b58]">
          {description}
        </p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return (
    <div
      className={`animate-pulse rounded-xl bg-[#f3e4d4]/70 ${className}`}
      aria-hidden="true"
    />
  );
}

export interface PageHeaderProps {
  title: string;
  subtitle?: string;
  leftAction?: React.ReactNode;
  rightAction?: React.ReactNode;
  showSandboxBadge?: boolean;
}

export function PageHeader({
  title,
  subtitle,
  leftAction,
  rightAction,
  showSandboxBadge = false,
}: PageHeaderProps) {
  return (
    <header className="sticky top-0 z-20 border-b border-[#f3e4d4]/80 bg-[#fffaf5]/90 px-4 py-3 backdrop-blur-md safe-top">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {leftAction && <div className="shrink-0">{leftAction}</div>}
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="truncate text-lg font-extrabold tracking-tight text-[#4b2a16]">
                {title}
              </h1>
              {showSandboxBadge && (
                <Badge variant="sandbox" className="shrink-0 text-[10px]">
                  Sandbox Ledger
                </Badge>
              )}
            </div>
            {subtitle && (
              <p className="truncate text-xs text-[#8b6b58]">{subtitle}</p>
            )}
          </div>
        </div>
        {rightAction && <div className="shrink-0">{rightAction}</div>}
      </div>
    </header>
  );
}
