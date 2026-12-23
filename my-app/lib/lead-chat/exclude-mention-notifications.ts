import type { NotificationItem } from "@/app/Components/Notification/Notify";

/** Lead discussion @mention bell items are disabled; strip any that still arrive from cache or old Hub. */
export function isLeadChatMentionBellNotification(
  item: Pick<NotificationItem, "id" | "title">,
): boolean {
  const id = String(item.id ?? "").trim();
  if (/^chat-mention-\d+$/i.test(id)) return true;
  return String(item.title ?? "").toLowerCase().includes("mentioned you");
}

export function withoutLeadChatMentionBellNotifications(
  items: NotificationItem[],
): NotificationItem[] {
  return items.filter((item) => !isLeadChatMentionBellNotification(item));
}