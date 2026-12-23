"use client";

import { readStoredCrmToken } from "@/lib/crm-client-auth";

export type QuoteOpenTrayItem = {
  id: number;
  eventId: string;
  userId?: number;
  leadIdentifier?: string | null;
  leadName?: string | null;
  leadType: string;
  leadId: number;
  openCount: number;
  quoteId?: string | null;
  quoteVersionLabel?: string | null;
  quoteAmount?: string | null;
  assigneeLabel?: string | null;
  createdAt?: string | null;
};

function authHeaders(): HeadersInit {
  const token = readStoredCrmToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

function asItem(raw: Record<string, unknown>): QuoteOpenTrayItem | null {
  const id = Number(raw.id);
  const leadId = Number(raw.leadId ?? raw.lead_id);
  const openCount = Number(raw.openCount ?? raw.open_count ?? 0);
  const leadType = String(raw.leadType ?? raw.lead_type ?? "").trim();
  if (!Number.isFinite(id) || id <= 0) return null;
  if (!Number.isFinite(leadId) || leadId <= 0) return null;
  if (!leadType) return null;
  return {
    id,
    eventId: String(raw.eventId ?? raw.event_id ?? ""),
    userId: Number(raw.userId ?? raw.user_id) || undefined,
    leadIdentifier: (raw.leadIdentifier ?? raw.lead_identifier ?? null) as string | null,
    leadName: (raw.leadName ?? raw.lead_name ?? null) as string | null,
    leadType,
    leadId,
    openCount: Number.isFinite(openCount) && openCount > 0 ? Math.floor(openCount) : 1,
    quoteId: (raw.quoteId ?? raw.quote_id ?? null) as string | null,
    quoteVersionLabel: (raw.quoteVersionLabel ?? raw.quote_version_label ?? null) as
      | string
      | null,
    quoteAmount: (raw.quoteAmount ?? raw.quote_amount ?? null) as string | null,
    assigneeLabel: (raw.assigneeLabel ?? raw.assignee_label ?? null) as string | null,
    createdAt: (raw.createdAt ?? raw.created_at ?? null) as string | null,
  };
}

export async function fetchQuoteOpenTray(): Promise<QuoteOpenTrayItem[]> {
  const res = await fetch("/api/crm/quote-open-tray?limit=50", {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!res.ok) {
    const hint = await res.text().catch(() => "");
    console.warn(
      "[QuoteOpenTray] list failed:",
      res.status,
      hint.slice(0, 280) ||
        "Ensure Project-ERP is running with quote-open-tray APIs and CRM BASE_URL=http://localhost:8081 (prod Hub may not expose this route yet).",
    );
    return [];
  }
  const json = (await res.json().catch(() => ({}))) as {
    data?: unknown;
  };
  if (!Array.isArray(json.data)) return [];
  return json.data
    .map((row) =>
      row && typeof row === "object" ? asItem(row as Record<string, unknown>) : null,
    )
    .filter((x): x is QuoteOpenTrayItem => x != null);
}

export async function dismissQuoteOpenTrayItem(id: number): Promise<void> {
  await fetch(`/api/crm/quote-open-tray/${encodeURIComponent(String(id))}/dismiss`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function dismissAllQuoteOpenTray(): Promise<void> {
  await fetch("/api/crm/quote-open-tray/dismiss-all", {
    method: "POST",
    headers: authHeaders(),
  });
}
