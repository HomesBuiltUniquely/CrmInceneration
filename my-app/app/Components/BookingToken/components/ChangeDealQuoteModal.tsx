"use client";

import { useEffect, useMemo, useState } from "react";
import type { DealRow } from "@/app/Components/BookingToken/types";
import { rebindDealQuote } from "@/lib/booking-payment-history-api";
import { previewQuoteChange } from "@/lib/booking-done-payment-rules";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import {
  findQuoteOptionForSelection,
  formatQuoteAmount,
  resolveQuoteVerifyUrl,
  type LeadQuoteOption,
} from "@/lib/crm-quote-links";
import { getLeadDetail } from "@/lib/lead-details-client";
import {
  fetchQuoteOptionsForLeadDetail,
  refreshQuoteOptionDetails,
} from "@/lib/lead-quote-options";
import type { CrmLeadType } from "@/lib/leads-filter";
import BookingQuoteVersionPicker, { type QuoteLoadState } from "./BookingQuoteVersionPicker";
import EditDealModalShell from "./EditDealModalShell";

type Props = {
  open: boolean;
  deal: DealRow | null;
  onClose: () => void;
  onSaved: (deal: DealRow) => void;
};

export default function ChangeDealQuoteModal({ open, deal, onClose, onSaved }: Props) {
  const [loadState, setLoadState] = useState<QuoteLoadState>("idle");
  const [loadError, setLoadError] = useState("");
  const [options, setOptions] = useState<LeadQuoteOption[]>([]);
  const [hubLeadId, setHubLeadId] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [lockedId, setLockedId] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !deal) return;
    if (!isCrmLeadType(deal.leadType)) {
      setLoadState("error");
      setLoadError("Invalid lead type.");
      return;
    }
    let cancelled = false;
    const leadType = deal.leadType as CrmLeadType;
    setError("");
    setLoadState("loading");
    void (async () => {
      try {
        const detail = await getLeadDetail(leadType, String(deal.leadId));
        const { options: merged, hubLeadId: resolvedHubLeadId } =
          await fetchQuoteOptionsForLeadDetail(detail, String(deal.leadId));
        if (cancelled) return;
        if (merged.length === 0) {
          setOptions([]);
          setLoadState("empty");
          return;
        }
        const locked = findQuoteOptionForSelection(merged, {
          quoteId: (deal.quoteId ?? "").trim(),
          label: deal.quoteVersionLabel,
        });
        setHubLeadId(resolvedHubLeadId);
        setOptions(merged);
        setLockedId(locked?.id ?? "");
        setSelectedId(locked?.id ?? merged.find((o) => o.isLatest)?.id ?? merged[0]?.id ?? "");
        setLoadState("ready");
      } catch (err) {
        if (cancelled) return;
        setLoadState("error");
        setLoadError(err instanceof Error ? err.message : "Unable to load quotations.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, deal]);

  const selected = useMemo(
    () => options.find((option) => option.id === selectedId) ?? null,
    [options, selectedId],
  );

  if (!open || !deal) return null;

  const changed = Boolean(selected) && selected?.id !== lockedId && selected?.amount != null;
  const preview =
    changed && selected?.amount != null
      ? previewQuoteChange({
          amountReceived: deal.paidAmount,
          extraAmountReceived: deal.extraAmountReceived,
          totalAmountReceived: deal.totalAmountReceived,
          quoteAmount: selected.amount,
        })
      : null;

  const handleSelect = async (id: string) => {
    setSelectedId(id);
    setError("");
    const option = options.find((row) => row.id === id);
    if (!option) return;
    setRefreshing(true);
    try {
      const refreshed = await refreshQuoteOptionDetails(option);
      setOptions((prev) => prev.map((row) => (row.id === refreshed.id ? refreshed : row)));
    } finally {
      setRefreshing(false);
    }
  };

  const handleSave = async () => {
    if (!selected || selected.amount == null) return;
    const quoteId = selected.quoteId?.trim() || selected.id;
    setSubmitting(true);
    setError("");
    try {
      await rebindDealQuote(deal.id, {
        quoteId,
        quoteVersionLabel: selected.label,
        quoteAmount: selected.amount,
        tenPercentAmount: Math.round(selected.amount * 0.1),
        quoteVerifyUrl: resolveQuoteVerifyUrl(selected, hubLeadId) || undefined,
      });
      onSaved(deal);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change quote.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <EditDealModalShell
      open={open}
      wide
      title="Change quote"
      subtitle={`${deal.customer} · ${deal.asset}`}
      submitting={submitting}
      error={error}
      confirmLabel="Apply quote"
      submittingLabel="Applying…"
      confirmDisabled={!changed || refreshing}
      onClose={onClose}
      onConfirm={() => void handleSave()}
    >
      <BookingQuoteVersionPicker
        loadState={loadState}
        error={loadError}
        options={options}
        hubLeadId={hubLeadId}
        selectedQuoteId={selectedId}
        onSelectQuote={(id) => void handleSelect(id)}
        selectedQuote={selected}
        dealQuoteId={deal.quoteId}
        dealVersionLabel={deal.quoteVersionLabel}
        amountRefreshing={refreshing}
        disabled={submitting}
      />
      {preview ? (
        <div className="bt-edit-change-pill mt-3 grid grid-cols-3 gap-2">
          {[
            { label: "Quote", before: deal.dealValueAmount, after: preview.quoteAmount },
            { label: "10% target", before: deal.tenPercentAmount, after: preview.tenPercentAmount },
            { label: "Remaining", before: deal.remainingAmount, after: preview.remainingAmount },
          ].map((row) => (
            <div key={row.label} className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-3 py-2">
              <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700/70">
                {row.label}
              </p>
              <p className="mt-0.5 text-[11px] tabular-nums text-slate-400 line-through">
                {formatQuoteAmount(row.before)}
              </p>
              <p className="text-[14px] font-bold tabular-nums text-emerald-800">
                {formatQuoteAmount(row.after)}
              </p>
            </div>
          ))}
        </div>
      ) : null}
    </EditDealModalShell>
  );
}
