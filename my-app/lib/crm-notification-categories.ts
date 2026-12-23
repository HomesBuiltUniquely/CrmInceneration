import type { NotificationItem } from "@/app/Components/Notification/Notify";

export type NotificationBucket = "lead" | "meeting" | "booking" | "other";

const LEGACY_MEETING_TAGS = new Set([
  "scheduled",
  "rescheduled",
  "cancellation",
  "cancelled",
  "success",
]);

/** Normalize tag + optional inbox type into a canonical bucket (V2 + legacy). */
export function notificationBucketForItem(item: NotificationItem): NotificationBucket {
  const tag = (item.tag || "").trim().toLowerCase();
  const inboxType = String(item.inbox?.notificationType ?? "").trim().toUpperCase();

  if (tag === "lead" || inboxType === "LEAD") return "lead";
  if (tag === "booking" || tag === "payment" || inboxType === "BOOKING" || inboxType === "PAYMENT") {
    return "booking";
  }
  if (
    tag === "meeting" ||
    LEGACY_MEETING_TAGS.has(tag) ||
    inboxType === "MEETING"
  ) {
    return "meeting";
  }
  return "other";
}

export function categorizeNotifications(items: NotificationItem[]) {
  const leads: NotificationItem[] = [];
  const meetings: NotificationItem[] = [];
  const bookings: NotificationItem[] = [];

  for (const item of items) {
    const bucket = notificationBucketForItem(item);
    if (bucket === "lead") leads.push(item);
    else if (bucket === "booking") bookings.push(item);
    else if (bucket === "meeting") meetings.push(item);
  }

  return { leads, meetings, bookings };
}

/** Whether an item belongs to a tab when clearing / marking by tab. */
export function notificationMatchesTab(
  item: NotificationItem,
  tabType: "all" | "leads" | "meetings" | "bookings",
): boolean {
  if (tabType === "all") return true;
  const bucket = notificationBucketForItem(item);
  if (tabType === "leads") return bucket === "lead";
  if (tabType === "bookings") return bucket === "booking";
  if (tabType === "meetings") return bucket === "meeting";
  return false;
}