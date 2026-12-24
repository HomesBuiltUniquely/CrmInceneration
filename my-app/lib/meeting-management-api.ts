import {
  fetchDesignerAppointments,
  fetchDesignersForHubMeeting,
  fetchMyAppointments,
} from "@/lib/appointment-client";
import { CRM_LOGIN_USERNAME_KEY, CRM_ROLE_STORAGE_KEY } from "@/lib/auth/api";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { extractQuoteIdFromUrl } from "@/lib/crm-quote-links";
import { parseBudgetLabelToInr, resolveAnchorQuoteId } from "@/lib/insights-lead-investment";
import { crmLeadTypeToApiLabel } from "@/lib/crm-lead-type-label";
import { meetingTypeDisplay } from "@/lib/lead-detail-v2-display";
import { resolveQuoteAmount } from "@/lib/lead-quote-options";
import { CRM_LEAD_TYPES, readSalesStageFieldsFromLead, type ApiLead, type CrmLeadType } from "@/lib/leads-filter";
import {
  DESIGN_REFINEMENT_REVISIT_SUBSTAGE,
  isDesignRefinementSchedulingSubstage,
  pipelineSubStageLabel,
} from "@/lib/milestone-substage-map";
import { isQuoteSentLead } from "@/lib/lead-milestone-insight-tiles";
import { extractQuoteSentFields } from "@/lib/quote-sent-info";
import { salesInsightCountLeads } from "@/lib/sales-admin-insight-tiles";
import { resolveMeetingBoardDateKeys } from "@/lib/meeting-date-range";
import {
  formatMeetingWhen,
  indiaWallUtcMs,
  meetingClockParts,
  meetingIso,
  meetingLevelLabel,
  meetingOffset,
  MEETING_TIME_ZONE,
  startOfMeetingBoardToday,
  sortMeetingsForList,
  type AvatarTone,
  type LocationTone,
  type MeetingBucket,
  type MeetingRecord,
  type MeetingStatus,
} from "@/lib/meeting-management-data";
import {
  drrProgressDisplayLabel,
  isDesignRefinementMeetingLabel,
  isMeetingSuccessfulProgress,
  normalizeMeetingProgressCode,
  resolveMeetingKind,
  type MeetingKind,
  type MeetingProgress,
} from "@/lib/meeting-progress";
import {
  extractProlanceQuoteTotalAmount,
  fetchProlanceQuoteShare,
} from "@/lib/prolance-quote-api";

export type { MeetingProgress };

const AVATAR_TONES: AvatarTone[] = ["blue", "green", "violet", "amber", "rose"];

type MeetingTypeCode = "SHOWROOM_VISIT" | "VIRTUAL_MEETING" | "SITE_VISIT";

function readString(row: Record<string, unknown>, ...keys: string[]): string {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function readNumber(row: Record<string, unknown>, ...keys: string[]): number | undefined {
  for (const key of keys) {
    const value = row[key];
    const parsed = typeof value === "number" ? value : Number(String(value ?? "").trim());
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function initialsOf(name: string): string {
  const parts = name.split(/\s+/).filter(Boolean);
  const letters = parts.slice(0, 2).map((part) => part[0]?.toUpperCase() ?? "");
  return letters.join("") || "—";
}

function meetingTypeCode(raw: string): MeetingTypeCode {
  const key = raw.toUpperCase().replace(/[\s-]+/g, "_");
  if (key.includes("VIRTUAL") || key.includes("GOOGLE") || key.includes("VIDEO") || key.includes("MEET")) {
    return "VIRTUAL_MEETING";
  }
  if (key.includes("SITE")) return "SITE_VISIT";
  return "SHOWROOM_VISIT";
}

function locationTone(code: MeetingTypeCode): LocationTone {
  if (code === "VIRTUAL_MEETING") return "green";
  if (code === "SITE_VISIT") return "violet";
  return "blue";
}

function parseWhen(raw: string): { date: string; startMin: number } | null {
  const text = raw.trim();
  if (!text) return null;
  const dateOnly = text.match(/^(\d{4}-\d{2}-\d{2})$/);
  if (dateOnly) return { date: dateOnly[1], startMin: 11 * 60 };
  // No zone: Hub stores the India wall clock, e.g. 2026-10-22T14:00:00 is 2:00 PM.
  const naive = text.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}):(\d{2})(?::\d{2})?(?:\.\d+)?$/);
  if (naive) {
    return { date: naive[1], startMin: Number(naive[2]) * 60 + Number(naive[3]) };
  }
  const parsed = new Date(text);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = meetingClockParts(parsed);
  const month = String(parts.month).padStart(2, "0");
  const day = String(parts.day).padStart(2, "0");
  return { date: `${parts.year}-${month}-${day}`, startMin: parts.hour * 60 + parts.minute };
}

function customerFrom(row: Record<string, unknown>): string {
  const named = readString(row, "customerName", "clientName", "leadName", "name");
  if (named) return named;
  const description = readString(row, "description", "Description");
  const match = description.match(/Meeting with\s+(.+?)\s*-\s*Lead ID:/i);
  return match?.[1]?.trim() || "";
}

function leadIdFrom(row: Record<string, unknown>): number | undefined {
  const direct = readNumber(row, "leadId", "LeadId", "lead_id");
  if (direct != null && direct > 0) return direct;
  const description = readString(row, "description", "Description");
  const match = description.match(/Lead ID:\s*(\d+)/i);
  const parsed = Number(match?.[1] ?? "");
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function boardProgress(row: Record<string, unknown>): MeetingRecord["progress"] | undefined {
  const raw = readString(row, "meetingProgress", "meeting_progress", "progress");
  const code = normalizeMeetingProgressCode(raw);
  if (!code || code === "MEETING_SUCCESSFUL") {
    // Filter-only umbrella — prefer a concrete row code when Hub still sends legacy value.
    if (code === "MEETING_SUCCESSFUL") return "MEETING_SUCCESSFUL_QUOTE_PENDING";
    return undefined;
  }
  if (code === "SCHEDULED_DRR") return "SCHEDULED";
  if (code === "MEETING_SUCCESSFUL_DRR") return "MEETING_SUCCESSFUL_QUOTE_PENDING";
  return code;
}

function boardMeetingStatus(row: Record<string, unknown>): "SCHEDULED" | "RESCHEDULED" | "CANCELLED" {
  const raw = readString(row, "meetingStatus", "meeting_status").toUpperCase();
  if (raw === "RESCHEDULED" || raw.includes("RESCHEDULE")) return "RESCHEDULED";
  if (raw === "CANCELLED" || raw.includes("CANCEL")) return "CANCELLED";
  return "SCHEDULED";
}

/** Clock only: before the slot, during it, or after it has ended. */
function slotProgress(date: string, startMin: number, endMin: number): MeetingStatus {
  const offset = meetingOffset(date);
  if (offset < 0) return "COMPLETED";
  if (offset > 0) return "SCHEDULED";
  const now = meetingClockParts(new Date());
  const nowMin = now.hour * 60 + now.minute;
  if (nowMin >= endMin) return "COMPLETED";
  if (nowMin >= startMin) return "IN PROGRESS";
  return "SCHEDULED";
}

function statusFrom(row: Record<string, unknown>, date: string, startMin: number, endMin: number): MeetingStatus {
  const raw = readString(row, "status", "appointmentStatus").toUpperCase();
  if (raw.includes("CANCEL")) return "CANCELLED";
  if (raw.includes("RESCHEDULE")) return "RESCHEDULED";
  if (readString(row, "rescheduleReason", "reschedule_reason")) return "RESCHEDULED";
  return slotProgress(date, startMin, endMin);
}

function bucketFor(status: MeetingStatus, offset: number): MeetingBucket {
  if (status === "CANCELLED") return "cancelled";
  if (status === "COMPLETED" || offset < 0) return "completed";
  if (offset === 0) return "today";
  return "upcoming";
}

function budgetRaw(lead: ApiLead): string {
  const row = lead as Record<string, unknown>;
  const dynamic = row.dynamicFields;
  const fromDynamic =
    dynamic && typeof dynamic === "object" && !Array.isArray(dynamic)
      ? readString(dynamic as Record<string, unknown>, "budget", "budgetRange", "estimatedBudget")
      : "";
  return readString(row, "budget", "budgetRange", "estimatedBudget", "leadBudget") || fromDynamic;
}

function leadName(lead: ApiLead): string {
  return readString(lead as Record<string, unknown>, "customerName", "name", "fullName");
}

function leadPhone(lead: ApiLead): string {
  return readString(lead as Record<string, unknown>, "phone", "phoneNumber", "mobile", "mobileNumber");
}

async function runPool<T>(items: T[], worker: (item: T) => Promise<void>, concurrency: number): Promise<void> {
  if (items.length === 0) return;
  let index = 0;
  const count = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (index < items.length) {
        const current = index;
        index += 1;
        await worker(items[current]!);
      }
    }),
  );
}

async function loadAppointmentRows(): Promise<Record<string, unknown>[]> {
  const designers = await fetchDesignersForHubMeeting().catch(() => []);
  const batches = await Promise.all([
    fetchMyAppointments().catch(() => [] as unknown[]),
    ...designers.map((designer) => fetchDesignerAppointments(designer.name).catch(() => [] as unknown[])),
  ]);
  const byId = new Map<string, Record<string, unknown>>();
  let fallback = 0;
  for (const batch of batches) {
    for (const item of batch) {
      if (!item || typeof item !== "object") continue;
      const row = item as Record<string, unknown>;
      const id = readString(row, "id", "Id", "appointmentId") || `row-${fallback++}`;
      if (!byId.has(id)) byId.set(id, row);
    }
  }
  return [...byId.values()];
}

function quoteIdOf(lead: ApiLead): string {
  const anchored = resolveAnchorQuoteId(lead);
  if (anchored) return anchored;
  return readString(lead as Record<string, unknown>, "hubQuoteId", "quoteId");
}

/** Lead list the signed-in CRM session can read. Detail-by-id is not used here. */
async function loadLeadIndex(ids: Set<string>): Promise<Map<string, ApiLead>> {
  const map = new Map<string, ApiLead>();
  if (ids.size === 0) return map;
  const headers = getCrmAuthHeaders({ Accept: "application/json" });
  for (let page = 0; page < 20 && map.size < ids.size; page += 1) {
    const res = await fetch(`/api/crm/leads?mergeAll=1&page=${page}&size=500`, {
      cache: "no-store",
      credentials: "include",
      headers,
    });
    if (!res.ok) break;
    let json: { content?: ApiLead[]; totalPages?: number };
    try {
      json = (await res.json()) as { content?: ApiLead[]; totalPages?: number };
    } catch {
      break;
    }
    const content = Array.isArray(json.content) ? json.content : [];
    for (const lead of content) {
      const id = String(lead.id ?? "").trim();
      if (id && ids.has(id) && !map.has(id)) map.set(id, lead);
    }
    if (content.length === 0 || page + 1 >= Math.max(1, Number(json.totalPages ?? 1))) break;
  }
  return map;
}

async function quotationTotals(leads: ApiLead[]): Promise<Map<string, number>> {
  const totals = new Map<string, number>();
  const ids = [...new Set(leads.map((lead) => quoteIdOf(lead)).filter(Boolean))];
  await runPool(
    ids,
    async (quoteId) => {
      try {
        const share = await fetchProlanceQuoteShare(quoteId);
        const amount = resolveQuoteAmount(extractProlanceQuoteTotalAmount(share));
        if (amount != null) totals.set(quoteId, Math.round(amount));
      } catch {
        totals.set(quoteId, 0);
      }
    },
    5,
  );
  return totals;
}

function leadTypeLabel(raw: string, fallback = ""): string {
  const compact = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (CRM_LEAD_TYPES.includes(compact as CrmLeadType)) return crmLeadTypeToApiLabel(compact as CrmLeadType);
  if (raw.trim()) return raw.trim();
  const fallbackCompact = fallback.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (CRM_LEAD_TYPES.includes(fallbackCompact as CrmLeadType)) {
    return crmLeadTypeToApiLabel(fallbackCompact as CrmLeadType);
  }
  return "—";
}

function sourceCodeOf(raw: string): "CRM" | "DESIGN_MODULE" {
  return raw.trim().toUpperCase().includes("DESIGN") ? "DESIGN_MODULE" : "CRM";
}

function sourceLabel(code: "CRM" | "DESIGN_MODULE"): string {
  return code === "DESIGN_MODULE" ? "Design module" : "CRM";
}

function leadTypeCodeOf(raw: string, fallback = ""): string {
  const compact = raw.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (CRM_LEAD_TYPES.includes(compact as CrmLeadType)) return compact;
  const fallbackCompact = fallback.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (CRM_LEAD_TYPES.includes(fallbackCompact as CrmLeadType)) return fallbackCompact;
  return raw.trim();
}

function formatStamp(raw: string): string {
  if (!raw.trim()) return "—";
  const parsed = Date.parse(raw);
  if (Number.isNaN(parsed)) return raw;
  return new Date(parsed).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: MEETING_TIME_ZONE,
  });
}

function toRecord(
  row: Record<string, unknown>,
  index: number,
  leads: Map<string, ApiLead>,
  quotes: Map<string, number>,
): MeetingRecord | null {
  const when = parseWhen(
    readString(row, "startTime", "StartTime", "start_time", "meetingDate", "date"),
  );
  if (!when) return null;
  const end = parseWhen(readString(row, "endTime", "EndTime", "end_time"));
  const durationMin =
    end && end.date === when.date && end.startMin > when.startMin ? end.startMin - when.startMin : 90;
  const leadId = leadIdFrom(row);
  const lead = leadId != null ? leads.get(String(leadId)) : undefined;
  const rawType = readString(row, "meetingType", "MeetingType", "meeting_type");
  const code = rawType ? meetingTypeCode(rawType) : undefined;
  const typeLabel = rawType ? meetingTypeDisplay(code!) : "—";
  const customer = customerFrom(row) || leadName(lead ?? {}) || (leadId != null ? `Lead ${leadId}` : "Lead");
  const assignee = readString(row, "designerName", "DesignerName", "designer_name");
  const designerEmail = readString(row, "designerEmail", "designer_email");
  const salesName = readString(row, "salesUserName", "salesName", "sales_user_name", "createdByName");
  const assignedSalesName = readString(row, "assignedSalesName", "assigned_sales_name");
  const salesEmail = readString(row, "salesEmail", "salesUserEmail", "sales_user_email", "createdByEmail");
  const sourceCode = sourceCodeOf(readString(row, "source", "Source"));
  const appointmentSource = sourceLabel(sourceCode);
  const rawMeetingLabel = readString(row, "meetingLabel", "meeting_label", "designMilestone", "design_milestone");
  const scheduledAtRaw = readString(row, "createdAt", "CreatedAt", "created_at");
  const updatedAtRaw = readString(row, "updatedAt", "UpdatedAt", "updated_at", "rescheduledAt");
  const scheduledAtMs = Math.max(Date.parse(scheduledAtRaw) || 0, Date.parse(updatedAtRaw) || 0);
  const scheduledAt = formatStamp(scheduledAtRaw);
  const designerLabel = assignee || "Designer";
  const scheduledBy =
    sourceCode === "DESIGN_MODULE"
      ? `${designerLabel} scheduled this with ${customer}`
      : `${salesName || designerLabel} scheduled this in CRM for ${customer}`;
  const quoteSentFields = lead ? extractQuoteSentFields(lead as Record<string, unknown>) : null;
  const quoteSent = lead ? isQuoteSentLead(lead) : false;
  const quoteId = (lead ? quoteIdOf(lead) : "") || quoteSentFields?.quoteId || "";
  const quotation = quoteId ? quotes.get(quoteId) ?? 0 : 0;
  const budget = lead ? parseBudgetLabelToInr(budgetRaw(lead)) : 0;
  const valueSource = quoteSent && quotation > 0 ? "quotation" : budget > 0 ? "budget" : "";
  const value = quoteSent && quotation > 0 ? quotation : budget > 0 ? budget : quotation > 0 ? quotation : 0;
  const stageFields = lead ? readSalesStageFieldsFromLead(lead) : { milestoneStage: "", milestoneStageCategory: "", milestoneSubStage: "" };
  const milestoneSubStage = pipelineSubStageLabel(stageFields.milestoneSubStage);
  const meetingLabel =
    isDesignRefinementMeetingLabel(rawMeetingLabel) || isDesignRefinementSchedulingSubstage(milestoneSubStage)
      ? rawMeetingLabel && isDesignRefinementMeetingLabel(rawMeetingLabel)
        ? rawMeetingLabel
        : DESIGN_REFINEMENT_REVISIT_SUBSTAGE
      : rawMeetingLabel;
  const meetingLevel = meetingLevelLabel(meetingLabel, sourceCode);
  const milestoneBlob = `${stageFields.milestoneStage} ${stageFields.milestoneStageCategory}`.toLowerCase();
  const experienceOrDesign = milestoneBlob.includes("experience") || milestoneBlob.includes("design");
  const offset = meetingOffset(when.date);
  const endMin = when.startMin + durationMin;
  const timePassed = indiaWallUtcMs(when.date, endMin) < Date.now();
  const stillBooked = milestoneSubStage === "Meeting Scheduled" || milestoneSubStage.startsWith("Meeting Rescheduled");
  const needsOutcome = timePassed && stillBooked && experienceOrDesign;
  let status = statusFrom(row, when.date, when.startMin, endMin);
  if (milestoneSubStage === "Meeting Cancelled" || milestoneSubStage === "Meeting Cancelled/Paused") {
    status = "CANCELLED";
  }
  const appointmentId = readNumber(row, "id", "Id", "appointmentId");
  return {
    id: appointmentId ?? index + 1,
    order: index + 1,
    customer,
    initials: initialsOf(customer),
    avatarTone: AVATAR_TONES[index % AVATAR_TONES.length]!,
    intent: "WARM",
    quoteNo: quoteId,
    quoteCode: "",
    phone: lead ? leadPhone(lead) : "",
    customerEmail:
      readString(row, "customerEmail", "customer_email", "email") ||
      readString((lead ?? {}) as Record<string, unknown>, "email"),
    assignee: assignee || "Unassigned",
    assigneeRole: "",
    designerEmail,
    meetingType: typeLabel,
    meetingTypeCode: code,
    meetingLabel: meetingLabel || (sourceCode === "CRM" ? "quote_meeting" : ""),
    meetingLevel,
    whenLabel: formatMeetingWhen(offset, when.startMin),
    whenNote: "",
    bucket: bucketFor(status, offset),
    dayOffset: offset,
    location: typeLabel,
    locationTone: code ? locationTone(code) : "blue",
    status,
    value,
    budget,
    quoteValue: quotation > 0 ? quotation : 0,
    valueSource,
    date: when.date,
    startMin: when.startMin,
    durationMin,
    appointmentId,
    leadId,
    leadType: leadTypeLabel(
      readString(row, "leadType", "LeadType", "lead_type"),
      lead?.leadType || "",
    ),
    leadTypeCode: leadTypeCodeOf(readString(row, "leadType", "LeadType", "lead_type"), lead?.leadType || ""),
    appointmentSource,
    sourceCode,
    salesName,
    assignedSalesName,
    salesEmail,
    scheduledAt,
    scheduledAtMs: scheduledAtMs > 0 ? scheduledAtMs : undefined,
    scheduledBy,
    googleSyncStatus: readString(row, "googleSyncStatus", "googleSync", "syncStatus") || "—",
    googleSyncMessage: readString(row, "googleSyncMessage", "google_sync_message"),
    googleHtmlLink: readString(row, "googleHtmlLink", "google_html_link"),
    quoteSent,
    quoteSentAt: formatStamp(quoteSentFields?.quoteSentAt || quoteSentFields?.lastQuoteSentAt || ""),
    milestoneStage: stageFields.milestoneStage || stageFields.milestoneStageCategory || "—",
    milestoneSubStage: milestoneSubStage || "—",
    needsOutcome,
  };
}

function buildBoard(
  rows: Record<string, unknown>[],
  leads: Map<string, ApiLead>,
  quotes: Map<string, number>,
): MeetingRecord[] {
  return rows
    .map((row, index) => toRecord(row, index, leads, quotes))
    .filter((row): row is MeetingRecord => row !== null);
}

function cancelledLeadRecord(lead: ApiLead, index: number, quotes: Map<string, number>): MeetingRecord | null {
  const whenRaw = readString(lead as Record<string, unknown>, "meetingDate", "meeting_date");
  const when = parseWhen(whenRaw) ?? { date: meetingIso(startOfMeetingBoardToday()), startMin: 11 * 60 };
  const record = toRecord(
    {
      customerName: leadName(lead),
      leadId: lead.id,
      leadType: lead.leadType,
      meetingDate: whenRaw || when.date,
      startTime: whenRaw,
      description: "Meeting cancelled",
      status: "CANCELLED",
    },
    index,
    new Map([[String(lead.id ?? ""), lead]]),
    quotes,
  );
  if (!record) return null;
  return { ...record, id: Number(lead.id) || index + 1, appointmentId: undefined, status: "CANCELLED" };
}

/** One board built from appointments plus lead milestone, quote-sent, and cancelled leads. */
export function assembleMeetingBoard(
  appointments: Record<string, unknown>[],
  leads: Map<string, ApiLead>,
  quotes: Map<string, number>,
  cancelledLeads: ApiLead[] = [],
): MeetingRecord[] {
  const meetings = buildBoard(appointments, leads, quotes);
  const seen = new Set(meetings.map((row) => (row.leadId != null ? String(row.leadId) : "")));
  const extras = cancelledLeads
    .filter((lead) => {
      const id = String(lead.id ?? "").trim();
      return id && !meetings.some((row) => String(row.leadId ?? "") === id && row.status === "CANCELLED");
    })
    .map((lead, index) => cancelledLeadRecord(lead, index, quotes))
    .filter((row): row is MeetingRecord => row !== null && !seen.has(String(row.leadId ?? "")));
  return sortMeetingsForList([...meetings, ...extras]).map((row, index) => ({ ...row, order: index + 1 }));
}

/**
 * Same leads as the Sales Admin Quote Sent tile (primary-source rows, won and lost).
 * A lead that already has a meeting keeps that meeting. The rest still appear as a row.
 */
export function quoteSentLeadRows(
  leads: ApiLead[],
  meetings: MeetingRecord[],
  quotes: Map<string, number>,
): MeetingRecord[] {
  const pool = salesInsightCountLeads(leads).filter((lead) => isQuoteSentLead(lead));
  const latest = new Map<string, MeetingRecord>();
  for (const row of meetings) {
    const id = row.leadId == null ? "" : String(row.leadId);
    if (!id) continue;
    const prev = latest.get(id);
    if (!prev || row.date > prev.date || (row.date === prev.date && row.startMin >= prev.startMin)) {
      latest.set(id, row);
    }
  }
  const rows: MeetingRecord[] = [];
  pool.forEach((lead, index) => {
    const id = String(lead.id ?? "").trim();
    if (!id) return;
    const existing = latest.get(id);
    if (existing) {
      rows.push({ ...existing, quoteSent: true });
      return;
    }
    const stamp = extractQuoteSentFields(lead as Record<string, unknown>);
    const when = stamp.lastQuoteSentAt || stamp.quoteSentAt || "";
    const created = toRecord(
      {
        customerName: leadName(lead),
        leadId: lead.id,
        leadType: lead.leadType,
        startTime: when || meetingIso(startOfMeetingBoardToday()),
        description: "Quote sent",
      },
      index,
      new Map([[id, lead]]),
      quotes,
    );
    if (created) {
      const sub = created.milestoneSubStage;
      const status =
        sub === "Meeting Successful"
          ? "COMPLETED"
          : sub === "Meeting Scheduled"
            ? "SCHEDULED"
            : sub?.startsWith("Meeting Rescheduled")
              ? "RESCHEDULED"
              : sub === "Meeting Cancelled" || sub === "Meeting Cancelled/Paused"
                ? "CANCELLED"
                : created.status;
      rows.push({ ...created, quoteSent: true, appointmentId: undefined, status });
    }
  });
  return sortMeetingsForList(rows).map((row, index) => ({ ...row, order: index + 1 }));
}

export type MeetingBoardQuery = {
  from?: string;
  to?: string;
  /** Explicit "All dates" — do not auto-scope to this month. */
  allDates?: boolean;
  designerNames?: string[];
  salesNames?: string[];
  branches?: string[];
  progress?: MeetingProgress[];
  /** Repeatable Hub filter: PRE10 / DRR. List only — Hub ignores this on summary cards. */
  meetingKinds?: Array<"PRE10" | "DRR">;
  /** Customer / phone / email / designer / sales. Hub ignores this on summary cards. */
  search?: string;
  /** Notify deep-link: load this appointment (ignores date window). */
  appointmentId?: number;
  page?: number;
  pageSize?: number;
};

/** Hub board `summary` — full-window card counts (not page-1 invent). */
export type MeetingBoardSummary = {
  from?: string;
  to?: string;
  pre10Successful: number;
  pre10SuccessfulTest?: number;
  pre10SuccessfulAll?: number;
  drrSuccessful: number;
  scheduled: number;
  cancelled: number;
  successfulDateBasis?: string;
  scheduleDateBasis?: string;
  countBasis?: string;
};

export type MeetingBoardPayload = {
  meetings: MeetingRecord[];
  quoteSentMeetings: MeetingRecord[];
  total: number;
  page: number;
  pageSize: number;
  summary?: MeetingBoardSummary | null;
};

export function normalizeMeetingBoardSummary(raw: unknown): MeetingBoardSummary | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const num = (value: unknown) => {
    const n = typeof value === "number" ? value : Number(value);
    return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
  };
  const text = (value: unknown) => {
    const s = typeof value === "string" ? value.trim() : "";
    return s || undefined;
  };
  return {
    from: text(o.from),
    to: text(o.to),
    pre10Successful: num(o.pre10Successful ?? o.pre10_successful),
    pre10SuccessfulTest: num(o.pre10SuccessfulTest ?? o.pre10_successful_test),
    pre10SuccessfulAll: num(o.pre10SuccessfulAll ?? o.pre10_successful_all),
    drrSuccessful: num(o.drrSuccessful ?? o.drr_successful),
    scheduled: num(o.scheduled),
    cancelled: num(o.cancelled),
    successfulDateBasis: text(
      o.successfulDateBasis ?? o.successful_date_basis,
    ),
    scheduleDateBasis: text(o.scheduleDateBasis ?? o.schedule_date_basis),
    countBasis: text(o.countBasis ?? o.count_basis),
  };
}

function readFlag(row: Record<string, unknown>, ...keys: string[]): boolean | undefined {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(row, key)) continue;
    const value = row[key];
    if (typeof value === "boolean") return value;
    if (typeof value === "number" && Number.isFinite(value)) return value !== 0;
    if (typeof value === "string") {
      const text = value.trim().toLowerCase();
      if (text === "true" || text === "yes" || text === "1") return true;
      if (text === "false" || text === "no" || text === "0") return false;
    }
  }
  return undefined;
}

/** Whole rupees from a board/lead money field. Accepts numbers and ₹ / comma strings. */
function moneyToRupees(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return Math.round(value);
  if (typeof value !== "string") return 0;
  const cleaned = value.replace(/[^\d.-]/g, "").trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

function wholeRupees(row: Record<string, unknown>, ...keys: string[]): number {
  for (const key of keys) {
    if (!Object.prototype.hasOwnProperty.call(row, key)) continue;
    const amount = moneyToRupees(row[key]);
    if (amount > 0) return amount;
  }
  return 0;
}

const QUOTE_AMOUNT_KEYS = [
  "quoteAmount",
  "quote_amount",
  "quotedAmount",
  "quoted_amount",
  "quotationAmount",
  "quotation_amount",
  "quotationValue",
  "quotation_value",
  "quoteValue",
  "quote_value",
  "totalAmount",
  "grandTotal",
  "dealValue",
] as const;

function boardQuoteId(row: Record<string, unknown>, quoteLink: string): string {
  return (
    readString(row, "quoteId", "quote_id", "hubQuoteId", "hub_quote_id") ||
    extractQuoteIdFromUrl(quoteLink) ||
    ""
  );
}

const QUOTE_ENRICH_MAX_IDS = 24;
const QUOTE_ENRICH_CONCURRENCY = 4;
const QUOTE_ENRICH_TIMEOUT_MS = 4000;

async function fetchQuoteShareWithTimeout(quoteId: string): Promise<Record<string, unknown>> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fetchProlanceQuoteShare(quoteId),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("quote share timeout")), QUOTE_ENRICH_TIMEOUT_MS);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Fill quote amounts the board left at 0 when a quote id/link is already present. */
async function enrichMeetingQuoteAmounts(rows: MeetingRecord[]): Promise<MeetingRecord[]> {
  const missingIds = [
    ...new Set(
      rows
        .filter((row) => !(row.quoteValue > 0))
        .map((row) => row.quoteNo?.trim() || extractQuoteIdFromUrl(row.quoteLink ?? ""))
        .filter(Boolean),
    ),
  ].slice(0, QUOTE_ENRICH_MAX_IDS);
  if (missingIds.length === 0) return rows;

  const totals = new Map<string, number>();
  await runPool(
    missingIds,
    async (quoteId) => {
      try {
        const share = await fetchQuoteShareWithTimeout(quoteId);
        const amount = resolveQuoteAmount(extractProlanceQuoteTotalAmount(share));
        if (amount != null) totals.set(quoteId, Math.round(amount));
      } catch {
        /* keep board amount */
      }
    },
    QUOTE_ENRICH_CONCURRENCY,
  );
  if (totals.size === 0) return rows;

  return rows.map((row) => {
    if (row.quoteValue > 0) return row;
    const quoteId = row.quoteNo?.trim() || extractQuoteIdFromUrl(row.quoteLink ?? "");
    const quoteAmount = quoteId ? totals.get(quoteId) ?? 0 : 0;
    if (quoteAmount <= 0) return row;
    return {
      ...row,
      quoteNo: row.quoteNo || quoteId,
      quoteValue: quoteAmount,
      value: quoteAmount,
      valueSource: "quotation" as const,
      quoteGenerated: true,
    };
  });
}

/** Background fill for quote amounts — never block the first board paint. */
export async function enrichMeetingBoardQuotes(payload: MeetingBoardPayload): Promise<MeetingBoardPayload> {
  const [meetings, quoteSentMeetings] = await Promise.all([
    enrichMeetingQuoteAmounts(payload.meetings),
    enrichMeetingQuoteAmounts(payload.quoteSentMeetings),
  ]);
  return { ...payload, meetings, quoteSentMeetings };
}

function asRecordList(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
}

function mapBoardRow(row: Record<string, unknown>, index: number, quoteLead: boolean): MeetingRecord | null {
  const startRaw = readString(row, "startTime", "StartTime", "start_time");
  const sentRaw = readString(row, "quoteSentAt", "quote_sent_at");
  const when = parseWhen(startRaw) ?? (quoteLead ? parseWhen(sentRaw) : null);
  if (!when && !quoteLead) return null;
  const date = when?.date ?? "";
  const startMin = when?.startMin ?? 0;
  const end = parseWhen(readString(row, "endTime", "EndTime", "end_time"));
  const hasSlotEnd = Boolean(end && when && end.date === when.date && end.startMin > when.startMin);
  const durationMin = hasSlotEnd && end && when ? end.startMin - when.startMin : 90;
  const leadId = leadIdFrom(row);
  const rawType = readString(row, "meetingType", "MeetingType", "meeting_type");
  const code = rawType ? meetingTypeCode(rawType) : undefined;
  const typeLabel = rawType && code ? meetingTypeDisplay(code) : quoteLead ? "—" : "—";
  const customer = customerFrom(row) || (leadId != null ? `Lead ${leadId}` : "Lead");
  const assignee = readString(row, "designerName", "DesignerName", "designer_name");
  const salesName = readString(row, "salesName", "salesUserName", "sales_name");
  const assignedSalesName = readString(row, "assignedSalesName", "assigned_sales_name");
  const sourceRaw = readString(row, "source", "Source");
  const sourceCode = sourceRaw ? sourceCodeOf(sourceRaw) : "CRM";
  const meetingLabel = readString(row, "meetingLabel", "meeting_label");
  const createdAtRaw = readString(row, "createdAt", "CreatedAt", "created_at");
  const updatedAtRaw = readString(row, "updatedAt", "UpdatedAt", "updated_at");
  const scheduledAtMs = Math.max(Date.parse(updatedAtRaw) || 0, Date.parse(createdAtRaw) || 0, Date.parse(sentRaw) || 0);
  const quoteLinkRaw = readString(row, "quoteLink", "quote_link");
  const quoteId = boardQuoteId(row, quoteLinkRaw);
  const quoteAmount = wholeRupees(row, ...QUOTE_AMOUNT_KEYS);
  const budget = wholeRupees(row, "budget", "leadBudget", "lead_budget", "budgetRange");
  const quoteFollow = readFlag(row, "quoteFollow", "quote_follow") === true;
  const quoteGenerated =
    readFlag(row, "quoteGenerated", "quote_generated") === true ||
    Boolean(quoteId) ||
    Boolean(quoteLinkRaw) ||
    quoteAmount > 0;
  const quoteLink = quoteGenerated ? quoteLinkRaw : "";
  const quoteSent = quoteFollow || readFlag(row, "quoteSent", "quote_sent") === true || quoteLead;
  const flaggedSuccessful =
    quoteLead ? undefined : readFlag(row, "meetingSuccessful", "meeting_successful") === true;
  const meetingSuccessfulAt = readString(row, "meetingSuccessfulAt", "meeting_successful_at");
  const meetingSuccessfulSource = readString(
    row,
    "meetingSuccessfulSource",
    "meeting_successful_source",
  );
  const progressLabel = readString(row, "progressLabel", "progress_label");
  const apiProgress = boardProgress(row);
  const progressLooksSuccessful = apiProgress
    ? isMeetingSuccessfulProgress(apiProgress)
    : false;
  // Prefer Hub flag OR successful progress — never let stale SCHEDULED progress clear the flag.
  const meetingSuccessful = quoteLead
    ? undefined
    : flaggedSuccessful === true || progressLooksSuccessful;
  const quoteDelayed = readFlag(row, "quoteDelayed", "quote_delayed") === true;
  const meetingStatus = quoteLead ? undefined : boardMeetingStatus(row);
  const cancelledAtRaw = meetingStatus === "CANCELLED" ? readString(row, "cancelledAt", "cancelled_at") : "";
  const offset = date ? meetingOffset(date) : 0;
  const endMin = startMin + durationMin;
  const nowMs = Date.now();
  const meetingStarted = Boolean(date && !quoteLead && indiaWallUtcMs(date, startMin) <= nowMs);
  const slotEnded = Boolean(date && !quoteLead && hasSlotEnd && indiaWallUtcMs(date, endMin) < nowMs);
  let status: MeetingStatus = "SCHEDULED";
  if (!quoteLead && when) status = slotProgress(date, startMin, endMin);
  // Soft-cancel: Progress must be CANCELLED even if older Hub still sends progress=SCHEDULED.
  // If Hub flagged successful but progress still SCHEDULED, promote to a successful progress code.
  const progress = quoteLead
    ? undefined
    : meetingStatus === "CANCELLED"
      ? "CANCELLED"
      : progressLooksSuccessful && apiProgress
        ? apiProgress
        : meetingSuccessful === true
          ? quoteSent
            ? "QUOTE_SENT_SUCCESSFUL"
            : "MEETING_SUCCESSFUL_QUOTE_PENDING"
          : apiProgress
            ?? (!meetingStarted
              ? "SCHEDULED"
              : slotEnded
                ? "MEETING_ABANDONED"
                : "IN_PROGRESS");
  const needsOutcome =
    !quoteLead && meetingStatus !== "CANCELLED" && progress === "MEETING_ABANDONED";
  const appointmentId = readNumber(row, "appointmentId", "id", "Id");
  const value = quoteAmount > 0 ? quoteAmount : budget;
  const leadTypeCode = leadTypeCodeOf(readString(row, "leadType", "LeadType", "lead_type"));
  const resolvedLevel = quoteLead && !meetingLabel ? "—" : meetingLevelLabel(meetingLabel, sourceCode);
  const meetingKind = quoteLead
    ? undefined
    : resolveMeetingKind({
        meetingKind: readString(row, "meetingKind", "meeting_kind"),
        meetingLabel,
        meetingLevel: resolvedLevel,
        milestoneSubStage: readString(row, "milestoneSubStage", "milestone_sub_stage"),
      });
  const groupKeyRaw = readString(row, "groupKey", "group_key");
  const groupKey =
    groupKeyRaw ||
    (leadId != null && meetingKind
      ? `${(leadTypeCode || "lead").toLowerCase()}|${leadId}|${meetingKind}`
      : undefined);
  const historyCountRaw = readNumber(row, "historyCount", "history_count");
  return {
    id: appointmentId ?? leadId ?? index + 1,
    order: index + 1,
    customer,
    initials: initialsOf(customer),
    avatarTone: AVATAR_TONES[index % AVATAR_TONES.length]!,
    intent: "WARM",
    quoteNo: quoteId,
    quoteCode: "",
    phone: readString(row, "phone", "phoneNumber", "mobile"),
    customerEmail: readString(row, "email", "customerEmail", "customer_email"),
    assignee: assignee || "Unassigned",
    assigneeRole: "",
    designerEmail: readString(row, "designerEmail", "designer_email"),
    meetingType: typeLabel,
    meetingTypeCode: code,
    meetingKind,
    groupKey,
    historyCount:
      historyCountRaw != null && historyCountRaw > 0 ? Math.floor(historyCountRaw) : undefined,
    meetingLabel: meetingLabel || (sourceCode === "CRM" && !quoteLead ? "quote_meeting" : ""),
    meetingLevel: resolvedLevel,
    whenLabel: when ? formatMeetingWhen(offset, startMin) : "—",
    whenNote: "",
    bucket: bucketFor(status, offset),
    dayOffset: offset,
    location: typeLabel,
    locationTone: code ? locationTone(code) : "blue",
    status,
    progress,
    progressLabel:
      meetingStatus === "CANCELLED"
        ? progressLabel || "Cancelled"
        : drrProgressDisplayLabel({
            meetingKind,
            meetingLabel,
            meetingLevel: resolvedLevel,
            meetingStatus,
            progress,
          }) ||
          progressLabel ||
          undefined,
    meetingStatus,
    cancelledAt: cancelledAtRaw ? formatStamp(cancelledAtRaw) : undefined,
    value,
    budget,
    quoteValue: quoteAmount,
    valueSource: quoteAmount > 0 ? "quotation" : budget > 0 ? "budget" : "",
    date,
    startMin,
    durationMin: when ? durationMin : undefined,
    appointmentId: quoteLead ? undefined : appointmentId,
    leadId,
    leadType: leadTypeLabel(readString(row, "leadType", "LeadType", "lead_type")),
    leadTypeCode,
    appointmentSource: sourceRaw ? sourceLabel(sourceCode) : quoteLead ? "—" : "CRM",
    sourceCode,
    salesName,
    assignedSalesName,
    salesEmail: readString(row, "salesEmail", "sales_email"),
    branch: readString(row, "branch", "designerBranch", "designer_branch", "salesBranch", "sales_branch", "experienceCenter", "experience_center", "ec") || undefined,
    scheduledAt: formatStamp(createdAtRaw || sentRaw),
    scheduledAtMs: scheduledAtMs > 0 ? scheduledAtMs : undefined,
    scheduledBy: salesName
      ? `${salesName} scheduled this in CRM for ${customer}`
      : assignee
        ? `${assignee} scheduled this with ${customer}`
        : "—",
    quoteSent,
    quoteGenerated,
    quoteLink,
    quoteFollow,
    quoteSentAt: formatStamp(sentRaw),
    customerQuoteOpenCount: (() => {
      const n = Number(row.customerQuoteOpenCount ?? row.customer_quote_open_count ?? 0);
      return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
    })(),
    lastCustomerQuoteOpenAt: formatStamp(
      readString(row, "lastCustomerQuoteOpenAt", "last_customer_quote_open_at"),
    ),
    meetingSuccessful,
    meetingSuccessfulAt: meetingSuccessfulAt || undefined,
    meetingSuccessfulSource: meetingSuccessfulSource || undefined,
    quoteDelayed,
    needsOutcome,
    feedbackDesigner: quoteLead
      ? undefined
      : readString(row, "feedbackDesigner", "feedback_designer") || undefined,
    feedbackDesignerAt: quoteLead
      ? undefined
      : readString(row, "feedbackDesignerAt", "feedback_designer_at") || undefined,
    feedbackDesignerBy: quoteLead
      ? undefined
      : readString(row, "feedbackDesignerBy", "feedback_designer_by") || undefined,
  };
}

/** Map `GET /v1/meetings/board` into the meeting table. */
export function recordsFromMeetingsBoard(
  meetings: unknown,
  quoteSentLeads: unknown,
): MeetingBoardPayload {
  const mapRow = (row: Record<string, unknown>, index: number, quoteLead: boolean): MeetingRecord | null => {
    try {
      return mapBoardRow(row, index, quoteLead);
    } catch (error) {
      console.error("[meetings/board] skipped a row", error instanceof Error ? error.message : error);
      return null;
    }
  };
  const meetingRows = asRecordList(meetings)
    .map((row, index) => mapRow(row, index, false))
    .filter((row): row is MeetingRecord => row !== null);
  const quoteRows = asRecordList(quoteSentLeads)
    .map((row, index) => mapRow(row, index, true))
    .filter((row): row is MeetingRecord => row !== null);
  return {
    meetings: sortMeetingsForList(meetingRows).map((row, index) => ({ ...row, order: index + 1 })),
    quoteSentMeetings: sortMeetingsForList(quoteRows).map((row, index) => ({ ...row, order: index + 1 })),
    total: meetingRows.length,
    page: 1,
    pageSize: meetingRows.length,
    summary: null,
  };
}

/** Build board query from URL filters. Empty date preset → this calendar month. */
export function meetingBoardQueryFromSearchParams(params: URLSearchParams): MeetingBoardQuery {
  const split = (value: string | null) =>
    (value ?? "")
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
  const presetRaw = params.get("preset") ?? "";
  const allDates = presetRaw === "all";
  const dates = allDates
    ? null
    : resolveMeetingBoardDateKeys(presetRaw, params.get("dateFrom") ?? "", params.get("dateTo") ?? "");
  const query: MeetingBoardQuery = { allDates };
  if (dates?.from) query.from = dates.from;
  if (dates?.to) query.to = dates.to;
  const designers = split(params.get("designerIds"));
  const sales = split(params.get("salesIds"));
  const branches = split(params.get("branchIds"));
  if (designers.length) query.designerNames = designers;
  if (sales.length) query.salesNames = sales;
  if (branches.length) query.branches = branches;
  // Kind and progress stay on the list. Hub ignores them for summary, and sending
  // them used to reload the board and replace the full-window card counts.
  const hasAppointmentDeepLink = /^\d+$/.test((params.get("appointmentId") ?? "").trim());
  if (!hasAppointmentDeepLink) {
    const search = (params.get("q") ?? "").trim();
    if (search) query.search = search;
  }
  // When ?appointmentId= is set, skip ?q= — Hub search does not match AL-* lead identifiers.
  return query;
}

/** Hub default pageSize is 25 (upcoming-biased) — FE loads the full window for the list. */
const BOARD_HUB_PAGE_SIZE = 500;
const BOARD_HUB_MAX_PAGES = 40;

type BoardFetchJson = {
  meetings?: MeetingRecord[];
  quoteSentMeetings?: MeetingRecord[];
  total?: number;
  page?: number;
  pageSize?: number;
  summary?: unknown;
  error?: string;
};

function meetingRowDedupeKey(row: MeetingRecord): string {
  if (row.appointmentId != null) return `a:${row.appointmentId}`;
  if (row.groupKey) return `g:${row.groupKey}:${row.date}:${row.startMin}`;
  return `i:${row.id}:${row.date}:${row.startMin}`;
}

function mergeUniqueMeetings(
  existing: MeetingRecord[],
  incoming: MeetingRecord[],
): MeetingRecord[] {
  const seen = new Set(existing.map(meetingRowDedupeKey));
  const next = [...existing];
  for (const row of incoming) {
    const key = meetingRowDedupeKey(row);
    if (seen.has(key)) continue;
    seen.add(key);
    next.push(row);
  }
  return next;
}

/** How many later Hub pages to request at once. Page 1 still returns alone so the board can paint. */
const BOARD_PAGE_PARALLEL = 4;

function scopeMeetingBoardQuery(query: MeetingBoardQuery): MeetingBoardQuery {
  // Unscoped boards routinely hit the proxy timeout — default to this month unless "all" is explicit.
  if (query.allDates || query.from || query.to) return query;
  const dates = resolveMeetingBoardDateKeys("this-month");
  return {
    ...query,
    ...(dates?.from ? { from: dates.from } : {}),
    ...(dates?.to ? { to: dates.to } : {}),
  };
}

function boardPayload(
  meetings: MeetingRecord[],
  quoteSentMeetings: MeetingRecord[],
  reportedTotal: number,
  summary: MeetingBoardSummary | null,
): MeetingBoardPayload {
  const sorted = sortMeetingsForList(meetings).map((row, index) => ({
    ...row,
    order: index + 1,
  }));
  return {
    meetings: sorted,
    quoteSentMeetings: sortMeetingsForList(quoteSentMeetings).map((row, index) => ({
      ...row,
      order: index + 1,
    })),
    total: Math.max(reportedTotal, sorted.length),
    page: 1,
    pageSize: BOARD_HUB_PAGE_SIZE,
    summary,
  };
}

/**
 * The meeting page calls this one route. Joins and filters happen on the server.
 * `onUpdate` fires with page 1 first, then again as later pages arrive, so the
 * board can leave its loading state before the rest of the month is downloaded.
 */
export async function loadMeetingBoard(
  query: MeetingBoardQuery = {},
  options?: { onUpdate?: (partial: MeetingBoardPayload) => void },
): Promise<MeetingBoardPayload> {
  const scoped = scopeMeetingBoardQuery(query);
  // UI Rows/pageSize is client-only — always ask Hub for a large page and walk all pages.
  const hubPageSize = BOARD_HUB_PAGE_SIZE;

  const buildParams = (page: number) => {
    const params = new URLSearchParams();
    if (typeof window !== "undefined") {
      const role = window.localStorage.getItem(CRM_ROLE_STORAGE_KEY)?.trim() ?? "";
      const username = window.localStorage.getItem(CRM_LOGIN_USERNAME_KEY)?.trim() ?? "";
      if (role) params.set("role", role);
      if (username) params.set("username", username);
    }
    if (scoped.from) params.set("from", scoped.from);
    if (scoped.to) params.set("to", scoped.to);
    for (const name of scoped.designerNames ?? []) params.append("designerName", name);
    for (const name of scoped.salesNames ?? []) params.append("salesName", name);
    for (const branch of scoped.branches ?? []) params.append("branch", branch);
    for (const progress of scoped.progress ?? []) params.append("progress", progress);
    for (const kind of scoped.meetingKinds ?? []) params.append("meetingKind", kind);
    if (scoped.search) params.set("search", scoped.search);
    if (scoped.appointmentId != null && scoped.appointmentId > 0) {
      params.set("appointmentId", String(scoped.appointmentId));
    }
    params.set("page", String(page));
    params.set("pageSize", String(hubPageSize));
    return params;
  };

  const fetchPage = async (page: number): Promise<BoardFetchJson> => {
    const search = buildParams(page).toString();
    const res = await fetch(`/api/crm/meeting-management?${search}`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders({ Accept: "application/json" }),
    });
    const json = (await res.json().catch(() => ({}))) as BoardFetchJson;
    if (!res.ok) throw new Error(json.error || "Could not load meetings.");
    return json;
  };

  // Page through Hub until the full from/to window is loaded (not just first 25 upcoming).
  // Hub may ignore requested pageSize and cap at 25 — use the returned page size to walk pages.
  const first = await fetchPage(1);
  let meetings = Array.isArray(first.meetings) ? first.meetings : [];
  let quoteSentMeetings = Array.isArray(first.quoteSentMeetings)
    ? first.quoteSentMeetings
    : [];
  const summary = normalizeMeetingBoardSummary(first.summary);
  let reportedTotal =
    typeof first.total === "number" && Number.isFinite(first.total)
      ? first.total
      : meetings.length;
  let lastBatchSize = meetings.length;
  let page = 1;
  const serverPageSize =
    typeof first.pageSize === "number" && first.pageSize > 0
      ? first.pageSize
      : lastBatchSize > 0
        ? lastBatchSize
        : hubPageSize;

  const publish = () => {
    options?.onUpdate?.(boardPayload(meetings, quoteSentMeetings, reportedTotal, summary));
  };
  publish();

  // Walk until a short page. Do not trust Hub `total` alone — it can equal the
  // first page size (25) even when more month rows exist on later pages.
  // Later pages go out together so the rest of the month is not one-by-one.
  while (page < BOARD_HUB_MAX_PAGES && lastBatchSize >= serverPageSize) {
    const pageNumbers: number[] = [];
    for (let i = 0; i < BOARD_PAGE_PARALLEL && page + 1 + i <= BOARD_HUB_MAX_PAGES; i += 1) {
      pageNumbers.push(page + 1 + i);
    }
    if (pageNumbers.length === 0) break;
    const results = await Promise.all(pageNumbers.map((pageNumber) => fetchPage(pageNumber)));
    let stop = false;
    for (const next of results) {
      page += 1;
      const batch = Array.isArray(next.meetings) ? next.meetings : [];
      lastBatchSize = batch.length;
      if (batch.length === 0) {
        stop = true;
        break;
      }
      const before = meetings.length;
      meetings = mergeUniqueMeetings(meetings, batch);
      quoteSentMeetings = mergeUniqueMeetings(
        quoteSentMeetings,
        Array.isArray(next.quoteSentMeetings) ? next.quoteSentMeetings : [],
      );
      if (typeof next.total === "number" && Number.isFinite(next.total)) {
        reportedTotal = Math.max(reportedTotal, next.total);
      }
      if (meetings.length === before || lastBatchSize < serverPageSize) {
        stop = true;
        break;
      }
    }
    publish();
    if (stop) break;
  }

  return boardPayload(meetings, quoteSentMeetings, reportedTotal, summary);
}

/** Bell deep-link: fetch one row when it is outside the loaded board window. */
export async function resolveMeetingRecordByAppointmentId(
  appointmentId: number,
): Promise<MeetingRecord | null> {
  if (!Number.isFinite(appointmentId) || appointmentId <= 0) return null;
  const data = await loadMeetingBoard({
    allDates: true,
    appointmentId,
    page: 1,
    pageSize: 10,
  });
  const pool = [...data.meetings, ...data.quoteSentMeetings];
  return (
    pool.find((row) => {
      const aid = row.appointmentId ?? row.id;
      return aid != null && Number(aid) === appointmentId;
    }) ?? null
  );
}

export type MeetingActivityAction = "SCHEDULED" | "RESCHEDULED" | "CANCELLED" | "FEEDBACK";

export type MeetingActivity = {
  activityId: number;
  action: MeetingActivityAction | string;
  actionLabel: string;
  performedBy: string;
  performedByName: string;
  performedById?: number;
  performedAt: string;
  meetingAt: string;
  previousMeetingAt: string;
  designerName: string;
  previousDesignerName: string;
  meetingType: string;
  customerName: string;
  details: string;
  feedbackDesigner?: string;
  previousFeedbackDesigner?: string;
};

function activityText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export type MeetingLeadAttemptsPayload = {
  leadId: number;
  leadType: string;
  meetingKind: MeetingKind;
  groupKey: string;
  latest: MeetingRecord | null;
  history: MeetingRecord[];
  attempts: MeetingRecord[];
};

/** Latest + older attempts for one lead+kind group (`GET /v1/meetings/lead-attempts`). */
export async function loadMeetingLeadAttempts(args: {
  leadId: number;
  leadType: string;
  meetingKind: MeetingKind | string;
}): Promise<MeetingLeadAttemptsPayload> {
  const params = new URLSearchParams({
    leadId: String(args.leadId),
    leadType: args.leadType.trim(),
    meetingKind: String(args.meetingKind).trim().toUpperCase(),
  });
  const res = await fetch(`/api/crm/meeting-management/lead-attempts?${params}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    leadId?: number;
    leadType?: string;
    meetingKind?: string;
    groupKey?: string;
    latest?: unknown;
    history?: unknown;
    attempts?: unknown;
    error?: string;
  };
  if (!res.ok) throw new Error(json.error || "Could not load meeting attempts.");
  const mapAttempt = (value: unknown, index: number): MeetingRecord | null => {
    if (!value || typeof value !== "object") return null;
    try {
      return mapBoardRow(value as Record<string, unknown>, index, false);
    } catch {
      return null;
    }
  };
  const latest = mapAttempt(json.latest, 0);
  const history = asRecordList(json.history)
    .map((row, index) => mapAttempt(row, index + 1))
    .filter((row): row is MeetingRecord => row !== null);
  const attemptsRaw = asRecordList(json.attempts)
    .map((row, index) => mapAttempt(row, index))
    .filter((row): row is MeetingRecord => row !== null);
  const attempts =
    attemptsRaw.length > 0
      ? attemptsRaw
      : latest
        ? [latest, ...history]
        : history;
  const meetingKind = resolveMeetingKind({
    meetingKind: json.meetingKind,
    meetingLabel: latest?.meetingLabel,
  });
  return {
    leadId: Number(json.leadId) || args.leadId,
    leadType: typeof json.leadType === "string" && json.leadType.trim() ? json.leadType.trim() : args.leadType,
    meetingKind,
    groupKey:
      (typeof json.groupKey === "string" && json.groupKey.trim()) ||
      latest?.groupKey ||
      `${args.leadType}|${args.leadId}|${meetingKind}`,
    latest,
    history: history.length > 0 ? history : attempts.slice(1),
    attempts,
  };
}

/** Newest-first meeting rows: scheduled, rescheduled, cancelled. */
export async function loadMeetingActivityHistory(leadId: number, leadType: string): Promise<MeetingActivity[]> {
  const params = new URLSearchParams({
    leadId: String(leadId),
    leadType: leadType.trim(),
  });
  const res = await fetch(`/api/crm/meeting-management/activity-history?${params}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const json = (await res.json().catch(() => ({}))) as {
    activities?: unknown[];
    error?: string;
  };
  if (!res.ok) throw new Error(json.error || "Could not load activity history.");
  const rows = Array.isArray(json.activities) ? json.activities : [];
  return rows
    .filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object")
    .map((row) => ({
      activityId: Number(row.activityId) || 0,
      action: activityText(row.action).toUpperCase() || "SCHEDULED",
      actionLabel: activityText(row.actionLabel),
      performedBy: activityText(row.performedBy),
      performedByName: activityText(row.performedByName),
      performedById: Number.isFinite(Number(row.performedById)) ? Number(row.performedById) : undefined,
      performedAt: activityText(row.performedAt),
      meetingAt: activityText(row.meetingAt),
      previousMeetingAt: activityText(row.previousMeetingAt),
      designerName: activityText(row.designerName),
      previousDesignerName: activityText(row.previousDesignerName),
      meetingType: activityText(row.meetingType),
      customerName: activityText(row.customerName),
      details: activityText(row.details),
      feedbackDesigner: activityText(row.feedbackDesigner) || undefined,
      previousFeedbackDesigner: activityText(row.previousFeedbackDesigner) || undefined,
    }));
}
