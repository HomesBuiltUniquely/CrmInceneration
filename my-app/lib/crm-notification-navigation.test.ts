import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { NotificationItem } from "@/app/Components/Notification/Notify";
import {
  buildNotificationNavigationTarget,
  crmInboxLeadTypeToCrm,
} from "./crm-notification-navigation";

describe("crm-notification-navigation", () => {
  it("maps inbox lead_type enum to CRM route type", () => {
    assert.equal(crmInboxLeadTypeToCrm("ADD_LEAD"), "addlead");
    assert.equal(crmInboxLeadTypeToCrm("EXTERNAL_LEAD"), "formlead");
  });

  it("builds direct lead path when hub_lead_id is in payload", () => {
    const item: NotificationItem = {
      id: "9",
      title: "New lead",
      timestamp: "",
      read: false,
      tag: "lead",
      leadIdentifier: "HUB-0042",
      inbox: {
        notificationType: "LEAD",
        notificationAction: "CREATED",
        payload: { hub_lead_id: 1020, lead_type: "ADD_LEAD" },
      },
    };
    const target = buildNotificationNavigationTarget(item);
    assert.ok(target);
    assert.equal(target?.kind, "lead");
    if (target?.kind === "lead") {
      assert.equal(target.path, "/Leads/addlead/1020");
    }
  });
});