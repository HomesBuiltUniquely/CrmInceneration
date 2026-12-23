/**
 * Booking date picker window (Asia/Kolkata).
 * Everyone: today + yesterday (yesterday stays valid on the 1st / 1 Jan).
 * Super Admin: any past date. Future is blocked for all.
 */

const IST_TIME_ZONE = "Asia/Kolkata";

export type BookingDateWindow = {
  /** `YYYY-MM-DD`, or `null` when there is no lower bound (Super Admin). */
  min: string | null;
  /** `YYYY-MM-DD` — today IST. */
  max: string;
  canBackdateBeyondOneDay: boolean;
};

/** Today's calendar day in IST as `YYYY-MM-DD`. */
export function todayIstYmd(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: IST_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${pick("year")}-${pick("month")}-${pick("day")}`;
}

/** Shift a `YYYY-MM-DD` by whole days (calendar math, no timezone drift). */
export function shiftYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function resolveBookingDateWindow(opts: {
  isSuperAdmin: boolean;
  /** Hub flags win when present. */
  minSelectableDate?: string | null;
  maxSelectableDate?: string | null;
  canBackdateBeyondOneDay?: boolean;
  now?: Date;
}): BookingDateWindow {
  const today = todayIstYmd(opts.now);
  const canBackdate = opts.canBackdateBeyondOneDay ?? opts.isSuperAdmin;
  const max = opts.maxSelectableDate?.trim() || today;
  const min = canBackdate
    ? opts.minSelectableDate?.trim() || null
    : opts.minSelectableDate?.trim() || shiftYmd(today, -1);
  return { min, max, canBackdateBeyondOneDay: canBackdate };
}

export function isYmdInWindow(ymd: string, window: BookingDateWindow): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  if (ymd > window.max) return false;
  if (window.min && ymd < window.min) return false;
  return true;
}

/** Map Hub booking-date validation errors to the copy shown in the picker. */
export function bookingDateErrorMessage(message: string): string {
  if (/only be today or yesterday/i.test(message)) {
    return "Booking date can only be today or yesterday. Older dates need Super Admin.";
  }
  if (/only super admin/i.test(message)) {
    return "Only Super Admin can update booking date.";
  }
  if (/future/i.test(message)) {
    return "Booking date cannot be in the future.";
  }
  return message;
}
