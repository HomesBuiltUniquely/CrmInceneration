"use client";

import { useMemo, useState } from "react";
import { isYmdInWindow, type BookingDateWindow } from "@/lib/booking-date-rules";

const WEEKDAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function parseYm(ymd: string): { year: number; month: number } | null {
  const match = /^(\d{4})-(\d{2})-\d{2}$/.exec(ymd);
  return match ? { year: Number(match[1]), month: Number(match[2]) } : null;
}

function toYmd(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function shiftMonth(year: number, month: number, delta: number) {
  const date = new Date(year, month - 1 + delta, 1);
  return { year: date.getFullYear(), month: date.getMonth() + 1 };
}

function monthKey(ym: { year: number; month: number }): number {
  return ym.year * 12 + ym.month;
}

type Props = {
  value: string;
  window: BookingDateWindow;
  onSelect: (ymd: string) => void;
};

/** Month grid limited to the booking-date window (min/max). */
export default function BookingDateCalendar({ value, window: range, onSelect }: Props) {
  const [view, setView] = useState(
    () => parseYm(value) ?? parseYm(range.max) ?? { year: 2026, month: 1 },
  );
  const [syncedValue, setSyncedValue] = useState(value);
  if (syncedValue !== value) {
    setSyncedValue(value);
    const parsed = parseYm(value);
    if (parsed) setView(parsed);
  }

  const maxYm = parseYm(range.max);
  const minYm = range.min ? parseYm(range.min) : null;
  const canPrev = !minYm || monthKey(view) > monthKey(minYm);
  const canNext = !maxYm || monthKey(view) < monthKey(maxYm);

  const monthTitle = useMemo(
    () =>
      new Date(view.year, view.month - 1, 1).toLocaleDateString("en-IN", {
        month: "long",
        year: "numeric",
      }),
    [view.month, view.year],
  );

  const cells = useMemo(() => {
    const firstWeekday = new Date(view.year, view.month - 1, 1).getDay();
    const daysInMonth = new Date(view.year, view.month, 0).getDate();
    const out: Array<{ day: number | null; ymd: string }> = [];
    for (let i = 0; i < firstWeekday; i++) out.push({ day: null, ymd: "" });
    for (let day = 1; day <= daysInMonth; day++) {
      out.push({ day, ymd: toYmd(view.year, view.month, day) });
    }
    return out;
  }, [view.month, view.year]);

  return (
    <div className="overflow-hidden rounded-xl border border-[#e2e8f0] bg-white shadow-sm">
      <div className="flex items-center justify-between border-b border-[#e2e8f0] bg-[#f8fafc] px-3 py-2">
        <button
          type="button"
          disabled={!canPrev}
          onClick={() => setView((prev) => shiftMonth(prev.year, prev.month, -1))}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#ecfdf5] hover:text-[#047857] disabled:cursor-not-allowed disabled:opacity-30"
          aria-label="Previous month"
        >
          ‹
        </button>
        <p className="text-[13px] font-bold text-[#0f172a]">{monthTitle}</p>
        <button
          type="button"
          disabled={!canNext}
          onClick={() => setView((prev) => shiftMonth(prev.year, prev.month, 1))}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#475569] transition hover:bg-[#ecfdf5] hover:text-[#047857] disabled:cursor-not-allowed disabled:opacity-30"
          aria-label="Next month"
        >
          ›
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 px-2 pt-2 text-center text-[10px] font-bold uppercase tracking-wide text-[#94a3b8]">
        {WEEKDAY_LABELS.map((label) => (
          <span key={label} className="py-1">
            {label}
          </span>
        ))}
      </div>

      <div className="grid grid-cols-7 gap-1 p-2 pb-3">
        {cells.map((cell, index) => {
          if (cell.day == null) {
            return <span key={`empty-${index}`} className="h-9" aria-hidden />;
          }
          const selectable = isYmdInWindow(cell.ymd, range);
          const isSelected = cell.ymd === value;
          const isToday = cell.ymd === range.max;
          return (
            <button
              key={cell.ymd}
              type="button"
              disabled={!selectable}
              onClick={() => onSelect(cell.ymd)}
              className={`flex h-9 w-full items-center justify-center rounded-lg text-[13px] font-semibold transition ${
                isSelected
                  ? "scale-105 bg-[#16a34a] text-white shadow-sm"
                  : !selectable
                    ? "cursor-not-allowed text-[#cbd5e1]"
                    : isToday
                      ? "border border-[#bbf7d0] bg-[#ecfdf5] text-[#047857] hover:bg-[#dcfce7]"
                      : "text-[#334155] hover:-translate-y-px hover:bg-[#f1f5f9]"
              }`}
              aria-pressed={isSelected}
            >
              {cell.day}
            </button>
          );
        })}
      </div>
    </div>
  );
}
