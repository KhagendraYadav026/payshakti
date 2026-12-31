import React, { useEffect, useRef, useState } from "react";
import {
  Bot,
  Database,
  FileText,
  Send,
  ShieldAlert,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import { api, ApiError } from "../api";
import { Modal } from "./UI";

interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  provider?: "gemini" | "openai" | "grounded_local";
  toolsUsed?: string[];
  citations?: Array<{ id: string; title: string; score: number }>;
  guardrailTriggered?: boolean;
  latencyMs?: number;
}

const QUICK_PROMPTS = [
  "What is my balance?",
  "Recent orders",
  "Check my risk score",
  "How does Email OTP work?",
  "My referral tier",
  "Pending tasks",
];

function renderFormattedText(text: string): React.ReactNode {
  // Safe lightweight markdown renderer (bold **text** and inline `code`) — zero dangerouslySetInnerHTML!
  const lines = text.split("\n");
  return lines.map((line, lineIdx) => {
    const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return (
      <span key={lineIdx} className="block">
        {parts.map((part, i) => {
          if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
            return (
              <strong key={i} className="font-bold text-[#4b2a16]">
                {part.slice(2, -2)}
              </strong>
            );
          }
          if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
            return (
              <code
                key={i}
                className="rounded bg-[#fff7ed] px-1 py-0.5 font-mono text-[10.5px] font-semibold text-[#ea580c]"
              >
                {part.slice(1, -1)}
              </code>
            );
          }
          return <React.Fragment key={i}>{part}</React.Fragment>;
        })}
        {line === "" && <span className="block h-1.5" />}
      </span>
    );
  });
}

export interface AiAssistantModalProps {
  open: boolean;
  onClose: () => void;
}

export function AiAssistantModal({ open, onClose }: AiAssistantModalProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: "welcome",
      role: "assistant",
      text: "Hi! I'm **PayShakti AI**. I answer using your **live account data** (read-only SQL tools) and **verified help docs (RAG)** — zero invented numbers.\n\nTap a quick prompt below or ask anything about your balance, orders, risk score, referrals, crypto verification, or security.",
      provider: "grounded_local",
      toolsUsed: [],
      citations: [],
    },
  ]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [provider, setProvider] = useState<"gemini" | "openai" | "grounded_local">(
    "grounded_local"
  );
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    api
      .aiStatus()
      .then((res) => setProvider(res.provider))
      .catch(() => undefined);
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const sendQuestion = async (raw: string) => {
    const text = raw.trim();
    if (!text || sending) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: "user",
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setSending(true);

    try {
      const res = await api.aiChat(text);
      setProvider(res.provider);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: "assistant",
          text: res.answer,
          provider: res.provider,
          toolsUsed: res.toolsUsed,
          citations: res.citations,
          guardrailTriggered: res.guardrailTriggered,
          latencyMs: res.latencyMs,
        },
      ]);
    } catch (err) {
      const msg =
        err instanceof ApiError
          ? err.message
          : "Could not reach PayShakti AI. Please try again.";
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "assistant",
          text: `Sorry — ${msg}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendQuestion(input);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="PayShakti AI"
      subtitle={`Grounded RAG + SQL Tools • ${
        provider === "gemini"
          ? "Gemini LLM"
          : provider === "openai"
            ? "OpenAI LLM"
            : "Local Grounded Engine"
      }`}
    >
      <div className="flex max-h-[68dvh] flex-col gap-3">
        {/* Quick Prompts */}
        <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {QUICK_PROMPTS.map((q) => (
            <button
              key={q}
              type="button"
              disabled={sending}
              onClick={() => void sendQuestion(q)}
              className="shrink-0 rounded-full border border-[#f3e4d4] bg-[#fff7ed] px-3 py-1.5 text-[11px] font-semibold text-[#4b2a16] transition hover:border-[#f97316] hover:bg-[#ffedd5] disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>

        {/* Messages Scroll Area */}
        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {messages.map((m) => {
            const isUser = m.role === "user";
            return (
              <div
                key={m.id}
                className={`flex items-start gap-2 ${
                  isUser ? "flex-row-reverse" : "flex-row"
                }`}
              >
                <div
                  className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-xl ${
                    isUser
                      ? "bg-[#4b2a16] text-white"
                      : "bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-white"
                  }`}
                >
                  {isUser ? (
                    <UserIcon className="h-3.5 w-3.5" />
                  ) : (
                    <Bot className="h-3.5 w-3.5" />
                  )}
                </div>

                <div
                  className={`max-w-[84%] space-y-1.5 rounded-2xl px-3.5 py-2.5 text-xs leading-relaxed ${
                    isUser
                      ? "bg-[#f97316] text-white"
                      : "border border-[#f3e4d4] bg-white text-[#4b2a16]"
                  }`}
                >
                  <div>{isUser ? m.text : renderFormattedText(m.text)}</div>

                  {/* Grounding Metadata Pills (observability!) */}
                  {!isUser &&
                    (m.guardrailTriggered ||
                      (m.toolsUsed && m.toolsUsed.length > 0) ||
                      (m.citations && m.citations.length > 0) ||
                      typeof m.latencyMs === "number") && (
                      <div className="flex flex-wrap items-center gap-1 border-t border-[#f3e4d4] pt-1.5 text-[9.5px] font-semibold text-[#8b6b58]">
                        {m.guardrailTriggered && (
                          <span className="inline-flex items-center gap-0.5 rounded-full bg-[#fef2f2] px-1.5 py-0.5 text-[#ef4444]">
                            <ShieldAlert className="h-2.5 w-2.5" />
                            Guardrail
                          </span>
                        )}
                        {m.toolsUsed?.map((t) => (
                          <span
                            key={t}
                            className="inline-flex items-center gap-0.5 rounded-full bg-[#fff7ed] px-1.5 py-0.5 text-[#ea580c]"
                          >
                            <Database className="h-2.5 w-2.5" />
                            {t}
                          </span>
                        ))}
                        {m.citations?.map((c) => (
                          <span
                            key={c.id}
                            className="inline-flex items-center gap-0.5 rounded-full bg-[#ecfdf5] px-1.5 py-0.5 text-[#0f8f5f]"
                          >
                            <FileText className="h-2.5 w-2.5" />
                            {c.title}
                          </span>
                        ))}
                        {typeof m.latencyMs === "number" && (
                          <span className="ml-auto opacity-75">{m.latencyMs}ms</span>
                        )}
                      </div>
                    )}
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-center gap-2 text-xs text-[#8b6b58]">
              <div className="flex h-7 w-7 items-center justify-center rounded-xl bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-white">
                <Sparkles className="h-3.5 w-3.5 animate-pulse" />
              </div>
              <span>Retrieving data &amp; generating answer...</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input Form */}
        <form onSubmit={handleSubmit} className="flex items-center gap-2 pt-1">
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={500}
            placeholder="Ask about balance, orders, risk, OTP..."
            className="flex-1 rounded-2xl border border-[#f3e4d4] bg-white px-3.5 py-2.5 text-xs text-[#4b2a16] placeholder:text-[#b08968] focus:border-[#f97316] focus:outline-none"
          />
          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#fb923c] to-[#ea580c] text-white shadow-sm transition hover:opacity-95 disabled:opacity-45"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </Modal>
  );
}
