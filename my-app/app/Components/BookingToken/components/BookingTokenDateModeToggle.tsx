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
];

/** Slim date-basis control — use inside the date filter panel only. */
export default function BookingTokenDateModeToggle({ value, onChange }: Props) {
  const active = normalizeBookingDateMode(value);
  return (
    <div
      className="inline-flex h-7 items-center rounded-md border border-[var(--bt-border)] bg-white p-0.5"
      role="group"
      aria-label="Date basis"
      title="Booking date vs punch (created) date"
    >
      {OPTIONS.map((option) => {
        const selected = active === option.id;
        return (
          <button
            key={option.id}
            type="button"
            title={option.hint}
            onClick={() => onChange(option.id)}
            className={`h-6 rounded px-2 text-[10px] font-bold leading-none tracking-wide transition ${
              selected
                ? "bg-[var(--bt-text)] text-white"
                : "bg-transparent text-[var(--bt-muted)] hover:text-[var(--bt-text)]"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
