import React, { useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Home,
  Sparkles,
  User,
  Wallet,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import type { TabId } from "../types";
import { AiAssistantModal } from "./AiAssistantModal";

export interface AppShellProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: TabId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: "home", label: "Home", Icon: Home },
  { id: "payment", label: "Payment", Icon: ArrowLeftRight },
  { id: "wallet", label: "Wallet", Icon: Wallet },
  { id: "stats", label: "Statistics", Icon: BarChart3 },
  { id: "my", label: "My", Icon: User },
];

export function AppShell({ activeTab, onTabChange, children }: AppShellProps) {
  const { unreadCount } = useAuth();
  const [aiOpen, setAiOpen] = useState(false);

  return (
    <div className="min-h-dvh w-full">
      <div className="relative mx-auto flex min-h-dvh w-full max-w-[440px] flex-col bg-[#fffaf5] sm:border-x sm:border-[#f3e4d4] sm:shadow-[0_0_50px_rgba(75,42,22,0.08)]">
        <main className="flex-1 pb-nav-safe">{children}</main>

        {/* Floating AI Assistant Button */}
        <button
          type="button"
          onClick={() => setAiOpen(true)}
          aria-label="Open PayShakti AI Assistant"
          className="fixed right-4 bottom-20 z-30 flex items-center gap-1.5 rounded-full bg-gradient-to-br from-[#fb923c] to-[#ea580c] px-3.5 py-2.5 text-xs font-extrabold text-white shadow-lg shadow-[#f97316]/35 transition active:scale-95 sm:right-[calc(50%-204px)]"
        >
          <Sparkles className="h-4 w-4" />
          <span>AI</span>
        </button>

        <AiAssistantModal open={aiOpen} onClose={() => setAiOpen(false)} />

        <nav
          aria-label="Primary navigation"
          className="fixed bottom-0 left-1/2 z-30 w-full max-w-[440px] -translate-x-1/2 border-t border-[#f3e4d4] bg-white/90 backdrop-blur-lg safe-bottom"
        >
          <div className="grid grid-cols-5 px-1.5 py-1.5">
            {NAV_ITEMS.map(({ id, label, Icon }) => {
              const isActive = activeTab === id;
              const showUnreadDot = id === "my" && unreadCount > 0;

              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onTabChange(id)}
                  aria-current={isActive ? "page" : undefined}
                  className={`group relative flex flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 transition-all ${
                    isActive
                      ? "bg-[#fff7ed] text-[#f97316]"
                      : "text-[#8b6b58] hover:text-[#4b2a16]"
                  }`}
                >
                  <div className="relative">
                    <Icon
                      className={`h-5 w-5 transition-transform duration-150 ${
                        isActive ? "scale-105 stroke-[2.3]" : "stroke-[1.9]"
                      }`}
                    />
                    {showUnreadDot && (
                      <span
                        className="absolute -top-0.5 -right-1 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#ef4444]"
                        aria-label={`${unreadCount} unread messages`}
                      />
                    )}
                  </div>
                  <span
                    className={`text-[10.5px] leading-tight ${
                      isActive ? "font-bold text-[#f97316]" : "font-medium"
                    }`}
                  >
                    {label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </div>
  );
}
