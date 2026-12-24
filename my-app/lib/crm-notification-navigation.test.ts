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

  it("meeting path uses appointmentId only (not AL-* in q)", () => {
    const item: NotificationItem = {
      id: "m1",
      title: "Meeting scheduled",
      timestamp: "",
      read: false,
      tag: "meeting",
      leadIdentifier: "AL-3MM8KD9QGE",
      inbox: {
        notificationType: "MEETING",
        notificationAction: "SCHEDULED",
        payload: { appointment_id: 24, lead_identifier: "AL-3MM8KD9QGE" },
      },
    };
    const target = buildNotificationNavigationTarget(item);
    assert.ok(target);
    assert.equal(target?.kind, "meeting");
    if (target?.kind === "meeting") {
      assert.match(target.path, /appointmentId=24/);
      assert.doesNotMatch(target.path, /[?&]q=/);
    }
  });

  it("booking path uses highlight without q when record id present", () => {
    const item: NotificationItem = {
      id: "b1",
      title: "Token",
      timestamp: "",
      read: false,
      tag: "booking",
      leadIdentifier: "AL-TEST",
      inbox: {
        notificationType: "BOOKING",
        notificationAction: "TOKEN_RECEIVED",
        payload: { booking_record_id: "9f87fa60-0e6f-485f-a8e7-0290b46245d5" },
      },
    };
    const target = buildNotificationNavigationTarget(item);
    assert.ok(target);
    assert.equal(target?.kind, "booking");
    if (target?.kind === "booking") {
      assert.match(target.path, /highlight=9f87fa60/);
      assert.match(target.path, /openPanel=1/);
      assert.doesNotMatch(target.path, /[?&]q=/);
    }
  });

  it("booking without record id uses lookup (never q= in sync target)", () => {
    const item: NotificationItem = {
      id: "b2",
      title: "Token",
      timestamp: "",
      read: false,
      tag: "booking",
      leadIdentifier: "AL-DEBUG",
      inbox: {
        notificationType: "BOOKING",
        notificationAction: "TOKEN_RECEIVED",
        payload: { lead_identifier: "AL-DEBUG" },
      },
    };
    const target = buildNotificationNavigationTarget(item);
    assert.ok(target);
    assert.equal(target?.kind, "booking_lookup");
    if (target?.kind === "booking_lookup") {
      assert.equal(target.leadIdentifier, "AL-DEBUG");
    }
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