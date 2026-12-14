"use client";

import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import {
  bookingDateFilterApiParams,
  resolveBookingDateRange,
  type BookingDateFilterState,
} from "@/lib/booking-token-date-filter";

/* ── Types (Hub Phase 1 contract) ─────────────────────────────────────── */

export type InsightsKpiMetric = {
  value: number;
  changePercent?: number | null;
  changeAbsolute?: number | null;
  progressRatio?: number | null;
  /**
   * Deal count for money KPIs (token/booking). Punch-based when countDateBasis is punch.
   * Prefer over separate tokenCount / bookingCount on the money tile.
   */
  count?: number | null;
  /** Punch deals whose lead was created in the Insights window. */
  countNew?: number | null;
  /** Punch deals whose lead was created before the Insights window. */
  countOld?: number | null;
  /** Money window basis — usually recognition for token/booking ₹. */
  dateBasis?: "recognition" | "punch" | string | null;
  /** Count window basis — punch for token/booking deal counts. */
  countDateBasis?: "recognition" | "punch" | string | null;
};

export type InsightsFunnelStage = {
  stageKey: string;
  stageLabel: string;
  count: number;
  countLabel?: string;
  value: number;
  conversionPercent: number;
};

export type InsightsLostFunnelStage = {
  stageKey: string;
  stageLabel: string;
  count: number;
  dropPercent: number;
};

/** Hub Hold funnel bar (catalog-gated milestones only). */
export type InsightsHoldFunnelStage = {
  stageKey: string;
  stageLabel: string;
  count: number;
  sharePercent: number;
};

export type InsightsHoldSubstage = {
  subStageKey: string;
  title: string;
  count: number;
};

export type InsightsHoldPathStage = {
  holdTotal: number;
  substages: InsightsHoldSubstage[];
};

/** Keys: discovery | connection | exp_design | decision | … */
export type InsightsHoldPathByStage = Record<string, InsightsHoldPathStage>;

export type InsightsRevenuePhase = {
  phaseKey: string;
  phaseLabel: string;
  value: number;
  percent: number;
};

export type InsightsDropReason = {
  reason: string;
  count: number;
  percent: number;
};

/** Hub stage-velocity hop (persisted transition history). FE displays only — do not recompute. */
export type InsightsStageVelocity = {
  fromStage: string;
  toStage: string;
  /** Mean days for completions in the current filter window (1 decimal). */
  avgDays: number;
  /** currentAvg − previousPeriodAvg; negative = faster (good). */
  trendDays: number;
};

export type InsightsTeamMember = {
  userId: number | string;
  name: string;
  role: string;
  leads: number;
  /**
   * Appointments booked in the Insights window (`Appointment.createdAt`).
   * Same number as `scheduled` — kept as the old Meetings alias.
   */
  meetings: number;
  /** Prefer this for the Scheduled column; equals `meetings` when Hub sends both. */
  scheduled: number;
  /**
   * Distinct real Pre-10 leads with meeting startTime in the window.
   * Test excluded; DRR is not included.
   */
  pre10Successful: number;
  /** QA/dummy Pre-10 only — never add into Meeting successful. */
  pre10SuccessfulTest: number;
  proposals: number;
  closed: number;
  /**
   * Selected quotation sum for TOKEN+BOOKING closes in window (full quote, not paid / 10%).
   * Matrix UI may hide this column when Achieved/Payoff are shown.
   */
  closedValue: number;
  conversionPercent: number;
  /** TOKEN+BOOKING closes whose lead was created in Insights window. */
  closedNew?: number;
  /** TOKEN+BOOKING closes whose lead was created before Insights window. */
  closedOld?: number;
  /** closedNew / leads × 100 */
  conversionPercentNew?: number;
  /** Hub optional row active flag (P0 matrix). */
  active?: boolean;
  /** FE Incentives only (prefer); Hub usually omits. */
  targetIncentive?: number;
  achievedIncentive?: number;
  payoff?: number;
};

/** Once on the dashboard — documents Scheduled / Meeting successful field bases. */
export type InsightsTeamPerformanceMeta = {
  scheduledField?: string;
  scheduledAlias?: string;
  scheduleDateBasis?: string;
  pre10SuccessfulField?: string;
  successfulDateBasis?: string;
  successfulCountBasis?: string;
  excludesTestData?: boolean;
};

export type InsightsChartPoint = {
  label: string;
  count?: number;
  /**
   * Primary chart % — Hub: convertedNewCount / leadCount
   * (new-pipeline closes in bucket ÷ leads created in bucket).
   */
  conversionPercent?: number;
  /** All closes in bucket ÷ leadCount (can exceed 100% with old pipeline). */
  conversionPercentAll?: number;
  /** Of leadCount, how many already have any deal in the Insights window. */
  conversionPercentCohort?: number;
  /** Hub conversion trend — leads created in bucket. */
  leadCount?: number;
  /** Deals submitted in bucket (new + old). */
  convertedCount?: number;
  /** Of convertedCount — lead created in Insights window. */
  convertedNewCount?: number;
  /** Of convertedCount — lead created before Insights window. */
  convertedOldCount?: number;
  /** Of leadCount — leads with any deal in the Insights window. */
  cohortConvertedCount?: number;
};

/** Hub conversion trend line — prefer over FE when points present. */
export type InsightsConversionTrend = {
  changePercent?: number | null;
  points: InsightsChartPoint[];
  /** week | month | day — Hub This/Previous month sends week. */
  granularity?: "week" | "month" | "day" | null;
  timezone?: string | null;
  bucketField?: string | null;
  numeratorRule?: string | null;
  denominatorRule?: string | null;
};

/** Month / window Closed new vs old (dashboard.closedBreakdown or /closed-new-old). */
export type InsightsClosedBreakdown = {
  leadsCreated: number;
  closedTotal: number;
  closedNew: number;
  closedOld: number;
  conversionPercentNew: number;
  conversionPercentAll: number;
  newLeadRule?: string | null;
  oldLeadRule?: string | null;
  closedRule?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  hubImplemented?: boolean;
};

export function hasHubConversionTrend(
  trend: InsightsConversionTrend | null | undefined,
): boolean {
  return (trend?.points?.length ?? 0) > 0;
}

/** Hub revenue forecast bars — Actual aligns with kpis.grossBooking when actualScope is set.
 * Money KPIs are **selected quotation** (full quote), not amount paid / 10%.
 */
export type InsightsRevenueForecast = {
  /** Primary Insights target = sum of active SE monthly targets. */
  target: number;
  actual: number;
  projected: number;
  /** e.g. "grossBooking" — same as Token + Booking KPI strip. */
  actualScope?: string | null;
  /**
   * Hub formula echo. Quotation era:
   * `token_plus_booking_selected_quoteAmount_in_period`
   * (was `token_amountReceived_plus_booking_tenPercentAmount_in_period`).
   */
  actualRule?: string | null;
  /** e.g. "sales_targets" | "incentives" | "config_default" */
  targetSource?: string | null;
  /** Same as `target` when Hub sends explicit active sum. */
  activeTargetInr?: number | null;
  inactiveTargetInr?: number | null;
  /** Active + inactive monthly target sum. */
  totalTargetInr?: number | null;
  activeExecutiveCount?: number | null;
  inactiveExecutiveCount?: number | null;
  totalExecutiveCount?: number | null;
  /** Per-SE default (usually ₹60L) unless admin override. */
  defaultMonthlyTargetInr?: number | null;
  targetYearMonth?: string | null;
  targetFormula?: string | null;
};

function normalizeOptionalNum(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function normalizeRevenueForecast(raw: unknown): InsightsRevenueForecast {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    target: asNum(o.target),
    actual: asNum(o.actual),
    projected: asNum(o.projected),
    actualScope: o.actualScope == null ? null : asStr(o.actualScope),
    actualRule:
      o.actualRule == null && o.actual_rule == null
        ? null
        : asStr(o.actualRule ?? o.actual_rule),
    targetSource: o.targetSource == null ? null : asStr(o.targetSource),
    activeTargetInr: normalizeOptionalNum(o.activeTargetInr ?? o.activeMonthlyTargetInr),
    inactiveTargetInr: normalizeOptionalNum(o.inactiveTargetInr ?? o.inactiveMonthlyTargetInr),
    totalTargetInr: normalizeOptionalNum(o.totalTargetInr ?? o.totalMonthlyTargetInr),
    activeExecutiveCount: normalizeOptionalNum(o.activeExecutiveCount),
    inactiveExecutiveCount: normalizeOptionalNum(o.inactiveExecutiveCount),
    totalExecutiveCount: normalizeOptionalNum(o.totalExecutiveCount),
    defaultMonthlyTargetInr: normalizeOptionalNum(o.defaultMonthlyTargetInr),
    targetYearMonth: o.targetYearMonth == null ? null : asStr(o.targetYearMonth),
    targetFormula: o.targetFormula == null ? null : asStr(o.targetFormula),
  };
}

export type InsightsDashboard = {
  filtersApplied?: {
    dateRange?: string | null;
    dateFrom?: string | null;
    dateTo?: string | null;
    branchId?: string | null;
    salesManagerId?: number | null;
    salesExecutiveId?: number | null;
    teamPeriod?: string | null;
    /** Hub frozen rule echo (P0) e.g. lead.assignee ⇄ User.fullName|username */
    assigneeRule?: string | null;
    /** Hub frozen field for branch scope e.g. User.branch */
    branchField?: string | null;
  };
  kpis: {
    totalLeads: InsightsKpiMetric;
    pipelineValue: InsightsKpiMetric;
    closedWon: InsightsKpiMetric;
    conversionPercent: InsightsKpiMetric;
    /**
     * Hub money KPIs — same Scope as totalLeads (branch + people + date).
     * Values = **selected quotation** (full quote at token/booking), not amount paid / 10%.
     * Prefer over FE booking-token deal recompute.
     */
    tokenValue?: InsightsKpiMetric | null;
    bookingValue?: InsightsKpiMetric | null;
    grossBooking?: InsightsKpiMetric | null;
    /** Punch-based token deal count (fallback when tokenValue.count omitted). */
    tokenCount?: InsightsKpiMetric | null;
    /** Punch-based booking deal count (fallback when bookingValue.count omitted). */
    bookingCount?: InsightsKpiMetric | null;
  };
  salesFunnel: InsightsFunnelStage[];
  lostFunnel?: {
    total: number;
    stages: InsightsLostFunnelStage[];
  };
  /** Authoritative On Hold funnel from LeadMilestones Hold catalog (Hub). */
  holdFunnel?: {
    total: number;
    stages: InsightsHoldFunnelStage[];
  };
  /** Exact Hold substage path breakdown per milestone (Hub). */
  holdPathByStage?: InsightsHoldPathByStage;
  revenueDistribution: {
    phases: InsightsRevenuePhase[];
    observation?: string | null;
  };
  dropReasons: {
    total: number;
    items: InsightsDropReason[];
  };
  stageVelocity: InsightsStageVelocity[];
  teamPerformance: InsightsTeamMember[];
  teamPerformanceMeta?: InsightsTeamPerformanceMeta | null;
  leadsOverTime: {
    changePercent?: number | null;
    points: InsightsChartPoint[];
  };
  conversionTrend: InsightsConversionTrend;
  /** Closed new vs old month totals (same Scope as dashboard). */
  closedBreakdown?: InsightsClosedBreakdown | null;
  revenueForecast: InsightsRevenueForecast;
  /** Four sales-strip KPI tiles. Prefer dedicated `/performance-cards` fetch. */
  performanceCards?: PerformanceCards;
};

export type InsightsTone = "green" | "yellow" | "red" | "neutral";
export type InsightsTrend = "up" | "down" | "flat";
export type InsightsCardStatus = "hit" | "on_track" | "at_risk" | "behind";

type PerformanceMoneyCard = {
  title: string;
  valueInr: number;
  valueLabel: string;
  status: InsightsCardStatus;
  tone: InsightsTone;
};

export type BookingValueCard = PerformanceMoneyCard & {
  cardKey: "bookingValue";
  targetInr: number;
  targetLabel: string;
  completionPercent: number;
  progressRatio: number;
};

export type WeightedPipelineCard = PerformanceMoneyCard & {
  cardKey: "weightedPipeline";
  unweightedValueInr: number;
  remainingTargetInr: number;
  remainingTargetLabel: string;
  coverageX: number;
  coverageLabel: string;
};

export type ConversionCard = {
  cardKey: "leadToMeeting" | "meetingToBooking" | "conversion";
  title: string;
  /** Hub `displayTitle` when present (e.g. LEAD → MEETING CONV %). */
  displayTitle?: string;
  /**
   * Hub primary metric scope. `window_total` = full date-range cohort (new+old).
   * Big % on the default TOTAL face must use `valuePercent` — do not recompute.
   */
  primaryScope?: "window_total" | string;
  /** Window-total % (event window) — do not recompute on FE. */
  valuePercent: number;
  /**
   * NEW-face % — only leads created in the Insights range.
   * Hub field; never invent as successful÷successful on FE.
   */
  valuePercentNew?: number;
  targetPercent: number;
  variancePercent: number;
  varianceLabel: string;
  trend: InsightsTrend;
  status: InsightsCardStatus;
  tone: InsightsTone;
  /** Hub formula numerator (successful / bookings / closed) — total. */
  numerator?: number;
  /** Hub formula denominator (leads / successful) — event window. */
  denominator?: number;
  /** Hub-ready total count text e.g. `33 / 518` — do not recompute. */
  countLabel?: string;
  /**
   * Hub funnel prose e.g. `33 successful from 518 leads`.
   * Prefer over inventing math on the event-window face.
   */
  countDetail?: string;
  /** NEW-face Hub prose / pair label. */
  countDetailNew?: string;
  /** OLD-face Hub prose (optional). */
  countDetailOld?: string;
  /**
   * @deprecated Event window conversion proof is `countDetail` (bookings ÷ leads).
   */
  meetingToClosedLabel?: string;
  formula?: string;
  /** New-face numerator (Hub). */
  numeratorNew?: number;
  /** New-face denominator (Hub). */
  denominatorNew?: number;
  /** Old-face numerator (Hub). */
  numeratorOld?: number;
  /** Old-face denominator (Hub). */
  denominatorOld?: number;
  /** Hub: show Total ↔ NEW flip for this card. */
  flipEnabled?: boolean;
  /** Hub: real new-lead cohort split is present. */
  newOldSplit?: boolean;
};

/** Lead → Meeting: Meeting Successful events in window ÷ leads created in window. */
export type LeadToMeetingCard = ConversionCard & {
  cardKey: "leadToMeeting";
  /** Compat alias — often equals successfulCount under event window. */
  meetingCount: number;
  /** Leads created in the selected date range. */
  leadCount: number;
  /** Meeting Successful events in range (DRR excluded). */
  successfulCount: number;
  /** @deprecated Event window uses leadCount as denominator. */
  scheduledCount?: number;
  metric?: "meeting_successful_event_in_window" | string;
  excludesDrr?: boolean;
};

export type MeetingToBookingCard = ConversionCard & {
  cardKey: "meetingToBooking";
  /** Compat: same as successfulCount under event window. */
  meetingCount: number;
  bookingCount: number;
  successfulCount?: number;
  dateBasis?: "punch" | string;
};

export type ConversionPerfCard = ConversionCard & {
  cardKey: "conversion";
  leadCount: number;
  /** Punch bookings in range (also closedCount alias). */
  bookingCount?: number;
  closedCount: number;
  dateBasis?: "punch" | string;
};

/** Shared window-total funnel labels from Hub `performanceCards.counts.funnel`. */
export type PerformanceFunnelCounts = {
  leads: number;
  meetings: number;
  /** Pre-10 scheduled (alias of meetings when Hub sends scheduled*). */
  scheduled?: number;
  scheduledNew?: number;
  scheduledOld?: number;
  /** Pre-10 Meeting Successful. */
  successful?: number;
  successfulNew?: number;
  successfulOld?: number;
  bookings: number;
  closedWon: number;
  leadToMeetingLabel?: string;
  meetingToBookingLabel?: string;
  conversionLabel?: string;
  meetingToClosedLabel?: string;
};

export type TotalLeadsCard = {
  cardKey: "totalLeads";
  title: string;
  displayTitle?: string;
  /** Leads created in the selected date range (event window). */
  value: number;
  leadCount?: number;
  /** e.g. `518 leads` — prefer over new/old. */
  countLabel?: string;
  /** @deprecated Event window has no new/old split. */
  newCount?: number;
  /** @deprecated Event window has no new/old split. */
  oldCount?: number;
  variancePercent?: number;
  varianceLabel?: string;
  trend?: InsightsTrend;
  status?: InsightsCardStatus;
  tone?: InsightsTone;
  progressRatio?: number | null;
};

export type PerformanceCards = {
  targets: {
    bookingValueInr: number;
    leadToMeetingPercent: number;
    meetingToBookingPercent: number;
  };
  counts: {
    leads: number;
    leadsNew?: number;
    leadsOld?: number;
    /** Compat — prefer counts.successful under event window. */
    meetings: number;
    meetingsNew?: number;
    meetingsOld?: number;
    scheduled?: number;
    scheduledNew?: number;
    scheduledOld?: number;
    successful?: number;
    successfulNew?: number;
    successfulOld?: number;
    bookings: number;
    bookingsNew?: number;
    bookingsOld?: number;
    closedWon?: number;
    closedWonNew?: number;
    closedWonOld?: number;
    /** Hub funnel labels — prefer for TOTAL-face count lines. */
    funnel?: PerformanceFunnelCounts;
  };
  /**
   * Hub cohort marker.
   * `event_window_with_new` = Total event window + real NEW (lead createdAt in range).
   */
  cohort?: { mode?: "event_window" | "event_window_with_new" | string };
  cards: {
    bookingValue: BookingValueCard;
    weightedPipeline: WeightedPipelineCard;
    totalLeads: TotalLeadsCard;
    leadToMeeting: LeadToMeetingCard;
    meetingToBooking: MeetingToBookingCard;
    conversion: ConversionPerfCard;
  };
};

export type InsightsBranchOption = {
  id: string;
  name: string;
};

export type InsightsExecutiveOption = {
  id: number;
  name: string;
  role?: string;
  managerId?: number | null;
  branchId?: string | null;
};

export type InsightsManagerOption = {
  id: number;
  name: string;
  branchId?: string | null;
  executives?: InsightsExecutiveOption[];
};

export type InsightsFilterOptions = {
  datePresets?: Array<{ id: string; label: string }>;
  branches: InsightsBranchOption[];
  salesManagers: InsightsManagerOption[];
  salesExecutives: InsightsExecutiveOption[];
};

export type InsightsDashboardQuery = {
  dateFilter: BookingDateFilterState;
  branchId: string;
  salesManagerId: number | null;
  salesExecutiveId: number | null;
  teamPeriod: "daily" | "monthly";
};

export type InsightsPerformanceCardsQuery = InsightsDashboardQuery & {
  bookingTargetInr?: number;
  leadToMeetingTargetPercent?: number;
  meetingToBookingTargetPercent?: number;
};

/** Sales Funnel measure mode (Hub /v1/crm/insights/sales-funnel). */
export type InsightsFunnelMode = "current" | "passages" | "cohort";

/** Path tab — same as production All / Won / Lost / Hold. */
export type InsightsFunnelPathFilter = "all" | "won" | "lost" | "hold";

export type InsightsFunnelPathBreakdown = {
  won: number;
  lost: number;
  hold: number;
};

export type InsightsSalesFunnelStage = InsightsFunnelStage & {
  sharePercent?: number;
  pathBreakdown?: InsightsFunnelPathBreakdown | null;
  /** Passages — entries from leads created inside the filter range. */
  newCount?: number;
  oldCount?: number;
  newSharePercent?: number;
  oldSharePercent?: number;
  /** Passages — Discovery-base conversion for New segment (may be >100). */
  newConversionPercent?: number;
  /** Passages — Discovery-base conversion for Old segment (may be >100). */
  oldConversionPercent?: number;
};

/** Discovery→Closed conversion summary (Passages + Cohort). */
export type InsightsSalesFunnelConversion = {
  baseStage: string;
  overallPercent: number;
  /** Passages only — leads created inside range. */
  newPercent?: number | null;
  /** Passages only — leads created before range. */
  oldPercent?: number | null;
  /** Passages — sum of stage newCounts (movement volume, ≠ distinct Total.newCount). */
  movementNew?: number | null;
  /** Passages — sum of stage oldCounts. */
  movementOld?: number | null;
};

/** Cohort live snapshot — optional Hub block. */
export type InsightsCohortProgress = {
  inProgressCount?: number;
  finalOutcomeCount?: number;
  inProgressPercent?: number;
  finalOutcomePercent?: number;
  asOfLabel?: string | null;
};

export type InsightsSalesFunnelResponse = {
  funnelMode: InsightsFunnelMode;
  pathFilter: InsightsFunnelPathFilter;
  passagesAvailable: boolean;
  passagesUnavailableReason: string | null;
  definitions: {
    dateField: string;
    reachRule: string;
    timezone: string;
  };
  total: {
    count: number;
    /** Passages — distinct leads with ≥1 new entry in window. */
    newCount?: number;
    /** Passages — distinct leads with ≥1 old entry in window. */
    oldCount?: number;
    sharePercent: number;
    countLabel?: string;
  };
  /** Discovery→Closed % — base at Discovery, not Fresh Lead. */
  conversion?: InsightsSalesFunnelConversion | null;
  /** Cohort — live in-progress vs final split. */
  cohortProgress?: InsightsCohortProgress | null;
  stages: InsightsSalesFunnelStage[];
  /** Alias some Hub builds still return. */
  salesFunnel: InsightsSalesFunnelStage[];
};

export type InsightsSalesFunnelQuery = InsightsDashboardQuery & {
  funnelMode: InsightsFunnelMode;
  pathFilter?: InsightsFunnelPathFilter;
};

/** Trailing window for Passages old-lead share trend (ignores header date filter in month mode). */
export const PASSAGES_TREND_MONTHS = 12;

export type InsightsTrendGranularity = "month" | "week";

export type InsightsPassagesTrendPoint = {
  /** yyyy-MM (month) or W1…Wn (week). */
  period: string;
  periodLabel?: string;
  weekIndex?: number;
  /** Optional range e.g. "1–7 Sep" for week buckets. */
  rangeLabel?: string;
  /** ISO month e.g. 2026-01 — kept for month buckets. */
  month: string;
  monthLabel?: string;
  newCount: number;
  oldCount: number;
  /** Hub may send; else FE derives old / (new + old). */
  oldSharePercent?: number;
};

/** True when point is a week bucket (W1…Wn), not a calendar month. */
export function isPassagesTrendWeekPoint(p: InsightsPassagesTrendPoint): boolean {
  const period = (p.period || p.month || "").trim();
  // ISO month keys are never weeks (even if Hub echoes a weekIndex by mistake).
  if (/^\d{4}-\d{2}/.test(period)) return false;
  if (/^W\d+$/i.test(period)) return true;
  if (p.weekIndex != null && p.weekIndex > 0) return true;
  return false;
}

export function isPassagesTrendMonthPoint(p: InsightsPassagesTrendPoint): boolean {
  if (isPassagesTrendWeekPoint(p)) return false;
  const period = (p.period || p.month || "").trim();
  if (/^\d{4}-\d{2}/.test(period)) return true;
  const label = `${p.periodLabel ?? ""} ${p.monthLabel ?? ""}`.trim();
  return /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec|January|February|March|April|May|June|July|August|September|October|November|December)/i.test(
    label,
  );
}

export function filterPassagesTrendPointsByGranularity(
  points: InsightsPassagesTrendPoint[],
  granularity: InsightsTrendGranularity,
): InsightsPassagesTrendPoint[] {
  if (granularity === "week") {
    const weeks = points.filter(isPassagesTrendWeekPoint);
    if (weeks.length > 0) {
      return [...weeks].sort(
        (a, b) => (a.weekIndex ?? parseWeekIndex(a.period)) - (b.weekIndex ?? parseWeekIndex(b.period)),
      );
    }
    return weeks;
  }
  const months = points.filter(isPassagesTrendMonthPoint);
  // If Hub omitted ISO keys / labels, keep non-week points rather than empty chart.
  if (months.length > 0) return months;
  return points.filter((p) => !isPassagesTrendWeekPoint(p));
}

function parseWeekIndex(period: string): number {
  const m = period.match(/^W(\d+)$/i);
  return m ? Number(m[1]) : 0;
}

export type InsightsPassagesTrendQuery = {
  months?: number;
  weeks?: number;
  granularity?: InsightsTrendGranularity;
  /** Hub preset e.g. current_month — sent with dateFrom/dateTo in week mode. */
  dateRange?: string;
  /** Week mode — YYYY-MM-DD bounds from Insights date filter. */
  dateFrom?: string;
  dateTo?: string;
  branchId: string;
  salesManagerId: number | null;
  salesExecutiveId: number | null;
};

export type InsightsPassagesTrendResponse = {
  hubImplemented: boolean;
  months?: number;
  weeks?: number;
  timezone?: string;
  granularity?: InsightsTrendGranularity;
  dateFrom?: string;
  dateTo?: string;
  points: InsightsPassagesTrendPoint[];
};

/* ── Formatters ───────────────────────────────────────────────────────── */

export function formatInsightsInrCompact(amount: number | null | undefined): string {
  const n = Number(amount ?? 0);
  if (!Number.isFinite(n) || n === 0) return "₹0";
  const abs = Math.abs(n);
  const sign = n < 0 ? "-" : "";
  if (abs >= 10_000_000) {
    const cr = abs / 10_000_000;
    return `${sign}₹${cr.toFixed(2).replace(/\.?0+$/, "")}Cr`;
  }
  if (abs >= 100_000) {
    const lakh = abs / 100_000;
    return `${sign}₹${lakh.toFixed(2).replace(/\.?0+$/, "")}L`;
  }
  if (abs >= 1_000) {
    return `${sign}₹${(abs / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  }
  return `${sign}₹${Math.round(abs).toLocaleString("en-IN")}`;
}

export function formatInsightsCount(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return "0";
  return Math.round(v).toLocaleString("en-IN");
}

export function formatInsightsPercent(
  n: number | null | undefined,
  digits = 1,
): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v)) return "0%";
  return `${v.toFixed(digits).replace(/\.0$/, "")}%`;
}

export function formatInsightsChangePercent(
  n: number | null | undefined,
  digits = 1,
): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v) || v === 0) return "0%";
  const sign = v > 0 ? "+" : "";
  return `${sign}${v.toFixed(digits).replace(/\.0$/, "")}%`;
}

export function formatInsightsChangeAbsolute(
  n: number | null | undefined,
): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v) || v === 0) return "₹0";
  const compact = formatInsightsInrCompact(Math.abs(v));
  if (v > 0) return `+${compact}`;
  if (v < 0) return `-${compact.replace(/^-/, "")}`;
  return compact;
}

export function formatInsightsTrendDays(n: number | null | undefined): string {
  const v = Number(n ?? 0);
  if (!Number.isFinite(v) || v === 0) return "0";
  const sign = v > 0 ? "+" : "−";
  return `${sign}${formatInsightsDuration(Math.abs(v))}`;
}

/**
 * Hub stage velocity is stored in days (decimals). Show human units:
 * minutes / hours under 1 day, otherwise days (+ hours when useful).
 */
export function formatInsightsDuration(days: number | null | undefined): string {
  const d = Number(days ?? 0);
  if (!Number.isFinite(d) || d <= 0) return "0h";

  const totalHours = d * 24;
  if (totalHours < 1) {
    const mins = Math.max(1, Math.round(totalHours * 60));
    return `${mins}m`;
  }

  if (d < 1) {
    const h = totalHours >= 10 ? Math.round(totalHours) : Math.round(totalHours * 10) / 10;
    return `${String(h).replace(/\.0$/, "")}h`;
  }

  const wholeDays = Math.floor(d + 1e-9);
  const remHours = Math.round((d - wholeDays) * 24);
  if (remHours <= 0) {
    return wholeDays === 1 ? "1 day" : `${wholeDays} days`;
  }
  if (wholeDays === 0) {
    return `${remHours}h`;
  }
  return `${wholeDays}d ${remHours}h`;
}

export function progressWidthPercent(ratio: number | null | undefined): string {
  const r = Number(ratio ?? 0);
  if (!Number.isFinite(r) || r <= 0) return "0%";
  return `${Math.min(100, Math.round(r * 100))}%`;
}

/* ── Query builder ────────────────────────────────────────────────────── */

export function buildInsightsDashboardSearchParams(
  query: InsightsDashboardQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  const dateParams = bookingDateFilterApiParams(query.dateFilter);

  if (dateParams.dateRange) {
    params.set("dateRange", dateParams.dateRange);
  } else if (query.dateFilter.preset === "all") {
    params.set("dateRange", "all");
  } else if (query.dateFilter.preset === "custom") {
    params.set("dateRange", "custom");
  }

  /** Hub accepts dateFrom/dateTo (overrides preset when set). */
  if (dateParams.submittedFrom) {
    params.set("dateFrom", dateParams.submittedFrom);
  }
  if (dateParams.submittedTo) {
    params.set("dateTo", dateParams.submittedTo);
  }

  /** Custom without Hub dateRange preset — still send resolved ISO bounds. */
  if (query.dateFilter.preset === "custom") {
    const range = resolveBookingDateRange(query.dateFilter);
    if (range.submittedFrom && !params.has("dateFrom")) {
      params.set("dateFrom", range.submittedFrom);
    }
    if (range.submittedTo && !params.has("dateTo")) {
      params.set("dateTo", range.submittedTo);
    }
    if (!params.has("dateRange")) params.set("dateRange", "custom");
  }

  const branch = query.branchId.trim();
  if (branch && branch !== "all") {
    params.set("branchId", branch);
  }

  if (query.salesExecutiveId != null) {
    params.set("salesExecutiveId", String(query.salesExecutiveId));
  } else if (query.salesManagerId != null) {
    params.set("salesManagerId", String(query.salesManagerId));
  }

  /**
   * Same as performance-cards: Hub calendar-month semantics need
   * `dateRange=current_month`. Without it, Hub may only honor UTC dateFrom/dateTo
   * and under-count proposals/closed vs a direct `current_month` API check.
   */
  if (
    query.dateFilter.preset === "currentMonth" &&
    !params.has("dateRange")
  ) {
    params.set("dateRange", "current_month");
  }

  params.set("teamPeriod", query.teamPeriod);
  return params;
}

export function buildInsightsSalesFunnelSearchParams(
  query: InsightsSalesFunnelQuery,
): URLSearchParams {
  const params = buildInsightsDashboardSearchParams(query);
  params.delete("teamPeriod");

  const mode =
    query.funnelMode === "cohort"
      ? "cohort"
      : query.funnelMode === "passages"
        ? "passages"
        : "current";
  params.set("funnelMode", mode);

  // Passages = stage entries in range; Hub ignores pathFilter — do not send it.
  if (mode !== "passages") {
    const path = query.pathFilter ?? "all";
    if (path === "won" || path === "lost" || path === "hold" || path === "all") {
      params.set("pathFilter", path);
    }
  }
  return params;
}

function normalizeFunnelMode(value: unknown): InsightsFunnelMode {
  const s = asStr(value).toLowerCase();
  if (s === "passages") return "passages";
  if (s === "cohort" || s === "created_cohort") return "cohort";
  // inventory / current aliases
  return "current";
}

function normalizePathFilter(value: unknown): InsightsFunnelPathFilter {
  const s = asStr(value).toLowerCase();
  if (s === "won" || s === "lost" || s === "hold") return s;
  return "all";
}

function normalizeSalesFunnelStage(
  raw: Record<string, unknown>,
): InsightsSalesFunnelStage {
  const conversionPct = asNum(
    raw.conversionPercent ?? raw.conversion_percent ?? raw.percent,
  );
  const sharePct = asNum(
    raw.sharePercent ?? raw.share_percent ?? raw.conversionPercent ?? raw.percent,
  );
  const breakdownRaw =
    raw.pathBreakdown && typeof raw.pathBreakdown === "object"
      ? (raw.pathBreakdown as Record<string, unknown>)
      : null;
  const stage: InsightsSalesFunnelStage = {
    stageKey: asStr(raw.stageKey ?? raw.stage_key),
    stageLabel: asStr(
      raw.stageLabel ?? raw.stage_label,
      asStr(raw.stageKey ?? raw.stage_key),
    ),
    count: asNum(raw.count),
    countLabel: asStr(raw.countLabel ?? raw.count_label, "Leads"),
    value: asNum(raw.value),
    conversionPercent: conversionPct,
    sharePercent: sharePct,
    pathBreakdown: breakdownRaw
      ? {
          won: asNum(breakdownRaw.won ?? breakdownRaw.wonTotal),
          lost: asNum(breakdownRaw.lost ?? breakdownRaw.lostTotal),
          hold: asNum(breakdownRaw.hold ?? breakdownRaw.holdTotal),
        }
      : null,
  };

  if (
    raw.newCount != null ||
    raw.oldCount != null ||
    raw.new_count != null ||
    raw.old_count != null
  ) {
    stage.newCount = asNum(raw.newCount ?? raw.new_count);
    stage.oldCount = asNum(raw.oldCount ?? raw.old_count);
    if (raw.newSharePercent != null || raw.new_share_percent != null) {
      stage.newSharePercent = asNum(
        raw.newSharePercent ?? raw.new_share_percent,
      );
    }
    if (raw.oldSharePercent != null || raw.old_share_percent != null) {
      stage.oldSharePercent = asNum(
        raw.oldSharePercent ?? raw.old_share_percent,
      );
    }
  }

  if (
    raw.newConversionPercent != null ||
    raw.new_conversion_percent != null
  ) {
    stage.newConversionPercent = asNum(
      raw.newConversionPercent ?? raw.new_conversion_percent,
    );
  }
  if (
    raw.oldConversionPercent != null ||
    raw.old_conversion_percent != null
  ) {
    stage.oldConversionPercent = asNum(
      raw.oldConversionPercent ?? raw.old_conversion_percent,
    );
  }

  return stage;
}

function normalizeSalesFunnelConversion(
  raw: unknown,
): InsightsSalesFunnelConversion | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  // Disc→Closed rates only — do not alias stage newConversionPercent here.
  const newRaw = o.newPercent ?? o.new_percent;
  const oldRaw = o.oldPercent ?? o.old_percent;
  const movementNewRaw = o.movementNew ?? o.movement_new;
  const movementOldRaw = o.movementOld ?? o.movement_old;
  return {
    baseStage:
      asStr(o.baseStage ?? o.base_stage, "discovery") || "discovery",
    overallPercent: asNum(
      o.overallPercent ?? o.overall_percent ?? o.percent,
    ),
    newPercent: newRaw == null ? null : asNum(newRaw),
    oldPercent: oldRaw == null ? null : asNum(oldRaw),
    movementNew: movementNewRaw == null ? null : asNum(movementNewRaw),
    movementOld: movementOldRaw == null ? null : asNum(movementOldRaw),
  };
}

function normalizeCohortProgress(
  raw: unknown,
): InsightsCohortProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    inProgressCount:
      o.inProgressCount == null ? undefined : asNum(o.inProgressCount),
    finalOutcomeCount:
      o.finalOutcomeCount == null ? undefined : asNum(o.finalOutcomeCount),
    inProgressPercent:
      o.inProgressPercent == null ? undefined : asNum(o.inProgressPercent),
    finalOutcomePercent:
      o.finalOutcomePercent == null ? undefined : asNum(o.finalOutcomePercent),
    asOfLabel: o.asOfLabel == null ? null : asStr(o.asOfLabel) || null,
  };
}

export function normalizeInsightsSalesFunnel(
  raw: unknown,
): InsightsSalesFunnelResponse {
  const root = unwrapInsightsPayload(raw);
  const stagesRaw = asArray<Record<string, unknown>>(
    root.stages ?? root.salesFunnel,
  );
  const stages = stagesRaw.map(normalizeSalesFunnelStage);
  const totalRaw =
    root.total && typeof root.total === "object"
      ? (root.total as Record<string, unknown>)
      : {};
  const defsRaw =
    root.definitions && typeof root.definitions === "object"
      ? (root.definitions as Record<string, unknown>)
      : {};

  const passagesAvailable =
    root.passagesAvailable === false
      ? false
      : root.passagesAvailable === true
        ? true
        : true;

  const totalStage = stages.find(
    (s) =>
      resolveFunnelCanonicalKeyLocal(s.stageKey || s.stageLabel) === "total",
  );

  const totalCount = asNum(totalRaw.count ?? totalStage?.count);
  const totalNew =
    totalRaw.newCount != null || totalRaw.new_count != null
      ? asNum(totalRaw.newCount ?? totalRaw.new_count)
      : totalStage?.newCount;
  const totalOld =
    totalRaw.oldCount != null || totalRaw.old_count != null
      ? asNum(totalRaw.oldCount ?? totalRaw.old_count)
      : totalStage?.oldCount;

  return {
    funnelMode: normalizeFunnelMode(root.funnelMode),
    pathFilter: normalizePathFilter(root.pathFilter),
    passagesAvailable,
    passagesUnavailableReason:
      root.passagesUnavailableReason == null && root.message == null
        ? null
        : asStr(root.passagesUnavailableReason ?? root.message) || null,
    definitions: {
      dateField: asStr(defsRaw.dateField),
      reachRule: asStr(defsRaw.reachRule),
      timezone: asStr(defsRaw.timezone, "Asia/Kolkata"),
    },
    total: {
      count: totalCount,
      newCount: totalNew,
      oldCount: totalOld,
      sharePercent: asNum(totalRaw.sharePercent ?? totalRaw.share_percent, 100),
      countLabel:
        asStr(totalRaw.countLabel ?? totalRaw.count_label, "Leads") || "Leads",
    },
    conversion: normalizeSalesFunnelConversion(root.conversion),
    cohortProgress: normalizeCohortProgress(root.cohortProgress),
    stages,
    salesFunnel: stages,
  };
}

/** Local total-key check — avoid circular import with funnel-stage-paths. */
function resolveFunnelCanonicalKeyLocal(stageKeyOrLabel: string): string {
  const key = stageKeyOrLabel.trim().toLowerCase().replace(/\s+/g, " ");
  if (key === "total" || key.startsWith("total ")) return "total";
  return key;
}

/**
 * Hub Sales Funnel Efficiency — current | passages | cohort.
 * 501 with passagesAvailable:false is treated as a successful “unavailable” payload.
 */
export async function fetchInsightsSalesFunnel(
  query: InsightsSalesFunnelQuery,
): Promise<InsightsSalesFunnelResponse> {
  const qs = buildInsightsSalesFunnelSearchParams(query).toString();
  const res = await fetch(
    `/api/crm/insights/sales-funnel${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (res.status === 501) {
    const normalized = normalizeInsightsSalesFunnel(json);
    return {
      ...normalized,
      funnelMode: query.funnelMode === "passages" ? "passages" : normalized.funnelMode,
      pathFilter: query.pathFilter ?? "all",
      passagesAvailable: false,
      passagesUnavailableReason:
        normalized.passagesUnavailableReason ||
        "Stage transition history is not available yet.",
      stages: normalized.stages.length ? normalized.stages : [],
      salesFunnel: normalized.salesFunnel,
    };
  }

  if (!res.ok) {
    const o =
      json && typeof json === "object" ? (json as Record<string, unknown>) : {};
    const msg =
      [o.error, o.message, o.debugMessage]
        .map((v) => (typeof v === "string" ? v.trim() : ""))
        .find((v) => v.length > 0) || "Unable to load sales funnel.";
    throw new Error(msg);
  }

  return normalizeInsightsSalesFunnel(json);
}

export function buildInsightsPassagesTrendSearchParams(
  query: InsightsPassagesTrendQuery,
): URLSearchParams {
  const params = new URLSearchParams();
  const granularity = query.granularity ?? "month";
  params.set("granularity", granularity);

  if (granularity === "week") {
    params.set(
      "weeks",
      String(query.weeks != null && query.weeks > 0 ? query.weeks : 6),
    );
    if (query.dateRange?.trim()) params.set("dateRange", query.dateRange.trim());
    if (query.dateFrom?.trim()) params.set("dateFrom", query.dateFrom.trim());
    if (query.dateTo?.trim()) params.set("dateTo", query.dateTo.trim());
  } else {
    params.set(
      "months",
      String(
        query.months != null && query.months > 0
          ? query.months
          : PASSAGES_TREND_MONTHS,
      ),
    );
  }

  const branch = query.branchId.trim();
  if (branch && branch !== "all") {
    params.set("branchId", branch);
  }
  if (query.salesExecutiveId != null) {
    params.set("salesExecutiveId", String(query.salesExecutiveId));
  } else if (query.salesManagerId != null) {
    params.set("salesManagerId", String(query.salesManagerId));
  }
  return params;
}

/** Week-mode passages trend — Hub dateRange + YYYY-MM-DD bounds from header filter. */
export function passagesTrendWeekScopeFromDateFilter(
  dateFilter: BookingDateFilterState,
): Pick<InsightsPassagesTrendQuery, "dateRange" | "dateFrom" | "dateTo"> {
  const range = resolveBookingDateRange(dateFilter);
  const out: Pick<InsightsPassagesTrendQuery, "dateRange" | "dateFrom" | "dateTo"> =
    {};
  if (dateFilter.preset === "currentMonth") {
    out.dateRange = "current_month";
  } else if (dateFilter.preset === "previousMonth") {
    out.dateRange = "previous_month";
  }
  if (range.submittedFrom?.trim()) {
    out.dateFrom = range.submittedFrom.trim().slice(0, 10);
  }
  if (range.submittedTo?.trim()) {
    out.dateTo = range.submittedTo.trim().slice(0, 10);
  }
  return out;
}

export function oldSharePercentFromPassagesCounts(
  newCount: number,
  oldCount: number,
): number {
  const total = newCount + oldCount;
  if (total <= 0) return 0;
  return Math.min(100, (oldCount / total) * 100);
}

/** Parse Hub percent that may be 0–100, 0–1 ratio, or "34.7%". */
export function normalizePassagesOldSharePercent(
  raw: unknown,
  newCount: number,
  oldCount: number,
): number {
  if (newCount + oldCount > 0) {
    return oldSharePercentFromPassagesCounts(newCount, oldCount);
  }
  if (raw == null) return 0;
  const text = String(raw).trim().replace(/%/g, "");
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return 0;
  // Hub sometimes sends a 0–1 fraction when counts are omitted.
  if (n > 0 && n <= 1) return Math.min(100, n * 100);
  return Math.min(100, n);
}

function pickTrendCount(raw: Record<string, unknown>, keys: string[]): number {
  for (const k of keys) {
    if (raw[k] != null && raw[k] !== "") return asNum(raw[k]);
  }
  return 0;
}

export function normalizeInsightsPassagesTrend(
  raw: unknown,
): InsightsPassagesTrendResponse {
  const root = unwrapInsightsPayload(raw);
  const nestedTrend =
    root.trend && typeof root.trend === "object"
      ? (root.trend as Record<string, unknown>)
      : null;
  const pointsRaw = asArray<Record<string, unknown>>(
    root.points ??
      root.monthlyTrend ??
      root.months ??
      nestedTrend?.points ??
      nestedTrend?.monthlyTrend,
  );
  const points: InsightsPassagesTrendPoint[] = pointsRaw.map((p) => {
    const newCount = pickTrendCount(p, [
      "newCount",
      "new_count",
      "new",
      "newLeads",
      "newEntries",
      "newLeadCount",
    ]);
    const oldCount = pickTrendCount(p, [
      "oldCount",
      "old_count",
      "old",
      "oldLeads",
      "oldEntries",
      "oldLeadCount",
    ]);
    const oldShare = normalizePassagesOldSharePercent(
      p.oldSharePercent ??
        p.old_share_percent ??
        p.oldShare ??
        p.oldPercent ??
        p.old_percent ??
        p.sharePercent,
      newCount,
      oldCount,
    );
    const period = asStr(
      p.period ?? p.week ?? p.weekKey ?? p.month ?? p.monthKey ?? p.label ?? p.key,
    );
    const periodLabel =
      asStr(p.periodLabel ?? p.weekLabel ?? p.monthLabel ?? p.label, "") ||
      undefined;
    const rangeLabel =
      asStr(
        p.rangeLabel ??
          p.range_label ??
          p.weekRange ??
          p.week_range ??
          p.dateRangeLabel ??
          p.range,
        "",
      ) || undefined;
    const weekIndex =
      p.weekIndex != null ? asNum(p.weekIndex) : undefined;
    const inferredWeek = /^W\d+$/i.test(period);
    // Normalize "2026-03-01" / "2026/03" → "2026-03" for month paging.
    const monthKeyMatch = period.match(/^(\d{4})[/.-](\d{1,2})/);
    const normalizedPeriod =
      !inferredWeek && monthKeyMatch
        ? `${monthKeyMatch[1]}-${String(monthKeyMatch[2]).padStart(2, "0")}`
        : period;
    return {
      period: normalizedPeriod,
      periodLabel,
      weekIndex:
        weekIndex && weekIndex > 0
          ? weekIndex
          : inferredWeek
            ? parseWeekIndex(period)
            : undefined,
      rangeLabel: rangeLabel || undefined,
      month: normalizedPeriod,
      monthLabel: periodLabel,
      newCount,
      oldCount,
      oldSharePercent: oldShare,
    };
  });
  const granularityRaw = asStr(root.granularity ?? nestedTrend?.granularity, "");
  let granularity: InsightsTrendGranularity =
    granularityRaw === "week" ? "week" : granularityRaw === "month" ? "month" : "month";
  if (!granularityRaw && points.length > 0) {
    granularity = points.every(isPassagesTrendWeekPoint) ? "week" : "month";
  }
  const hubFlag = root.hubImplemented ?? nestedTrend?.hubImplemented;
  return {
    hubImplemented: hubFlag === false ? false : points.length > 0 ? true : hubFlag === true,
    months: asNum(root.months ?? nestedTrend?.months, PASSAGES_TREND_MONTHS),
    weeks: root.weeks != null ? asNum(root.weeks) : undefined,
    timezone: asStr(root.timezone, "Asia/Kolkata") || "Asia/Kolkata",
    dateFrom: asStr(root.dateFrom, "") || undefined,
    dateTo: asStr(root.dateTo, "") || undefined,
    points,
    granularity,
  };
}

/** Monthly Passages old-lead % — scope filters only, not header date range. */
export async function fetchInsightsPassagesTrend(
  query: InsightsPassagesTrendQuery,
): Promise<InsightsPassagesTrendResponse> {
  const qs = buildInsightsPassagesTrendSearchParams(query).toString();
  const res = await fetch(
    `/api/crm/insights/passages-trend${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const json = await readJson<unknown>(res, "Unable to load passages trend.");
  const normalized = normalizeInsightsPassagesTrend(json);
  if (query.granularity) {
    return { ...normalized, granularity: query.granularity };
  }
  return normalized;
}

/** Same Insights scope; omit matrix-only `teamPeriod`. Prefer `dateRange=current_month` for MTD. */
export function buildInsightsPerformanceCardsSearchParams(
  query: InsightsPerformanceCardsQuery,
): URLSearchParams {
  const params = buildInsightsDashboardSearchParams(query);
  params.delete("teamPeriod");
  if (
    query.dateFilter.preset === "currentMonth" &&
    !params.has("dateRange")
  ) {
    params.set("dateRange", "current_month");
  }
  if (query.bookingTargetInr != null && Number.isFinite(query.bookingTargetInr)) {
    params.set("bookingTargetInr", String(query.bookingTargetInr));
  }
  if (
    query.leadToMeetingTargetPercent != null &&
    Number.isFinite(query.leadToMeetingTargetPercent)
  ) {
    params.set(
      "leadToMeetingTargetPercent",
      String(query.leadToMeetingTargetPercent),
    );
  }
  if (
    query.meetingToBookingTargetPercent != null &&
    Number.isFinite(query.meetingToBookingTargetPercent)
  ) {
    params.set(
      "meetingToBookingTargetPercent",
      String(query.meetingToBookingTargetPercent),
    );
  }
  return params;
}

/* ── Fetch ────────────────────────────────────────────────────────────── */

export class InsightsApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "InsightsApiError";
    this.status = status;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export function isInsightsForbiddenError(err: unknown): boolean {
  if (err instanceof InsightsApiError && (err.status === 403 || err.status === 401)) {
    return true;
  }
  const msg = err instanceof Error ? err.message : String(err ?? "");
  return /forbidden|access denied|not allowed|no access/i.test(msg);
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  const text = await res.text();
  let json: unknown = null;
  try {
    json = text.trim() ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!res.ok) {
    const body =
      json && typeof json === "object"
        ? (json as Record<string, unknown>)
        : null;
    const fromBody = [body?.userMessage, body?.error, body?.message]
      .map((v) => (typeof v === "string" ? v.trim() : ""))
      .find((v) => v.length > 0);
    const message =
      fromBody ||
      (res.status === 403 ? "Access forbidden for Insights." : fallback);
    throw new InsightsApiError(message, res.status);
  }
  return json as T;
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

function asNum(value: unknown, fallback = 0): number {
  // null/"" must use fallback — Number(null) === 0 and would hide real totals.
  if (value == null || value === "") return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Team matrix counts — Hub may send a bare number, numeric string, or
 * `{ count }` / `{ value }` object. Plain `Number({})` is NaN → showed as 0.
 */
function asMetricCount(value: unknown, fallback = 0): number {
  if (value == null) return fallback;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : fallback;
  }
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "string") {
    const cleaned = value.replace(/,/g, "").trim();
    if (!cleaned) return fallback;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : fallback;
  }
  if (typeof value === "object") {
    const o = value as Record<string, unknown>;
    return asMetricCount(
      o.count ?? o.value ?? o.total ?? o.amount ?? o.qty ?? o.quantity,
      fallback,
    );
  }
  return fallback;
}

function firstPresent(...values: unknown[]): unknown {
  for (const v of values) {
    if (v != null) return v;
  }
  return undefined;
}

function normalizeTeamPerformanceMember(
  m: Record<string, unknown>,
): InsightsTeamMember {
  // Some Hub builds nest counts under metrics / stats / activity.
  const nested =
    (m.metrics && typeof m.metrics === "object"
      ? (m.metrics as Record<string, unknown>)
      : null) ??
    (m.stats && typeof m.stats === "object"
      ? (m.stats as Record<string, unknown>)
      : null) ??
    (m.activity && typeof m.activity === "object"
      ? (m.activity as Record<string, unknown>)
      : null) ??
    {};

  const pick = (...keys: string[]): unknown => {
    for (const key of keys) {
      if (m[key] != null) return m[key];
      if (nested[key] != null) return nested[key];
    }
    return undefined;
  };

  const leads = asMetricCount(
    firstPresent(pick("leads", "leadCount", "leadsCount", "lead_count", "totalLeads")),
  );
  const meetingsAlias = asMetricCount(
    firstPresent(
      pick(
        "meetings",
        "meetingCount",
        "meetingsCount",
        "meeting_count",
        "appointments",
      ),
    ),
  );
  const scheduledRaw = firstPresent(
    pick("scheduled", "scheduledCount", "scheduled_count"),
  );
  // scheduled preferred; meetings is the same Hub number (old key).
  const scheduled =
    scheduledRaw != null ? asMetricCount(scheduledRaw) : meetingsAlias;
  const meetings = scheduled;
  const pre10Successful = asMetricCount(
    firstPresent(
      pick(
        "pre10Successful",
        "pre10_successful",
        "meetingSuccessful",
        "meeting_successful",
        "pre10MeetingSuccessful",
      ),
    ),
  );
  const pre10SuccessfulTest = asMetricCount(
    firstPresent(
      pick(
        "pre10SuccessfulTest",
        "pre10_successful_test",
        "meetingSuccessfulTest",
        "meeting_successful_test",
      ),
    ),
  );
  const proposals = asMetricCount(
    firstPresent(
      pick(
        "proposals",
        "proposalCount",
        "proposalsCount",
        "proposal_count",
        "quotesSent",
        "quotes_sent",
        "quoteSent",
        "quoteSentCount",
        "quotesSentCount",
      ),
    ),
  );
  const closed = asMetricCount(
    firstPresent(
      pick(
        "closed",
        "closedCount",
        "closed_count",
        "closedWon",
        "closed_won",
        "closedWonCount",
        "wonCount",
        "won",
      ),
    ),
  );
  const closedValue = asMetricCount(
    firstPresent(
      pick("closedValue", "closed_value", "closedWonValue", "wonValue"),
    ),
  );
  const hubConversion = asMetricCount(
    firstPresent(
      pick("conversionPercent", "conversion_percent", "convPercent", "conversion"),
    ),
    Number.NaN,
  );
  // Prefer Hub conversionPercent when present; else closed÷leads.
  const conversionPercent = Number.isFinite(hubConversion)
    ? Math.round(hubConversion * 10) / 10
    : leads > 0
      ? Math.round((closed / leads) * 1000) / 10
      : 0;

  const closedNewRaw = firstPresent(pick("closedNew", "closed_new"));
  const closedOldRaw = firstPresent(pick("closedOld", "closed_old"));
  const convNewRaw = firstPresent(
    pick("conversionPercentNew", "conversion_percent_new"),
  );
  const closedNew =
    closedNewRaw == null ? undefined : asMetricCount(closedNewRaw);
  const closedOld =
    closedOldRaw == null ? undefined : asMetricCount(closedOldRaw);
  const conversionPercentNew =
    convNewRaw == null
      ? closedNew != null && leads > 0
        ? Math.round((closedNew / leads) * 1000) / 10
        : undefined
      : Math.round(asMetricCount(convNewRaw, Number.NaN) * 10) / 10;

  return {
    userId: (m.userId as number | string) ?? (m.user_id as number | string) ?? "",
    name: asStr(m.name ?? m.fullName ?? m.username),
    role: asStr(m.role ?? m.userRole),
    leads,
    meetings,
    scheduled,
    pre10Successful,
    pre10SuccessfulTest,
    proposals,
    closed,
    closedValue,
    conversionPercent,
    closedNew,
    closedOld,
    conversionPercentNew: Number.isFinite(conversionPercentNew as number)
      ? conversionPercentNew
      : undefined,
    active:
      typeof m.active === "boolean"
        ? m.active
        : m.active == null
          ? undefined
          : Boolean(m.active),
    targetIncentive:
      m.targetIncentive != null ? asMetricCount(m.targetIncentive) : undefined,
    // Hub Achieved ₹ (incentives revenue). `payoff` is an alias of the same value.
    achievedIncentive:
      m.achievedIncentive != null
        ? asMetricCount(m.achievedIncentive)
        : m.payoff != null
          ? asMetricCount(m.payoff)
          : m.incentivePayout != null
            ? asMetricCount(m.incentivePayout)
            : undefined,
    payoff:
      m.payoff != null
        ? asMetricCount(m.payoff)
        : m.achievedIncentive != null
          ? asMetricCount(m.achievedIncentive)
          : m.incentivePayout != null
            ? asMetricCount(m.incentivePayout)
            : undefined,
  };
}

function normalizeTeamPerformanceMeta(
  raw: unknown,
): InsightsTeamPerformanceMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const text = (value: unknown) => {
    const s = typeof value === "string" ? value.trim() : "";
    return s || undefined;
  };
  return {
    scheduledField: text(o.scheduledField ?? o.scheduled_field),
    scheduledAlias: text(o.scheduledAlias ?? o.scheduled_alias),
    scheduleDateBasis: text(o.scheduleDateBasis ?? o.schedule_date_basis),
    pre10SuccessfulField: text(
      o.pre10SuccessfulField ?? o.pre10_successful_field,
    ),
    successfulDateBasis: text(
      o.successfulDateBasis ?? o.successful_date_basis,
    ),
    successfulCountBasis: text(
      o.successfulCountBasis ?? o.successful_count_basis,
    ),
    excludesTestData:
      typeof o.excludesTestData === "boolean"
        ? o.excludesTestData
        : typeof o.excludes_test_data === "boolean"
          ? o.excludes_test_data
          : undefined,
  };
}

function asStr(value: unknown, fallback = ""): string {
  if (value == null) return fallback;
  return String(value);
}

function normalizeKpi(raw: unknown): InsightsKpiMetric {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const countRaw = o.count;
  const countNewRaw = o.countNew ?? o.count_new;
  const countOldRaw = o.countOld ?? o.count_old;
  return {
    value: asNum(o.value),
    changePercent: o.changePercent == null ? null : asNum(o.changePercent),
    changeAbsolute: o.changeAbsolute == null ? null : asNum(o.changeAbsolute),
    progressRatio: asNum(o.progressRatio),
    count:
      countRaw == null || countRaw === ""
        ? null
        : asNum(countRaw),
    countNew:
      countNewRaw == null || countNewRaw === ""
        ? null
        : asNum(countNewRaw),
    countOld:
      countOldRaw == null || countOldRaw === ""
        ? null
        : asNum(countOldRaw),
    dateBasis:
      o.dateBasis == null && o.date_basis == null
        ? null
        : asStr(o.dateBasis ?? o.date_basis),
    countDateBasis:
      o.countDateBasis == null && o.count_date_basis == null
        ? null
        : asStr(o.countDateBasis ?? o.count_date_basis),
  };
}

/** null when Hub omits the field entirely */
function normalizeOptionalKpi(raw: unknown): InsightsKpiMetric | null {
  if (raw == null || typeof raw !== "object") return null;
  return normalizeKpi(raw);
}

function asTone(value: unknown): InsightsTone {
  const s = asStr(value);
  if (s === "green" || s === "yellow" || s === "red" || s === "neutral") return s;
  return "neutral";
}

function asTrend(value: unknown): InsightsTrend {
  const s = asStr(value);
  if (s === "up" || s === "down" || s === "flat") return s;
  return "flat";
}

function asCardStatus(value: unknown): InsightsCardStatus {
  const s = asStr(value);
  if (s === "hit" || s === "on_track" || s === "at_risk" || s === "behind") {
    return s;
  }
  return "on_track";
}

function hubLabel(value: unknown, fallback: string): string {
  const s = asStr(value).trim();
  return s || fallback;
}

export function normalizePerformanceCards(raw: unknown): PerformanceCards {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<
    string,
    unknown
  >;
  const wrapped =
    root.performanceCards && typeof root.performanceCards === "object"
      ? (root.performanceCards as Record<string, unknown>)
      : root;
  const targets = (
    wrapped.targets && typeof wrapped.targets === "object"
      ? wrapped.targets
      : {}
  ) as Record<string, unknown>;
  const counts = (
    wrapped.counts && typeof wrapped.counts === "object" ? wrapped.counts : {}
  ) as Record<string, unknown>;
  const cards = (
    wrapped.cards && typeof wrapped.cards === "object" ? wrapped.cards : {}
  ) as Record<string, unknown>;
  const booking = (
    cards.bookingValue && typeof cards.bookingValue === "object"
      ? cards.bookingValue
      : {}
  ) as Record<string, unknown>;
  const pipeline = (
    cards.weightedPipeline && typeof cards.weightedPipeline === "object"
      ? cards.weightedPipeline
      : {}
  ) as Record<string, unknown>;
  const totalLeadsCard = (
    cards.totalLeads && typeof cards.totalLeads === "object"
      ? cards.totalLeads
      : {}
  ) as Record<string, unknown>;
  const leadToMeeting = (
    cards.leadToMeeting && typeof cards.leadToMeeting === "object"
      ? cards.leadToMeeting
      : {}
  ) as Record<string, unknown>;
  const meetingToBooking = (
    cards.meetingToBooking && typeof cards.meetingToBooking === "object"
      ? cards.meetingToBooking
      : {}
  ) as Record<string, unknown>;
  const conversionCardPresent =
    cards.conversion != null &&
    typeof cards.conversion === "object" &&
    Object.keys(cards.conversion as object).length > 0;
  const conversion = (
    conversionCardPresent ? cards.conversion : {}
  ) as Record<string, unknown>;

  const bookingTargetInr = asNum(targets.bookingValueInr, asNum(booking.targetInr, 30_000_000));
  const leadTarget = asNum(
    targets.leadToMeetingPercent,
    asNum(leadToMeeting.targetPercent, 75),
  );
  const meetingTarget = asNum(
    targets.meetingToBookingTargetPercent ?? targets.meetingToBookingPercent,
    asNum(meetingToBooking.targetPercent, 40),
  );

  const leadMeetingParsedEarly = parseHubCountPair(
    leadToMeeting.countLabel ?? leadToMeeting.count_label,
  );
  const meetingBookingParsedEarly = parseHubCountPair(
    meetingToBooking.countLabel ?? meetingToBooking.count_label,
  );
  const conversionParsedEarly = parseHubCountPair(
    conversion.countLabel ?? conversion.count_label,
  );

  const leadsCount = asNum(
    counts.leads,
    asNum(
      totalLeadsCard.value,
      asNum(
        totalLeadsCard.leadCount,
        asNum(
          conversion.leadCount,
          asNum(conversionParsedEarly?.den, 0),
        ),
      ),
    ),
  );
  const successfulCount = asNum(
    counts.successful,
    asNum(
      leadToMeeting.successfulCount,
      asNum(
        leadToMeeting.successfulTotal,
        asNum(
          leadToMeeting.numerator,
          asNum(
            meetingToBooking.successfulCount,
            asNum(meetingToBooking.meetingCount, leadMeetingParsedEarly?.num ?? 0),
          ),
        ),
      ),
    ),
  );
  // Legacy scheduled fields kept for older Hub payloads only.
  const scheduledCount = asNum(
    counts.scheduled,
    asNum(leadToMeeting.scheduledCount, asNum(counts.meetings, successfulCount)),
  );
  // Event window: meetings* alias successful (Meeting→Booking denominator).
  const meetingsCount = asNum(counts.meetings, successfulCount);
  const bookingsCount = asNum(
    counts.bookings,
    asNum(
      meetingToBooking.bookingCount,
      asNum(conversion.bookingCount, meetingBookingParsedEarly?.num ?? 0),
    ),
  );
  // Conversion numerator = punch bookings (closedCount is alias).
  const closedWonCount = asNum(
    counts.closedWon ?? counts.closed_won,
    asNum(
      conversion.bookingCount,
      asNum(
        conversion.closedCount,
        asNum(conversion.numerator, asNum(bookingsCount, conversionParsedEarly?.num ?? 0)),
      ),
    ),
  );

  /**
   * Resolve New/Old splits from Hub `*New` / `*Old`.
   * Trust explicit 0 (real new-lead cohort can be empty while Total > 0).
   * Never invent New = Total when Hub sends successfulNew: 0.
   */
  const leadsSplit = resolveNewOldCount({
    total: leadsCount,
    explicitNew: firstPresentNum(
      counts.leadsNew,
      counts.leads_new,
      totalLeadsCard.newCount,
      totalLeadsCard.new_count,
      readNestedFaceCount(totalLeadsCard, "value", "new"),
    ),
    explicitOld: firstPresentNum(
      counts.leadsOld,
      counts.leads_old,
      totalLeadsCard.oldCount,
      totalLeadsCard.old_count,
      readNestedFaceCount(totalLeadsCard, "value", "old"),
    ),
  });
  // Leads on this card are created in-range — NEW leads face = total leads.
  const leadsNew =
    leadsSplit.explicitNewPresent ? leadsSplit.newCount : leadsCount;
  const leadsOld = leadsSplit.oldCount;

  const scheduledSplit = resolveNewOldCount({
    total: scheduledCount,
    explicitNew: firstPresentNum(
      counts.scheduledNew,
      counts.scheduled_new,
      counts.meetingsNew,
      counts.meetings_new,
      leadToMeeting.scheduledNew,
      readNestedFaceCount(leadToMeeting, "scheduled", "new"),
    ),
    explicitOld: firstPresentNum(
      counts.scheduledOld,
      counts.scheduled_old,
      counts.meetingsOld,
      counts.meetings_old,
      leadToMeeting.scheduledOld,
      readNestedFaceCount(leadToMeeting, "scheduled", "old"),
    ),
  });
  const scheduledNew = scheduledSplit.newCount;
  const scheduledOld = scheduledSplit.oldCount;
  const meetingsNew = scheduledNew;
  const meetingsOld = scheduledOld;

  const successfulSplit = resolveNewOldCount({
    total: successfulCount,
    explicitNew: firstPresentNum(
      counts.successfulNew,
      counts.successful_new,
      leadToMeeting.successfulNew,
      leadToMeeting.numeratorNew,
      readNestedFaceCount(leadToMeeting, "successful", "new"),
      readNestedFaceCount(leadToMeeting, "numerator", "new"),
    ),
    explicitOld: firstPresentNum(
      counts.successfulOld,
      counts.successful_old,
      leadToMeeting.successfulOld,
      leadToMeeting.numeratorOld,
      readNestedFaceCount(leadToMeeting, "successful", "old"),
      readNestedFaceCount(leadToMeeting, "numerator", "old"),
    ),
  });
  const successfulNew = successfulSplit.newCount;
  const successfulOld = successfulSplit.oldCount;

  const bookingsSplit = resolveNewOldCount({
    total: bookingsCount,
    explicitNew: firstPresentNum(
      counts.bookingsNew,
      counts.bookings_new,
      meetingToBooking.numeratorNew,
      meetingToBooking.bookingCountNew,
      conversion.numeratorNew,
      readNestedFaceCount(meetingToBooking, "numerator", "new"),
    ),
    explicitOld: firstPresentNum(
      counts.bookingsOld,
      counts.bookings_old,
      meetingToBooking.numeratorOld,
      meetingToBooking.bookingCountOld,
      conversion.numeratorOld,
      readNestedFaceCount(meetingToBooking, "numerator", "old"),
    ),
  });
  const bookingsNew = bookingsSplit.newCount;
  const bookingsOld = bookingsSplit.oldCount;

  const closedWonSplit = resolveNewOldCount({
    total: closedWonCount,
    explicitNew: firstPresentNum(
      counts.closedWonNew,
      counts.closed_won_new,
      conversion.numeratorNew,
      conversion.closedCountNew,
      readSegmentCount(conversion, "numerator", "new"),
      readNestedFaceCount(conversion, "numerator", "new"),
    ),
    explicitOld: firstPresentNum(
      counts.closedWonOld,
      counts.closed_won_old,
      conversion.numeratorOld,
      conversion.closedCountOld,
      readSegmentCount(conversion, "numerator", "old"),
      readNestedFaceCount(conversion, "numerator", "old"),
    ),
  });
  const closedWonNew = closedWonSplit.newCount;
  const closedWonOld = closedWonSplit.oldCount;

  // Event window: successful ÷ leads created in range.
  const leadMeetingNum = asNum(
    leadToMeeting.numerator,
    asNum(leadToMeeting.successfulCount, asNum(successfulCount, leadMeetingParsedEarly?.num ?? 0)),
  );
  const leadMeetingDen = asNum(
    leadToMeeting.denominator,
    asNum(
      leadToMeeting.leadCount,
      asNum(leadsCount, leadMeetingParsedEarly?.den ?? 0),
    ),
  );
  // Event window: punch bookings ÷ successful.
  const meetingBookingNum = asNum(
    meetingToBooking.numerator,
    asNum(
      meetingToBooking.bookingCount,
      asNum(bookingsCount, meetingBookingParsedEarly?.num ?? 0),
    ),
  );
  const meetingBookingDen = asNum(
    meetingToBooking.denominator,
    asNum(
      meetingToBooking.successfulCount,
      asNum(
        meetingToBooking.meetingCount,
        asNum(successfulCount, asNum(meetingsCount, meetingBookingParsedEarly?.den ?? 0)),
      ),
    ),
  );
  // Event window: punch bookings ÷ leads created.
  const conversionNum = asNum(
    conversion.numerator,
    asNum(
      conversion.bookingCount,
      asNum(
        conversion.closedCount,
        asNum(bookingsCount, asNum(closedWonCount, conversionParsedEarly?.num ?? 0)),
      ),
    ),
  );
  const conversionDen = asNum(
    conversion.denominator,
    asNum(
      conversion.leadCount,
      asNum(leadsCount, conversionParsedEarly?.den ?? 0),
    ),
  );

  // NEW face: Hub *New only (including 0). Never fall back to Total window counts.
  // Lead→Meeting NEW = successfulNew ÷ leads (created in range).
  const leadMeetingNumNew = asNum(
    firstPresentNum(
      leadToMeeting.successfulNew,
      leadToMeeting.numeratorNew,
      counts.successfulNew,
      counts.successful_new,
      readNestedFaceCount(leadToMeeting, "successful", "new"),
      readNestedFaceCount(leadToMeeting, "numerator", "new"),
    ),
    successfulNew,
  );
  const leadMeetingDenNew = asNum(
    firstPresentNum(
      leadToMeeting.denominatorNew,
      leadToMeeting.leadCount,
      counts.leads,
      readNestedFaceCount(leadToMeeting, "denominator", "new"),
    ),
    leadsCount,
  );
  const leadMeetingNumOld = asNum(
    firstPresentNum(
      leadToMeeting.successfulOld,
      leadToMeeting.numeratorOld,
      readNestedFaceCount(leadToMeeting, "successful", "old"),
      readNestedFaceCount(leadToMeeting, "numerator", "old"),
    ),
    successfulOld,
  );
  // Do not invent an OLD lead denominator for Lead→Meeting.
  const leadMeetingDenOld = asNum(
    firstPresentNum(
      leadToMeeting.denominatorOld,
      readNestedFaceCount(leadToMeeting, "denominator", "old"),
    ),
    0,
  );

  // Meeting→Booking NEW = bookingsNew ÷ successfulNew.
  const meetingBookingNumNew = asNum(
    firstPresentNum(
      meetingToBooking.numeratorNew,
      counts.bookingsNew,
      counts.bookings_new,
      readNestedFaceCount(meetingToBooking, "numerator", "new"),
    ),
    bookingsNew,
  );
  const meetingBookingDenNew = asNum(
    firstPresentNum(
      meetingToBooking.denominatorNew,
      meetingToBooking.successfulNew,
      counts.successfulNew,
      counts.successful_new,
      readNestedFaceCount(meetingToBooking, "denominator", "new"),
    ),
    successfulNew,
  );
  const meetingBookingNumOld = asNum(
    firstPresentNum(
      meetingToBooking.numeratorOld,
      readNestedFaceCount(meetingToBooking, "numerator", "old"),
    ),
    bookingsOld,
  );
  const meetingBookingDenOld = asNum(
    firstPresentNum(
      meetingToBooking.denominatorOld,
      readNestedFaceCount(meetingToBooking, "denominator", "old"),
    ),
    successfulOld,
  );

  // Conversion NEW = bookingsNew ÷ leads.
  const conversionNumNew = asNum(
    firstPresentNum(
      conversion.numeratorNew,
      counts.bookingsNew,
      counts.bookings_new,
      readSegmentCount(conversion, "numerator", "new"),
      readNestedFaceCount(conversion, "numerator", "new"),
    ),
    bookingsNew,
  );
  const conversionDenNew = asNum(
    firstPresentNum(
      conversion.denominatorNew,
      conversion.leadCount,
      counts.leads,
      readSegmentCount(conversion, "denominator", "new"),
      readNestedFaceCount(conversion, "denominator", "new"),
    ),
    leadsCount,
  );
  const conversionNumOld = asNum(
    firstPresentNum(
      conversion.numeratorOld,
      readSegmentCount(conversion, "numerator", "old"),
      readNestedFaceCount(conversion, "numerator", "old"),
    ),
    closedWonOld,
  );
  // Do not invent an OLD lead denominator for Conversion %.
  const conversionDenOld = asNum(
    firstPresentNum(
      conversion.denominatorOld,
      readSegmentCount(conversion, "denominator", "old"),
      readNestedFaceCount(conversion, "denominator", "old"),
    ),
    0,
  );

  const totalLeadsValue = asNum(
    totalLeadsCard.value,
    asNum(totalLeadsCard.leadCount, leadsCount),
  );
  const totalLeadsNew = leadsNew;
  const totalLeadsOld = leadsOld;

  const cohortRaw =
    wrapped.cohort && typeof wrapped.cohort === "object"
      ? (wrapped.cohort as Record<string, unknown>)
      : root.cohort && typeof root.cohort === "object"
        ? (root.cohort as Record<string, unknown>)
        : null;
  const cohortMode = hubLabel(
    cohortRaw?.mode,
    "event_window",
  ) as NonNullable<PerformanceCards["cohort"]>["mode"];
  const hasRealNewCohort =
    cohortMode === "event_window_with_new" ||
    successfulSplit.explicitNewPresent ||
    bookingsSplit.explicitNewPresent;

  const l2mFlipEnabled = asCardFlag(
    leadToMeeting.flipEnabled ?? leadToMeeting.flip_enabled,
    hasRealNewCohort,
  );
  const l2mNewOldSplit = asCardFlag(
    leadToMeeting.newOldSplit ?? leadToMeeting.new_old_split,
    hasRealNewCohort,
  );
  const m2bFlipEnabled = asCardFlag(
    meetingToBooking.flipEnabled ?? meetingToBooking.flip_enabled,
    hasRealNewCohort,
  );
  const m2bNewOldSplit = asCardFlag(
    meetingToBooking.newOldSplit ?? meetingToBooking.new_old_split,
    hasRealNewCohort,
  );
  const convFlipEnabled = asCardFlag(
    conversion.flipEnabled ?? conversion.flip_enabled,
    hasRealNewCohort,
  );
  const convNewOldSplit = asCardFlag(
    conversion.newOldSplit ?? conversion.new_old_split,
    hasRealNewCohort,
  );

  // Hub NEW % only — never invent successful÷successful on FE.
  const l2mPercentNew = asOptionalPercent(
    leadToMeeting.valuePercentNew ?? leadToMeeting.value_percent_new,
  );
  const m2bPercentNew = asOptionalPercent(
    meetingToBooking.valuePercentNew ?? meetingToBooking.value_percent_new,
  );
  const convPercentNew = asOptionalPercent(
    conversion.valuePercentNew ?? conversion.value_percent_new,
  );

  const l2mCountDetailNew = hubCountDetail(
    leadToMeeting.countDetailNew ?? leadToMeeting.count_detail_new,
    `${formatInsightsCount(leadMeetingNumNew)} successful from ${formatInsightsCount(leadMeetingDenNew)} leads`,
  );
  const m2bCountDetailNew = hubCountDetail(
    meetingToBooking.countDetailNew ?? meetingToBooking.count_detail_new,
    `${formatInsightsCount(meetingBookingNumNew)} bookings from ${formatInsightsCount(meetingBookingDenNew)} successful`,
  );
  const convCountDetailNew = hubCountDetail(
    conversion.countDetailNew ?? conversion.count_detail_new,
    `${formatInsightsCount(conversionNumNew)} bookings from ${formatInsightsCount(conversionDenNew)} leads`,
  );
  const l2mCountDetailOld = hubCountDetail(
    leadToMeeting.countDetailOld ?? leadToMeeting.count_detail_old,
  );
  const m2bCountDetailOld = hubCountDetail(
    meetingToBooking.countDetailOld ?? meetingToBooking.count_detail_old,
  );
  const convCountDetailOld = hubCountDetail(
    conversion.countDetailOld ?? conversion.count_detail_old,
  );

  return {
    targets: {
      bookingValueInr: bookingTargetInr,
      leadToMeetingPercent: leadTarget,
      meetingToBookingPercent: meetingTarget,
    },
    cohort: {
      mode: cohortMode,
    },
    counts: {
      leads: leadsCount,
      leadsNew,
      leadsOld,
      meetings: meetingsCount,
      meetingsNew,
      meetingsOld,
      scheduled: scheduledCount,
      scheduledNew,
      scheduledOld,
      successful: successfulCount,
      successfulNew,
      successfulOld,
      bookings: bookingsCount,
      bookingsNew,
      bookingsOld,
      closedWon: closedWonCount,
      closedWonNew,
      closedWonOld,
      funnel: normalizePerformanceFunnel(
        counts.funnel,
        leadsCount,
        meetingsCount,
        bookingsCount,
        closedWonCount,
        leadToMeeting,
        meetingToBooking,
        conversion,
        {
          scheduled: scheduledCount,
          scheduledNew,
          scheduledOld,
          successful: successfulCount,
          successfulNew,
          successfulOld,
        },
      ),
    },
    cards: {
      bookingValue: {
        cardKey: "bookingValue",
        title: hubLabel(booking.title, "Booking Value"),
        valueInr: asNum(booking.valueInr),
        valueLabel: hubLabel(booking.valueLabel, "₹0"),
        targetInr: asNum(booking.targetInr, bookingTargetInr),
        targetLabel: hubLabel(booking.targetLabel, "₹3 Cr"),
        completionPercent: asNum(booking.completionPercent),
        progressRatio: asNum(booking.progressRatio),
        status: asCardStatus(booking.status),
        tone: asTone(booking.tone),
      },
      weightedPipeline: {
        cardKey: "weightedPipeline",
        title: hubLabel(pipeline.title, "Weighted Pipeline"),
        valueInr: asNum(pipeline.valueInr),
        valueLabel: hubLabel(pipeline.valueLabel, "₹0"),
        unweightedValueInr: asNum(pipeline.unweightedValueInr),
        remainingTargetInr: asNum(pipeline.remainingTargetInr),
        remainingTargetLabel: hubLabel(pipeline.remainingTargetLabel, "₹0"),
        coverageX: asNum(pipeline.coverageX),
        coverageLabel: hubLabel(pipeline.coverageLabel, "0.0x"),
        status: asCardStatus(pipeline.status),
        tone: asTone(pipeline.tone),
      },
      totalLeads: {
        cardKey: "totalLeads",
        title: hubLabel(
          totalLeadsCard.displayTitle ?? totalLeadsCard.title,
          "Total Leads",
        ),
        displayTitle: hubLabel(
          totalLeadsCard.displayTitle,
          hubLabel(totalLeadsCard.title, "TOTAL LEADS"),
        ),
        value: totalLeadsValue,
        leadCount: asNum(totalLeadsCard.leadCount, totalLeadsValue),
        countLabel: hubCountDetail(
          totalLeadsCard.countLabel ?? totalLeadsCard.count_label,
          `${formatInsightsCount(totalLeadsValue)} leads`,
        ),
        newCount: totalLeadsNew,
        oldCount: totalLeadsOld,
        variancePercent: asNum(totalLeadsCard.variancePercent),
        varianceLabel: hubLabel(totalLeadsCard.varianceLabel, "0%"),
        trend: asTrend(totalLeadsCard.trend),
        status: asCardStatus(totalLeadsCard.status),
        tone: asTone(totalLeadsCard.tone),
        progressRatio:
          totalLeadsCard.progressRatio == null
            ? null
            : asNum(totalLeadsCard.progressRatio),
      },
      leadToMeeting: {
        cardKey: "leadToMeeting",
        title: hubLabel(
          leadToMeeting.displayTitle ?? leadToMeeting.title,
          "Lead → Meeting",
        ),
        displayTitle: hubLabel(
          leadToMeeting.displayTitle,
          hubLabel(leadToMeeting.title, "LEAD → MEETING CONV %"),
        ),
        primaryScope: hubLabel(
          leadToMeeting.primaryScope ?? leadToMeeting.primary_scope,
          "window_total",
        ),
        valuePercent: asNum(leadToMeeting.valuePercent),
        valuePercentNew: l2mPercentNew,
        targetPercent: asNum(leadToMeeting.targetPercent, leadTarget),
        variancePercent: asNum(leadToMeeting.variancePercent),
        varianceLabel: hubLabel(leadToMeeting.varianceLabel, "0%"),
        leadCount: leadMeetingDen,
        meetingCount: asNum(leadToMeeting.meetingCount, leadMeetingNum),
        successfulCount: leadMeetingNum,
        scheduledCount: asNum(leadToMeeting.scheduledCount, scheduledCount),
        metric: hubLabel(
          leadToMeeting.metric,
          "meeting_successful_event_in_window",
        ) as LeadToMeetingCard["metric"],
        excludesDrr:
          leadToMeeting.excludesDrr === true ||
          leadToMeeting.excludes_drr === true ||
          String(leadToMeeting.excludesDrr ?? leadToMeeting.excludes_drr ?? "")
            .trim()
            .toLowerCase() === "true",
        numerator: leadMeetingNum,
        denominator: leadMeetingDen,
        numeratorNew: leadMeetingNumNew,
        denominatorNew: leadMeetingDenNew,
        numeratorOld: leadMeetingNumOld,
        denominatorOld: leadMeetingDenOld,
        countLabel: hubConversionCountLabel(
          leadToMeeting.countLabel ?? leadToMeeting.count_label,
          leadMeetingNum,
          leadMeetingDen,
        ),
        countDetail: hubCountDetail(
          leadToMeeting.countDetail ?? leadToMeeting.count_detail,
          `${formatInsightsCount(leadMeetingNum)} successful from ${formatInsightsCount(leadMeetingDen)} leads`,
          leadToMeeting.countLabel ?? leadToMeeting.count_label,
        ),
        countDetailNew: l2mCountDetailNew,
        countDetailOld: l2mCountDetailOld || undefined,
        flipEnabled: l2mFlipEnabled,
        newOldSplit: l2mNewOldSplit,
        formula: hubLabel(
          leadToMeeting.formula,
          "meeting successful events / leads created",
        ),
        trend: asTrend(leadToMeeting.trend),
        status: asCardStatus(leadToMeeting.status),
        tone: asTone(leadToMeeting.tone),
      },
      meetingToBooking: {
        cardKey: "meetingToBooking",
        title: hubLabel(
          meetingToBooking.displayTitle ?? meetingToBooking.title,
          "Meeting → Booking",
        ),
        displayTitle: hubLabel(
          meetingToBooking.displayTitle,
          hubLabel(meetingToBooking.title, "MEETING → BOOKING CONV"),
        ),
        primaryScope: hubLabel(
          meetingToBooking.primaryScope ?? meetingToBooking.primary_scope,
          "window_total",
        ),
        valuePercent: asNum(meetingToBooking.valuePercent),
        valuePercentNew: m2bPercentNew,
        targetPercent: asNum(meetingToBooking.targetPercent, meetingTarget),
        variancePercent: asNum(meetingToBooking.variancePercent),
        varianceLabel: hubLabel(meetingToBooking.varianceLabel, "0% VAR"),
        meetingCount: asNum(meetingToBooking.meetingCount, meetingBookingDen),
        bookingCount: asNum(meetingToBooking.bookingCount, meetingBookingNum),
        successfulCount: asNum(
          meetingToBooking.successfulCount,
          meetingBookingDen,
        ),
        dateBasis: hubLabel(
          meetingToBooking.dateBasis ?? meetingToBooking.date_basis,
          "punch",
        ),
        numerator: meetingBookingNum,
        denominator: meetingBookingDen,
        numeratorNew: meetingBookingNumNew,
        denominatorNew: meetingBookingDenNew,
        numeratorOld: meetingBookingNumOld,
        denominatorOld: meetingBookingDenOld,
        countLabel: hubConversionCountLabel(
          meetingToBooking.countLabel ?? meetingToBooking.count_label,
          meetingBookingNum,
          meetingBookingDen,
        ),
        countDetail: hubCountDetail(
          meetingToBooking.countDetail ?? meetingToBooking.count_detail,
          `${formatInsightsCount(meetingBookingNum)} bookings from ${formatInsightsCount(meetingBookingDen)} successful`,
          meetingToBooking.countLabel ?? meetingToBooking.count_label,
        ),
        countDetailNew: m2bCountDetailNew,
        countDetailOld: m2bCountDetailOld || undefined,
        flipEnabled: m2bFlipEnabled,
        newOldSplit: m2bNewOldSplit,
        formula: hubLabel(
          meetingToBooking.formula,
          "punch bookings / meeting successful",
        ),
        trend: asTrend(meetingToBooking.trend),
        status: asCardStatus(meetingToBooking.status),
        tone: asTone(meetingToBooking.tone),
      },
      conversion: {
        cardKey: "conversion",
        title: hubLabel(conversion.displayTitle ?? conversion.title, "Conversion %"),
        displayTitle: hubLabel(
          conversion.displayTitle,
          hubLabel(conversion.title, "CONVERSION %"),
        ),
        primaryScope: hubLabel(
          conversion.primaryScope ?? conversion.primary_scope,
          "window_total",
        ),
        // NaN when Hub omitted conversion % — FE falls back to kpis.conversionPercent.
        // Do not coerce missing valuePercent → 0 (hides the KPI fallback).
        valuePercent:
          conversionCardPresent &&
          conversion.valuePercent != null &&
          conversion.valuePercent !== ""
            ? asNum(conversion.valuePercent)
            : Number.NaN,
        valuePercentNew: convPercentNew,
        targetPercent: asNum(conversion.targetPercent),
        variancePercent:
          conversionCardPresent &&
          conversion.variancePercent != null &&
          conversion.variancePercent !== ""
            ? asNum(conversion.variancePercent)
            : Number.NaN,
        varianceLabel: conversionCardPresent
          ? hubLabel(conversion.varianceLabel, "0%")
          : "",
        leadCount: asNum(conversion.leadCount, conversionDen),
        bookingCount: asNum(conversion.bookingCount, conversionNum),
        closedCount: asNum(
          conversion.closedCount,
          asNum(conversion.bookingCount, conversionNum),
        ),
        dateBasis: hubLabel(
          conversion.dateBasis ?? conversion.date_basis,
          "punch",
        ),
        numerator: conversionNum,
        denominator: conversionDen,
        numeratorNew: conversionNumNew,
        denominatorNew: conversionDenNew,
        numeratorOld: conversionNumOld,
        denominatorOld: conversionDenOld,
        countLabel: hubConversionCountLabel(
          conversion.countLabel ?? conversion.count_label,
          conversionNum,
          conversionDen,
        ),
        countDetail: hubCountDetail(
          conversion.countDetail ?? conversion.count_detail,
          `${formatInsightsCount(conversionNum)} bookings from ${formatInsightsCount(conversionDen)} leads`,
          conversion.countLabel ?? conversion.count_label,
        ),
        countDetailNew: convCountDetailNew,
        countDetailOld: convCountDetailOld || undefined,
        flipEnabled: convFlipEnabled,
        newOldSplit: convNewOldSplit,
        meetingToClosedLabel: hubCountDetail(
          conversion.meetingToClosedLabel ??
            conversion.meeting_to_closed_label,
        ),
        formula: hubLabel(conversion.formula, "punch bookings / leads created"),
        trend: asTrend(conversion.trend),
        status: asCardStatus(conversion.status),
        tone: asTone(conversion.tone),
      },
    },
  };
}

/** First finite number among candidates; `null` if none (keeps explicit 0). */
function firstPresentNum(...values: unknown[]): number | null {
  for (const value of values) {
    if (value == null || value === "") continue;
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

/**
 * New/Old split for performance cards.
 * Trust Hub explicit `*New` including 0 (real empty new-lead cohort).
 * When Hub omits both, New defaults to 0 — FE must not invent New = Total.
 */
function resolveNewOldCount(args: {
  total: number;
  explicitNew: number | null;
  explicitOld: number | null;
}): { newCount: number; oldCount: number; explicitNewPresent: boolean } {
  const total = Number.isFinite(args.total) ? Math.max(0, args.total) : 0;
  if (args.explicitNew != null && args.explicitOld != null) {
    return {
      newCount: Math.max(0, args.explicitNew),
      oldCount: Math.max(0, args.explicitOld),
      explicitNewPresent: true,
    };
  }
  if (args.explicitNew != null) {
    const neu = Math.max(0, args.explicitNew);
    return {
      newCount: neu,
      oldCount: Math.max(0, total - neu),
      explicitNewPresent: true,
    };
  }
  if (args.explicitOld != null) {
    const old = Math.max(0, args.explicitOld);
    return {
      newCount: Math.max(0, total - old),
      oldCount: old,
      explicitNewPresent: true,
    };
  }
  return { newCount: 0, oldCount: 0, explicitNewPresent: false };
}

function asOptionalPercent(raw: unknown): number | undefined {
  if (raw == null || raw === "") return undefined;
  const n = Number(raw);
  return Number.isFinite(n) ? n : undefined;
}

function asCardFlag(raw: unknown, fallback = false): boolean {
  if (typeof raw === "boolean") return raw;
  const s = String(raw ?? "").trim().toLowerCase();
  if (s === "true" || s === "1") return true;
  if (s === "false" || s === "0") return false;
  return fallback;
}

/** Hub may nest new/old under `segments.numerator.newCount` etc. */
function readSegmentCount(
  card: Record<string, unknown>,
  segmentKey: "numerator" | "denominator" | "value",
  face: "new" | "old",
): number {
  const segments =
    card.segments && typeof card.segments === "object"
      ? (card.segments as Record<string, unknown>)
      : null;
  const segment =
    segments && segments[segmentKey] && typeof segments[segmentKey] === "object"
      ? (segments[segmentKey] as Record<string, unknown>)
      : null;
  if (!segment) return Number.NaN;
  if (face === "new") {
    return asNum(segment.newCount ?? segment.new_count ?? segment.new);
  }
  return asNum(segment.oldCount ?? segment.old_count ?? segment.old);
}

/**
 * Hub alternate shape:
 *   card.new.numerator / card.old.denominator
 *   card.new.value / card.old.value
 *   card.new.scheduled / card.new.successful (Lead → Meeting Pre-10)
 */
function readNestedFaceCount(
  card: Record<string, unknown>,
  field: "numerator" | "denominator" | "value" | "scheduled" | "successful",
  face: "new" | "old",
): number | null {
  const faceObj =
    card[face] && typeof card[face] === "object"
      ? (card[face] as Record<string, unknown>)
      : null;
  if (!faceObj) return null;
  return firstPresentNum(faceObj[field], faceObj.count, faceObj.value);
}

/** Parse Hub `countLabel` like "68 / 200" or "68 meetings · 200 leads". */
function parseHubCountPair(label: unknown): { num: number; den: number } | null {
  const s = asStr(label).trim();
  if (!s) return null;
  const m = s.match(/(\d[\d,]*)\s*(?:\/|·|\|)\s*(\d[\d,]*)/);
  if (!m) return null;
  const num = Number(String(m[1]).replace(/,/g, ""));
  const den = Number(String(m[2]).replace(/,/g, ""));
  if (!Number.isFinite(num) || !Number.isFinite(den)) return null;
  return { num, den };
}

/** Prefer Hub `countLabel`; else `numerator / denominator` (en-IN). Never recompute %. */
function hubConversionCountLabel(
  rawLabel: unknown,
  numerator: number,
  denominator: number,
): string {
  const hub = asStr(rawLabel).trim();
  if (hub) return hub;
  return `${formatInsightsCount(numerator)} / ${formatInsightsCount(denominator)}`;
}

/** Prefer Hub `countDetail` / funnel prose; else compact `countLabel`. Never invent math. */
function hubCountDetail(
  ...candidates: unknown[]
): string | undefined {
  for (const value of candidates) {
    const s = asStr(value).trim();
    if (s) return s;
  }
  return undefined;
}

function normalizePerformanceFunnel(
  raw: unknown,
  leads: number,
  meetings: number,
  bookings: number,
  closedWon: number,
  leadToMeeting: Record<string, unknown>,
  meetingToBooking: Record<string, unknown>,
  conversion: Record<string, unknown>,
  pre10?: {
    scheduled: number;
    scheduledNew: number;
    scheduledOld: number;
    successful: number;
    successfulNew: number;
    successfulOld: number;
  },
): PerformanceFunnelCounts {
  const o =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const scheduled = asNum(o.scheduled, asNum(pre10?.scheduled, meetings));
  const successful = asNum(o.successful, pre10?.successful ?? 0);
  return {
    leads: asNum(o.leads, leads),
    meetings: asNum(o.meetings, scheduled),
    scheduled,
    scheduledNew: asNum(o.scheduledNew ?? o.scheduled_new, pre10?.scheduledNew ?? 0),
    scheduledOld: asNum(o.scheduledOld ?? o.scheduled_old, pre10?.scheduledOld ?? 0),
    successful,
    successfulNew: asNum(o.successfulNew ?? o.successful_new, pre10?.successfulNew ?? 0),
    successfulOld: asNum(o.successfulOld ?? o.successful_old, pre10?.successfulOld ?? 0),
    bookings: asNum(o.bookings, bookings),
    closedWon: asNum(o.closedWon ?? o.closed_won, closedWon),
    leadToMeetingLabel: hubCountDetail(
      o.leadToMeetingLabel,
      o.lead_to_meeting_label,
      leadToMeeting.countDetail,
      leadToMeeting.count_detail,
      `${formatInsightsCount(successful)} successful from ${formatInsightsCount(asNum(o.leads, leads))} leads`,
    ),
    meetingToBookingLabel: hubCountDetail(
      o.meetingToBookingLabel,
      o.meeting_to_booking_label,
      meetingToBooking.countDetail,
      meetingToBooking.count_detail,
      `${formatInsightsCount(asNum(o.bookings, bookings))} bookings from ${formatInsightsCount(successful)} successful`,
    ),
    conversionLabel: hubCountDetail(
      o.conversionLabel,
      o.conversion_label,
      conversion.countDetail,
      conversion.count_detail,
      `${formatInsightsCount(asNum(o.bookings, asNum(o.closedWon ?? o.closed_won, closedWon)))} bookings from ${formatInsightsCount(asNum(o.leads, leads))} leads`,
    ),
    meetingToClosedLabel: hubCountDetail(
      o.meetingToClosedLabel,
      o.meeting_to_closed_label,
      conversion.meetingToClosedLabel,
      conversion.meeting_to_closed_label,
    ),
  };
}

function normalizeLostFunnel(
  raw: unknown,
): InsightsDashboard["lostFunnel"] {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const stages = asArray<Record<string, unknown>>(o.stages).map((s) => ({
    stageKey: asStr(s.stageKey),
    stageLabel: asStr(s.stageLabel, asStr(s.stageKey)),
    count: asNum(s.count),
    dropPercent: asNum(s.dropPercent),
  }));
  if (stages.length === 0) return undefined;
  const total = asNum(o.total, stages.reduce((sum, s) => sum + s.count, 0));
  return { total, stages };
}

function normalizeHoldFunnel(
  raw: unknown,
): InsightsDashboard["holdFunnel"] {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as Record<string, unknown>;
  const stages = asArray<Record<string, unknown>>(o.stages).map((s) => ({
    stageKey: asStr(s.stageKey),
    stageLabel: asStr(s.stageLabel, asStr(s.stageKey)),
    count: asNum(s.count),
    sharePercent: asNum(s.sharePercent),
  }));
  if (stages.length === 0) return undefined;
  const total = asNum(o.total, stages.reduce((sum, s) => sum + s.count, 0));
  return { total, stages };
}

function normalizeHoldPathByStage(
  raw: unknown,
): InsightsDashboard["holdPathByStage"] {
  if (!raw || typeof raw !== "object") return undefined;
  const out: InsightsHoldPathByStage = {};
  for (const [rawKey, value] of Object.entries(raw as Record<string, unknown>)) {
    const key = asStr(rawKey).trim();
    if (!key || !value || typeof value !== "object") continue;
    const o = value as Record<string, unknown>;
    const substages = asArray<Record<string, unknown>>(o.substages).map((s) => ({
      subStageKey: asStr(s.subStageKey, asStr(s.title)),
      title: asStr(s.title, asStr(s.subStageKey)),
      count: asNum(s.count),
    }));
    out[key] = {
      holdTotal: asNum(
        o.holdTotal,
        substages.reduce((sum, row) => sum + row.count, 0),
      ),
      substages,
    };
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeConversionPercentValue(raw: unknown): number {
  if (raw == null || raw === "") return 0;
  const text = String(raw).trim().replace(/%/g, "");
  const n = Number(text);
  if (!Number.isFinite(n) || n < 0) return 0;
  // Hub sometimes sends 0–1 fraction when counts are omitted.
  if (n > 0 && n <= 1) return Math.round(n * 1000) / 10;
  return Math.round(n * 10) / 10;
}

function normalizeConversionTrend(raw: unknown): InsightsConversionTrend {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const pointsRaw = asArray<Record<string, unknown>>(
    o.points ?? o.weeks ?? o.months ?? o.series,
  );
  const granularityRaw = asStr(o.granularity, "").toLowerCase();
  const granularity =
    granularityRaw === "week" || granularityRaw === "month" || granularityRaw === "day"
      ? (granularityRaw as "week" | "month" | "day")
      : null;
  return {
    changePercent:
      o.changePercent == null && o.change_percent == null
        ? null
        : asNum(o.changePercent ?? o.change_percent),
    granularity,
    timezone:
      o.timezone == null ? null : asStr(o.timezone, "Asia/Kolkata") || null,
    points: pointsRaw.map((p, i) => {
      const label =
        asStr(
          p.label ??
            p.periodLabel ??
            p.weekLabel ??
            p.monthLabel ??
            p.period ??
            p.week ??
            p.month,
          "",
        ) || `W${i + 1}`;
      const pct = normalizeConversionPercentValue(
        p.conversionPercent ??
          p.conversion_percent ??
          p.closedRate ??
          p.closed_rate ??
          p.rate ??
          p.percent ??
          p.value,
      );
      const leadCountRaw =
        p.leadCount ?? p.lead_count ?? p.leads ?? p.denominator ?? p.count;
      const convertedRaw =
        p.convertedCount ??
        p.converted_count ??
        p.closedCount ??
        p.closed_count ??
        p.numerator;
      const convertedNewRaw =
        p.convertedNewCount ?? p.converted_new_count ?? p.closedNew ?? p.closed_new;
      const convertedOldRaw =
        p.convertedOldCount ?? p.converted_old_count ?? p.closedOld ?? p.closed_old;
      const cohortRaw =
        p.cohortConvertedCount ?? p.cohort_converted_count ?? p.cohortConverted;
      const pctAllRaw =
        p.conversionPercentAll ?? p.conversion_percent_all;
      const pctCohortRaw =
        p.conversionPercentCohort ?? p.conversion_percent_cohort;
      return {
        label,
        conversionPercent: pct,
        conversionPercentAll:
          pctAllRaw == null
            ? undefined
            : normalizeConversionPercentValue(pctAllRaw),
        conversionPercentCohort:
          pctCohortRaw == null
            ? undefined
            : normalizeConversionPercentValue(pctCohortRaw),
        leadCount: leadCountRaw == null ? undefined : asNum(leadCountRaw),
        convertedCount: convertedRaw == null ? undefined : asNum(convertedRaw),
        convertedNewCount:
          convertedNewRaw == null ? undefined : asNum(convertedNewRaw),
        convertedOldCount:
          convertedOldRaw == null ? undefined : asNum(convertedOldRaw),
        cohortConvertedCount:
          cohortRaw == null ? undefined : asNum(cohortRaw),
        count: leadCountRaw == null ? undefined : asNum(leadCountRaw),
      };
    }),
    bucketField:
      o.bucketField == null && o.bucket_field == null
        ? null
        : asStr(o.bucketField ?? o.bucket_field),
    numeratorRule:
      o.numeratorRule == null && o.numerator_rule == null
        ? null
        : asStr(o.numeratorRule ?? o.numerator_rule),
    denominatorRule:
      o.denominatorRule == null && o.denominator_rule == null
        ? null
        : asStr(o.denominatorRule ?? o.denominator_rule),
  };
}

export function normalizeClosedBreakdown(
  raw: unknown,
): InsightsClosedBreakdown | null {
  if (raw == null || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const leadsCreated = asNum(o.leadsCreated ?? o.leads_created ?? o.leads);
  const closedTotal = asNum(o.closedTotal ?? o.closed_total ?? o.closed);
  const closedNew = asNum(o.closedNew ?? o.closed_new);
  const closedOld = asNum(o.closedOld ?? o.closed_old);
  const conversionPercentNew = normalizeConversionPercentValue(
    o.conversionPercentNew ?? o.conversion_percent_new,
  );
  const conversionPercentAll = normalizeConversionPercentValue(
    o.conversionPercentAll ?? o.conversion_percent_all,
  );
  return {
    leadsCreated,
    closedTotal,
    closedNew,
    closedOld,
    conversionPercentNew,
    conversionPercentAll,
    newLeadRule:
      o.newLeadRule == null && o.new_lead_rule == null
        ? null
        : asStr(o.newLeadRule ?? o.new_lead_rule),
    oldLeadRule:
      o.oldLeadRule == null && o.old_lead_rule == null
        ? null
        : asStr(o.oldLeadRule ?? o.old_lead_rule),
    closedRule:
      o.closedRule == null && o.closed_rule == null
        ? null
        : asStr(o.closedRule ?? o.closed_rule),
    periodStart:
      o.periodStart == null && o.period_start == null
        ? null
        : asStr(o.periodStart ?? o.period_start),
    periodEnd:
      o.periodEnd == null && o.period_end == null
        ? null
        : asStr(o.periodEnd ?? o.period_end),
    hubImplemented:
      typeof o.hubImplemented === "boolean"
        ? o.hubImplemented
        : o.hub_implemented == null
          ? undefined
          : Boolean(o.hub_implemented),
  };
}

/** Derive month strip from enriched week points when closedBreakdown is absent. */
export function closedBreakdownFromConversionTrend(
  trend: InsightsConversionTrend | null | undefined,
): InsightsClosedBreakdown | null {
  const points = trend?.points ?? [];
  if (points.length === 0) return null;
  let leadsCreated = 0;
  let closedTotal = 0;
  let closedNew = 0;
  let closedOld = 0;
  let hasSplit = false;
  for (const p of points) {
    leadsCreated += Number(p.leadCount ?? p.count ?? 0) || 0;
    closedTotal += Number(p.convertedCount ?? 0) || 0;
    if (p.convertedNewCount != null || p.convertedOldCount != null) {
      hasSplit = true;
      closedNew += Number(p.convertedNewCount ?? 0) || 0;
      closedOld += Number(p.convertedOldCount ?? 0) || 0;
    }
  }
  if (!hasSplit) return null;
  return {
    leadsCreated,
    closedTotal: closedTotal || closedNew + closedOld,
    closedNew,
    closedOld,
    conversionPercentNew:
      leadsCreated > 0
        ? Math.round((closedNew / leadsCreated) * 1000) / 10
        : 0,
    conversionPercentAll:
      leadsCreated > 0
        ? Math.round(((closedTotal || closedNew + closedOld) / leadsCreated) * 1000) /
          10
        : 0,
  };
}

/** Normalize Hub payload so UI can rely on a stable shape. */
export function normalizeInsightsDashboard(raw: unknown): InsightsDashboard {
  // Prefer `data` envelope (same as other Insights endpoints).
  const unwrapped = unwrapInsightsPayload(raw);
  const root =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  // Merge so top-level extras still work if Hub mixes shapes.
  const r: Record<string, unknown> = { ...root, ...unwrapped };
  // Drop success wrapper noise
  delete r.success;
  delete r.message;

  const kpis = (r.kpis && typeof r.kpis === "object" ? r.kpis : {}) as Record<
    string,
    unknown
  >;
  const revenue = (
    r.revenueDistribution && typeof r.revenueDistribution === "object"
      ? r.revenueDistribution
      : r.revenue_distribution && typeof r.revenue_distribution === "object"
        ? r.revenue_distribution
        : {}
  ) as Record<string, unknown>;
  const drop = (
    r.dropReasons && typeof r.dropReasons === "object" ? r.dropReasons : {}
  ) as Record<string, unknown>;
  const leadsOt = (
    r.leadsOverTime && typeof r.leadsOverTime === "object" ? r.leadsOverTime : {}
  ) as Record<string, unknown>;
  const convTrend = (
    r.conversionTrend && typeof r.conversionTrend === "object"
      ? r.conversionTrend
      : {}
  ) as Record<string, unknown>;
  const forecast = (
    r.revenueForecast && typeof r.revenueForecast === "object"
      ? r.revenueForecast
      : {}
  ) as Record<string, unknown>;

  const teamRaw = asArray<Record<string, unknown>>(
    r.teamPerformance ?? r.team_performance ?? r.teamMatrix ?? r.team,
  );

  return {
    filtersApplied:
      r.filtersApplied && typeof r.filtersApplied === "object"
        ? (r.filtersApplied as InsightsDashboard["filtersApplied"])
        : undefined,
    kpis: {
      totalLeads: normalizeKpi(kpis.totalLeads),
      pipelineValue: normalizeKpi(kpis.pipelineValue),
      closedWon: normalizeKpi(kpis.closedWon),
      conversionPercent: normalizeKpi(kpis.conversionPercent),
      tokenValue: normalizeOptionalKpi(kpis.tokenValue),
      bookingValue: normalizeOptionalKpi(kpis.bookingValue),
      grossBooking: normalizeOptionalKpi(kpis.grossBooking),
      tokenCount: normalizeOptionalKpi(kpis.tokenCount ?? kpis.token_count),
      bookingCount: normalizeOptionalKpi(
        kpis.bookingCount ?? kpis.booking_count,
      ),
    },
    salesFunnel: asArray<Record<string, unknown>>(r.salesFunnel).map((s) => ({
      stageKey: asStr(s.stageKey),
      stageLabel: asStr(s.stageLabel, asStr(s.stageKey)),
      count: asNum(s.count),
      countLabel: asStr(s.countLabel, "Leads"),
      value: asNum(s.value),
      conversionPercent: asNum(s.conversionPercent),
    })),
    lostFunnel: normalizeLostFunnel(r.lostFunnel),
    holdFunnel: normalizeHoldFunnel(r.holdFunnel),
    holdPathByStage: normalizeHoldPathByStage(r.holdPathByStage),
    revenueDistribution: {
      phases: asArray<Record<string, unknown>>(revenue.phases).map((p) => ({
        phaseKey: asStr(p.phaseKey),
        phaseLabel: asStr(p.phaseLabel, asStr(p.phaseKey)),
        value: asNum(p.value),
        percent: asNum(p.percent),
      })),
      observation:
        revenue.observation == null ? null : asStr(revenue.observation),
    },
    dropReasons: {
      total: asNum(drop.total),
      items: asArray<Record<string, unknown>>(drop.items).map((i) => ({
        reason: asStr(i.reason),
        count: asNum(i.count),
        percent: asNum(i.percent),
      })),
    },
    stageVelocity: asArray<Record<string, unknown>>(r.stageVelocity).map((v) => ({
      fromStage: asStr(v.fromStage),
      toStage: asStr(v.toStage),
      avgDays: asNum(v.avgDays),
      trendDays: asNum(v.trendDays),
    })),
    teamPerformance: teamRaw.map((m) => normalizeTeamPerformanceMember(m)),
    teamPerformanceMeta: normalizeTeamPerformanceMeta(
      r.teamPerformanceMeta ?? r.team_performance_meta,
    ),
    leadsOverTime: {
      changePercent:
        leadsOt.changePercent == null ? null : asNum(leadsOt.changePercent),
      points: asArray<Record<string, unknown>>(leadsOt.points).map((p) => ({
        label: asStr(p.label),
        count: asNum(p.count),
      })),
    },
    conversionTrend: normalizeConversionTrend(convTrend),
    closedBreakdown: normalizeClosedBreakdown(
      r.closedBreakdown ?? r.closed_breakdown,
    ),
    revenueForecast: normalizeRevenueForecast(forecast),
    performanceCards: r.performanceCards
      ? normalizePerformanceCards(r.performanceCards)
      : undefined,
  };
}

export function normalizeInsightsFilterOptions(
  raw: unknown,
): InsightsFilterOptions {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const branches = asArray<Record<string, unknown>>(r.branches).map((b) => ({
    id: asStr(b.id),
    name: asStr(b.name, asStr(b.id)),
  }));
  const salesExecutives = asArray<Record<string, unknown>>(
    r.salesExecutives,
  ).map((e) => ({
    id: asNum(e.id),
    name: asStr(e.name),
    role: asStr(e.role),
    managerId: e.managerId == null ? null : asNum(e.managerId),
    branchId: e.branchId == null ? null : asStr(e.branchId),
  }));
  const salesManagers = asArray<Record<string, unknown>>(r.salesManagers).map(
    (m) => ({
      id: asNum(m.id),
      name: asStr(m.name),
      branchId: m.branchId == null ? null : asStr(m.branchId),
      executives: asArray<Record<string, unknown>>(m.executives).map((e) => ({
        id: asNum(e.id),
        name: asStr(e.name),
        role: asStr(e.role),
        managerId: asNum(m.id),
        branchId: e.branchId == null ? null : asStr(e.branchId),
      })),
    }),
  );

  return {
    datePresets: asArray<Record<string, unknown>>(r.datePresets).map((p) => ({
      id: asStr(p.id),
      label: asStr(p.label, asStr(p.id)),
    })),
    branches,
    salesManagers,
    salesExecutives,
  };
}

export async function fetchInsightsDashboard(
  query: InsightsDashboardQuery,
): Promise<InsightsDashboard> {
  const qs = buildInsightsDashboardSearchParams(query).toString();
  const res = await fetch(`/api/crm/insights/dashboard${qs ? `?${qs}` : ""}`, {
    headers: getCrmAuthHeaders(),
    cache: "no-store",
  });
  const json = await readJson<unknown>(res, "Unable to load CRM insights.");
  return normalizeInsightsDashboard(json);
}

/** Closed new vs old — same filters as dashboard; prefer dashboard.closedBreakdown. */
export async function fetchInsightsClosedNewOld(
  query: InsightsDashboardQuery,
): Promise<InsightsClosedBreakdown | null> {
  const qs = buildInsightsDashboardSearchParams(query).toString();
  const res = await fetch(
    `/api/crm/insights/closed-new-old${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  if (!res.ok) return null;
  const json = await readJson<unknown>(res, "Unable to load closed new/old.");
  const unwrapped = unwrapInsightsPayload(json);
  const root =
    json && typeof json === "object" ? (json as Record<string, unknown>) : {};
  const merged = { ...root, ...unwrapped };
  return normalizeClosedBreakdown(merged);
}

export async function fetchInsightsPerformanceCards(
  query: InsightsPerformanceCardsQuery,
): Promise<PerformanceCards> {
  const qs = buildInsightsPerformanceCardsSearchParams(query).toString();
  const res = await fetch(
    `/api/crm/insights/performance-cards${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const json = await readJson<unknown>(
    res,
    "Unable to load sales performance cards.",
  );
  return normalizePerformanceCards(json);
}

export type QuotesSentPathBreakdownNow = {
  won: number;
  lost: number;
  hold: number;
};

export type QuotesSentMonthApiResult = {
  hubImplemented: boolean;
  periodStart: string | null;
  periodEnd: string | null;
  filterField: "quoteSentAt";
  quotesSentCount: number;
  /** Won/active budget only — bind big ₹ to this. */
  quotationValueInr: number;
  quotationValueAllInr?: number;
  quotationValueScope?: string;
  pathBreakdownNow?: QuotesSentPathBreakdownNow | null;
};

function unwrapInsightsPayload(json: unknown): Record<string, unknown> {
  if (!json || typeof json !== "object") return {};
  const root = json as Record<string, unknown>;
  if (root.data && typeof root.data === "object") {
    return root.data as Record<string, unknown>;
  }
  return root;
}

function normalizeQuotesSentPathBreakdown(
  raw: unknown,
): QuotesSentPathBreakdownNow | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  return {
    won: asNum(o.won ?? o.active ?? o.wonTotal),
    lost: asNum(o.lost ?? o.lostTotal),
    hold: asNum(o.hold ?? o.holdTotal),
  };
}

/** Big ₹ = won/active budget only; never fall back to all-cohort totals. */
function normalizeQuotesSentWonValueInr(o: Record<string, unknown>): number {
  const explicit = asNum(
    o.quotationValueInr ?? o.wonQuotationValueInr ?? o.activeQuotationValueInr,
    Number.NaN,
  );
  if (Number.isFinite(explicit)) return explicit;
  const scope = asStr(o.quotationValueScope).toLowerCase();
  if (scope === "won_only") return 0;
  return asNum(o.quotationValue ?? o.quotationValueInr);
}

/** Hub KPI: quotes sent in window by quoteSentAt + won-only quotation value. */
export async function fetchInsightsQuotesSentMonth(
  query: InsightsPerformanceCardsQuery,
): Promise<QuotesSentMonthApiResult> {
  const qs = buildInsightsPerformanceCardsSearchParams(query).toString();
  const res = await fetch(
    `/api/crm/insights/quotes-sent-month${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const json = await readJson<unknown>(
    res,
    "Unable to load quotes-sent-month insights.",
  );
  const o = unwrapInsightsPayload(json);
  return {
    hubImplemented: o.hubImplemented === true,
    periodStart: asStr(o.periodStart ?? o.dateFrom, "") || null,
    periodEnd: asStr(o.periodEnd ?? o.dateTo, "") || null,
    filterField: "quoteSentAt",
    quotesSentCount: asNum(
      o.uniqueLeadCount ??
        o.quotesSentLeadCount ??
        o.distinctLeadCount ??
        o.quotesSentCount ??
        o.quoteSentCount,
    ),
    quotationValueInr: normalizeQuotesSentWonValueInr(o),
    quotationValueAllInr: (() => {
      const all = asNum(
        o.quotationValueAllInr ?? o.totalQuotationValueInr ?? o.allQuotationValueInr,
        Number.NaN,
      );
      return Number.isFinite(all) ? all : undefined;
    })(),
    quotationValueScope: asStr(o.quotationValueScope, "") || undefined,
    pathBreakdownNow: normalizeQuotesSentPathBreakdown(o.pathBreakdownNow),
  };
}

export async function fetchInsightsFilterOptions(
  branchId?: string,
): Promise<InsightsFilterOptions> {
  const params = new URLSearchParams();
  const branch = (branchId ?? "").trim();
  if (branch && branch !== "all") params.set("branchId", branch);
  const qs = params.toString();
  const res = await fetch(
    `/api/crm/insights/filter-options${qs ? `?${qs}` : ""}`,
    {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const json = await readJson<unknown>(
    res,
    "Unable to load insights filter options.",
  );
  return normalizeInsightsFilterOptions(json);
}

export const EMPTY_INSIGHTS_DASHBOARD: InsightsDashboard = {
  kpis: {
    totalLeads: { value: 0, changePercent: 0, progressRatio: 0 },
    pipelineValue: { value: 0, changeAbsolute: 0, progressRatio: 0 },
    closedWon: { value: 0, changePercent: 0, progressRatio: 0 },
    conversionPercent: { value: 0, changePercent: 0, progressRatio: 0 },
    tokenValue: {
      value: 0,
      changeAbsolute: 0,
      progressRatio: 0,
      count: 0,
      dateBasis: "recognition",
      countDateBasis: "punch",
    },
    bookingValue: {
      value: 0,
      changeAbsolute: 0,
      progressRatio: 0,
      count: 0,
      dateBasis: "recognition",
      countDateBasis: "punch",
    },
    grossBooking: { value: 0, changeAbsolute: 0, progressRatio: 0 },
    tokenCount: { value: 0, changePercent: 0, progressRatio: 0, dateBasis: "punch" },
    bookingCount: {
      value: 0,
      changePercent: 0,
      progressRatio: 0,
      dateBasis: "punch",
    },
  },
  salesFunnel: [],
  revenueDistribution: { phases: [], observation: null },
  dropReasons: { total: 0, items: [] },
  stageVelocity: [],
  teamPerformance: [],
  teamPerformanceMeta: null,
  leadsOverTime: { changePercent: 0, points: [] },
  conversionTrend: { changePercent: 0, points: [] },
  closedBreakdown: null,
  revenueForecast: {
    target: 0,
    actual: 0,
    projected: 0,
    actualScope: null,
    actualRule: null,
    targetSource: null,
    activeTargetInr: null,
    inactiveTargetInr: null,
    totalTargetInr: null,
    activeExecutiveCount: null,
    inactiveExecutiveCount: null,
    totalExecutiveCount: null,
    defaultMonthlyTargetInr: null,
    targetYearMonth: null,
    targetFormula: null,
  },
};

export const EMPTY_PERFORMANCE_CARDS: PerformanceCards = {
  targets: {
    bookingValueInr: 30_000_000,
    leadToMeetingPercent: 75,
    meetingToBookingPercent: 40,
  },
  cohort: { mode: "event_window" },
  counts: {
    leads: 0,
    leadsNew: 0,
    leadsOld: 0,
    meetings: 0,
    meetingsNew: 0,
    meetingsOld: 0,
    scheduled: 0,
    scheduledNew: 0,
    scheduledOld: 0,
    successful: 0,
    successfulNew: 0,
    successfulOld: 0,
    bookings: 0,
    bookingsNew: 0,
    bookingsOld: 0,
    closedWon: 0,
    closedWonNew: 0,
    closedWonOld: 0,
    funnel: {
      leads: 0,
      meetings: 0,
      scheduled: 0,
      scheduledNew: 0,
      scheduledOld: 0,
      successful: 0,
      successfulNew: 0,
      successfulOld: 0,
      bookings: 0,
      closedWon: 0,
      leadToMeetingLabel: "0 successful from 0 leads",
      meetingToBookingLabel: "0 bookings from 0 successful",
      conversionLabel: "0 bookings from 0 leads",
    },
  },
  cards: {
    bookingValue: {
      cardKey: "bookingValue",
      title: "Booking Value",
      valueInr: 0,
      valueLabel: "₹0",
      targetInr: 30_000_000,
      targetLabel: "₹3 Cr",
      completionPercent: 0,
      progressRatio: 0,
      status: "behind",
      tone: "neutral",
    },
    weightedPipeline: {
      cardKey: "weightedPipeline",
      title: "Weighted Pipeline",
      valueInr: 0,
      valueLabel: "₹0",
      unweightedValueInr: 0,
      remainingTargetInr: 0,
      remainingTargetLabel: "₹0",
      coverageX: 0,
      coverageLabel: "0.0x",
      status: "behind",
      tone: "neutral",
    },
    totalLeads: {
      cardKey: "totalLeads",
      title: "Total Leads",
      displayTitle: "TOTAL LEADS",
      value: 0,
      leadCount: 0,
      countLabel: "0 leads",
      variancePercent: 0,
      varianceLabel: "0%",
      trend: "flat",
      status: "behind",
      tone: "neutral",
      progressRatio: 0,
    },
    leadToMeeting: {
      cardKey: "leadToMeeting",
      title: "Lead → Meeting",
      primaryScope: "window_total",
      valuePercent: 0,
      targetPercent: 75,
      variancePercent: 0,
      varianceLabel: "0%",
      leadCount: 0,
      meetingCount: 0,
      successfulCount: 0,
      metric: "meeting_successful_event_in_window",
      excludesDrr: true,
      numerator: 0,
      denominator: 0,
      countLabel: "0 / 0",
      countDetail: "0 successful from 0 leads",
      formula: "meeting successful events / leads created",
      trend: "flat",
      status: "behind",
      tone: "neutral",
    },
    meetingToBooking: {
      cardKey: "meetingToBooking",
      title: "Meeting → Booking",
      primaryScope: "window_total",
      valuePercent: 0,
      targetPercent: 40,
      variancePercent: 0,
      varianceLabel: "0% VAR",
      meetingCount: 0,
      bookingCount: 0,
      successfulCount: 0,
      dateBasis: "punch",
      numerator: 0,
      denominator: 0,
      countLabel: "0 / 0",
      countDetail: "0 bookings from 0 successful",
      formula: "punch bookings / meeting successful",
      trend: "flat",
      status: "behind",
      tone: "neutral",
    },
    conversion: {
      cardKey: "conversion",
      title: "Conversion %",
      primaryScope: "window_total",
      valuePercent: Number.NaN,
      targetPercent: 0,
      variancePercent: Number.NaN,
      varianceLabel: "",
      leadCount: 0,
      bookingCount: 0,
      closedCount: 0,
      dateBasis: "punch",
      numerator: 0,
      denominator: 0,
      countLabel: "0 / 0",
      countDetail: "0 bookings from 0 leads",
      meetingToClosedLabel: undefined,
      formula: "punch bookings / leads created",
      trend: "flat",
      status: "behind",
      tone: "neutral",
    },
  },
};
