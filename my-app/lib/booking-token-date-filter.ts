import { getLocalMonthRangeIsoDates } from "@/lib/presales-heatmap-helpers";

export type BookingDatePresetId =
  | "all"
  | "currentMonth"
  | "3months"
  | "6months"
  | "1year"
  | "previousMonth"
  | "custom";

/**
 * Hub `dateMode` for Booking & Token deals:
 * - recognition / booking → Booking date (token taken / booking done / bookingDate)
 * - punch / created_at → Punch date (`createdAt`)
 * - all / both / merge → recognition OR punch in range (deduped)
 */
export type BookingDateMode = "recognition" | "punch" | "all";

export type BookingDateFilterState = {
  preset: BookingDatePresetId;
  customFrom: string;
  customTo: string;
  /** Deals list date basis. Default Booking date (`recognition`) when omitted. */
  dateMode?: BookingDateMode;
};

/**
 * Booking/Token + Insights default: current calendar month (local).
 * Range is always “today’s month” — when the calendar month changes, filters roll over
 * automatically (not a frozen custom From/To).
 * Use preset `all` for all-time.
 */
export const DEFAULT_BOOKING_DATE_FILTER: BookingDateFilterState = {
  preset: "currentMonth",
  customFrom: "",
  customTo: "",
  dateMode: "recognition",
};

/** Same default as Booking/Token — current month auto-rolls. */
export const DEFAULT_INSIGHTS_DATE_FILTER: BookingDateFilterState = {
  ...DEFAULT_BOOKING_DATE_FILTER,
};

export type ResolvedBookingDateRange = {
  submittedFrom?: string;
  submittedTo?: string;
};

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function endOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(23, 59, 59, 999);
  return d;
}

function toIsoInstant(date: Date): string {
  return date.toISOString();
}

/** Local midnight/end-of-day for a `yyyy-MM-dd` calendar day. */
function localYmdBounds(ymd: string, end = false): Date {
  const [y, m, d] = ymd.split("-").map(Number);
  if (end) return endOfDay(new Date(y, m - 1, d));
  return startOfDay(new Date(y, m - 1, d));
}

function formatDisplayDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** Resolve UI preset → API query range (inclusive, based on deal `submittedAt` / Hub `createdAt`). */
export function resolveBookingDateRange(
  filter: BookingDateFilterState,
): ResolvedBookingDateRange {
  if (filter.preset === "all") {
    return {};
  }

  const today = new Date();

  if (filter.preset === "currentMonth") {
    // Local calendar month — same basis as CRM `crmMonthWindow=current`.
    const { from, to } = getLocalMonthRangeIsoDates(today);
    return {
      submittedFrom: toIsoInstant(localYmdBounds(from, false)),
      submittedTo: toIsoInstant(localYmdBounds(to, true)),
    };
  }

  if (filter.preset === "3months") {
    const from = startOfDay(today);
    from.setMonth(from.getMonth() - 3);
    return {
      submittedFrom: toIsoInstant(from),
      submittedTo: toIsoInstant(endOfDay(today)),
    };
  }

  if (filter.preset === "6months") {
    const from = startOfDay(today);
    from.setMonth(from.getMonth() - 6);
    return {
      submittedFrom: toIsoInstant(from),
      submittedTo: toIsoInstant(endOfDay(today)),
    };
  }

  if (filter.preset === "1year") {
    const from = startOfDay(today);
    from.setFullYear(from.getFullYear() - 1);
    return {
      submittedFrom: toIsoInstant(from),
      submittedTo: toIsoInstant(endOfDay(today)),
    };
  }

  if (filter.preset === "previousMonth") {
    const first = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const last = new Date(today.getFullYear(), today.getMonth(), 0);
    return {
      submittedFrom: toIsoInstant(startOfDay(first)),
      submittedTo: toIsoInstant(endOfDay(last)),
    };
  }

  if (filter.preset === "custom") {
    const fromRaw = filter.customFrom.trim();
    const toRaw = filter.customTo.trim();
    if (!fromRaw && !toRaw) return {};
    const range: ResolvedBookingDateRange = {};
    if (fromRaw) {
      range.submittedFrom = toIsoInstant(localYmdBounds(fromRaw, false));
    }
    if (toRaw) {
      range.submittedTo = toIsoInstant(localYmdBounds(toRaw, true));
    }
    if (range.submittedFrom && range.submittedTo) {
      const fromMs = new Date(range.submittedFrom).getTime();
      const toMs = new Date(range.submittedTo).getTime();
      if (fromMs > toMs) {
        return {
          submittedFrom: range.submittedTo,
          submittedTo: range.submittedFrom,
        };
      }
    }
    return range;
  }

  return {};
}

export type BookingDateApiParams = {
  dateRange?: string;
  submittedFrom?: string;
  submittedTo?: string;
  /** Hub deals: recognition (booking) | punch (createdAt) | all (union). */
  dateMode?: BookingDateMode;
};

export function normalizeBookingDateMode(raw?: string | null): BookingDateMode {
  const key = (raw ?? "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (
    key === "punch" ||
    key === "created" ||
    key === "created_at" ||
    key === "submitted"
  ) {
    return "punch";
  }
  if (key === "all" || key === "both" || key === "merge" || key === "any") {
    return "all";
  }
  return "recognition";
}

/** Map UI preset → Hub `dateRange` query param (custom dates use submittedFrom/To). */
export function bookingDateFilterApiParams(filter: BookingDateFilterState): BookingDateApiParams {
  const dateMode = normalizeBookingDateMode(filter.dateMode);
  if (filter.preset === "all") {
    // Mode ignored for filtering when no window; still send for sort basis.
    return { dateMode };
  }

  if (filter.preset === "currentMonth" || filter.preset === "custom") {
    const range = resolveBookingDateRange(filter);
    const params: BookingDateApiParams = { dateMode };
    if (range.submittedFrom) params.submittedFrom = range.submittedFrom;
    if (range.submittedTo) params.submittedTo = range.submittedTo;
    return params;
  }

  const dateRangeByPreset: Partial<Record<BookingDatePresetId, string>> = {
    previousMonth: "previous_month",
    "3months": "3m",
    "6months": "6m",
    "1year": "1y",
  };
  const dateRange = dateRangeByPreset[filter.preset];
  return dateRange ? { dateRange, dateMode } : { dateMode };
}

type DealDateFields = {
  createdAt?: string | null;
  submittedAt?: string | null;
  bookingDate?: string | null;
  tokenRecognitionDate?: string | null;
  bookingRecognitionDate?: string | null;
  bookingDoneDate?: string | null;
  tokenTakenDate?: string | null;
  tokenPaidDate?: string | null;
  tenPercentPaidDate?: string | null;
};

function parseDealInstant(raw?: string | null): number | null {
  const text = (raw ?? "").trim();
  if (!text) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return localYmdBounds(text, false).getTime();
  }
  const ms = new Date(text).getTime();
  return Number.isNaN(ms) ? null : ms;
}

function dealPunchInstant(deal: DealDateFields): number | null {
  return parseDealInstant(deal.createdAt) ?? parseDealInstant(deal.submittedAt);
}

function dealRecognitionInstant(deal: DealDateFields): number | null {
  return (
    parseDealInstant(deal.tokenRecognitionDate) ??
    parseDealInstant(deal.bookingRecognitionDate) ??
    parseDealInstant(deal.bookingDoneDate) ??
    parseDealInstant(deal.tenPercentPaidDate) ??
    parseDealInstant(deal.tokenTakenDate) ??
    parseDealInstant(deal.tokenPaidDate) ??
    parseDealInstant(deal.bookingDate) ??
    parseDealInstant(deal.createdAt) ??
    parseDealInstant(deal.submittedAt)
  );
}

/**
 * Instant for sort / single-basis filter.
 * `all` → later of recognition / punch (Hub sort basis).
 */
export function dealInstantForDateMode(
  deal: DealDateFields,
  mode: BookingDateMode,
): number | null {
  if (mode === "punch") return dealPunchInstant(deal);
  if (mode === "all") {
    const recognition = dealRecognitionInstant(deal);
    const punch = dealPunchInstant(deal);
    if (recognition == null) return punch;
    if (punch == null) return recognition;
    return Math.max(recognition, punch);
  }
  return dealRecognitionInstant(deal);
}

/** Whether a deal belongs in the selected window under the active dateMode. */
export function dealMatchesDateModeWindow(
  deal: DealDateFields,
  mode: BookingDateMode,
  fromMs: number,
  toMs: number,
): boolean {
  const inWindow = (t: number | null) =>
    t != null && t >= fromMs && t <= toMs;

  if (mode === "all") {
    return (
      inWindow(dealRecognitionInstant(deal)) || inWindow(dealPunchInstant(deal))
    );
  }

  return inWindow(dealInstantForDateMode(deal, mode));
}

/** @deprecated Prefer bookingDateFilterApiParams for Hub queries */
export function bookingDateFilterQueryParams(
  filter: BookingDateFilterState,
): ResolvedBookingDateRange {
  return resolveBookingDateRange(filter);
}

export function isBookingDateFilterActive(filter: BookingDateFilterState): boolean {
  // Current month is the default baseline — not an “extra” filter chip.
  if (filter.preset === "currentMonth") return false;
  if (filter.preset === "all") return true;
  if (filter.preset !== "custom") return true;
  return Boolean(filter.customFrom.trim() || filter.customTo.trim());
}

/** Local `YYYY-MM` — used to detect calendar month rollover while the page stays open. */
export function localCalendarMonthKey(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function bookingDateModeLabel(mode: BookingDateMode): string {
  if (mode === "punch") return "Punch date";
  if (mode === "all") return "All dates";
  return "Booking date";
}

export function bookingDateFilterSummary(filter: BookingDateFilterState): string {
  const range = resolveBookingDateRange(filter);
  const modeTag = bookingDateModeLabel(normalizeBookingDateMode(filter.dateMode));
  if (filter.preset === "all") return `All time · ${modeTag}`;
  if (filter.preset === "currentMonth") {
    const label = new Date().toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
    });
    return `This month · ${label} · ${modeTag}`;
  }
  if (filter.preset === "3months") return `Last 3 months · ${modeTag}`;
  if (filter.preset === "6months") return `Last 6 months · ${modeTag}`;
  if (filter.preset === "1year") return `Last 1 year · ${modeTag}`;
  if (filter.preset === "previousMonth") {
    const now = new Date();
    const label = new Date(now.getFullYear(), now.getMonth() - 1, 1).toLocaleDateString("en-IN", {
      month: "long",
      year: "numeric",
    });
    return `Previous month · ${label} · ${modeTag}`;
  }
  if (filter.preset === "custom") {
    if (range.submittedFrom && range.submittedTo) {
      return `${formatDisplayDate(range.submittedFrom)} – ${formatDisplayDate(range.submittedTo)} · ${modeTag}`;
    }
    if (range.submittedFrom) return `From ${formatDisplayDate(range.submittedFrom)} · ${modeTag}`;
    if (range.submittedTo) return `Until ${formatDisplayDate(range.submittedTo)} · ${modeTag}`;
    return `Custom range · ${modeTag}`;
  }
  return `All time · ${modeTag}`;
}

export const BOOKING_DATE_PRESETS: {
  id: BookingDatePresetId;
  label: string;
  hint: string;
}[] = [
  { id: "currentMonth", label: "This month", hint: "Current calendar month (auto-resets)" },
  { id: "3months", label: "Last 3 months", hint: "Rolling 90 days" },
  { id: "6months", label: "Last 6 months", hint: "Rolling 6 months" },
  { id: "1year", label: "Last 1 year", hint: "Rolling 12 months" },
  { id: "previousMonth", label: "Previous month", hint: "Full prior calendar month" },
  { id: "custom", label: "Custom range", hint: "Pick start & end dates" },
];
