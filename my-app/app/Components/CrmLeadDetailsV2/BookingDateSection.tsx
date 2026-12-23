"use client";

import { useEffect, useMemo, useState } from "react";
import BookingDateCalendar from "@/app/Components/BookingToken/components/BookingDateCalendar";
import { CRM_ROLE_STORAGE_KEY, normalizeRole } from "@/lib/auth/api";
import {
  isYmdInWindow,
  resolveBookingDateWindow,
  shiftYmd,
} from "@/lib/booking-date-rules";
import {
  formatBookingDateLabel,
  isValidBookingDateValue,
  readBookingDate,
  writeBookingDate,
} from "@/lib/booking-done-payment-storage";
import { isSuperAdminRole } from "@/lib/roleUtils";

type Props = {
  leadType: string;
  leadId: string;
  onBookingDateChange?: () => void;
};

export default function BookingDateSection({
  leadType,
  leadId,
  onBookingDateChange,
}: Props) {
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [selectedYmd, setSelectedYmd] = useState("");
  const [calendarOpen, setCalendarOpen] = useState(false);

  useEffect(() => {
    setIsSuperAdmin(
      isSuperAdminRole(normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "")),
    );
  }, []);

  const dateWindow = useMemo(() => resolveBookingDateWindow({ isSuperAdmin }), [isSuperAdmin]);
  const todayYmd = dateWindow.max;
  const yesterdayYmd = shiftYmd(todayYmd, -1);

  useEffect(() => {
    const stored = readBookingDate(leadType, leadId);
    // A stale draft (older than the allowed window) falls back to today.
    const initial = stored && isYmdInWindow(stored, dateWindow) ? stored : todayYmd;
    setSelectedYmd(initial);
    if (initial !== stored) {
      writeBookingDate(leadType, leadId, initial);
      onBookingDateChange?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- init per lead open / role resolve
  }, [leadId, leadType, todayYmd, dateWindow.min]);

  const selectDate = (ymd: string) => {
    if (!isValidBookingDateValue(ymd) || !isYmdInWindow(ymd, dateWindow)) return;
    setSelectedYmd(ymd);
    writeBookingDate(leadType, leadId, ymd);
    onBookingDateChange?.();
    setCalendarOpen(false);
  };

  const selectedLabel = formatBookingDateLabel(selectedYmd) || "Select booking date";
  const quickPicks = [
    { label: "Today", ymd: todayYmd },
    { label: "Yesterday", ymd: yesterdayYmd },
  ];

  return (
    <section className="mt-4 rounded-lg border border-[#e2e8f0] bg-[#f8fafc] p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-2">
          <span
            className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#ecfdf5] text-[15px] text-[#047857]"
            aria-hidden
          >
            📅
          </span>
          <div>
            <p className="text-[15px] font-bold text-[#0f172a]">Booking Date</p>
            <p className="mt-1 max-w-md text-[13px] text-[#64748b]">
              {isSuperAdmin
                ? "Choose the date this booking is recorded for. Super Admin can pick any past date."
                : "Choose today or yesterday. Older dates can only be set by Super Admin."}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          {quickPicks.map((pick) => (
            <button
              key={pick.label}
              type="button"
              onClick={() => selectDate(pick.ymd)}
              className={`rounded-full border px-3 py-1 text-[10px] font-bold uppercase tracking-wide transition ${
                selectedYmd === pick.ymd
                  ? "border-[#16a34a] bg-[#16a34a] text-white"
                  : "border-[#bbf7d0] bg-white text-[#047857] hover:bg-[#ecfdf5]"
              }`}
            >
              {pick.label}
            </button>
          ))}
        </div>
      </div>

      <div className="mt-4">
        <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#94a3b8]">
          Selected date
        </p>
        <button
          type="button"
          onClick={() => setCalendarOpen((open) => !open)}
          className="mt-2 flex w-full items-center justify-between gap-3 rounded-xl border border-[#d6dce6] bg-white px-4 py-3 text-left transition hover:border-[#86efac] hover:bg-[#f0fdf4] focus:outline-none focus:ring-2 focus:ring-[#bbf7d0]"
          aria-expanded={calendarOpen}
          aria-haspopup="dialog"
        >
          <span>
            <span className="block text-[16px] font-bold text-[#0f172a]">{selectedLabel}</span>
            {selectedYmd ? (
              <span className="mt-0.5 block text-[11px] font-medium text-[#64748b]">
                {selectedYmd}
              </span>
            ) : null}
          </span>
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-[#ecfdf5] text-[#047857]">
            {calendarOpen ? "▴" : "▾"}
          </span>
        </button>
      </div>

      {calendarOpen ? (
        <div className="mt-3" role="dialog" aria-label="Choose booking date">
          <BookingDateCalendar value={selectedYmd} window={dateWindow} onSelect={selectDate} />
        </div>
      ) : null}
    </section>
  );
}
