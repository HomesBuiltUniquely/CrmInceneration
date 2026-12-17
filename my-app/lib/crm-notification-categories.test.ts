import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { NotificationItem } from "@/app/Components/Notification/Notify";
import {
  categorizeNotifications,
  notificationBucketForItem,
  notificationMatchesTab,
} from "./crm-notification-categories";

function item(overrides: Partial<NotificationItem>): NotificationItem {
  return {
    id: "1",
    title: "t",
    timestamp: "",
    read: false,
    ...overrides,
  };
}

describe("crm-notification-categories", () => {
  it("buckets V2 lowercase tags", () => {
    const { leads, meetings, bookings } = categorizeNotifications([
      item({ tag: "lead" }),
      item({ id: "2", tag: "meeting" }),
      item({ id: "3", tag: "booking" }),
    ]);
    assert.equal(leads.length, 1);
    assert.equal(meetings.length, 1);
    assert.equal(bookings.length, 1);
  });

  it("buckets legacy PascalCase tags", () => {
    const { leads, meetings, bookings } = categorizeNotifications([
      item({ tag: "Lead" }),
      item({ id: "2", tag: "Scheduled" }),
      item({ id: "3", tag: "Booking" }),
    ]);
    assert.equal(leads.length, 1);
    assert.equal(meetings.length, 1);
    assert.equal(bookings.length, 1);
  });

  it("uses inbox notificationType when tag is ambiguous", () => {
    assert.equal(
      notificationBucketForItem(
        item({
          inbox: { notificationType: "LEAD", notificationAction: "CREATED", payload: {} },
        }),
      ),
      "lead",
    );
  });

  it("notificationMatchesTab aligns with buckets", () => {
    const leadItem = item({ tag: "lead" });
    assert.equal(notificationMatchesTab(leadItem, "leads"), true);
    assert.equal(notificationMatchesTab(leadItem, "meetings"), false);
    assert.equal(notificationMatchesTab(item({ tag: "meeting" }), "meetings"), true);
  });
});