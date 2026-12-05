"use client";

import {
  normalizeBookingDateMode,
  type BookingDateMode,
} from "@/lib/booking-token-date-filter";

type Props = {
  value: BookingDateMode | undefined;
  onChange: (next: BookingDateMode) => void;
};

const OPTIONS: Array<{ id: BookingDateMode; label: string; hint: string }> = [
  {
    id: "recognition",
    label: "Booking",
    hint: "Token taken / booking done / recognition day",
  },
  {
    id: "punch",
    label: "Punch",
    hint: "When the deal was saved in CRM",
  },
  {
    id: "all",
    label: "All",
    hint: "In range if booking date or punch date hits the window",
  },
];

/** Slim 3-way date-basis control — lives in the date filter panel only. */
export default function BookingTokenDateModeToggle({ value, onChange }: Props) {
  const active = normalizeBookingDateMode(value);
  const activeIndex = Math.max(
    0,
    OPTIONS.findIndex((option) => option.id === active),
  );

  return (
    <div
      className="relative inline-grid h-7 grid-cols-3 items-stretch rounded-full border border-[var(--bt-border)] bg-slate-100/90 p-0.5 shadow-[inset_0_1px_1px_rgba(15,23,42,0.04)]"
      role="group"
      aria-label="Date basis"
      title="Booking date, punch date, or both"
    >
      <span
        aria-hidden
        className="pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc((100%-4px)/3)] rounded-full bg-[var(--bt-text)] shadow-sm transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateX(${activeIndex * 100}%)` }}
      />
      {OPTIONS.map((option) => {
        const selected = active === option.id;
        return (
          <button
            key={option.id}
            type="button"
            title={option.hint}
            aria-pressed={selected}
            onClick={() => onChange(option.id)}
            className={`relative z-[1] min-w-[46px] rounded-full px-2 text-[10px] font-bold leading-none tracking-wide transition-colors duration-200 ${
              selected
                ? "text-white"
                : "text-[var(--bt-muted)] hover:text-[var(--bt-text)] active:scale-[0.97]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
