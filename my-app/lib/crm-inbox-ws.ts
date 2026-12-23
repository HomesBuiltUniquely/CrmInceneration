"use client";

import { readStoredCrmToken } from "@/lib/crm-client-auth";

function notifyWsBase(): string {
  const explicit = (process.env.NEXT_PUBLIC_NOTIFY_WS_URL || "").trim();
  if (explicit) return explicit.replace(/\/$/, "");
  const api = (process.env.NEXT_PUBLIC_NOTIFY_API_URL || "").trim();
  if (api) {
    if (api.startsWith("https://")) return api.replace(/^https:/i, "wss:");
    if (api.startsWith("http://")) return api.replace(/^http:/i, "ws:");
  }
  if (typeof window !== "undefined") {
    const { protocol, hostname } = window.location;
    const wsProto = protocol === "https:" ? "wss:" : "ws:";
    return `${wsProto}//${hostname}:8080`;
  }
  return "ws://localhost:8080";
}

export async function fetchCrmInboxWsTicket(): Promise<string | null> {
  const token = readStoredCrmToken();
  if (!token) return null;
  const res = await fetch("/api/crm/inbox/ws-ticket", {
    method: "POST",
    headers: {
      Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: "{}",
  });
  if (!res.ok) return null;
  const json = (await res.json().catch(() => ({}))) as { ticket?: string };
  return typeof json.ticket === "string" && json.ticket.trim() ? json.ticket.trim() : null;
}

export function openCrmInboxWebSocket(
  ticket: string,
  onInboxUpdated: () => void,
): WebSocket | null {
  if (!ticket) return null;
  const url = `${notifyWsBase()}/v1/crm/inbox/ws?ticket=${encodeURIComponent(ticket)}`;
  try {
    const ws = new WebSocket(url);
    ws.onmessage = (ev) => {
      try {
        const data = JSON.parse(String(ev.data)) as { type?: string; reason?: string };
        if (data.type === "inbox_updated") {
          if (data.reason === "read" || data.reason === "read-all") return;
          onInboxUpdated();
        }
      } catch {
        onInboxUpdated();
      }
    };
    return ws;
  } catch {
    return null;
  }
}