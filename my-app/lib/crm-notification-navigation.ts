import type { NotificationItem } from "@/app/Components/Notification/Notify";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { asCrmLeadType } from "@/lib/leads-filter";
import { notificationBucketForItem, type NotificationBucket } from "@/lib/crm-notification-categories";

export type NotificationNavigationTarget =
  | { kind: "lead"; path: string }
  | { kind: "meeting"; path: string }
  | { kind: "booking"; path: string }
  | { kind: "lead_lookup"; leadIdentifier: string; leadTypeHint?: string };

function payloadField(item: NotificationItem, ...keys: string[]): string {
  const p = item.inbox?.payload;
  if (!p) return "";
  for (const key of keys) {
    const v = p[key];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
}

export function notificationCategory(item: NotificationItem): NotificationBucket {
  return notificationBucketForItem(item);
}

/** Sync path when no lead API lookup is required. */
export function buildNotificationNavigationTarget(
  item: NotificationItem,
): NotificationNavigationTarget | null {
  const category = notificationCategory(item);
  const leadIdentifier =
    (item.leadIdentifier ?? "").trim() ||
    payloadField(item, "lead_identifier", "leadIdentifier");

  if (category === "meeting") {
    const appointmentRaw =
      payloadField(item, "appointment_id", "appointmentId") ||
      "";
    const sp = new URLSearchParams();
    sp.set("preset", "all");
    if (leadIdentifier) sp.set("q", leadIdentifier);
    if (appointmentRaw) sp.set("appointmentId", appointmentRaw);
    if (sp.toString().length === 0 && !appointmentRaw) return null;
    return {
      kind: "meeting",
      path: `/meeting-management?${sp.toString()}`,
    };
  }

  if (category === "booking") {
    const recordId =
      payloadField(item, "booking_record_id", "bookingRecordId", "record_id", "recordId") || "";
    if (!recordId && !leadIdentifier) return null;
    const sp = new URLSearchParams();
    if (recordId) {
      sp.set("highlight", recordId);
      sp.set("openPanel", "1");
    }
    if (leadIdentifier) sp.set("q", leadIdentifier);
    return {
      kind: "booking",
      path: `/booking-token?${sp.toString()}`,
    };
  }

  if (category === "lead") {
    if (!leadIdentifier) return null;
    const leadTypeHint = payloadField(item, "lead_type", "leadType");
    return { kind: "lead_lookup", leadIdentifier, leadTypeHint: leadTypeHint || undefined };
  }

  // Legacy: tag Lead with identifier only
  const tag = (item.tag || "").toLowerCase();
  if (tag === "lead" && leadIdentifier) {
    return { kind: "lead_lookup", leadIdentifier };
  }
  if (leadIdentifier && category === "other") {
    return { kind: "lead_lookup", leadIdentifier };
  }

  return null;
}

export function canNavigateFromNotification(item: NotificationItem): boolean {
  return buildNotificationNavigationTarget(item) !== null;
}

export type ResolvedLeadNavigation = {
  path: string;
  numericLeadId: string;
  leadType: string;
};

export async function resolveLeadForNavigation(
  leadIdentifier: string,
  leadTypeHint?: string,
): Promise<ResolvedLeadNavigation | null> {
  const needle = leadIdentifier.trim();
  if (!needle) return null;

  const qs = new URLSearchParams();
  qs.set("mergeAll", "1");
  qs.set("search", needle);
  qs.set("page", "0");
  qs.set("size", "50");

  const res = await fetch(`/api/crm/leads?${qs.toString()}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  if (!res.ok) return null;

  const payload = await res.json().catch(() => ({} as Record<string, unknown>));
  const rows = Array.isArray(payload.content)
    ? payload.content
    : Array.isArray(payload)
      ? payload
      : [];
  const upperNeedle = needle.toUpperCase();

  const found = rows.find((lead: Record<string, unknown>) => {
    const li = String(
      lead.leadIdentifier ?? lead.lead_identifier ?? lead.leadId ?? lead.uniqueId ?? "",
    )
      .trim()
      .toUpperCase();
    return li && li === upperNeedle;
  }) as Record<string, unknown> | undefined;

  if (!found) return null;

  let numericLeadId = "";
  if (found.id !== undefined && found.id !== null) numericLeadId = String(found.id);
  else if (found.leadId !== undefined && found.leadId !== null) numericLeadId = String(found.leadId);
  else if (found.hubLeadId !== undefined && found.hubLeadId !== null) {
    numericLeadId = String(found.hubLeadId);
  }

  if (!numericLeadId) return null;

  const rawLeadType =
    (leadTypeHint && leadTypeHint.trim()) ||
    String(found.leadType ?? found.type ?? "").trim() ||
    undefined;
  const leadType = asCrmLeadType(rawLeadType, "formlead");

  return {
    path: `/Leads/${leadType}/${numericLeadId}`,
    numericLeadId,
    leadType,
  };
}

export async function resolveNotificationNavigation(
  item: NotificationItem,
): Promise<string | null> {
  const target = buildNotificationNavigationTarget(item);
  if (!target) return null;
  if (target.kind === "lead_lookup") {
    const resolved = await resolveLeadForNavigation(
      target.leadIdentifier,
      target.leadTypeHint,
    );
    return resolved?.path ?? null;
  }
  return target.path;
}

export function navigationTitleForItem(item: NotificationItem): string | undefined {
  const category = notificationCategory(item);
  if (category === "lead") return "Open lead";
  if (category === "meeting") return "Open meeting details";
  if (category === "booking") return "Open booking & token";
  if (canNavigateFromNotification(item)) return "Open detail";
  return undefined;
}