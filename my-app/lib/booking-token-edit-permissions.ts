import type { BookingTokenEditFlags } from "@/app/Components/BookingToken/types";
import { readOptionalDealBoolean } from "@/lib/booking-token-buffer";
import { normalizeBookingCalendarDate } from "@/lib/booking-token-display-format";

type EditableDeal = BookingTokenEditFlags & {
  listingType?: string | null;
};

function readOptionalDateString(raw: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = raw[key];
    if (typeof value === "string" && value.trim()) {
      return normalizeBookingCalendarDate(value) ?? null;
    }
  }
  return null;
}

/** Hub edit flags (camelCase or snake_case) from a deal list row / deal GET / payment-history. */
export function readBookingTokenEditFlags(raw: Record<string, unknown>): BookingTokenEditFlags {
  return {
    canEditBookingDate: readOptionalDealBoolean(raw, "canEditBookingDate", "can_edit_booking_date"),
    canBackdateBeyondOneDay: readOptionalDealBoolean(
      raw,
      "canBackdateBeyondOneDay",
      "can_backdate_beyond_one_day",
    ),
    minSelectableDate: readOptionalDateString(raw, "minSelectableDate", "min_selectable_date"),
    maxSelectableDate: readOptionalDateString(raw, "maxSelectableDate", "max_selectable_date"),
    canEditQuote: readOptionalDealBoolean(raw, "canEditQuote", "can_edit_quote"),
    canCorrectAmount: readOptionalDealBoolean(raw, "canCorrectAmount", "can_correct_amount"),
    canEditProof: readOptionalDealBoolean(raw, "canEditProof", "can_edit_proof"),
    easebuzzLocked: readOptionalDealBoolean(raw, "easebuzzLocked", "easebuzz_locked"),
    converted: readOptionalDealBoolean(raw, "converted"),
  };
}

/** Quote / amount / proof edits are only open while Token and not Easebuzz-locked. */
function isPreConvertEditable(deal: EditableDeal): boolean {
  return (
    deal.listingType === "token" &&
    deal.easebuzzLocked !== true &&
    deal.converted !== true
  );
}

/** Super Admin booking-date edit survives Convert and Easebuzz lock. */
export function canEditDealBookingDate(deal: EditableDeal | null | undefined): boolean {
  if (!deal || deal.listingType === "cancel") return false;
  return deal.canEditBookingDate === true;
}

export function canEditDealQuote(deal: EditableDeal | null | undefined): boolean {
  return Boolean(deal && deal.canEditQuote === true && isPreConvertEditable(deal));
}

export function canCorrectDealAmount(deal: EditableDeal | null | undefined): boolean {
  return Boolean(deal && deal.canCorrectAmount === true && isPreConvertEditable(deal));
}

export function canEditDealProof(deal: EditableDeal | null | undefined): boolean {
  return Boolean(deal && deal.canEditProof === true && isPreConvertEditable(deal));
}

/** Prefer fresher payment-history flags over the list row when both exist. */
export function mergeBookingTokenEditFlags<T extends EditableDeal>(
  deal: T,
  fresh: BookingTokenEditFlags | null | undefined,
): T {
  if (!fresh) return deal;
  const next = { ...deal };
  for (const [key, value] of Object.entries(fresh) as Array<
    [keyof BookingTokenEditFlags, BookingTokenEditFlags[keyof BookingTokenEditFlags]]
  >) {
    if (value !== undefined && value !== null) {
      (next as BookingTokenEditFlags)[key] = value as never;
    }
  }
  return next;
}
