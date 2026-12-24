"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CRM_ROLE_STORAGE_KEY, normalizeRole } from "@/lib/auth/api";
import { readStoredCrmToken } from "@/lib/crm-client-auth";
import { asCrmLeadType } from "@/lib/leads-filter";
import { useSmoothRouter } from "@/lib/use-smooth-router";
import {
  dismissAllQuoteOpenTray,
  dismissQuoteOpenTrayItem,
  fetchQuoteOpenTray,
  type QuoteOpenTrayItem,
} from "@/lib/quote-open-tray-client";

const POLL_MS = 8_000;

function ordinal(n: number): string {
  const v = Math.max(1, Math.floor(n));
  const s = ["th", "st", "nd", "rd"];
  const r = v % 100;
  return `${v}${s[(r - 20) % 10] || s[r] || s[0]}`;
}

function initialOf(name: string): string {
  const t = name.trim();
  return t ? t[0]!.toUpperCase() : "?";
}

/**
 * Global SE-only stacked tray for customer quote-link opens.
 * Mounted once in root layout — survives SPA navigation; dismiss is Hub-backed.
 */
function readSalesExecutiveEnabled(): boolean {
  try {
    if (typeof window === "undefined") return false;
    const role = normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "");
    const token = readStoredCrmToken();
    return role === "SALES_EXECUTIVE" && Boolean(token?.trim());
  } catch {
    return false;
  }
}

export default function QuoteOpenTrayHost() {
  const router = useSmoothRouter();
  const [enabled, setEnabled] = useState(() => readSalesExecutiveEnabled());
  const [items, setItems] = useState<QuoteOpenTrayItem[]>([]);
  const [expanded, setExpanded] = useState(false);
  const refreshInFlight = useRef(false);

  useEffect(() => {
    const sync = () => setEnabled(readSalesExecutiveEnabled());
    sync();
    window.addEventListener("storage", sync);
    window.addEventListener("focus", sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener("focus", sync);
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!enabled || refreshInFlight.current) return;
    refreshInFlight.current = true;
    try {
      const next = await fetchQuoteOpenTray();
      setItems(next);
    } finally {
      refreshInFlight.current = false;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    void refresh();
  }, [enabled, refresh]);

  useEffect(() => {
    if (!enabled) return;
    const poll = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => window.clearInterval(poll);
  }, [enabled, refresh]);

  const removeLocal = useCallback((id: number) => {
    setItems((prev) => prev.filter((x) => x.id !== id));
  }, []);

  const onDismiss = useCallback(
    async (id: number) => {
      removeLocal(id);
      try {
        await dismissQuoteOpenTrayItem(id);
      } catch {
        void refresh();
      }
    },
    [removeLocal, refresh],
  );

  const onClearAll = useCallback(async () => {
    setItems([]);
    setExpanded(false);
    try {
      await dismissAllQuoteOpenTray();
    } catch {
      void refresh();
    }
  }, [refresh]);

  const onView = useCallback(
    async (item: QuoteOpenTrayItem) => {
      const leadType = asCrmLeadType(item.leadType, "formlead");
      const leadId = String(item.leadId);
      if (!leadId || leadId === "0") return;
      router.push(`/Leads/${leadType}/${leadId}`);
      removeLocal(item.id);
      try {
        await dismissQuoteOpenTrayItem(item.id);
      } catch {
        /* keep optimistic remove; next poll reconciles */
      }
    },
    [router, removeLocal],
  );

  if (!enabled || items.length === 0) return null;

  const many = items.length > 1;
  const stackMode = many && !expanded;

  return (
    <div
      className="pointer-events-none fixed right-[18px] top-[64px] z-[60] w-[350px] max-w-[calc(100vw-28px)]"
      aria-live="polite"
      style={{
        animation: "none",
      }}
    >
      <div
        className="pointer-events-auto"
        style={{
          animation: "crmQuoteTrayIn 0.35s ease",
        }}
      >
        {many ? (
          <div className="mb-2 flex items-center gap-2.5 rounded-[10px] bg-[#0F3D2E] px-3 py-1.5 text-[12px] font-extrabold text-white">
            <span>
              {items.length} quote view{items.length === 1 ? "" : "s"}
            </span>
            <button
              type="button"
              className="ml-auto border-0 bg-transparent text-[11.5px] font-bold text-[#B9D9C8]"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? "Collapse" : "Expand"}
            </button>
            <button
              type="button"
              className="border-0 bg-transparent text-[11.5px] font-bold text-[#B9D9C8]"
              onClick={() => void onClearAll()}
            >
              Clear all
            </button>
          </div>
        ) : null}

        <div className={stackMode ? "relative pb-5" : ""}>
          {items.map((item, index) => {
            if (stackMode && index >= 3) return null;
            const name = (item.leadName || "Client").trim() || "Client";
            const subParts = [
              `${ordinal(item.openCount)} open`,
              [item.quoteVersionLabel, item.quoteAmount].filter(Boolean).join(" · "),
              item.assigneeLabel?.trim() || "",
            ].filter(Boolean);
            const stacked = stackMode && index > 0;
            return (
              <div
                key={item.id}
                className={`flex items-center gap-2.5 rounded-[14px] border border-[#E4E9F1] bg-white p-3 shadow-[0_16px_40px_-14px_rgba(15,23,42,0.35)] transition-all ${
                  stackMode && index === 0 ? "relative z-[11]" : ""
                } ${
                  stacked
                    ? "pointer-events-none absolute left-0 right-0 top-0"
                    : many && !stackMode
                      ? "mb-2"
                      : ""
                }`}
                style={
                  stacked
                    ? {
                        transform: `translateY(${index * 9}px) scale(${1 - index * 0.04})`,
                        zIndex: 10 - index,
                      }
                    : undefined
                }
              >
                <span className="flex h-[38px] w-[38px] flex-none items-center justify-center rounded-full bg-[#DDF0E5] text-[14px] font-extrabold text-[#0F3D2E]">
                  {initialOf(name)}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-bold text-[#0F172A]">
                    {name}{" "}
                    <span className="font-semibold">opened the quote</span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] text-[#64748B]">
                    {subParts.join(" · ")}
                  </div>
                </div>
                <button
                  type="button"
                  className="rounded-[9px] border border-[#0F3D2E] bg-[#0F3D2E] px-2.5 py-1.5 text-[12px] font-bold text-white hover:opacity-90"
                  onClick={() => void onView(item)}
                >
                  View
                </button>
                <button
                  type="button"
                  className="self-center border-0 bg-transparent px-1 text-[16px] leading-none text-[#64748B]"
                  aria-label="Dismiss"
                  onClick={() => void onDismiss(item.id)}
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      </div>
      <style>{`
        @keyframes crmQuoteTrayIn {
          from { opacity: 0; transform: translateX(24px); }
          to { opacity: 1; transform: translateX(0); }
        }
      `}</style>
    </div>
  );
}
