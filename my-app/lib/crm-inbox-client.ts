"use client";

import {
  mapInboxRowToNotificationItem,
  parseInboxListPayload,
  type CrmInboxRow,
} from "@/lib/crm-inbox-mapper";
import type { NotificationItem } from "@/app/Components/Notification/Notify";
import { readStoredCrmToken } from "@/lib/crm-client-auth";
import { withoutLeadChatMentionBellNotifications } from "@/lib/lead-chat/exclude-mention-notifications";

/** Same as Design bell list cap (DesignNotificationProvider INBOX_LIST_LIMIT). */
const INBOX_LIMIT = 200;

/**
 * Display lifetime (NotifyProject cleanup, same as Design inbox):
 * - Unread: up to ~30 days (deleted when created_at older than 30d)
 * - Read: removed ~24 hours after read_at
 * See NotifyProject CRM_INBOX.md / DESIGN_INBOX.md.
 */

function authHeaders(): HeadersInit {
  const token = readStoredCrmToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchCrmInboxNotifications(): Promise<NotificationItem[]> {
  if (!readStoredCrmToken()) {
    return [];
  }
  const qs = new URLSearchParams({ limit: String(INBOX_LIMIT) });
  const res = await fetch(`/api/crm/inbox?${qs}`, {
    headers: authHeaders(),
    cache: "no-store",
  });
  if (!res.ok) {
    console.warn("[crm-inbox] GET /api/crm/inbox failed", res.status);
    return [];
  }
  const json = await res.json().catch(() => ({}));
<<<<<<< HEAD
  const items = parseInboxListPayload(json).map((row: CrmInboxRow) =>
    mapInboxRowToNotificationItem(row),
  );
  return withoutLeadChatMentionBellNotifications(items);
=======
  const rows = parseInboxListPayload(json);
  return rows.map((row: CrmInboxRow) => mapInboxRowToNotificationItem(row));
>>>>>>> 758bd1c45fd3887024a7a21bcd73bef1b3a82ccf
}

export async function markCrmInboxRead(id: string): Promise<void> {
  await fetch(`/api/crm/inbox/${encodeURIComponent(id)}/read`, {
    method: "POST",
    headers: authHeaders(),
  });
}

export async function markCrmInboxReadAll(): Promise<void> {
  await fetch(`/api/crm/inbox/read-all`, {
    method: "POST",
    headers: authHeaders(),
  });
}