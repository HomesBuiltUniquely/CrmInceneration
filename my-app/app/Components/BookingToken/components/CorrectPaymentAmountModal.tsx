"use client";

import { useEffect, useMemo, useState } from "react";
import type { DealRow } from "@/app/Components/BookingToken/types";
import {
  fetchPaymentHistory,
  type PaymentHistoryEntry,
} from "@/lib/booking-payment-history-api";
import { isEasebuzzPayment } from "@/lib/booking-payment-display";
import {
  formatPaymentAmountInput,
  parsePaymentAmountInput,
} from "@/lib/booking-done-payment-storage";
import { correctDealPaymentAmount } from "@/lib/booking-token-edit-api";
import { formatQuoteAmount } from "@/lib/crm-quote-links";
import { formatFormSubmittedAt } from "@/lib/booking-token-display-format";
import EditDealModalShell from "./EditDealModalShell";

type Props = {
  open: boolean;
  deal: DealRow | null;
  /** Preselect a payment (from the payment detail panel). */
  initialEntryId?: string | null;
  onClose: () => void;
  onSaved: (deal: DealRow) => void;
};

export default function CorrectPaymentAmountModal({
  open,
  deal,
  initialEntryId,
  onClose,
  onSaved,
}: Props) {
  const [entries, setEntries] = useState<PaymentHistoryEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectedId, setSelectedId] = useState("");
  const [amountInput, setAmountInput] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !deal) return;
    let cancelled = false;
    setEntries([]);
    setNotes("");
    setError("");
    setLoading(true);
    void (async () => {
      try {
        const data = await fetchPaymentHistory(deal);
        if (cancelled) return;
        setEntries(data.history);
        const manual = data.history.filter((entry) => !isEasebuzzPayment(entry));
        const preferred =
          manual.find((entry) => entry.id === initialEntryId) ?? manual[manual.length - 1] ?? null;
        setSelectedId(preferred?.id ?? "");
        setAmountInput(preferred ? formatPaymentAmountInput(preferred.amount) : "");
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load payment history.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, deal, initialEntryId]);

  const selected = useMemo(
    () => entries.find((entry) => entry.id === selectedId) ?? null,
    [entries, selectedId],
  );

  if (!open || !deal) return null;

  const newAmount = parsePaymentAmountInput(amountInput);
  const changed =
    selected != null && newAmount != null && newAmount > 0 && newAmount !== selected.amount;

  const handleSave = async () => {
    if (!selected) {
      setError("Select a manual payment to correct.");
      return;
    }
    if (newAmount == null || newAmount <= 0) {
      setError("Enter a valid amount greater than zero.");
      return;
    }
    if (!notes.trim()) {
      setError("Add a short note on why the amount is being corrected.");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      await correctDealPaymentAmount(deal.id, selected.id, { amount: newAmount, notes });
      onSaved(deal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to correct payment amount.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EditDealModalShell
      open={open}
      title="Correct payment amount"
      subtitle={`${deal.customer} · ${deal.asset}`}
      submitting={submitting}
      error={error}
      confirmLabel="Save correction"
      confirmDisabled={!changed || loading}
      onClose={onClose}
      onConfirm={() => void handleSave()}
    >
      <p className="text-[11px] font-bold uppercase tracking-[0.1em] text-[#94a3b8]">Payment</p>
      {loading ? (
        <p className="mt-2 text-[13px] text-[var(--bt-muted)]">Loading payments…</p>
      ) : entries.length === 0 ? (
        <p className="mt-2 text-[13px] text-[var(--bt-muted)]">No payments recorded yet.</p>
      ) : (
        <ul className="mt-2 space-y-1.5">
          {entries.map((entry) => {
            const online = isEasebuzzPayment(entry);
            const active = entry.id === selectedId;
            return (
              <li key={entry.id}>
                <button
                  type="button"
                  disabled={online || submitting}
                  onClick={() => {
                    setSelectedId(entry.id);
                    setAmountInput(formatPaymentAmountInput(entry.amount));
                    setError("");
                  }}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl border px-3 py-2 text-left transition ${
                    active
                      ? "border-emerald-300 bg-emerald-50 shadow-[inset_3px_0_0_#10b981]"
                      : online
                        ? "cursor-not-allowed border-slate-100 bg-slate-50 opacity-60"
                        : "border-slate-200 bg-white hover:-translate-y-px hover:border-emerald-200 hover:shadow-sm"
                  }`}
                >
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-[#111827]">
                      Payment {entry.sequence} · {formatQuoteAmount(entry.amount)}
                    </span>
                    <span className="block truncate text-[11px] text-[#6b7280]">
                      {formatFormSubmittedAt(entry.createdAt)}
                    </span>
                  </span>
                  {online ? (
                    <span className="bt-lock-chip shrink-0">Easebuzz · locked</span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <label className="mt-4 block text-[11px] font-bold uppercase tracking-[0.1em] text-[#94a3b8]">
        Correct amount
      </label>
      <div className="relative mt-1.5">
        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[14px] font-semibold text-slate-400">
          ₹
        </span>
        <input
          inputMode="numeric"
          value={amountInput}
          disabled={!selected || submitting}
          onChange={(event) => {
            setAmountInput(event.target.value);
            setError("");
          }}
          className="h-11 w-full rounded-xl border border-[var(--bt-border)] pl-7 pr-3 text-[15px] font-semibold tabular-nums outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 disabled:opacity-60"
          placeholder="0"
        />
      </div>
      {changed && selected ? (
        <p className="bt-edit-change-pill mt-2 text-[12px] text-[var(--bt-muted)]">
          <span className="tabular-nums line-through">{formatQuoteAmount(selected.amount)}</span>
          <span className="mx-1.5">→</span>
          <span className="font-bold tabular-nums text-emerald-700">{formatQuoteAmount(newAmount)}</span>
          <span className="ml-1.5">· 10% and remaining are recalculated by Hub.</span>
        </p>
      ) : null}

      <label className="mt-4 block text-[11px] font-bold uppercase tracking-[0.1em] text-[#94a3b8]">
        Reason
      </label>
      <textarea
        value={notes}
        onChange={(event) => {
          setNotes(event.target.value);
          setError("");
        }}
        rows={2}
        disabled={submitting}
        placeholder="e.g. Punch amount typed wrong"
        className="mt-1.5 w-full rounded-xl border border-[var(--bt-border)] px-3 py-2 text-[13px] outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-100 disabled:opacity-60"
      />
    </EditDealModalShell>
  );
}
