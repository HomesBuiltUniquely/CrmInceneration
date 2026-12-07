/** CRM `/v1/leads/filter` + merged list helpers (Project-ERP contract). */

import { computeMilestoneProgress, normalizeStageKey } from "@/lib/milestone-progress";
import {
  isClosedWonCustomerSubstage,
  isClosedWonPathCategory,
} from "@/lib/milestone-substage-map";
import {
  getLeadDisplayName,
  getLeadDisplaySource,
} from "@/lib/lead-display";
import {
  formatReinquirySourcesLabel,
  isCrmLeadReinquiry,
} from "@/lib/lead-source-utils";

import { isIvrCallLeadSource, isIvrLeadTypeKey } from "@/lib/ivr-lead-source";
import {
  formatPresalesListStatusLabel,
  getListDisplayMilestone,
  isPresalesHandedOffReadOnly,
  PRESALES_PIPELINE_STAGE_ORDER,
  presalesTopLevelStage,
  shouldUsePresalesListDisplay,
  usePresalesListDisplayForWorkspace,
} from "@/lib/presales-milestone";
import type { CrmWorkspace } from "@/lib/crm-workspace";
import { readLeadCreatedAtRaw } from "@/lib/lead-follow-up-insights";
import {
  formatFollowUpDueDateLabel,
  parseFollowUpTimestampMs,
  resolveEffectiveFollowUpDateRaw,
} from "@/lib/follow-up-date";
import { extractQuoteSentFields } from "@/lib/quote-sent-info";

export const CRM_LEAD_TYPES = [
  "formlead",
  "glead",
  "mlead",
  "addlead",
  "quikrlead",
  "ivrlead",
  "websitelead",
  "walkinlead",
  "whatsapplead",
] as const;

export type CrmLeadType = (typeof CRM_LEAD_TYPES)[number];

export type LeadSourceCounts = Record<"all" | CrmLeadType, number>;

export type LeadSummaryTotals = {
  lead: number;
  opportunity: number;
};

export type SpringPage<T> = {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
  /** Unique customers (primary-source phone dedupe) when list API provides it. */
  uniquePrimaryTotal?: number;
  /** Hub row count when it differs from `totalElements` (pagination basis). */
  totalRowCount?: number;
  sourceCounts?: LeadSourceCounts;
  summaryTotals?: LeadSummaryTotals;
  /** Journey phase histogram (same inventory as summaryTotals / Total Leads). */
  milestoneCounts?: Record<string, number>;
  /** SUPER_ADMIN cross-pool search: per-pool match counts (not deduped across pools). */
  salesSearchTotal?: number;
  presalesSearchTotal?: number;
  /** Present when mergeAll could not load one or more lead types (e.g. Hub 403). */
  accessDeniedLeadTypes?: CrmLeadType[];
  /** Dedicated walk-in / WhatsApp list when Hub resource is missing. */
  apiUnavailable?: boolean;
  message?: string;
};

/** Minimal lead fields from backend; extend as entity stabilizes. */
export type ApiLead = {
  id?: number | string;
  /** Filter API often includes which source bucket this row came from */
  leadType?: string;
  leadSource?: string;
  LeadSource?: string;
  name?: string;
  fullName?: string;
  customerName?: string;
  dynamicFields?: Record<string, unknown>;
  companyName?: string;
  email?: string;
  phone?: string;
  phoneNumber?: string;
  mobile?: string;
  mobileNumber?: string;
  customerId?: string | number;
  assignee?: string | { name?: string; fullName?: string };
  salesOwner?: string | { name?: string; fullName?: string };
  updatedAt?: string;
  createdAt?: string;
  createdDate?: string;
  leadDate?: string;
  createdOn?: string;
  firstCallAt?: string | null;
  verified?: boolean | null;
  /** Property pincode — WhatsApp may set this on inbound and auto-verify. */
  propertyPin?: string | null;
  propertyPincode?: string | null;
  pincode?: string | null;
  pinCode?: string | null;
  /**
   * Backend truth for New CRM list/detail and `verificationStatus=verified` filters.
   * Optional: `presalesTrackingReadOnly` (when API sends it) — detail UX only; does not redefine “verified”.
   */
  verificationStatus?: string | null;
  presalesTrackingReadOnly?: boolean | null;
  /** Next follow-up (string in API; parse client-side for “today” / overdue). */
  followUpDate?: string | null;
  meetingDate?: string | null;
  assignedAt?: string | null;
  additionalLeadSources?: string | string[] | null;
  lastInboundMessage?: string | null;
  msgUuid?: string | null;
  msg91CustomerNumber?: string | null;
  msg91IntegratedNumber?: string | null;
  msg91Direction?: string | null;
  msg91ContentType?: string | null;
  msg91EventType?: string | null;
  inboundPayloadJson?: string | null;
  previousAssignee?: string | null;
  presalesMilestoneStage?: string | null;
  presalesMilestoneCategory?: string | null;
  presalesMilestoneSubStage?: string | null;
  /** Hub admin pool rows: assignee's CRM role (SALES_EXECUTIVE, PRESALES_EXECUTIVE, …). */
  assigneeRole?: string | null;
  /** Hub `quote_sent_info` JSON + flat aliases (Quote Sent tile source of truth). */
  quoteSentInfo?: import("@/lib/quote-sent-info").QuoteSentInfo | null;
  quoteSentToCustomer?: boolean | null;
  quoteSentAt?: string | null;
  quoteSentBy?: string | null;
  quoteSentCount?: number | null;
  lastQuoteSentAt?: string | null;
  lastQuoteSentBy?: string | null;
  quoteId?: string | null;
  quoteLink?: string | null;
  quoteURL?: string | null;
  proposalLink?: string | null;
  stage?: {
    milestoneStage?: string | null;
    milestoneStageCategory?: string | null;
    milestoneSubStage?: string | null;
    presalesMilestoneStage?: string | null;
    presalesMilestoneCategory?: string | null;
    presalesMilestoneSubStage?: string | null;
    stage?: string | null;
    substage?: { substage?: string | null } | null;
  } | null;
};

export type LeadRowModel = {
  id: string;
  /** Required for detail URL `/Leads/[leadType]/[id]` */
  leadType: CrmLeadType;
  enquiryDate: string;
  name: string;
  company: string;
  statusLabel?: string;
  leadSource?: string;
  verificationTag?: "verified" | "unverified";
  reinquiry?: boolean;
  /** Parsed `additionalLeadSources` for re-inquiry tooltip. */
  reinquirySources?: string;
  callDelayed?: boolean;
  /** Any LOST-path row — light red row styling in the table. */
  lostPathHighlight?: boolean;
  /** Quote Sent insight: lost-path rows shown at end with red highlight + Lost Quote tag. */
  lostQuoteHighlight?: boolean;
  journey: {
    stage: string;
    progressLabel: string;
    progressPct: number;
    status?: { label: string; tone: "critical" | "intervention" };
  };
  owner: { name: string };
  engagement: { time: string; action: string; tone?: "ok" | "late" };
  dueDate: { label: string; detail: string; tone: "today" | "tomorrow" | "yesterday" | "overdue" | "default" };
  actionIcon?: "bolt" | "alert";
  /** Orange = presales pipeline, blue = sales pipeline (list journey column). */
  pipelineBadge?: "presales" | "sales";
  handedOffReadOnly?: boolean;
  /** Recovery pool list: last known assignee for transfer reason / OWNER subline. */
  recoveryLastAssignee?: string | null;
  recoveryPoolStatus?: string;
};

function pickLeadScalar(lead: ApiLead, keys: string[]): unknown {
  const r = lead as Record<string, unknown>;
  for (const k of keys) {
    if (!(k in r)) continue;
    const v = r[k];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  const df = lead.dynamicFields;
  if (df && typeof df === "object" && !Array.isArray(df)) {
    const d = df as Record<string, unknown>;
    for (const k of keys) {
      if (!(k in d)) continue;
      const v = d[k];
      if (v !== undefined && v !== null && v !== "") return v;
    }
  }
  return undefined;
}

/** Best timestamp for list sort + "Updated" column (Hub field names vary by lead type). */
export function readLeadUpdatedAtRaw(lead: ApiLead): string {
  const fromScalar = String(
    pickLeadScalar(lead, [
      "updatedAt",
      "updated_at",
      "updatedOn",
      "updated_on",
      "modifiedAt",
      "modified_at",
      "lastModified",
      "last_modified",
      "lastUpdated",
      "last_updated",
    ]) ?? "",
  ).trim();
  if (fromScalar) return fromScalar;
  return readLeadCreatedAtRaw(lead);
}

function parseLeadTimestampMs(raw: string | null | undefined): number {
  const ms = parseFollowUpTimestampMs(raw);
  return ms ?? 0;
}

/**
 * Newest-first list ordering for dashboards (SE / SM / SA / Admin / Super Admin).
 * Uses max(updated, created, assigned) so:
 * - reinquiries that bump `updatedAt` rise to the top
 * - new creates that only have `createdAt` (or space-separated Hub datetimes) still sort correctly
 * - rows with no parseable stamp surface at the top of the inbox instead of sinking to 0
 */
export function parseLeadSortTimestamp(lead: ApiLead): number {
  const updatedMs = parseLeadTimestampMs(
    String(
      pickLeadScalar(lead, [
        "updatedAt",
        "updated_at",
        "updatedOn",
        "updated_on",
        "modifiedAt",
        "modified_at",
        "lastModified",
        "last_modified",
        "lastUpdated",
        "last_updated",
      ]) ?? "",
    ).trim(),
  );
  const createdMs = parseLeadTimestampMs(readLeadCreatedAtRaw(lead));
  const assignedMs = parseLeadTimestampMs(
    String(
      pickLeadScalar(lead, ["assignedAt", "assigned_at", "assignedOn", "assigned_on"]) ?? "",
    ).trim(),
  );
  // Re-inquiry often resets follow-up to latest enquiry + 2h even when Hub leaves
  // a stale `updatedAt`. Infer enquiry ≈ followUp − 2h, but only when that lookback
  // is recent (not a long-term manual follow-up floating the row).
  let reinquiryTouchMs = 0;
  if (hasReinquiry(lead)) {
    const followUpMs = parseLeadTimestampMs(
      String(
        pickLeadScalar(lead, [
          "followUpDate",
          "nextFollowUp",
          "follow_up_date",
          "FollowUpDate",
        ]) ?? "",
      ).trim(),
    );
    if (followUpMs > 0) {
      const estimatedEnquiryMs = followUpMs - 2 * 60 * 60 * 1000;
      const now = Date.now();
      if (
        estimatedEnquiryMs > Math.max(updatedMs, createdMs, assignedMs) &&
        estimatedEnquiryMs <= now + 60_000 &&
        estimatedEnquiryMs >= now - 7 * 24 * 60 * 60 * 1000
      ) {
        reinquiryTouchMs = estimatedEnquiryMs;
      }
    }
  }
  const best = Math.max(updatedMs, createdMs, assignedMs, reinquiryTouchMs);
  if (best > 0) return best;
  // New / freshly synced rows with missing stamps must still appear at the top.
  return Date.now();
}

export function normalizeLeadSortFields(lead: ApiLead): ApiLead {
  const updatedAt = readLeadUpdatedAtRaw(lead);
  const qs = extractQuoteSentFields(lead as Record<string, unknown>);
  const withQuote: ApiLead = {
    ...lead,
    quoteSentInfo: qs.quoteSentInfo ?? lead.quoteSentInfo ?? null,
    quoteSentToCustomer: qs.quoteSentToCustomer || Boolean(lead.quoteSentToCustomer),
    quoteSentAt: qs.quoteSentAt ?? lead.quoteSentAt ?? null,
    quoteSentBy: qs.quoteSentBy ?? lead.quoteSentBy ?? null,
    quoteSentCount: qs.quoteSentCount || lead.quoteSentCount || 0,
    lastQuoteSentAt: qs.lastQuoteSentAt ?? lead.lastQuoteSentAt ?? null,
    lastQuoteSentBy: qs.lastQuoteSentBy ?? lead.lastQuoteSentBy ?? null,
    quoteId: qs.quoteId ?? lead.quoteId ?? null,
  };
  if (!updatedAt) return withQuote;
  return { ...withQuote, updatedAt };
}

function normalizeVerificationTag(lead: ApiLead): "verified" | "unverified" | undefined {
  const rawVs = pickLeadScalar(lead, [
    "verificationStatus",
    "verification_status",
    "verifyStatus",
    "leadVerificationStatus",
  ]);
  const vs = String(rawVs ?? lead.verificationStatus ?? "").trim().toLowerCase();
  if (
    vs === "verified" ||
    vs === "true" ||
    vs === "1" ||
    vs === "yes" ||
    vs === "complete" ||
    vs === "done"
  ) {
    return "verified";
  }
  if (vs === "unverified" || vs === "false" || vs === "0" || vs === "no" || vs === "pending") {
    return "unverified";
  }

  const boolKeys = ["verified", "isVerified", "is_verified", "leadVerified", "presalesVerified"];
  for (const k of boolKeys) {
    const v = pickLeadScalar(lead, [k]);
    if (typeof v === "boolean") return v ? "verified" : "unverified";
    if (typeof v === "string") {
      const s = v.trim().toLowerCase();
      if (s === "true" || s === "yes" || s === "1" || s === "verified") return "verified";
      if (s === "false" || s === "no" || s === "0" || s === "unverified") return "unverified";
    }
    if (typeof v === "number") {
      if (v === 1) return "verified";
      if (v === 0) return "unverified";
    }
  }
  if (typeof lead.verified === "boolean") return lead.verified ? "verified" : "unverified";
  return undefined;
}

/**
 * Whether this lead counts as verified — same rule as the grid tag, heatmap “Verified” card,
 * and `GET .../leads?verificationStatus=verified` (backend fields only; not editable client-side).
 */
export function isCrmLeadVerified(lead: ApiLead): boolean {
  return normalizeVerificationTag(lead) === "verified";
}

/** Explicit unverified — not the same as missing verification fields on older Hub list rows. */
export function isCrmLeadUnverified(lead: ApiLead): boolean {
  return normalizeVerificationTag(lead) === "unverified";
}

/** Hub list DTOs sometimes omit verificationStatus on older CRM-open rows. */
export function isCrmLeadVerificationUnknown(lead: ApiLead): boolean {
  return normalizeVerificationTag(lead) === undefined;
}

function hasReinquiry(lead: ApiLead): boolean {
  const r = lead as Record<string, unknown>;
  return isCrmLeadReinquiry({
    additionalLeadSources: lead.additionalLeadSources,
    leadType: lead.leadType,
    leadSource: r.leadSource,
    LeadSource: r.LeadSource,
    source: r.source,
  });
}

function leadDynamicFields(lead: ApiLead): Record<string, unknown> {
  const r = lead as Record<string, unknown>;
  const df = r.dynamicFields;
  if (df && typeof df === "object" && !Array.isArray(df)) {
    return df as Record<string, unknown>;
  }
  return {};
}

function pickLeadAssigneeFlatString(lead: ApiLead): string {
  const r = lead as Record<string, unknown>;
  const keys = [
    "salesExecutive",
    "assignedTo",
    "assignedToName",
    "salesOwnerName",
    "executiveName",
    "ownerName",
    "salesRepName",
    "rmName",
    "relationshipManager",
    "assignee",
  ];
  for (const k of keys) {
    const v = r[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  const d = leadDynamicFields(lead);
  for (const k of keys) {
    const v = d[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/** Numeric owner ids on list rows (FormLead often uses snake_case or nested user). */
export function readLeadSalesExecutiveIds(lead: ApiLead): number[] {
  const r = lead as Record<string, unknown>;
  const ids = new Set<number>();
  const push = (v: unknown) => {
    const n = Number(v);
    if (Number.isFinite(n) && n > 0) ids.add(n);
  };
  for (const k of [
    "assigneeId",
    "assignee_id",
    "assignedToId",
    "assigned_to_id",
    "salesExecutiveId",
    "sales_executive_id",
    "salesOwnerId",
    "sales_owner_id",
    "userId",
  ]) {
    push(r[k]);
  }
  const d = leadDynamicFields(lead);
  for (const k of ["assigneeId", "assignedToId", "salesExecutiveId", "sales_executive_id"]) {
    push(d[k]);
  }
  for (const key of ["assignee", "assignedTo", "salesOwner", "assignedUser", "owner"]) {
    const v = r[key];
    if (v && typeof v === "object" && !Array.isArray(v)) {
      push((v as { id?: unknown }).id);
    }
  }
  return [...ids];
}

function pickPersonAssigneeString(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const o = value as { name?: string; fullName?: string; username?: string };
  return String(o.name ?? o.fullName ?? o.username ?? "").trim();
}

/** Same fields the list uses for “owner”; flat + nested assignee fields. */
export function crmLeadAssigneeLabel(lead: ApiLead): string {
  const flat = pickLeadAssigneeFlatString(lead);
  if (flat) return flat;
  const r = lead as Record<string, unknown>;
  for (const key of ["assignee", "salesOwner", "assignedTo", "assignedUser", "owner"]) {
    const picked = pickPersonAssigneeString(r[key]);
    if (picked) return picked;
  }
  const a = lead.assignee ?? lead.salesOwner;
  return pickPersonAssigneeString(a);
}

/** Lowercase tokens for matching filters / team scope (all assignee-like fields on the lead). */
export function crmLeadAssigneeAliasNorms(lead: ApiLead): Set<string> {
  const out = new Set<string>();
  const add = (s: string) => {
    const n = s.trim().toLowerCase();
    if (n) out.add(n);
  };
  const r = lead as Record<string, unknown>;
  const flatKeys = [
    "salesExecutive",
    "assignedTo",
    "assignedToName",
    "salesOwnerName",
    "executiveName",
    "ownerName",
    "salesRepName",
    "rmName",
    "relationshipManager",
    "assignee",
  ];
  for (const k of flatKeys) {
    const v = r[k];
    if (typeof v === "string") add(v);
  }
  const d = leadDynamicFields(lead);
  for (const k of flatKeys) {
    const v = d[k];
    if (typeof v === "string") add(v);
  }
  for (const key of ["assignee", "salesOwner", "assignedTo", "assignedUser", "owner"]) {
    const v = r[key];
    if (typeof v === "string") add(v);
    else if (v && typeof v === "object" && !Array.isArray(v)) {
      const o = v as { name?: string; fullName?: string; username?: string };
      add(String(o.name ?? ""));
      add(String(o.fullName ?? ""));
      add(String(o.username ?? ""));
    }
  }
  add(crmLeadAssigneeLabel(lead));
  return out;
}

function assigneeName(lead: ApiLead): string {
  return crmLeadAssigneeLabel(lead) || "—";
}

function leadDisplayName(lead: ApiLead): string {
  return getLeadDisplayName(lead as Record<string, unknown>);
}

function companyFallback(lead: ApiLead): string {
  const row = lead as Record<string, unknown>;
  const humanId = String(row.leadId ?? row.lead_identifier ?? row.leadIdentifier ?? "").trim();
  return lead.companyName?.trim() || humanId || "—";
}

/** Legacy filter bucket — only rows with no milestone fields at all. */
export const SALES_POOL_NO_MILESTONE = "No milestone";

const SALES_POOL_STAGES = [
  "Fresh Lead",
  "Discovery",
  "Connection",
  "Experience & Design",
  "Decision",
  "Closed",
] as const;

function leadStageObject(lead: ApiLead): Record<string, unknown> | null {
  const r = lead as Record<string, unknown>;
  if (lead.stage && typeof lead.stage === "object" && !Array.isArray(lead.stage)) {
    return lead.stage as Record<string, unknown>;
  }
  const stageBlock = r.stageBlock;
  if (stageBlock && typeof stageBlock === "object" && !Array.isArray(stageBlock)) {
    return stageBlock as Record<string, unknown>;
  }
  return null;
}

/** Read sales milestone fields from `stage`, `stageBlock`, root, or `dynamicFields`. */
export function readSalesStageFieldsFromLead(lead: ApiLead): {
  milestoneStage: string;
  milestoneStageCategory: string;
  milestoneSubStage: string;
} {
  const st = leadStageObject(lead);
  const milestoneStage = String(
    st?.milestoneStage ??
      pickLeadScalar(lead, ["milestoneStage", "milestone_stage"]) ??
      "",
  ).trim();
  const milestoneStageCategory = String(
    st?.milestoneStageCategory ??
      pickLeadScalar(lead, ["milestoneStageCategory", "milestone_stage_category"]) ??
      "",
  ).trim();
  const substageObj = st?.substage;
  const nestedSub =
    substageObj && typeof substageObj === "object" && !Array.isArray(substageObj)
      ? String((substageObj as { substage?: string }).substage ?? "").trim()
      : "";
  const scalarSub = pickLeadScalar(lead, ["milestoneSubStage", "milestone_sub_stage"]);
  const fallbackSub =
    nestedSub || (typeof scalarSub === "string" ? scalarSub.trim() : "");
  const milestoneSubStage = String(st?.milestoneSubStage ?? fallbackSub).trim();
  return { milestoneStage, milestoneStageCategory, milestoneSubStage };
}

/** True when any sales milestone field is present on the row (strict empty check). */
export function leadHasRawSalesMilestone(lead: ApiLead): boolean {
  const fields = readSalesStageFieldsFromLead(lead);
  return Boolean(
    fields.milestoneStage || fields.milestoneStageCategory || fields.milestoneSubStage,
  );
}

function readSalesMilestoneStageRaw(lead: ApiLead): string {
  return readSalesStageFieldsFromLead(lead).milestoneStage;
}

/** Strict top-level stage for milestone filters (`No milestone` = all fields empty). */
export function salesPoolMilestoneStage(lead: ApiLead): string {
  const raw = readSalesMilestoneStageRaw(lead);
  if (!raw) return "";
  const key = normalizeStageKey(raw);
  for (const phase of SALES_POOL_STAGES) {
    if (normalizeStageKey(phase) === key) return phase;
  }
  return raw;
}

/** Map "Discovery Lost" / "Exp & Design Lost" style labels to parent journey phase. */
function salesLostPathParentStage(stage: string, stageCategory: string): string | null {
  const stageKey = normalizeStageKey(stage);
  const categoryKey = normalizeStageKey(stageCategory);
  const haystack = `${categoryKey} ${stageKey}`.trim();
  if (!/\blost\b/i.test(haystack)) return null;

  if (categoryKey.includes("closed") || stageKey === "closed" || stageKey.startsWith("closed")) {
    return "Closed";
  }
  if (categoryKey.includes("decision") || stageKey === "decision" || stageKey.startsWith("decision")) {
    return "Decision";
  }
  if (
    (categoryKey.includes("experience") && categoryKey.includes("design")) ||
    (/\bexp\b/.test(categoryKey) && categoryKey.includes("design")) ||
    (stageKey.includes("experience") && stageKey.includes("design")) ||
    (/\bexp\b/.test(stageKey) && stageKey.includes("design"))
  ) {
    return "Experience & Design";
  }
  if (
    categoryKey.includes("connection") ||
    stageKey === "connection" ||
    stageKey.startsWith("connection")
  ) {
    return "Connection";
  }
  if (
    categoryKey.includes("discovery") ||
    stageKey === "discovery" ||
    stageKey.startsWith("discovery")
  ) {
    return "Discovery";
  }
  // Unmatched lost (incl. Fresh Lead Lost) — keep out of blank→Fresh collapse.
  if (stageKey === "fresh lead" || stageKey === "fresh leads" || /^fresh\s+leads?$/.test(stageKey)) {
    return "Fresh Lead";
  }
  return "Discovery";
}

/** Same rules as the leads table journey column and journey summary cards. */
export function crmLeadTopLevelStage(lead: ApiLead): string {
  const { milestoneStage: stage, milestoneStageCategory: stageCategory, milestoneSubStage: subStage } =
    readSalesStageFieldsFromLead(lead);
  const stageKey = normalizeStageKey(stage);
  const categoryKey = normalizeStageKey(stageCategory);

  // Won / booking / token paths often keep a non-Closed `milestoneStage` on the API.
  if (
    stageKey === "closed" ||
    categoryKey.includes("closed") ||
    isClosedWonPathCategory(stageCategory) ||
    isClosedWonCustomerSubstage(subStage)
  ) {
    return "Closed";
  }

  // Lost path before blank→Fresh: empty stage + "Discovery Lost" must stay Discovery.
  const lostParent = salesLostPathParentStage(stage, stageCategory);
  if (lostParent) return lostParent;

  const looksFreshLead = [stage, stageCategory, subStage].some((value) => {
    const normalized = normalizeStageKey(value);
    return (
      normalized === "fresh lead" ||
      normalized === "fresh leads" ||
      /^fresh\s+leads?$/.test(normalized)
    );
  });

  if (looksFreshLead) return "Fresh Lead";
  // Blank / Initial Stage sales milestone → Fresh Lead (heatmap + Insights).
  if (!stageKey || stageKey === "initial stage" || stageKey === "initial") {
    return "Fresh Lead";
  }

  // Hub Insights checkpoint map — substages can sit under the wrong milestoneStage.
  // Meeting Successful / Quote Sent → Exp & Design (never Decision).
  // Literal milestoneStage Decision stays Decision (Hub CP_DECISION — not collapsed).
  // Meeting Scheduled → Connection.
  const subKey = normalizeStageKey(subStage);
  if (
    subKey.includes("meeting successful") ||
    subKey === "quote sent" ||
    subKey.includes("quote sent")
  ) {
    return "Experience & Design";
  }
  if (subKey.includes("meeting scheduled")) {
    return "Connection";
  }
  // Do not remap literal Decision stage via Meeting Successful / Quote Sent on stage label.
  if (
    stageKey === "decision" ||
    stageKey.startsWith("decision ")
  ) {
    return "Decision";
  }
  if (
    stageKey.includes("meeting successful") ||
    stageKey.includes("quote sent")
  ) {
    return "Experience & Design";
  }
  if (stageKey.includes("meeting scheduled")) {
    return "Connection";
  }

  return stage;
}

function leadCreatedAtRaw(lead: ApiLead): string {
  return String(
    lead.createdAt ??
      lead.createdDate ??
      lead.leadDate ??
      lead.createdOn ??
      "",
  ).trim();
}

function formatEnquiryDate(raw?: string): string {
  if (!raw) return "—";
  const ts = Date.parse(raw);
  if (Number.isNaN(ts)) return "—";
  return new Date(ts).toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function formatRelativeTime(iso?: string): string {
  if (!iso) return "—";
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "—";
  const diff = Date.now() - t;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} hour${hrs === 1 ? "" : "s"} ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return new Date(t).toLocaleDateString();
}

export function asCrmLeadType(raw: string | undefined, fallback: CrmLeadType): CrmLeadType {
  const t = (raw ?? "").trim().toLowerCase();
  if (
    t === "formlead" ||
    t === "glead" ||
    t === "mlead" ||
    t === "addlead" ||
    t === "quikrlead" ||
    t === "ivrlead" ||
    t === "websitelead" ||
    t === "walkinlead" ||
    t === "whatsapplead"
  ) {
    return t;
  }
  const compact = t.replace(/[^a-z0-9]/g, "");
  if (compact === "ivrlead" || compact === "ivr" || compact === "ivrcall") return "ivrlead";
  if (compact === "quikrlead" || compact === "quikr" || compact === "qk") return "quikrlead";
  return fallback;
}

/** Map API entity to the existing Leads table row shape. */
export function mapApiLeadToRow(
  lead: ApiLead,
  sourceLeadType: CrmLeadType,
  orderedPipelineStages: string[] = [],
  userRole = "",
  leadsWorkspace: CrmWorkspace = "sales",
): LeadRowModel {
  const usePresalesDisplay = usePresalesListDisplayForWorkspace(
    leadsWorkspace,
    lead,
    userRole,
  );
  const display = getListDisplayMilestone(lead, userRole);
  const st = lead.stage;
  const pipelineOrder = usePresalesDisplay
    ? [...PRESALES_PIPELINE_STAGE_ORDER]
    : orderedPipelineStages;

  const statusLabel = usePresalesDisplay
    ? formatPresalesListStatusLabel(display)
    : st?.milestoneSubStage?.trim() ||
      st?.milestoneStage?.trim() ||
      st?.substage?.substage?.trim() ||
      undefined;

  const ms = usePresalesDisplay ? presalesTopLevelStage(lead) : crmLeadTopLevelStage(lead);
  const prog = computeMilestoneProgress(ms, pipelineOrder);
  const fallbackJourney = usePresalesDisplay
    ? (display.stage || "Fresh Data").trim()
    : (st?.milestoneStageCategory ?? ms ?? "PIPELINE").trim() || "PIPELINE";
  const journeyStage =
    pipelineOrder.length > 0 ? prog.stageLabel : fallbackJourney.toUpperCase();

  return {
    id: String(lead.id ?? ""),
    leadType: asCrmLeadType(lead.leadType, sourceLeadType),
    enquiryDate: formatEnquiryDate(leadCreatedAtRaw(lead)),
    name: leadDisplayName(lead),
    company: companyFallback(lead),
    statusLabel,
    leadSource: (() => {
      const source = getLeadDisplaySource({ ...lead, leadType: lead.leadType ?? sourceLeadType });
      return isIvrCallLeadSource(source) || isIvrLeadTypeKey(lead.leadType ?? sourceLeadType)
        ? "IVR Call"
        : undefined;
    })(),
    verificationTag: normalizeVerificationTag(lead),
    reinquiry: hasReinquiry(lead),
    reinquirySources: hasReinquiry(lead)
      ? formatReinquirySourcesLabel({
          additionalLeadSources: lead.additionalLeadSources,
          leadType: lead.leadType ?? sourceLeadType,
          leadSource: (lead as Record<string, unknown>).leadSource,
          LeadSource: (lead as Record<string, unknown>).LeadSource,
          source: (lead as Record<string, unknown>).source,
        }) || undefined
      : undefined,
    journey: {
      stage: journeyStage,
      progressLabel: pipelineOrder.length > 0 ? prog.progressLabel : "—",
      progressPct: pipelineOrder.length > 0 ? prog.pct : 0,
    },
    owner: { name: assigneeName(lead) },
    engagement: {
      time: formatRelativeTime(readLeadUpdatedAtRaw(lead)),
      action: "Updated",
      tone: "ok",
    },
    dueDate: formatFollowUpDueDateLabel(
      resolveEffectiveFollowUpDateRaw(
        String(
          pickLeadScalar(lead, [
            "followUpDate",
            "nextFollowUp",
            "follow_up_date",
            "FollowUpDate",
          ]) ?? "",
        ),
        leadCreatedAtRaw(lead),
        {
          isReinquiry: hasReinquiry(lead),
          updatedRaw: readLeadUpdatedAtRaw(lead),
          // Closed Token/Booking Done: never invent Due Date from updatedAt (+2h).
          suppressSyntheticDefault: crmLeadTopLevelStage(lead) === "Closed",
        },
      ),
    ),
    actionIcon: "bolt",
    pipelineBadge: usePresalesDisplay ? "presales" : "sales",
    handedOffReadOnly: isPresalesHandedOffReadOnly(lead, userRole),
  };
}
