import type { NotificationItem } from "@/app/Components/Notification/Notify";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { asCrmLeadType, type CrmLeadType } from "@/lib/leads-filter";
import { notificationBucketForItem, type NotificationBucket } from "@/lib/crm-notification-categories";
import { hubNumericLeadIdFromString } from "@/lib/recovery-pool-rows";
import {
  resolveDealRowByLeadIdentifier,
  resolveDealRowByRecordId,
} from "@/lib/booking-token-deals-fetch";

export type NotificationNavigationTarget =
  | { kind: "lead"; path: string }
  | { kind: "meeting"; path: string }
  | { kind: "booking"; path: string }
  | { kind: "booking_lookup"; leadIdentifier: string; listingHint?: string }
  | { kind: "lead_lookup"; leadIdentifier: string; leadTypeHint?: string };

export function buildBookingTokenDeepLink(recordId: string, listingHint?: string): string {
  const sp = new URLSearchParams();
  sp.set("highlight", recordId.trim());
  sp.set("openPanel", "1");
  const listing = (listingHint ?? "").trim().toLowerCase();
  sp.set("tab", listing === "token" || listing === "booking" ? listing : "all");
  return `/booking-token?${sp.toString()}`;
}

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

/** Hub notify / ERP inbox `lead_type` enum → CRM route segment. */
export function crmInboxLeadTypeToCrm(raw: string | undefined): CrmLeadType | undefined {
  if (!raw?.trim()) return undefined;
  const token = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  const map: Record<string, CrmLeadType> = {
    EXTERNAL_LEAD: "formlead",
    GOOGLE_ADS: "glead",
    META_ADS: "mlead",
    ADD_LEAD: "addlead",
    WEBSITE_LEAD: "websitelead",
    WALK_IN_LEAD: "walkinlead",
    WHATSAPP: "whatsapplead",
    IVR_CALL: "ivrlead",
    SALES_POOL: "formlead",
  };
  return map[token];
}

function leadRowIdentifierValues(lead: Record<string, unknown>): string[] {
  const raw = [
    lead.leadIdentifier,
    lead.lead_identifier,
    lead.leadId,
    lead.uniqueId,
    lead.customerId,
  ];
  return raw
    .map((v) => String(v ?? "").trim().toUpperCase())
    .filter(Boolean);
}

function pickLeadRow(
  rows: Record<string, unknown>[],
  needle: string,
): Record<string, unknown> | undefined {
  const upper = needle.trim().toUpperCase();
  if (!upper) return undefined;

  const exact = rows.find((lead) => leadRowIdentifierValues(lead).includes(upper));
  if (exact) return exact;

  const partial = rows.find((lead) =>
    leadRowIdentifierValues(lead).some((id) => id.includes(upper) || upper.includes(id)),
  );
  if (partial) return partial;

  if (rows.length === 1) return rows[0];
  return undefined;
}

function resolveNumericLeadId(lead: Record<string, unknown>): string {
  const candidates = [lead.hubLeadId, lead.id, lead.leadId];
  for (const c of candidates) {
    if (c === undefined || c === null) continue;
    const numeric = hubNumericLeadIdFromString(String(c));
    if (/^\d+$/.test(numeric)) return numeric;
  }
  return "";
}

function leadDetailPath(leadType: CrmLeadType, numericLeadId: string): string {
  return `/Leads/${leadType}/${numericLeadId}`;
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
      payloadField(item, "appointment_id", "appointmentId") || "";
    const sp = new URLSearchParams();
    sp.set("preset", "all");
    // Hub board search matches name/phone/designer/sales — not AL-* lead ids. Deep-link by appointment.
    if (appointmentRaw) {
      sp.set("appointmentId", appointmentRaw);
    } else if (leadIdentifier) {
      sp.set("q", leadIdentifier);
    }
    if (!appointmentRaw && !leadIdentifier) return null;
    return {
      kind: "meeting",
      path: `/meeting-management?${sp.toString()}`,
    };
  }

  if (category === "booking") {
    const recordId =
      payloadField(item, "booking_record_id", "bookingRecordId", "record_id", "recordId") || "";
    const listing = payloadField(item, "listing_type", "listingType");
    if (recordId) {
      return {
        kind: "booking",
        path: buildBookingTokenDeepLink(recordId, listing),
      };
    }
    if (leadIdentifier) {
      return {
        kind: "booking_lookup",
        leadIdentifier,
        listingHint: listing || undefined,
      };
    }
    return null;
  }

  if (category === "lead") {
    const leadTypeHint = payloadField(item, "lead_type", "leadType");
    const hubIdRaw = payloadField(item, "hub_lead_id", "hubLeadId");
    const numericFromPayload = hubIdRaw ? hubNumericLeadIdFromString(hubIdRaw) : "";
    if (/^\d+$/.test(numericFromPayload)) {
      const crmType =
        crmInboxLeadTypeToCrm(leadTypeHint) ?? asCrmLeadType(leadTypeHint, "formlead");
      return { kind: "lead", path: leadDetailPath(crmType, numericFromPayload) };
    }
    if (!leadIdentifier) return null;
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
  qs.set("newCrmGlobalSearch", "true");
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
  const found = pickLeadRow(rows as Record<string, unknown>[], needle);
  if (!found) return null;

  const numericLeadId = resolveNumericLeadId(found);
  if (!numericLeadId) return null;

  const fromInboxHint = crmInboxLeadTypeToCrm(leadTypeHint);
  const fromRow = asCrmLeadType(String(found.leadType ?? found.type ?? "").trim(), "formlead");
  const leadType = fromInboxHint ?? fromRow;

  return {
    path: leadDetailPath(leadType, numericLeadId),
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
  if (target.kind === "booking_lookup") {
    const row = await resolveDealRowByLeadIdentifier(target.leadIdentifier);
    if (row?.id) {
      return buildBookingTokenDeepLink(row.id, target.listingHint ?? row.listingType);
    }
    return null;
  }
  if (target.kind === "booking") {
    const recordId =
      payloadField(item, "booking_record_id", "bookingRecordId", "record_id", "recordId") || "";
    if (recordId) {
      const row = await resolveDealRowByRecordId(recordId);
      if (row?.id) {
        const listing = payloadField(item, "listing_type", "listingType");
        return buildBookingTokenDeepLink(row.id, listing || row.listingType);
      }
    }
    return target.path;
  }
  if (target.kind === "lead") return target.path;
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