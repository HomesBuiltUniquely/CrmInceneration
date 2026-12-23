"use client";

import { useEffect, useMemo, useState } from "react";
import type { DealRow } from "@/app/Components/BookingToken/types";
import {
  bookingDateErrorMessage,
  isYmdInWindow,
  resolveBookingDateWindow,
} from "@/lib/booking-date-rules";
import { updateDealBookingDate } from "@/lib/booking-token-edit-api";
import { formatBookingDateDisplay, normalizeBookingCalendarDate } from "@/lib/booking-token-display-format";
import BookingDateCalendar from "./BookingDateCalendar";
import EditDealModalShell from "./EditDealModalShell";

type Props = {
  open: boolean;
  deal: DealRow | null;
  onClose: () => void;
  onSaved: (deal: DealRow) => void;
};

export default function EditBookingDateModal({ open, deal, onClose, onSaved }: Props) {
  const current = normalizeBookingCalendarDate(deal?.bookingDate) ?? "";
  const [value, setValue] = useState(current);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setValue(current);
    setError("");
  }, [open, current]);

  const dateWindow = useMemo(
    () =>
      resolveBookingDateWindow({
        isSuperAdmin: deal?.canBackdateBeyondOneDay === true,
        canBackdateBeyondOneDay: deal?.canBackdateBeyondOneDay,
        minSelectableDate: deal?.minSelectableDate,
        maxSelectableDate: deal?.maxSelectableDate,
      }),
    [deal?.canBackdateBeyondOneDay, deal?.minSelectableDate, deal?.maxSelectableDate],
  );

  if (!open || !deal) return null;

  const changed = Boolean(value) && value !== current;

  const handleSave = async () => {
    if (!changed) return;
    if (!isYmdInWindow(value, dateWindow)) {
      setError("Pick a date inside the allowed range. Future dates are blocked.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await updateDealBookingDate(deal.id, value);
      onSaved(deal);
    } catch (err) {
      setError(bookingDateErrorMessage(err instanceof Error ? err.message : "Unable to update booking date."));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EditDealModalShell
      open={open}
      title="Change booking date"
      subtitle={`${deal.customer} · ${deal.asset}`}
      submitting={submitting}
      error={error}
      confirmLabel="Update booking date"
      submittingLabel="Updating…"
      confirmDisabled={!changed}
      onClose={onClose}
      onConfirm={() => void handleSave()}
    >
      <div className="flex items-center gap-2 text-[12px]">
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 font-semibold tabular-nums text-slate-600">
          {formatBookingDateDisplay(current)}
        </span>
        {changed ? (
          <>
            <span className="text-slate-400">→</span>
            <span className="bt-edit-change-pill rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-bold tabular-nums text-emerald-700">
              {formatBookingDateDisplay(value)}
            </span>
          </>
        ) : null}
      </div>
      <p className="mt-2 text-[12px] text-[var(--bt-muted)]">
        Punch date stays the same. Only the booking date moves.
      </p>
      <div className="mt-3">
        <BookingDateCalendar value={value} window={dateWindow} onSelect={setValue} />
      </div>
    </EditDealModalShell>
  );
}
