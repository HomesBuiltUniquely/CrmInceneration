"use client";

import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import type { ActivityItem } from "@/lib/data";
import { formatCrmDateTime } from "@/lib/date-time-format";
import {
  V2_BTN_ACTIVITY_OPEN,
  V2_BTN_FILTER_PILL,
  V2_BTN_GHOST_ICON,
  V2_BTN_LIST_ITEM,
} from "./lead-detail-v2-motion";
import {
  isQuoteSentActivityText,
  pickQuoteSentMotivateLine,
} from "@/lib/quote-sent-motivate";
import {
  fetchCallEventsByLead,
  fetchCallRecordingsByLead,
} from "@/lib/recording-call-logs/api";
import { formatDurationLabel, formatWhenLabel } from "@/lib/recording-call-logs/format";
import {
  callEventsToRows,
  recordingsToRows,
} from "@/lib/recording-call-logs/stats";
import type {
  ActivityListRow,
  CallDirection,
  HubCallRecording,
} from "@/lib/recording-call-logs/types";
import RecordingPlayerModal, {
  type RecordingPlayerTarget,
} from "@/app/Components/Shared/RecordingPlayerModal";
import LeadDiscussionChat from "./LeadDiscussionChat";
import { useOptionalLeadDetailV2 } from "./LeadDetailV2Context";
import { isClosedWonBookingDoneSubstage } from "@/lib/milestone-substage-map";
import {
  classifyPaymentActivityBucket,
  detectPaymentReceivedKind,
  formatBookingPaymentActivityDetail,
  formatBookingPaymentActivityTitle,
  formatBookingTokenQuoteChangedTitle,
  isBookingPaymentActivityType,
  isBookingPaymentFailedActivity,
  isBookingPaymentStageActivity,
  isOnlinePaymentReceivedActivity,
  paymentReceivedHeadline,
  paymentStageHeadline,
  pickPaymentReceivedMotivateLine,
  type PaymentActivityBucket,
  type PaymentReceivedKind,
} from "@/lib/booking-payment-activity";

export type ActivityHistoryHandle = {
  openPanel: (activityId?: string) => void;
};

type ActivityKind =
  | "note"
  | "update"
  | "call"
  | "call_log"
  | "recording"
  | "booking_token"
  | "payment"
  | "quote_open";
type FilterId =
  | "all"
  | "calls"
  | "call_log"
  | "recordings"
  | "notes"
  | "updates"
  | "quote_opens"
  | "chat"
  | "booking_token"
  | "payments";
type PaymentSubFilter = "all" | "links" | "settlements";
type CallLogHubView = "hub" | "crm_app_calls" | "phone_call_log";
type PhoneCallDirectionFilter =
  | "all"
  | "incoming"
  | "outgoing"
  | "missed"
  | "client_rejected"
  | "sales_rejected";

type PhoneCallDirectionCounts = {
  total: number;
  incoming: number;
  outgoing: number;
  missed: number;
  clientRejected: number;
  salesRejected: number;
};

export type QuoteOpenSummary = {
  openCount: number;
  customerName?: string | null;
  lastOpenedAt?: string | null;
  quoteId?: string | null;
  quoteLink?: string | null;
};

type DisplayActivityItem = {
  id: string;
  kind: ActivityKind;
  title: string;
  timestamp: string;
  author: string;
  detail: string;
  isQuoteSent?: boolean;
  isQuoteOpen?: boolean;
  isPaymentReceived?: boolean;
  isPaymentStage?: boolean;
  isPaymentFailed?: boolean;
  paymentKind?: PaymentReceivedKind;
  paymentBucket?: PaymentActivityBucket;
  motivateLine?: string;
  quoteOpenCount?: number;
  quoteId?: string | null;
  quoteLink?: string | null;
  sortAt?: number;
  recordingId?: number;
  hasHubRecording?: boolean;
  callDirection?: CallDirection;
};

const MOCK_ACTIVITIES: DisplayActivityItem[] = [
  {
    id: "1",
    kind: "note",
    title: "STILL PROPERTY NOT YET CONSTRUCTED. CUSTOMER IS LOOKING FOR A RENTAL PROPERTY.",
    timestamp: "17 June 2026, 12:14:13 PM",
    author: "Meghana",
    detail:
      "STILL PROPERTY NOT YET CONSTRUCTED. CUSTOMER IS LOOKING FOR A RENTAL PROPERTY.",
  },
  {
    id: "2",
    kind: "update",
    title: "Milestone updated to Experience / Meeting Scheduled",
    timestamp: "16 June 2026, 04:22:01 PM",
    author: "Meghana",
    detail: "Experience → Meeting Scheduled",
  },
  {
    id: "3",
    kind: "note",
    title: "Customer requested callback after site visit photos are shared.",
    timestamp: "15 June 2026, 11:08:44 AM",
    author: "Sarah Jenkins",
    detail: "Follow up once photos are uploaded to reference gallery.",
  },
  {
    id: "4",
    kind: "call",
    title: "Outbound call logged — no answer, left voicemail.",
    timestamp: "14 June 2026, 09:31:20 AM",
    author: "Meghana",
    detail: "Attempted contact on primary number.",
  },
];

const MOCK_FILTER_COUNTS = {
  all: 29,
  calls: 1,
  call_log: 0,
  recordings: 0,
  notes: 3,
  updates: 25,
  quote_opens: 0,
  booking_token: 0,
  payments: 0,
  payment_links: 0,
  payment_settlements: 0,
};

function parseSortMs(value: string | null | undefined): number {
  if (!value?.trim()) return 0;
  const t = Date.parse(value.trim());
  return Number.isFinite(t) ? t : 0;
}

function isListableRecording(r: HubCallRecording): boolean {
  if (r.status === "rejected_filter") return false;
  const code = (r.errorCode || "").toUpperCase();
  if (
    ["NOT_A_LEAD", "STAFF_NUMBER", "AMBIGUOUS_LEAD", "NOT_CONNECTED", "FILTER_REJECTED"].includes(
      code,
    )
  ) {
    return false;
  }
  if (r.leadId <= 0 || r.leadType.toLowerCase() === "unknown") return false;
  return true;
}

function mapCallLogRow(row: ActivityListRow): DisplayActivityItem {
  const when = formatWhenLabel(row.startedAt);
  const duration = formatDurationLabel(row.durationSec);
  const title = `${row.direction} · ${row.phoneMasked}`;
  const detail = [when, duration, row.executive !== "—" ? row.executive : null]
    .filter(Boolean)
    .join(" · ");
  return {
    id: row.id,
    kind: "call_log",
    title,
    timestamp: row.startedAt ? formatActivityDisplayTime(row.startedAt) : when,
    author: row.executive,
    detail,
    sortAt: parseSortMs(row.startedAt),
    recordingId: row.recordingId,
    hasHubRecording: Boolean(row.hasRecording && row.recordingId),
    callDirection: row.direction,
  };
}

function mapRecordingRow(row: ActivityListRow): DisplayActivityItem {
  const when = formatWhenLabel(row.startedAt);
  const duration = formatDurationLabel(row.durationSec);
  const title = `${row.direction} recording · ${row.phoneMasked}`;
  const detail = [when, duration, row.executive !== "—" ? row.executive : null]
    .filter(Boolean)
    .join(" · ");
  return {
    id: row.id,
    kind: "recording",
    title,
    timestamp: row.startedAt ? formatActivityDisplayTime(row.startedAt) : when,
    author: row.executive,
    detail,
    sortAt: parseSortMs(row.startedAt),
    recordingId: row.recordingId,
    hasHubRecording: Boolean(row.recordingId),
    callDirection: row.direction,
  };
}

function sortActivitiesChronologically(items: DisplayActivityItem[]): DisplayActivityItem[] {
  return [...items].sort((a, b) => (b.sortAt ?? 0) - (a.sortAt ?? 0));
}

function countPhoneCallDirections(items: DisplayActivityItem[]): PhoneCallDirectionCounts {
  const counts: PhoneCallDirectionCounts = {
    total: items.length,
    incoming: 0,
    outgoing: 0,
    missed: 0,
    clientRejected: 0,
    salesRejected: 0,
  };
  for (const item of items) {
    const d = item.callDirection;
    if (d === "Incoming") counts.incoming += 1;
    else if (d === "Outgoing") counts.outgoing += 1;
    else if (d === "Missed") counts.missed += 1;
    else if (d === "Client rejected") counts.clientRejected += 1;
    else if (d === "Sales rejected") counts.salesRejected += 1;
  }
  return counts;
}

function matchesPhoneDirection(
  direction: CallDirection | undefined,
  filter: PhoneCallDirectionFilter,
): boolean {
  if (filter === "all") return true;
  if (!direction) return false;
  if (filter === "incoming") return direction === "Incoming";
  if (filter === "outgoing") return direction === "Outgoing";
  if (filter === "missed") return direction === "Missed";
  if (filter === "client_rejected") return direction === "Client rejected";
  if (filter === "sales_rejected") return direction === "Sales rejected";
  return false;
}

function buildQuoteOpenActivity(summary: QuoteOpenSummary | undefined): DisplayActivityItem | null {
  if (!summary) return null;
  const openCount = Math.max(0, Math.floor(Number(summary.openCount) || 0));
  if (openCount <= 0) return null;
  const who = summary.customerName?.trim() || "Customer";
  const lastOpenedAt = summary.lastOpenedAt?.trim() || "";
  const quoteId = summary.quoteId?.trim() || "";
  const quoteLink = summary.quoteLink?.trim() || "";
  const timestamp = lastOpenedAt
    ? formatActivityDisplayTime(lastOpenedAt)
    : "—";
  const detailParts = [
    `customerQuoteOpenCount = ${openCount}`,
    quoteId ? `quoteId = ${quoteId}` : "",
    lastOpenedAt ? `lastOpenedAt = ${formatActivityDisplayTime(lastOpenedAt)}` : "",
    quoteLink ? `quoteLink = ${quoteLink}` : "",
  ].filter(Boolean);
  return {
    id: "quote-open-summary",
    kind: "quote_open",
    title:
      openCount === 1
        ? `Opened once by ${who}`
        : `Opened ${openCount} times by ${who}`,
    timestamp,
    author: "System",
    detail: detailParts.join("\n"),
    isQuoteOpen: true,
    quoteOpenCount: openCount,
    quoteId: quoteId || null,
    quoteLink: quoteLink || null,
    motivateLine: `${who} engaged with the proposal — follow up while interest is warm.`,
    sortAt: parseSortMs(summary.lastOpenedAt ?? ""),
  };
}

function mapApiTypeToKind(type: ActivityItem["type"]): ActivityKind {
  if (type === "note") return "note";
  if (type === "call") return "call";
  if (type === "payment") return "payment";
  if (type === "booking_token") return "booking_token";
  return "update";
}

function extractQuoteIdFromActivityText(...parts: Array<string | null | undefined>): string {
  const text = parts.map((p) => String(p ?? "")).join(" ");
  const fromPath = text.match(/\/quote\/(\d+)/i);
  if (fromPath?.[1]) return fromPath[1];
  const fromHash = text.match(/#(\d{3,})/);
  if (fromHash?.[1]) return fromHash[1];
  return "";
}

function mapApiActivity(activity: ActivityItem): DisplayActivityItem {
  const isQuoteSent =
    activity.type === "quote_sent_to_customer" ||
    isQuoteSentActivityText(
      activity.type,
      activity.description,
      activity.note,
      activity.change?.new,
    );
  const isPaymentFailed =
    !isQuoteSent && isBookingPaymentFailedActivity(activity.rawActivityType);
  const paymentActivityDetail = formatBookingPaymentActivityDetail(activity);
  const detail =
    isPaymentFailed || isBookingPaymentActivityType(activity.rawActivityType)
      ? paymentActivityDetail || activity.description
      : activity.note?.trim() ||
        (activity.change
          ? `${activity.change.old || "—"} → ${activity.change.new || "—"}`
          : activity.description);
  const isPaymentStage =
    !isQuoteSent &&
    !isPaymentFailed &&
    isBookingPaymentStageActivity(
      activity.rawActivityType,
      activity.description,
      detail,
      activity.change?.new,
      activity.change?.old,
    );
  const isPaymentReceived =
    !isQuoteSent &&
    !isPaymentFailed &&
    !isPaymentStage &&
    isOnlinePaymentReceivedActivity(
      activity.rawActivityType,
      activity.type,
      activity.description,
      detail,
      activity.note,
      activity.change?.new,
    );
  const paymentKind =
    isPaymentReceived || isPaymentStage
      ? detectPaymentReceivedKind(
          activity.rawActivityType,
          activity.description,
          detail,
          activity.note,
          activity.change?.new,
          activity.change?.old,
        )
      : undefined;
  const paymentBucket =
    isPaymentFailed ||
    isPaymentStage ||
    isPaymentReceived ||
    isBookingPaymentActivityType(activity.rawActivityType) ||
    activity.type === "payment"
      ? classifyPaymentActivityBucket(
          activity.rawActivityType,
          activity.description,
          detail,
          activity.note,
          activity.change?.new,
          activity.change?.old,
        )
      : undefined;
  const quoteId = extractQuoteIdFromActivityText(
    activity.description,
    detail,
    activity.change?.new,
  );
  const quoteChangedTitle = formatBookingTokenQuoteChangedTitle(
    activity.rawActivityType,
    activity.description,
  );
  const rawTypeKey = (activity.rawActivityType ?? "")
    .toUpperCase()
    .replace(/\s+/g, "_");
  const title = isQuoteSent
    ? quoteId
      ? `Quote Sent to Customer ⭐ · #${quoteId}`
      : "Quote Sent to Customer ⭐"
    : quoteChangedTitle
      ? quoteChangedTitle
      : isPaymentFailed
        ? formatBookingPaymentActivityTitle(
            activity.rawActivityType,
            activity.description,
          )
        : isPaymentStage && paymentKind
          ? paymentStageHeadline(paymentKind)
          : isPaymentReceived && paymentKind
            ? paymentReceivedHeadline(paymentKind)
            : isBookingPaymentActivityType(activity.rawActivityType) || activity.type === "payment"
              ? formatBookingPaymentActivityTitle(
                  activity.rawActivityType,
                  activity.description,
                )
              : rawTypeKey.includes("RENOVATION_ASSIGNMENT")
                ? formatRenovationAssignmentTitle(activity.description, activity.change)
                : rawTypeKey.includes("PRESALES_MILESTONE_UPDATE")
                  ? formatPresalesMilestoneUpdateTitle(activity.description, activity.change)
                  : formatActivitySummaryTitle(activity.description);
  const kind: ActivityKind =
    paymentBucket != null || activity.type === "payment"
      ? "payment"
      : mapApiTypeToKind(activity.type);
  return {
    id: activity.id,
    kind,
    title,
    timestamp: formatActivityDisplayTime(activity.timestamp),
    author: activity.by,
    detail: formatActivityDetailText(detail),
    isQuoteSent,
    isPaymentReceived,
    isPaymentStage,
    isPaymentFailed,
    paymentKind,
    paymentBucket,
    motivateLine: isQuoteSent
      ? pickQuoteSentMotivateLine(activity.id)
      : isPaymentReceived && paymentKind
        ? pickPaymentReceivedMotivateLine(paymentKind, activity.id)
        : isPaymentStage && paymentKind
          ? pickPaymentReceivedMotivateLine(paymentKind, `${activity.id}-stage`)
          : undefined,
    sortAt: parseSortMs(activity.timestamp),
  };
}

function formatRenovationAssignmentTitle(
  description: string,
  change?: { old?: string; new?: string },
): string {
  const text = description.trim();
  const next = change?.new?.trim();
  if (/assignee\s*\(renovation\)/i.test(text) || /^assignee$/i.test(text)) {
    return next ? `Assignee (Renovation) · ${next}` : "Assignee (Renovation)";
  }
  if (/sales manager\s*\(renovation\)/i.test(text) || /renovation.*manager/i.test(text)) {
    return next ? `Sales Manager (Renovation) · ${next}` : "Sales Manager (Renovation)";
  }
  if (/renovation assignment/i.test(text)) return "Renovation Assignment";
  return text || "Renovation Assignment";
}

function formatPresalesMilestoneUpdateTitle(
  description: string,
  change?: { old?: string; new?: string },
): string {
  const from = change?.old?.trim();
  const to = change?.new?.trim();
  if (from || to) return `Presales milestone · ${from || "—"} → ${to || "—"}`;
  const text = description.trim();
  if (text && text !== "—") return text;
  return "Presales milestone updated";
}

/** Short, readable label for sidebar summary rows. */
function formatActivitySummaryTitle(raw: string): string {
  const text = raw.trim();
  if (!text) return "Activity";

  const verifyAssignMatch = text.match(
    /^Lead verified by\s+(.+?)(?:\s*\(Presales\))?\.\s*Assigned to\s+(.+)\.?$/i,
  );
  if (verifyAssignMatch) {
    const by = verifyAssignMatch[1].trim();
    const to = verifyAssignMatch[2].replace(/\.$/, "").trim();
    return `Verified by ${by} · Assigned to ${to}`;
  }

  const verifyOnlyMatch = text.match(
    /^Lead verified by\s+(.+?)(?:\s*\(Presales\))?\.\s*No sales executive assigned\.?$/i,
  );
  if (verifyOnlyMatch) {
    return `Verified by ${verifyOnlyMatch[1].trim()} · No assignment`;
  }

  // Legacy audit only — not Quote Sent tile signal.
  const quoteLinkMatch = text.match(
    /quote\s*link\s*(?:set|changed)(?:\s*to)?[:\s]*(https?:\/\/\S+)?/i,
  );
  if (quoteLinkMatch) {
    const qid = extractQuoteIdFromActivityText(text, quoteLinkMatch[1]);
    return qid ? `Quote link set · #${qid}` : "Quote link saved";
  }

  if (/^quote\s*sent\s*to\s*customer/i.test(text)) {
    const qid = extractQuoteIdFromActivityText(text);
    return qid ? `Quote Sent to Customer ⭐ · #${qid}` : "Quote Sent to Customer ⭐";
  }

  if (/\bquote\s*sent\b/i.test(text) && !/status\s*changed/i.test(text) && !/quote\s*link\s*set/i.test(text)) {
    const qid = extractQuoteIdFromActivityText(text);
    return qid ? `Quote Sent to Customer ⭐ · #${qid}` : "Quote Sent to Customer ⭐";
  }

  const followUpMatch = text.match(
    /follow\s*up\s*date\s*changed\s*from\s*(.+?)\s*to\s*(.+)/i,
  );
  if (followUpMatch) {
    const next = formatActivityDisplayTime(followUpMatch[2].trim());
    return `Follow-up date updated · ${next}`;
  }

  if (text.length > 80) return `${text.slice(0, 77)}…`;
  return text;
}

function formatActivityDisplayTime(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "—";
  const formatted = formatCrmDateTime(trimmed);
  return formatted === "—" ? trimmed : formatted;
}

function formatActivityDetailText(value: string): string {
  const text = value.trim();
  if (!text) return "—";

  return text.replace(
    /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?/g,
    (iso) => formatActivityDisplayTime(iso),
  );
}

function clampPanelPosition(
  x: number,
  y: number,
  panelWidth: number,
  panelHeight: number,
) {
  const margin = 8;
  return {
    x: Math.min(Math.max(margin, x), window.innerWidth - panelWidth - margin),
    y: Math.min(Math.max(margin, y), window.innerHeight - panelHeight - margin),
  };
}

function activityListKey(activities: ActivityItem[] | undefined): string {
  if (!activities?.length) return "mock";
  return activities.map((item) => `${item.id}:${item.timestamp}:${item.description}`).join("|");
}

const ActivityHistoryWithConnector = forwardRef<
  ActivityHistoryHandle,
  {
    activities?: ActivityItem[];
    quoteOpenSummary?: QuoteOpenSummary;
    leadType?: string;
    leadId?: string;
    leadIdentifier?: string;
    loadHubCalls?: boolean;
    onChatUnreadChange?: (unread: boolean) => void;
  }
>(function ActivityHistoryWithConnector(
  { activities, quoteOpenSummary, leadType, leadId, leadIdentifier, loadHubCalls, onChatUnreadChange },
  ref,
) {
  const leadDetail = useOptionalLeadDetailV2();
  const chatTabLast = isClosedWonBookingDoneSubstage(
    leadDetail?.milestoneSubLabel ?? leadDetail?.lead.stageBlock?.milestoneSubStage ?? "",
  );

  const activitiesKey = activityListKey(activities);
  const hasApiActivities = Boolean(activities && activities.length > 0);
  const numericLeadId = Number(leadId);

  const [hubCallLogs, setHubCallLogs] = useState<DisplayActivityItem[]>([]);
  const [hubRecordings, setHubRecordings] = useState<DisplayActivityItem[]>([]);
  const [playerTarget, setPlayerTarget] = useState<RecordingPlayerTarget | null>(null);

  useEffect(() => {
    if (!loadHubCalls || !leadType?.trim() || !Number.isFinite(numericLeadId) || numericLeadId <= 0) {
      setHubCallLogs([]);
      setHubRecordings([]);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const [ev, rec] = await Promise.all([
          fetchCallEventsByLead({ leadType, leadId: numericLeadId }).catch(() => []),
          fetchCallRecordingsByLead({ leadType, leadId: numericLeadId }).catch(() => []),
        ]);
        if (cancelled) return;
        const events = callEventsToRows(ev);
        const listableRecs = rec.filter(isListableRecording);
        const recRows = recordingsToRows(listableRecs);
        const callSource = events.length > 0 ? events : recRows;
        setHubCallLogs(callSource.map(mapCallLogRow));
        setHubRecordings(recRows.map(mapRecordingRow));
      } catch {
        if (!cancelled) {
          setHubCallLogs([]);
          setHubRecordings([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadHubCalls, leadType, numericLeadId]);

  const crmActivities = useMemo(() => {
    if (hasApiActivities && activities) return activities.map(mapApiActivity);
    return MOCK_ACTIVITIES;
  }, [activities, activitiesKey, hasApiActivities]);

  const displayActivities = useMemo(() => {
    const crmForTimeline = loadHubCalls
      ? crmActivities.filter((item) => item.kind !== "call")
      : crmActivities;
    const merged = sortActivitiesChronologically([...crmForTimeline, ...hubCallLogs]);
    const quoteOpen = buildQuoteOpenActivity(quoteOpenSummary);
    if (!quoteOpen) return merged;
    // Keep summary at top so sales see opens next to recent quote-sent events.
    return [quoteOpen, ...merged.filter((item) => item.id !== quoteOpen.id)];
  }, [crmActivities, hubCallLogs, loadHubCalls, quoteOpenSummary]);

  const openRecordingPlayer = useCallback((item: DisplayActivityItem) => {
    if (!item.recordingId) return;
    setPlayerTarget({
      recordingId: item.recordingId,
      title: item.kind === "recording" ? item.title : item.callDirection || "Call recording",
      subtitle: item.detail,
      durationSec: undefined,
    });
  }, []);

  const summaryItems = useMemo(
    () =>
      displayActivities.slice(0, 3).map((item) => ({
        id: item.id,
        title: item.title,
        time: item.timestamp,
        isQuoteSent: Boolean(item.isQuoteSent),
        isPaymentReceived: Boolean(item.isPaymentReceived),
        isPaymentStage: Boolean(item.isPaymentStage),
        isPaymentFailed: Boolean(item.isPaymentFailed),
        paymentKind: item.paymentKind,
        paymentBucket: item.paymentBucket,
        motivateLine: item.motivateLine,
        icon:
          item.isQuoteSent
            ? ("quote" as const)
            : item.isPaymentReceived || item.isPaymentStage
              ? ("payment" as const)
              : item.isPaymentFailed
                ? ("payment_failed" as const)
                : item.kind === "call" || item.kind === "call_log"
                  ? ("phone" as const)
                  : item.kind === "recording"
                    ? ("phone" as const)
                    : item.kind === "note"
                    ? ("user-plus" as const)
                    : ("calendar" as const),
      })),
    [displayActivities],
  );

  const filterCounts = useMemo(
    () =>
      hasApiActivities || hubCallLogs.length > 0 || hubRecordings.length > 0
        ? {
            all: displayActivities.length,
            calls: crmActivities.filter((item) => item.kind === "call").length,
            call_log: hubCallLogs.length,
            recordings: hubRecordings.length,
            notes: crmActivities.filter((item) => item.kind === "note").length,
            updates: crmActivities.filter((item) => item.kind === "update").length,
            quote_opens: displayActivities.filter((item) => item.kind === "quote_open").length,
            booking_token: crmActivities.filter((item) => item.kind === "booking_token").length,
            payments: crmActivities.filter((item) => item.kind === "payment").length,
            payment_links: crmActivities.filter(
              (item) => item.kind === "payment" && item.paymentBucket === "link",
            ).length,
            payment_settlements: crmActivities.filter(
              (item) => item.kind === "payment" && item.paymentBucket === "settlement",
            ).length,
          }
        : MOCK_FILTER_COUNTS,
    [crmActivities, displayActivities, hasApiActivities, hubCallLogs.length, hubRecordings.length],
  );

  const panelRef = useRef<HTMLDivElement>(null);
  const detailPaneRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

  const [open, setOpen] = useState(false);
  const [panelEntered, setPanelEntered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [positionMode, setPositionMode] = useState<"centered" | "custom">("centered");
  const [panelPosition, setPanelPosition] = useState({ x: 0, y: 0 });
  const [portalReady, setPortalReady] = useState(false);

  useEffect(() => {
    setPortalReady(true);
  }, []);

  const [filter, setFilter] = useState<FilterId>("all");
  const [chatUnread, setChatUnread] = useState(false);
  const onChatUnreadChangeRef = useRef(onChatUnreadChange);
  onChatUnreadChangeRef.current = onChatUnreadChange;

  const reportChatUnread = useCallback((unread: boolean) => {
    setChatUnread(unread);
    onChatUnreadChangeRef.current?.(unread);
  }, []);
  const [paymentSubFilter, setPaymentSubFilter] = useState<PaymentSubFilter>("all");
  const [callLogHubView, setCallLogHubView] = useState<CallLogHubView>("hub");
  const [phoneCallDirectionFilter, setPhoneCallDirectionFilter] =
    useState<PhoneCallDirectionFilter>("all");
  const [selectedId, setSelectedId] = useState(displayActivities[0]?.id ?? "");

  const crmAppCallActivities = useMemo(
    () => crmActivities.filter((item) => item.kind === "call"),
    [crmActivities],
  );

  const phoneCallDirectionCounts = useMemo(
    () => countPhoneCallDirections(hubCallLogs),
    [hubCallLogs],
  );

  const filteredActivities = useMemo(() => {
    if (filter === "call_log") {
      if (callLogHubView === "hub") return [];
      if (callLogHubView === "crm_app_calls") return crmAppCallActivities;
      return hubCallLogs.filter((item) =>
        matchesPhoneDirection(item.callDirection, phoneCallDirectionFilter),
      );
    }
    if (filter === "recordings") return hubRecordings;
    return displayActivities.filter((item) => {
      if (filter === "all") return true;
      if (filter === "calls") return item.kind === "call";
      if (filter === "notes") return item.kind === "note";
      if (filter === "quote_opens") return item.kind === "quote_open";
      if (filter === "booking_token") return item.kind === "booking_token";
      if (filter === "payments") {
        if (item.kind !== "payment") return false;
        if (paymentSubFilter === "links") return item.paymentBucket === "link";
        if (paymentSubFilter === "settlements") return item.paymentBucket === "settlement";
        return true;
      }
      return item.kind === "update";
    });
  }, [
    callLogHubView,
    crmAppCallActivities,
    displayActivities,
    filter,
    hubCallLogs,
    hubRecordings,
    paymentSubFilter,
    phoneCallDirectionFilter,
  ]);

  const showCallLogHub = filter === "call_log" && callLogHubView === "hub" && loadHubCalls;

  const openCallLogHub = useCallback(() => {
    setFilter("call_log");
    setCallLogHubView("hub");
    setPhoneCallDirectionFilter("all");
  }, []);

  useEffect(() => {
    if (filter !== "call_log" && loadHubCalls) {
      setCallLogHubView("hub");
      setPhoneCallDirectionFilter("all");
    }
  }, [filter, loadHubCalls]);

  const allSelectable = useMemo(
    () => [...displayActivities, ...hubRecordings.filter((r) => !displayActivities.some((d) => d.id === r.id))],
    [displayActivities, hubRecordings],
  );

  const selected =
    filteredActivities.find((a) => a.id === selectedId) ||
    allSelectable.find((a) => a.id === selectedId) ||
    filteredActivities[0] ||
    allSelectable[0];

  // Only reset when the activity list content changes — not on every render.
  useEffect(() => {
    setSelectedId((prev) => {
      if (prev && displayActivities.some((item) => item.id === prev)) return prev;
      return displayActivities[0]?.id ?? "";
    });
  }, [activitiesKey, displayActivities]);

  // Keep detail in sync when the active filter hides the current selection.
  useEffect(() => {
    if (showCallLogHub) return;
    if (!filteredActivities.length) return;
    if (filteredActivities.some((item) => item.id === selectedId)) return;
    setSelectedId(filteredActivities[0].id);
  }, [filteredActivities, selectedId, showCallLogHub]);

  const selectActivity = useCallback((activityId: string) => {
    setSelectedId(activityId);
    window.requestAnimationFrame(() => {
      detailPaneRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }, []);

  const openPanel = useCallback(
    (activityId?: string) => {
      if (
        activityId &&
        (displayActivities.some((item) => item.id === activityId) ||
          hubRecordings.some((item) => item.id === activityId))
      ) {
        setFilter("all");
        setSelectedId(activityId);
      }
      setPositionMode("centered");
      setPanelEntered(false);
      setOpen(true);
    },
    [displayActivities, hubRecordings],
  );

  useImperativeHandle(ref, () => ({ openPanel }), [openPanel]);

  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      requestAnimationFrame(() => setPanelEntered(true));
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const closePanel = useCallback(() => {
    setPanelEntered(false);
    window.setTimeout(() => {
      setOpen(false);
      setPositionMode("centered");
    }, 280);
  }, []);

  const handleDragStart = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      if (!panelRef.current || event.button !== 0) return;
      if ((event.target as HTMLElement).closest("button")) return;

      const rect = panelRef.current.getBoundingClientRect();
      if (positionMode === "centered") {
        setPositionMode("custom");
        setPanelPosition({ x: rect.left, y: rect.top });
      }
      isDraggingRef.current = true;
      setIsDragging(true);
      dragOffsetRef.current = {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      event.currentTarget.setPointerCapture(event.pointerId);
      event.preventDefault();
    },
    [positionMode],
  );

  const handleDragMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !panelRef.current) return;

    const rect = panelRef.current.getBoundingClientRect();
    const next = clampPanelPosition(
      event.clientX - dragOffsetRef.current.x,
      event.clientY - dragOffsetRef.current.y,
      rect.width,
      rect.height,
    );

    panelRef.current.style.left = `${next.x}px`;
    panelRef.current.style.top = `${next.y}px`;
    setPanelPosition(next);
  }, []);

  const handleDragEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  useEffect(() => {
    if (!open) return;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const target = event.target;
      if (target instanceof Element && target.closest("[data-lead-chat]")) return;
      closePanel();
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, closePanel]);

  const panelTransform =
    positionMode === "centered"
      ? panelEntered
        ? "translate(-50%, -50%) scale(1)"
        : "translate(-50%, -50%) scale(0.86)"
      : panelEntered
        ? "scale(1)"
        : "scale(0.86)";

  const panelStyle =
    positionMode === "centered"
      ? { left: "50%", top: "50%", transform: panelTransform }
      : { left: panelPosition.x, top: panelPosition.y, transform: panelTransform };

  const chatFilterPill = (
    <FilterPill
      active={filter === "chat"}
      onClick={() => {
        reportChatUnread(false);
        setFilter("chat");
      }}
      label="Chat"
      icon="💬"
      alert={chatUnread && filter !== "chat"}
    />
  );

  const modal =
    open && portalReady
      ? createPortal(
          <>
            <div
              className={`fixed inset-0 z-[90] bg-black/25 backdrop-blur-[2px] transition-opacity duration-300 ${
                panelEntered ? "opacity-100" : "opacity-0"
              }`}
              onClick={closePanel}
              aria-hidden="true"
            />
            <div
              ref={panelRef}
              className={`fixed z-[95] flex h-[min(760px,calc(100vh-2rem))] w-[min(1180px,calc(100vw-2rem))] flex-col overflow-hidden rounded-xl border border-[#e0e5ec] bg-white shadow-2xl transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                panelEntered ? "opacity-100" : "opacity-0"
              }`}
              style={panelStyle}
              role="dialog"
              aria-modal="true"
              aria-label="Activity History"
              data-no-dblclick-close
            >
              <div
                className={`flex items-center justify-between border-b border-[#eef1f5] px-5 py-4 select-none touch-none ${
                  isDragging ? "cursor-grabbing" : "cursor-grab"
                }`}
                onPointerDown={handleDragStart}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
              >
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-[#fef3c7] text-[#d97706]">
                    📋
                  </span>
                  <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#374151]">
                    Activity History
                  </h2>
                  <span className="rounded-full bg-[#eff6ff] px-2.5 py-0.5 text-[10px] font-bold text-[#3b82f6]">
                    {filterCounts.all} EVENTS
                  </span>
                </div>
                <button
                  type="button"
                  onClick={closePanel}
                  className={`rounded-md px-2 py-1 text-[18px] leading-none text-[#9ca3af] ${V2_BTN_GHOST_ICON}`}
                  aria-label="Close activity history"
                >
                  ×
                </button>
              </div>

              <div className="flex flex-wrap gap-2 border-b border-[#eef1f5] px-5 py-3">
                <FilterPill
                  active={filter === "all"}
                  onClick={() => setFilter("all")}
                  label={`All ${filterCounts.all}`}
                />
                {!loadHubCalls ? (
                  <FilterPill
                    active={filter === "calls"}
                    onClick={() => setFilter("calls")}
                    label={`App-clicked calls ${filterCounts.calls}`}
                    icon="📞"
                  />
                ) : null}
                {loadHubCalls ? (
                  <>
                    <FilterPill
                      active={filter === "call_log"}
                      onClick={openCallLogHub}
                      label={`Call log ${filterCounts.call_log}`}
                      icon="📋"
                    />
                    <FilterPill
                      active={filter === "recordings"}
                      onClick={() => setFilter("recordings")}
                      label={`Recording ${filterCounts.recordings}`}
                      icon="🎧"
                    />
                  </>
                ) : null}
                <FilterPill
                  active={filter === "notes"}
                  onClick={() => setFilter("notes")}
                  label={`Notes ${filterCounts.notes}`}
                  icon="📝"
                />
                <FilterPill
                  active={filter === "updates"}
                  onClick={() => setFilter("updates")}
                  label={`Updates ${filterCounts.updates}`}
                  icon="🔄"
                />
                {quoteOpenSummary ? (
                  <FilterPill
                    active={filter === "quote_opens"}
                    onClick={() => setFilter("quote_opens")}
                    label={`Quote opens ${filterCounts.quote_opens}`}
                    icon="🔗"
                  />
                ) : null}
                {!chatTabLast ? chatFilterPill : null}
                {filterCounts.booking_token > 0 ? (
                  <FilterPill
                    active={filter === "booking_token"}
                    onClick={() => setFilter("booking_token")}
                    label={`Booking & Token ${filterCounts.booking_token}`}
                    icon="🏷️"
                  />
                ) : null}
                {filterCounts.payments > 0 ? (
                  <FilterPill
                    active={filter === "payments"}
                    onClick={() => {
                      setFilter("payments");
                      setPaymentSubFilter("all");
                    }}
                    label={`Payments ${filterCounts.payments}`}
                    icon="₹"
                  />
                ) : null}
                {chatTabLast ? chatFilterPill : null}
              </div>

              {filter === "call_log" && loadHubCalls && callLogHubView === "phone_call_log" ? (
                <div className="flex flex-wrap gap-2 border-b border-[#eef1f5] bg-[#fafbfc] px-5 py-2">
                  {(
                    [
                      { id: "all" as const, label: `All ${phoneCallDirectionCounts.total}` },
                      { id: "incoming" as const, label: `Incoming ${phoneCallDirectionCounts.incoming}` },
                      { id: "outgoing" as const, label: `Outgoing ${phoneCallDirectionCounts.outgoing}` },
                      {
                        id: "missed" as const,
                        label: `Missed (not answered) ${phoneCallDirectionCounts.missed}`,
                      },
                      {
                        id: "client_rejected" as const,
                        label: `Client rejected ${phoneCallDirectionCounts.clientRejected}`,
                      },
                      {
                        id: "sales_rejected" as const,
                        label: `Sales rejected ${phoneCallDirectionCounts.salesRejected}`,
                      },
                    ] as const
                  ).map((chip) => (
                    <FilterPill
                      key={chip.id}
                      active={phoneCallDirectionFilter === chip.id}
                      onClick={() => setPhoneCallDirectionFilter(chip.id)}
                      label={chip.label}
                    />
                  ))}
                </div>
              ) : null}

              {filter === "payments" ? (
                <div className="flex flex-wrap gap-2 border-b border-[#eef1f5] bg-[#fafbfc] px-5 py-2">
                  <FilterPill
                    active={paymentSubFilter === "all"}
                    onClick={() => setPaymentSubFilter("all")}
                    label={`All payments ${filterCounts.payments}`}
                  />
                  <FilterPill
                    active={paymentSubFilter === "links"}
                    onClick={() => setPaymentSubFilter("links")}
                    label={`Links ${filterCounts.payment_links}`}
                    icon="🔗"
                  />
                  <FilterPill
                    active={paymentSubFilter === "settlements"}
                    onClick={() => setPaymentSubFilter("settlements")}
                    label={`Received ${filterCounts.payment_settlements}`}
                    icon="✓"
                  />
                </div>
              ) : null}

              <div className={filter === "chat" ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                <LeadDiscussionChat
                  leadId={leadId ?? ""}
                  leadIdentifier={leadIdentifier}
                  viewing={filter === "chat"}
                  onUnreadChange={reportChatUnread}
                />
              </div>
              {filter === "chat" ? null : (
              <div className="grid min-h-0 flex-1 lg:grid-cols-[1.1fr_0.9fr]">
                <div className="flex min-h-0 flex-col border-b border-[#eef1f5] lg:border-b-0 lg:border-r">
                  <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 px-4 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      {filter === "call_log" && loadHubCalls && callLogHubView !== "hub" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setCallLogHubView("hub");
                            setPhoneCallDirectionFilter("all");
                          }}
                          className={`shrink-0 rounded-md px-2 py-1 text-[11px] font-bold text-[#2563eb] ${V2_BTN_GHOST_ICON}`}
                        >
                          ← Call types
                        </button>
                      ) : null}
                      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af]">
                        {showCallLogHub
                          ? "Choose a call list"
                          : `${filteredActivities.length} In ${
                              filter === "all"
                                ? "All"
                                : filter === "payments"
                                  ? paymentSubFilter === "links"
                                    ? "Payment links"
                                    : paymentSubFilter === "settlements"
                                      ? "Payments received"
                                      : "Payments"
                                  : filter === "booking_token"
                                    ? "Booking & Token"
                                    : filter === "quote_opens"
                                      ? "Quote opens"
                                      : filter === "call_log"
                                        ? callLogHubView === "crm_app_calls"
                                          ? "App-clicked calls"
                                          : "Phone call log"
                                        : filter === "recordings"
                                          ? "Recording"
                                          : filter === "calls"
                                            ? "Hub app calls"
                                            : filter
                            }`}
                      </p>
                    </div>
                    <p className="text-[10px] font-medium text-[#94a3b8]">
                      {showCallLogHub
                        ? "Tap a card to open the list"
                        : "Click once to view details"}
                    </p>
                  </div>
                  {showCallLogHub ? (
                    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
                      <CallLogHubCards
                        crmAppCallCount={filterCounts.calls}
                        phoneTotalCount={phoneCallDirectionCounts.total}
                        onOpenCrmAppCalls={() => {
                          setCallLogHubView("crm_app_calls");
                          setSelectedId(crmAppCallActivities[0]?.id ?? "");
                        }}
                        onOpenPhoneCallLog={() => {
                          setCallLogHubView("phone_call_log");
                          setPhoneCallDirectionFilter("all");
                          setSelectedId(hubCallLogs[0]?.id ?? "");
                        }}
                      />
                    </div>
                  ) : (
                  <ul className="min-h-0 flex-1 overflow-y-auto">
                    {filter === "call_log" && callLogHubView === "crm_app_calls" ? (
                      <li className="border-b border-[#eef1f5] bg-[#fef2f2] px-4 py-3">
                        <CallLogDrillIntro variant="crm_app" />
                      </li>
                    ) : null}
                    {filter === "call_log" && callLogHubView === "phone_call_log" ? (
                      <li className="border-b border-[#eef1f5] bg-[#fdf2f8] px-4 py-3">
                        <CallLogDrillIntro variant="phone" />
                      </li>
                    ) : null}
                    {filteredActivities.length === 0 ? (
                      <li className="px-4 py-12 text-center text-[12px] font-medium text-[#8A94A6]">
                        No items in this list yet.
                      </li>
                    ) : null}
                    {filteredActivities.map((item) => {
                      const isQuote = Boolean(item.isQuoteSent);
                      const isQuoteOpen = Boolean(item.isQuoteOpen);
                      const isPay =
                        Boolean(item.isPaymentReceived) || Boolean(item.isPaymentStage);
                      const isPayFail = Boolean(item.isPaymentFailed);
                      const isPayLink =
                        item.kind === "payment" &&
                        item.paymentBucket === "link" &&
                        !isPay &&
                        !isPayFail;
                      const payBooking = item.paymentKind === "booking";
                      const selectedRow = selected?.id === item.id;
                      const rowClass = isQuote
                        ? selectedRow
                          ? "border-emerald-200 bg-[#d1fae5]"
                          : `border-emerald-100 bg-[#ecfdf5] text-[#065f46] ${V2_BTN_LIST_ITEM}`
                        : isQuoteOpen
                          ? selectedRow
                            ? "border-indigo-200 bg-[#c7d2fe]"
                            : `border-indigo-100 bg-[#eef2ff] text-indigo-950 ${V2_BTN_LIST_ITEM}`
                          : isPayFail
                            ? selectedRow
                              ? "border-amber-300 bg-amber-100"
                              : `border-amber-200 bg-amber-50 text-amber-950 ${V2_BTN_LIST_ITEM}`
                            : isPay
                              ? payBooking
                                ? selectedRow
                                  ? "border-violet-200 bg-[#ddd6fe]"
                                  : `border-violet-100 bg-[#f5f3ff] text-violet-950 ${V2_BTN_LIST_ITEM}`
                                : selectedRow
                                  ? "border-amber-200 bg-[#fde68a]"
                                  : `border-amber-100 bg-[#fffbeb] text-amber-950 ${V2_BTN_LIST_ITEM}`
                              : isPayLink
                                ? selectedRow
                                  ? "border-sky-200 bg-[#bae6fd]"
                                  : `border-sky-100 bg-[#f0f9ff] text-sky-950 ${V2_BTN_LIST_ITEM}`
                                : selectedRow
                                  ? "border-[#f1f5f9] bg-[#eff6ff]"
                                  : `border-[#f1f5f9] text-[#475569] ${V2_BTN_LIST_ITEM}`;
                      const labelClass = isQuote
                        ? "text-emerald-700"
                        : isQuoteOpen
                          ? "text-indigo-700"
                          : isPayFail
                            ? "text-amber-800"
                            : isPay
                              ? payBooking
                                ? "text-violet-700"
                                : "text-amber-800"
                              : isPayLink
                                ? "text-sky-700"
                                : "text-[#9ca3af]";
                      const titleClass = isQuote
                        ? "text-emerald-950"
                        : isQuoteOpen
                          ? "text-indigo-950"
                          : isPayFail
                            ? "text-amber-950"
                            : isPay
                              ? payBooking
                                ? "text-violet-950"
                                : "text-amber-950"
                              : isPayLink
                                ? "text-sky-950"
                                : "text-[#111827]";
                      const motivateClass = isQuote
                        ? "text-emerald-800"
                        : isQuoteOpen
                          ? "text-indigo-800"
                          : isPay
                            ? payBooking
                              ? "text-violet-800"
                              : "text-amber-900"
                            : "text-[#64748b]";
                      const metaClass = isQuote
                        ? "text-emerald-700/70"
                        : isQuoteOpen
                          ? "text-indigo-700/70"
                          : isPayFail
                            ? "text-amber-800/70"
                            : isPay
                              ? payBooking
                                ? "text-violet-700/70"
                                : "text-amber-800/70"
                              : isPayLink
                                ? "text-sky-700/70"
                                : "text-[#9ca3af]";
                      const eyebrow = isQuote
                        ? "Quote Sent to Customer ⭐"
                        : isQuoteOpen
                          ? "Quote Link Opens"
                          : isPayFail
                            ? "Payment failed"
                            : isPay
                              ? payBooking
                                ? item.isPaymentStage
                                  ? "Booking milestone"
                                  : "Booking payment"
                                : item.isPaymentStage
                                  ? "Token milestone"
                                  : "Token payment"
                              : isPayLink
                                ? "Payment link"
                                : item.kind === "payment"
                                  ? "Payment"
                                  : item.kind === "call"
                                    ? "App-clicked call"
                                    : item.kind === "call_log"
                                      ? "Phone call log"
                                      : item.kind === "recording"
                                        ? "Recording"
                                        : item.kind;
                      const showPlay =
                        item.hasHubRecording &&
                        item.recordingId &&
                        (item.kind === "call_log" || item.kind === "recording");
                      return (
                      <li key={item.id}>
                        <div
                          className={`flex w-full items-stretch border-b ${rowClass}`}
                        >
                        <button
                          type="button"
                          onClick={() => selectActivity(item.id)}
                          aria-pressed={selectedRow}
                          className="min-w-0 flex-1 px-4 py-3 text-left"
                        >
                          <div className="flex items-start gap-3">
                            <KindBadge
                              kind={item.kind}
                              quoteSent={isQuote}
                              quoteOpen={isQuoteOpen}
                              paymentKind={isPay ? item.paymentKind : undefined}
                              paymentFailed={isPayFail}
                              paymentBucket={
                                item.kind === "payment" ? item.paymentBucket : undefined
                              }
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between gap-2">
                                <p
                                  className={`text-[10px] font-bold uppercase tracking-wide ${labelClass}`}
                                >
                                  {eyebrow}
                                </p>
                                <p className={`shrink-0 text-[10px] ${metaClass}`}>
                                  {item.timestamp}
                                </p>
                              </div>
                              <p
                                className={`mt-1 line-clamp-2 text-[12px] font-semibold leading-snug ${titleClass}`}
                                title={item.title}
                              >
                                {item.title}
                              </p>
                              {(isQuote || isQuoteOpen || isPay) && item.motivateLine ? (
                                <p
                                  className={`mt-1 line-clamp-2 text-[11px] font-medium italic leading-snug ${motivateClass}`}
                                >
                                  {item.motivateLine}
                                </p>
                              ) : null}
                              <p className={`mt-1 truncate text-[11px] ${metaClass}`}>
                                {item.author}
                              </p>
                            </div>
                          </div>
                        </button>
                        {showPlay ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              openRecordingPlayer(item);
                            }}
                            className={`mr-3 inline-flex h-9 w-9 shrink-0 self-center items-center justify-center rounded-full text-[#1D4ED8] hover:bg-[#EFF6FF] ${V2_BTN_GHOST_ICON}`}
                            title="Play recording"
                            aria-label="Play recording"
                          >
                            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
                              <path d="M8 5.5v13l11-6.5L8 5.5z" />
                            </svg>
                          </button>
                        ) : null}
                        </div>
                      </li>
                      );
                    })}
                  </ul>
                  )}
                </div>

                <div ref={detailPaneRef} className="min-h-0 overflow-y-auto p-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af]">
                    Event Detail
                  </p>
                  {showCallLogHub ? (
                    <p className="mt-4 text-[12px] leading-relaxed text-[#64748b]">
                      Pick a row on the left. Each shows a count only — tap to read what it
                      means and open the full list.
                    </p>
                  ) : filter === "call_log" && callLogHubView === "crm_app_calls" ? (
                    <div className="mt-3">
                      <CallLogDrillIntro variant="crm_app" />
                    </div>
                  ) : filter === "call_log" && callLogHubView === "phone_call_log" ? (
                    <div className="mt-3">
                      <CallLogDrillIntro variant="phone" />
                    </div>
                  ) : selected ? (
                    <div className="mt-3">
                      <div className="flex items-start justify-between gap-2">
                        <KindBadge
                          kind={selected.kind}
                          quoteSent={Boolean(selected.isQuoteSent)}
                          quoteOpen={Boolean(selected.isQuoteOpen)}
                          paymentKind={
                            selected.isPaymentReceived || selected.isPaymentStage
                              ? selected.paymentKind
                              : undefined
                          }
                          paymentFailed={Boolean(selected.isPaymentFailed)}
                          paymentBucket={
                            selected.kind === "payment" ? selected.paymentBucket : undefined
                          }
                        />
                        <p className="text-[10px] text-[#9ca3af]">{selected.timestamp}</p>
                      </div>
                      <p className="mt-3 text-[14px] font-bold leading-snug text-[#111827]">
                        {selected.title}
                      </p>
                      {selected.hasHubRecording && selected.recordingId ? (
                        <button
                          type="button"
                          onClick={() => openRecordingPlayer(selected)}
                          className={`mt-3 inline-flex items-center gap-2 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-3 py-2 text-[12px] font-bold text-[#1D4ED8] ${V2_BTN_GHOST_ICON}`}
                        >
                          <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden="true">
                            <path d="M8 5.5v13l11-6.5L8 5.5z" />
                          </svg>
                          Play recording
                        </button>
                      ) : null}
                      {selected.isQuoteOpen ? (
                        <div className="mt-3 rounded-lg border border-indigo-200 bg-[#eef2ff] px-3 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-indigo-700">
                            Quote engagement
                          </p>
                          <p className="mt-1 text-[13px] font-semibold leading-snug text-indigo-950">
                            Opened {selected.quoteOpenCount ?? 0}{" "}
                            {(selected.quoteOpenCount ?? 0) === 1 ? "time" : "times"}
                            {selected.quoteId ? ` · #${selected.quoteId}` : ""}
                          </p>
                          {selected.motivateLine ? (
                            <p className="mt-1.5 text-[12px] font-medium italic text-indigo-800">
                              {selected.motivateLine}
                            </p>
                          ) : null}
                          {selected.quoteLink ? (
                            <a
                              href={selected.quoteLink}
                              target="_blank"
                              rel="noreferrer"
                              className="mt-2 inline-block text-[12px] font-bold text-indigo-700 underline"
                            >
                              Open quote link
                            </a>
                          ) : null}
                        </div>
                      ) : null}
                      {selected.isQuoteSent && selected.motivateLine ? (
                        <div className="mt-3 rounded-lg border border-emerald-200 bg-[#ecfdf5] px-3 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-emerald-700">
                            Keep going
                          </p>
                          <p className="mt-1 text-[13px] font-semibold leading-snug text-emerald-900">
                            {selected.motivateLine}
                          </p>
                        </div>
                      ) : null}
                      {(selected.isPaymentReceived || selected.isPaymentStage) &&
                      selected.motivateLine ? (
                        <div
                          className={`mt-3 rounded-lg border px-3 py-2.5 ${
                            selected.paymentKind === "booking"
                              ? "border-violet-200 bg-[#f5f3ff]"
                              : "border-amber-200 bg-[#fffbeb]"
                          }`}
                        >
                          <p
                            className={`text-[10px] font-bold uppercase tracking-[0.1em] ${
                              selected.paymentKind === "booking"
                                ? "text-violet-700"
                                : "text-amber-800"
                            }`}
                          >
                            {selected.paymentKind === "booking"
                              ? "Booking secured"
                              : "Token locked in"}
                          </p>
                          <p
                            className={`mt-1 text-[13px] font-semibold leading-snug ${
                              selected.paymentKind === "booking"
                                ? "text-violet-950"
                                : "text-amber-950"
                            }`}
                          >
                            {selected.motivateLine}
                          </p>
                        </div>
                      ) : null}
                      {selected.isPaymentFailed ? (
                        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                          <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-amber-800">
                            Link still open
                          </p>
                          <p className="mt-1 text-[13px] font-semibold leading-snug text-amber-950">
                            Customer payment attempt failed. Link is still open — customer
                            can retry.
                          </p>
                        </div>
                      ) : null}
                      <div
                        className={`mt-3 rounded-lg border p-3 ${
                          selected.isQuoteSent
                            ? "border-emerald-100 bg-[#f0fdf4]"
                            : selected.isPaymentFailed
                              ? "border-amber-100 bg-amber-50"
                              : selected.isPaymentReceived || selected.isPaymentStage
                                ? selected.paymentKind === "booking"
                                  ? "border-violet-100 bg-[#f5f3ff]"
                                  : "border-amber-100 bg-[#fffbeb]"
                                : "border-[#e5e7eb] bg-[#f9fafb]"
                        }`}
                      >
                        <p className="whitespace-pre-wrap break-words text-[12px] leading-relaxed text-[#374151]">
                          {selected.detail}
                        </p>
                      </div>
                      <p className="mt-3 text-[11px] text-[#9ca3af]">👤 By: {selected.author}</p>
                    </div>
                  ) : null}
                </div>
              </div>
              )}
            </div>
          </>,
          document.body,
        )
      : null;

  return (
    <>
      <article className="rounded-xl border border-[#e0e5ec] bg-white p-4" data-no-dblclick-close>
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af]">
          Activity History
        </p>
        <p className="mt-1 text-[11px] text-[#94a3b8]">Click a note to open details</p>

        <ul className="mt-3 divide-y divide-[#f1f5f9]">
          {summaryItems.map((item) => {
            const isQuote = Boolean(item.isQuoteSent);
            const isPay =
              Boolean(item.isPaymentReceived) || Boolean(item.isPaymentStage);
            const isPayFail = Boolean(item.isPaymentFailed);
            const payBooking = item.paymentKind === "booking";
            return (
            <li key={item.id} className="first:pt-0 last:pb-0">
              <button
                type="button"
                onClick={() => openPanel(item.id)}
                className={`flex w-full gap-3 rounded-lg px-1 py-3 text-left ${
                  isQuote
                    ? "bg-[#ecfdf5]"
                    : isPayFail
                      ? "bg-amber-50"
                      : isPay
                        ? payBooking
                          ? "bg-[#f5f3ff]"
                          : "bg-[#fffbeb]"
                        : ""
                } ${V2_BTN_LIST_ITEM}`}
              >
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                    isQuote
                      ? "bg-[#d1fae5] text-emerald-700"
                      : isPayFail
                        ? "bg-amber-100 text-amber-800"
                        : isPay
                          ? payBooking
                            ? "bg-[#ddd6fe] text-violet-800"
                            : "bg-[#fde68a] text-amber-900"
                          : "bg-[#f3f4f6] text-[#6b7280]"
                  }`}
                >
                  <SummaryIcon type={item.icon} />
                </div>
                <div className="min-w-0 flex-1 self-center">
                  <p
                    className={`line-clamp-2 text-[13px] font-semibold leading-snug ${
                      isQuote
                        ? "text-emerald-950"
                        : isPayFail
                          ? "text-amber-950"
                          : isPay
                            ? payBooking
                              ? "text-violet-950"
                              : "text-amber-950"
                            : "text-[#111827]"
                    }`}
                    title={item.title}
                  >
                    {item.title}
                  </p>
                  {(isQuote || isPay) && item.motivateLine ? (
                    <p
                      className={`mt-1 line-clamp-1 text-[11px] font-medium italic ${
                        isQuote
                          ? "text-emerald-800"
                          : payBooking
                            ? "text-violet-800"
                            : "text-amber-900"
                      }`}
                    >
                      {item.motivateLine}
                    </p>
                  ) : null}
                  <p
                    className={`mt-1 text-[11px] leading-none ${
                      isQuote
                        ? "text-emerald-700/70"
                        : isPayFail
                          ? "text-amber-800/70"
                          : isPay
                            ? payBooking
                              ? "text-violet-700/70"
                              : "text-amber-800/70"
                            : "text-[#9ca3af]"
                    }`}
                  >
                    {item.time}
                  </p>
                </div>
              </button>
            </li>
            );
          })}
        </ul>

        <button
          type="button"
          onClick={() => openPanel()}
          aria-expanded={open}
          className={`group/btn mt-4 flex w-full items-center justify-center gap-2 rounded-lg border py-2.5 text-[11px] font-bold uppercase tracking-wide focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#10b981] ${
            open
              ? "border-[#10b981] bg-[#d1fae5] text-[#047857] shadow-md"
              : `border-[#a7f3d0] bg-[#ecfdf5] text-[#059669] ${V2_BTN_ACTIVITY_OPEN}`
          }`}
        >
          View All Activity
          <svg
            viewBox="0 0 24 24"
            className="h-3.5 w-3.5 transition-transform duration-200 group-hover/btn:translate-x-1"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </svg>
        </button>
      </article>

      {modal}

      {!open ? (
        <div className="hidden" aria-hidden>
          <LeadDiscussionChat
            leadId={leadId ?? ""}
            leadIdentifier={leadIdentifier}
            viewing={false}
            onUnreadChange={reportChatUnread}
          />
        </div>
      ) : null}

      <RecordingPlayerModal target={playerTarget} onClose={() => setPlayerTarget(null)} />
    </>
  );
});

export default ActivityHistoryWithConnector;

function CallLogHubCards({
  crmAppCallCount,
  phoneTotalCount,
  onOpenCrmAppCalls,
  onOpenPhoneCallLog,
}: {
  crmAppCallCount: number;
  phoneTotalCount: number;
  onOpenCrmAppCalls: () => void;
  onOpenPhoneCallLog: () => void;
}) {
  return (
    <div className="space-y-3 pt-1">
      <CallLogHubCountRow
        tone="crm"
        title="App-clicked calls"
        count={crmAppCallCount}
        onClick={onOpenCrmAppCalls}
      />
      <CallLogHubCountRow
        tone="phone"
        title="Phone call log"
        count={phoneTotalCount}
        onClick={onOpenPhoneCallLog}
      />
    </div>
  );
}

function CallLogHubCountRow({
  tone,
  title,
  count,
  onClick,
}: {
  tone: "crm" | "phone";
  title: string;
  count: number;
  onClick: () => void;
}) {
  const styles =
    tone === "crm"
      ? "border-[#FECACA] bg-[#FEF2F2] hover:border-[#F87171] text-[#B91C1C]"
      : "border-[#FBCFE8] bg-[#FDF2F8] hover:border-[#F472B6] text-[#BE185D]";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full items-center justify-between gap-3 rounded-xl border px-4 py-3.5 text-left transition ${styles} ${V2_BTN_LIST_ITEM}`}
    >
      <span className="text-[14px] font-bold text-[#111827]">{title}</span>
      <span className="inline-flex items-center gap-2">
        <span
          className={`inline-flex h-8 min-w-8 items-center justify-center rounded-full bg-white px-2 text-[13px] font-bold tabular-nums ${tone === "crm" ? "text-[#DC2626]" : "text-[#DB2777]"}`}
        >
          {count}
        </span>
        <span className="text-[16px] opacity-80" aria-hidden="true">
          →
        </span>
      </span>
    </button>
  );
}

function CallLogDrillIntro({ variant }: { variant: "crm_app" | "phone" }) {
  if (variant === "crm_app") {
    return (
      <div>
        <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#B91C1C]">
          App-clicked calls
        </p>
        <p className="mt-1 text-[12px] leading-relaxed text-[#475569]">
          Each entry is recorded when someone taps the{" "}
          <span className="font-semibold text-[#334155]">Call</span> button in Hub CRM on web or
          mobile. You will see who called, the number, and when — not full phone-SIM duration.
        </p>
      </div>
    );
  }
  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#BE185D]">
        Phone call log
      </p>
      <p className="mt-1 text-[12px] leading-relaxed text-[#475569]">
        Calls synced from the executive&apos;s company SIM for this lead.{" "}
        <span className="font-semibold text-[#334155]">Missed</span> means the sales
        person did not answer. <span className="font-semibold text-[#334155]">Client rejected</span>{" "}
        is when the customer declined the call — not counted as missed.
      </p>
    </div>
  );
}

function FilterPill({
  active,
  onClick,
  label,
  icon,
  alert,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  icon?: string;
  alert?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`relative inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[11px] font-semibold ${
        active
          ? "border-[#bfdbfe] bg-[#eff6ff] text-[#2563eb]"
          : `border-[#e5e7eb] bg-white text-[#6b7280] ${V2_BTN_FILTER_PILL}`
      }`}
    >
      {icon ? <span>{icon}</span> : null}
      {label}
      {alert ? (
        <span
          className="absolute -right-0.5 -top-0.5 z-10 h-2.5 w-2.5 rounded-full bg-[#ef4444] ring-2 ring-white"
          aria-hidden
        />
      ) : null}
    </button>
  );
}

function KindBadge({
  kind,
  quoteSent,
  quoteOpen,
  paymentKind,
  paymentFailed,
  paymentBucket,
}: {
  kind: ActivityKind;
  quoteSent?: boolean;
  quoteOpen?: boolean;
  paymentKind?: PaymentReceivedKind;
  paymentFailed?: boolean;
  paymentBucket?: PaymentActivityBucket;
}) {
  if (quoteSent) {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#bbf7d0] text-[10px] font-bold uppercase text-emerald-800">
        Q
      </span>
    );
  }
  if (quoteOpen || kind === "quote_open") {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#c7d2fe] text-[10px] font-bold uppercase text-indigo-900">
        O
      </span>
    );
  }
  if (paymentFailed) {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-amber-100 text-[10px] font-bold uppercase text-amber-800">
        !
      </span>
    );
  }
  if (paymentKind === "booking") {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#ddd6fe] text-[10px] font-bold uppercase text-violet-900">
        B
      </span>
    );
  }
  if (paymentKind === "token") {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#fde68a] text-[10px] font-bold uppercase text-amber-900">
        T
      </span>
    );
  }
  if (kind === "payment" || paymentBucket) {
    return (
      <span
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-bold uppercase ${
          paymentBucket === "link"
            ? "bg-[#e0f2fe] text-[#0369a1]"
            : "bg-[#d1fae5] text-[#047857]"
        }`}
      >
        {paymentBucket === "link" ? "L" : "₹"}
      </span>
    );
  }
  if (kind === "call_log") {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#fce7f3] text-[10px] font-bold uppercase text-[#be185d]">
        L
      </span>
    );
  }
  if (kind === "recording") {
    return (
      <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-[#e0e7ff] text-[10px] font-bold uppercase text-[#4338ca]">
        R
      </span>
    );
  }

  const styles =
    kind === "note"
      ? "bg-[#fef3c7] text-[#d97706]"
      : kind === "call"
        ? "bg-[#fee2e2] text-[#dc2626]"
        : kind === "booking_token"
          ? "bg-[#ffedd5] text-[#c2410c]"
          : "bg-[#dbeafe] text-[#2563eb]";

  return (
    <span
      className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[10px] font-bold uppercase ${styles}`}
    >
      {kind === "note" ? "N" : kind === "call" ? "C" : kind === "booking_token" ? "BT" : "U"}
    </span>
  );
}

function SummaryIcon({
  type,
}: {
  type: "user-plus" | "calendar" | "phone" | "quote" | "payment" | "payment_failed";
}) {
  if (type === "quote") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 11l3 3L22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    );
  }
  if (type === "payment" || type === "payment_failed") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="2" y="5" width="20" height="14" rx="2" />
        <path d="M2 10h20" />
        <path d="M6 15h4" />
      </svg>
    );
  }
  if (type === "user-plus") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
        <circle cx="8.5" cy="7" r="4" />
        <line x1="20" y1="8" x2="20" y2="14" />
        <line x1="23" y1="11" x2="17" y2="11" />
      </svg>
    );
  }
  if (type === "calendar") {
    return (
      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
        <line x1="16" y1="2" x2="16" y2="6" />
        <line x1="8" y1="2" x2="8" y2="6" />
        <line x1="3" y1="10" x2="21" y2="10" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.2 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.8.62 2.66a2 2 0 0 1-.45 2.11L8 9.92a16 16 0 0 0 6.08 6.08l1.43-1.28a2 2 0 0 1 2.11-.45c.86.29 1.76.5 2.66.62A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}
