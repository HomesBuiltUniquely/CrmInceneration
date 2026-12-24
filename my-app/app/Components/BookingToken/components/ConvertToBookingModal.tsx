"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { DealRow } from "@/app/Components/BookingToken/types";
import {
  fetchPaymentHistory,
  type PaymentHistoryEntry,
  type PaymentHistoryResponse,
} from "@/lib/booking-payment-history-api";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import { getLeadDetail } from "@/lib/lead-details-client";
import { detailJsonToLead } from "@/lib/lead-detail-mapper";
import type { CrmLeadType } from "@/lib/leads-filter";
import { resolveCanConvertToBooking } from "@/lib/booking-token-buffer";
import {
  getConfigurationScopeRequirements,
  putConfigurationScopeRequirements,
  toPutRequirementsBody,
} from "@/lib/configuration-scope-client";
import PaymentProofThumbnail from "./PaymentProofThumbnail";
import BookingCelebrationOverlay from "./BookingCelebrationOverlay";
import ConvertTransformerManIcon from "./ConvertTransformerManIcon";
import { formatQuoteAmount } from "@/lib/crm-quote-links";
import { formatBookingDateDisplay } from "@/lib/booking-token-display-format";
import { dealLevelLabel } from "@/lib/booking-token-listing-type";
import { resolveCustomerPaymentBreakdown } from "@/lib/booking-payment-overpay";
import {
  formatPaymentKind,
  paymentHistoryMetaLine,
} from "@/lib/booking-payment-display";
import { usePopupOriginZoom } from "@/lib/popup-origin-zoom";

type Props = {
  open: boolean;
  deal: DealRow | null;
  submitting: boolean;
  error?: string;
  onClose: () => void;
  onConfirm: () => void | Promise<void>;
};

function clampPanelPosition(x: number, y: number, panelWidth: number, panelHeight: number) {
  const margin = 8;
  return {
    x: Math.min(Math.max(margin, x), window.innerWidth - panelWidth - margin),
    y: Math.min(Math.max(margin, y), window.innerHeight - panelHeight - margin),
  };
}

function getTopAlignedPanelPosition(panelWidth: number, panelHeight: number) {
  return clampPanelPosition(
    (window.innerWidth - panelWidth) / 2,
    16,
    panelWidth,
    panelHeight,
  );
}

function formatHistoryDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function buildSummaryFromDeal(deal: DealRow): PaymentHistoryResponse {
  return {
    recordId: deal.id,
    leadType: deal.leadType,
    leadId: deal.leadId,
    leadIdentifier: deal.leadIdentifier,
    customerName: deal.customer,
    quoteAmount: deal.dealValueAmount,
    tenPercentAmount: deal.tenPercentAmount,
    amountReceived: deal.paidAmount,
    remainingAmount: deal.remainingAmount,
    extraAmountReceived: deal.extraAmountReceived,
    totalAmountReceived: deal.totalAmountReceived,
    history: [],
  };
}

type ConvertLeadDetails = {
  name: string;
  pincode: string;
  assignee: string;
  designerName: string;
  email: string;
  phone: string;
  specialRequirementNotes: string;
};

const EMPTY_LEAD_DETAILS: ConvertLeadDetails = {
  name: "—",
  pincode: "—",
  assignee: "—",
  designerName: "—",
  email: "—",
  phone: "—",
  specialRequirementNotes: "—",
};

function displayOrDash(value: string | undefined): string {
  const trimmed = value?.trim();
  return trimmed ? trimmed : "—";
}

export default function ConvertToBookingModal({
  open,
  deal,
  submitting,
  error,
  onClose,
  onConfirm,
}: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const isDraggingRef = useRef(false);
  const dragOffsetRef = useRef({ x: 0, y: 0 });

  const [panelEntered, setPanelEntered] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [panelPosition, setPanelPosition] = useState({ x: 0, y: 0 });
  const [loading, setLoading] = useState(false);
  const [loadingLead, setLoadingLead] = useState(false);
  const [leadDetails, setLeadDetails] = useState<ConvertLeadDetails>(EMPTY_LEAD_DETAILS);
  const [historyData, setHistoryData] = useState<PaymentHistoryResponse | null>(null);
  const [selectedEntryId, setSelectedEntryId] = useState("");
  const [celebrating, setCelebrating] = useState(false);
  const [specialNotesDraft, setSpecialNotesDraft] = useState("");
  const [specialNotesInitial, setSpecialNotesInitial] = useState("");
  const [savingSpecialNotes, setSavingSpecialNotes] = useState(false);
  const [specialNotesError, setSpecialNotesError] = useState("");
  const [specialNotesSavedMsg, setSpecialNotesSavedMsg] = useState("");
  const [editingSpecialNotes, setEditingSpecialNotes] = useState(false);

  const summary = historyData ?? (deal ? buildSummaryFromDeal(deal) : null);
  const history = summary?.history ?? [];
  const selectedEntry =
    history.find((entry) => entry.id === selectedEntryId) ?? history[history.length - 1] ?? null;

  const readyToConvert =
    deal != null &&
    resolveCanConvertToBooking({
      listingType: deal.listingType,
      remainingAmount: deal.remainingAmount,
      canConvertToBooking: deal.canConvertToBooking ?? null,
      bookingApprovalMode: deal.bookingApprovalMode,
      bufferApplied: deal.bufferApplied,
      bufferThresholdAmount: deal.bufferThresholdAmount,
      tenPercentAmount: deal.tenPercentAmount,
      quoteAmount: deal.dealValueAmount,
      paidAmount: deal.paidAmount,
    });

  const bufferConvert = deal?.bufferApplied || deal?.bookingApprovalMode === "BUFFER_9_9";

  const paymentBreakdown = summary
    ? resolveCustomerPaymentBreakdown({
        tenPercentAmount: summary.tenPercentAmount,
        amountReceived: summary.amountReceived,
        remainingAmount: summary.remainingAmount,
        extraAmountReceived: summary.extraAmountReceived,
        totalAmountReceived: summary.totalAmountReceived,
      })
    : null;

  const loadHistory = useCallback(async () => {
    if (!deal) return;
    setLoading(true);
    try {
      const data = await fetchPaymentHistory(deal);
      setHistoryData(data);
      setSelectedEntryId(data.history[data.history.length - 1]?.id ?? "");
    } catch {
      setHistoryData(buildSummaryFromDeal(deal));
      setSelectedEntryId("");
    } finally {
      setLoading(false);
    }
  }, [deal]);

  useEffect(() => {
    if (!open || !deal) {
      setHistoryData(null);
      setSelectedEntryId("");
      setCelebrating(false);
      setLeadDetails(EMPTY_LEAD_DETAILS);
      setSpecialNotesDraft("");
      setSpecialNotesInitial("");
      setSpecialNotesError("");
      setSpecialNotesSavedMsg("");
      setEditingSpecialNotes(false);
      return;
    }
    void loadHistory();
  }, [open, deal, loadHistory]);

  useEffect(() => {
    if (!open || !deal || !isCrmLeadType(deal.leadType)) {
      setLeadDetails(EMPTY_LEAD_DETAILS);
      return;
    }

    let cancelled = false;
    setLoadingLead(true);
    void (async () => {
      try {
        const detail = await getLeadDetail(deal.leadType as CrmLeadType, String(deal.leadId));
        if (cancelled) return;
        const lead = detailJsonToLead(detail, deal.leadType as CrmLeadType);
        setLeadDetails({
          name: displayOrDash(lead.name || deal.customer),
          pincode: displayOrDash(lead.pincode),
          assignee: displayOrDash(lead.assignee === "—" ? "" : lead.assignee),
          designerName: displayOrDash(lead.designerName === "—" ? "" : lead.designerName),
          email: displayOrDash(lead.email),
          phone: displayOrDash(lead.phone),
          specialRequirementNotes: "—",
        });
        try {
          const scope = await getConfigurationScopeRequirements(
            deal.leadType as CrmLeadType,
            String(deal.leadId),
          );
          if (!cancelled) {
            const noteValue = (scope.internalExecutiveNotes ?? "").trim();
            setLeadDetails((prev) => ({
              ...prev,
              specialRequirementNotes: displayOrDash(noteValue),
            }));
            setSpecialNotesDraft(noteValue);
            setSpecialNotesInitial(noteValue);
            setSpecialNotesSavedMsg("");
            setEditingSpecialNotes(false);
          }
        } catch {
          /* optional field */
        }
      } catch {
        if (!cancelled) {
          setLeadDetails({
            ...EMPTY_LEAD_DETAILS,
            name: displayOrDash(deal.customer),
          });
        }
      } finally {
        if (!cancelled) setLoadingLead(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [deal, open]);

  useLayoutEffect(() => {
    if (!open) {
      setPanelEntered(false);
      return;
    }
    const frame = window.requestAnimationFrame(() => setPanelEntered(true));
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const next = getTopAlignedPanelPosition(rect.width, rect.height);
    panelRef.current.style.left = `${next.x}px`;
    panelRef.current.style.top = `${next.y}px`;
    setPanelPosition(next);
  }, [open]);

  const { closeWithZoom } = usePopupOriginZoom(open && Boolean(deal), panelRef);

  const handleClose = useCallback(() => {
    if (submitting || celebrating) return;
    setPanelEntered(false);
    closeWithZoom(onClose, 280);
  }, [celebrating, closeWithZoom, onClose, submitting]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting && !celebrating) handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [celebrating, handleClose, open, submitting]);

  const handleDragStart = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!panelRef.current || event.button !== 0) return;
    if ((event.target as HTMLElement).closest("button,input,textarea,label")) return;
    const rect = panelRef.current.getBoundingClientRect();
    isDraggingRef.current = true;
    setIsDragging(true);
    dragOffsetRef.current = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  }, []);

  const handleDragMove = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current || !panelRef.current) return;
    const rect = panelRef.current.getBoundingClientRect();
    const next = clampPanelPosition(
      event.clientX - dragOffsetRef.current.x,
      event.clientY - dragOffsetRef.current.y,
      rect.width,
      rect.height,
    );
    panelRef.current.style.left = `${next.x}px`;
    panelRef.current.style.top = `${next.y}px`;
    setPanelPosition(next);
  }, []);

  const handleDragEnd = useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    setIsDragging(false);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }, []);

  const handleCelebrationDone = useCallback(() => {
    setCelebrating(false);
    onClose();
  }, [onClose]);

  const persistSpecialNotes = useCallback(async (): Promise<void> => {
    if (!deal || !isCrmLeadType(deal.leadType)) return;
    const nextNote = specialNotesDraft.trim();
    const initial = specialNotesInitial.trim();
    if (nextNote === initial) return;
    setSavingSpecialNotes(true);
    setSpecialNotesError("");
    setSpecialNotesSavedMsg("");
    try {
      const current = await getConfigurationScopeRequirements(
        deal.leadType as CrmLeadType,
        String(deal.leadId),
      );
      await putConfigurationScopeRequirements(
        deal.leadType as CrmLeadType,
        String(deal.leadId),
        toPutRequirementsBody({
          ...current,
          internalExecutiveNotes: nextNote || null,
        }),
      );
      setSpecialNotesInitial(nextNote);
      setLeadDetails((prev) => ({
        ...prev,
        specialRequirementNotes: displayOrDash(nextNote),
      }));
      setSpecialNotesSavedMsg("Saved successfully.");
      setEditingSpecialNotes(false);
    } finally {
      setSavingSpecialNotes(false);
    }
  }, [deal, specialNotesDraft, specialNotesInitial]);

  const handleConfirm = async () => {
    if (!readyToConvert || submitting || celebrating || savingSpecialNotes) return;
    try {
      await persistSpecialNotes();
      await onConfirm();
      setCelebrating(true);
    } catch (e) {
      setSpecialNotesError(e instanceof Error ? e.message : "Unable to save special notes.");
      setCelebrating(false);
    } finally {
      setSavingSpecialNotes(false);
    }
  };

  if (!open || !deal || !summary) return null;

  return (
    <>
      {celebrating ? (
        <BookingCelebrationOverlay
          title="Booking Confirmed!"
          subtitle={`${deal.customer} is now in the Booking bucket.`}
          detail={
            bufferConvert
              ? `9.9% buffer applied · ${formatQuoteAmount(summary.remainingAmount)} still due toward 10%`
              : (paymentBreakdown?.extraToFinance ?? 0) > 0
                ? `Full 10% received · ${formatQuoteAmount(paymentBreakdown!.extraToFinance)} extra sent to Finance`
                : "Full 10% received · Booking complete"
          }
          onDone={handleCelebrationDone}
        />
      ) : null}

      <div
        className={`fixed inset-0 z-[120] bg-black/25 backdrop-blur-[2px] transition-opacity duration-300 ${
          panelEntered ? "opacity-100" : "opacity-0"
        }`}
        onClick={handleClose}
        aria-hidden="true"
      />

      <div
        ref={panelRef}
        className={`fixed z-[125] flex max-h-[min(92vh,880px)] w-[min(960px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-xl border border-[#e0e5ec] bg-white shadow-2xl transition-[opacity,transform] duration-300 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          panelEntered ? "scale-100 opacity-100" : "scale-[0.86] opacity-0"
        }`}
        style={{ left: panelPosition.x, top: panelPosition.y }}
        role="dialog"
        aria-modal="true"
        aria-label="Convert to booking"
        onClick={(event) => event.stopPropagation()}
      >
        {/* Fixed header */}
        <div
          className={`shrink-0 flex items-center justify-between border-b border-[#eef1f5] px-5 py-4 select-none touch-none ${
            isDragging ? "cursor-grabbing" : "cursor-grab"
          }`}
          onPointerDown={handleDragStart}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragEnd}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                ✓
              </span>
              <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-[#374151]">
                Convert to Booking
              </h2>
            </div>
            <p className="mt-1 truncate text-[13px] font-semibold text-[#111827]" title={deal.customer}>
              {deal.customer}
            </p>
            <p className="truncate text-[12px] text-[#6b7280]">{deal.asset}</p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={submitting || celebrating}
            className="bt-btn bt-btn-modal-close disabled:opacity-50"
            aria-label="Close convert panel"
          >
            ×
          </button>
        </div>

        {/* Scrollable body — whole content scrolls; no tiny payment-only strip */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <div className="space-y-5 px-5 py-5">
            <section>
              <SectionTitle>Lead details</SectionTitle>
              {loadingLead ? (
                <p className="mt-3 text-sm text-[#6b7280]">Loading lead details…</p>
              ) : (
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <InfoCard label="Lead name" value={leadDetails.name} />
                  <InfoCard label="PIN" value={leadDetails.pincode} />
                  <InfoCard label="Assigned to" value={leadDetails.assignee} />
                  <InfoCard label="Designer assigned" value={leadDetails.designerName} />
                  <InfoCard label="Email" value={leadDetails.email} />
                  <InfoCard label="Phone number" value={leadDetails.phone} />
                </div>
              )}
            </section>

            <section>
              <SectionTitle>Deal summary</SectionTitle>
              <div className="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
                <InfoCard label="Level" value={dealLevelLabel(deal)} />
                <InfoCard label="Booking date" value={formatBookingDateDisplay(deal.bookingDate)} />
                <InfoCard label="Total amount" value={formatQuoteAmount(summary.quoteAmount)} />
                <InfoCard
                  label="10% required"
                  value={formatQuoteAmount(paymentBreakdown?.tenPercentTarget ?? summary.tenPercentAmount)}
                />
                <InfoCard
                  label="Paid toward 10%"
                  value={formatQuoteAmount(paymentBreakdown?.towardTen ?? summary.amountReceived)}
                  tone="success"
                />
                {(paymentBreakdown?.extraToFinance ?? 0) > 0 ? (
                  <InfoCard
                    label="Extra (Finance)"
                    value={formatQuoteAmount(paymentBreakdown!.extraToFinance)}
                    tone="extra"
                  />
                ) : null}
                <InfoCard
                  label="Customer paid (total)"
                  value={formatQuoteAmount(
                    paymentBreakdown?.totalCustomerPaid ?? summary.amountReceived,
                  )}
                  tone={(paymentBreakdown?.extraToFinance ?? 0) > 0 ? "extra" : "default"}
                />
                {summary.remainingAmount > 0 ? (
                  <InfoCard
                    label="Remaining (10%)"
                    value={formatQuoteAmount(summary.remainingAmount)}
                    tone="warning"
                  />
                ) : null}
              </div>
              {(paymentBreakdown?.extraToFinance ?? 0) > 0 ? (
                <p className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2.5 text-[12px] leading-relaxed text-violet-950">
                  Customer paid {formatQuoteAmount(paymentBreakdown!.totalCustomerPaid)} in total —
                  {formatQuoteAmount(paymentBreakdown!.tenPercentTarget)} was required for 10%, and{" "}
                  {formatQuoteAmount(paymentBreakdown!.extraToFinance)} is extra for Finance.
                </p>
              ) : null}
            </section>
            <section>
              <div className="flex items-center justify-between">
                <SectionTitle>Special Requirement / Offer Notes</SectionTitle>
                {!editingSpecialNotes ? (
                  <button
                    type="button"
                    onClick={() => {
                      setEditingSpecialNotes(true);
                      setSpecialNotesSavedMsg("");
                      setSpecialNotesError("");
                    }}
                    disabled={submitting || savingSpecialNotes}
                    aria-label="Edit special requirement notes"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#cbd5e1] bg-white text-[#334155] hover:border-[#94a3b8] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-3.5 w-3.5"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
                      <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
                    </svg>
                  </button>
                ) : null}
              </div>
              <div className="mt-3 rounded-lg border border-[#e5e7eb] bg-white p-3">
                <textarea
                  value={specialNotesDraft}
                  onChange={(e) => {
                    setSpecialNotesDraft(e.target.value);
                    setSpecialNotesSavedMsg("");
                  }}
                  disabled={!editingSpecialNotes || submitting || savingSpecialNotes}
                  placeholder="Add special requirement / offer notes…"
                  className="min-h-[92px] w-full resize-y rounded-md border border-[#e5e7eb] bg-white px-3 py-2.5 text-[13px] leading-relaxed text-[#374151] outline-none focus:border-emerald-300 focus:ring-2 focus:ring-emerald-200 disabled:cursor-not-allowed disabled:bg-[#f8fafc] disabled:opacity-80"
                />
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {editingSpecialNotes ? (
                    <>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await persistSpecialNotes();
                          } catch (e) {
                            setSpecialNotesError(
                              e instanceof Error ? e.message : "Unable to save special notes.",
                            );
                          }
                        }}
                        disabled={submitting || savingSpecialNotes}
                        className="rounded-md bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {savingSpecialNotes ? "Saving..." : "Save"}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSpecialNotesDraft(specialNotesInitial);
                          setEditingSpecialNotes(false);
                          setSpecialNotesError("");
                          setSpecialNotesSavedMsg("");
                        }}
                        disabled={submitting || savingSpecialNotes}
                        className="rounded-md border border-[#cbd5e1] bg-white px-3 py-1.5 text-[12px] font-semibold text-[#334155] hover:border-[#94a3b8]"
                      >
                        Cancel
                      </button>
                    </>
                  ) : null}
                </div>
                {specialNotesError ? (
                  <p className="mt-2 text-[12px] text-red-600">{specialNotesError}</p>
                ) : null}
                {specialNotesSavedMsg ? (
                  <p className="mt-2 text-[12px] text-emerald-700">{specialNotesSavedMsg}</p>
                ) : null}
              </div>
            </section>

            {!readyToConvert ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                Customer must reach at least 9.9% of the quote before converting. Remaining toward
                10%: {formatQuoteAmount(summary.remainingAmount)}.
              </div>
            ) : bufferConvert ? (
              <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-3 text-sm leading-relaxed text-sky-950">
                {deal.financeBufferNote?.trim() ||
                  `9.9% buffer applies. ${formatQuoteAmount(summary.remainingAmount)} still shows as remaining toward the 10% target for Finance.`}
              </div>
            ) : (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm leading-relaxed text-emerald-900">
                10% payment complete. Review lead and payment details below, then confirm to move
                this lead to the Booking bucket.
              </div>
            )}

            <section className="overflow-hidden rounded-xl border border-[#e5e7eb] bg-[#fafbfc]">
              <div className="border-b border-[#eef1f5] bg-white px-4 py-3">
                <SectionTitle inline>
                  Payment history
                  {summary.summary ? (
                    <span className="ml-2 font-normal normal-case tracking-normal text-[#6b7280]">
                      · {summary.summary.paymentCount} payment
                      {summary.summary.paymentCount === 1 ? "" : "s"}
                    </span>
                  ) : null}
                </SectionTitle>
              </div>

              <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-[#eef1f5]">
                <div className="min-h-[200px] border-b border-[#eef1f5] lg:min-h-[280px] lg:border-b-0">
                  {loading ? (
                    <p className="px-4 py-8 text-center text-sm text-[#6b7280]">
                      Loading payment details…
                    </p>
                  ) : history.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-[#6b7280]">
                      No payments recorded yet.
                    </p>
                  ) : (
                    <ul>
                      {history.map((entry) => (
                        <li key={entry.id}>
                          <button
                            type="button"
                            onClick={() => setSelectedEntryId(entry.id)}
                            className={`bt-btn bt-btn-list-row ${
                              selectedEntry?.id === entry.id ? "bt-btn-list-row-active" : ""
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-[13px] font-bold text-[#111827]">
                                  Payment {entry.sequence} · {formatQuoteAmount(entry.amount)}
                                  {(entry.extraAmount ?? 0) > 0 ? (
                                    <span className="ml-1 font-semibold text-violet-700">
                                      · Extra {formatQuoteAmount(entry.extraAmount ?? 0)}
                                    </span>
                                  ) : null}
                                </p>
                                <p className="mt-1 text-[11px] text-[#6b7280]">
                                  Paid {formatQuoteAmount(entry.cumulativeReceived)}
                                  {paymentHistoryMetaLine(entry) ? ` · ${paymentHistoryMetaLine(entry)}` : ""}
                                </p>
                              </div>
                              <p className="shrink-0 text-right text-[10px] leading-snug text-[#9ca3af]">
                                {formatHistoryDate(entry.createdAt)}
                              </p>
                            </div>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="min-h-[200px] bg-white p-4 lg:min-h-[280px]">
                  <PaymentDetailSection deal={deal} entry={selectedEntry} />
                  {error ? (
                    <p className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
                      {error}
                    </p>
                  ) : null}
                </div>
              </div>
            </section>
          </div>
        </div>

        {/* Fixed footer */}
        <div className="shrink-0 border-t border-[#eef1f5] bg-white px-5 py-4">
          <div className="flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={handleClose}
              disabled={submitting || celebrating}
              className="bt-btn bt-btn-modal bt-btn-modal-secondary disabled:opacity-60"
            >
              Not yet
            </button>
            <button
              type="button"
              onClick={handleConfirm}
              disabled={submitting || celebrating || savingSpecialNotes || !readyToConvert}
              className="bt-btn bt-btn-modal bt-btn-modal-primary inline-flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <ConvertTransformerManIcon
                className="h-6 w-6"
                walking={submitting || celebrating}
              />
              {savingSpecialNotes
                ? "Saving notes…"
                : submitting
                  ? "Converting…"
                  : "Confirm convert to booking"}
            </button>
          </div>
        </div>
      </div>
    </>
  );
}

function SectionTitle({
  children,
  inline = false,
}: {
  children: ReactNode;
  inline?: boolean;
}) {
  return (
    <p
      className={`text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af] ${
        inline ? "" : "border-b border-[#f1f5f9] pb-2"
      }`}
    >
      {children}
    </p>
  );
}

function InfoCard({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "success" | "warning" | "extra";
}) {
  const toneClass =
    tone === "success"
      ? "border-[#bbf7d0] bg-[#ecfdf5]"
      : tone === "warning"
        ? "border-amber-200 bg-amber-50"
        : tone === "extra"
          ? "border-violet-200 bg-violet-50"
          : "border-[#e5e7eb] bg-white";

  return (
    <div
      className={`flex min-h-[4.5rem] flex-col justify-center rounded-lg border px-3 py-2.5 ${toneClass}`}
    >
      <p className="text-[10px] font-bold uppercase tracking-wide text-[#9ca3af]">{label}</p>
      <p className="mt-1 break-words text-[13px] font-semibold leading-snug text-[#111827]" title={value}>
        {value}
      </p>
    </div>
  );
}

function PaymentDetailSection({
  deal,
  entry,
}: {
  deal: DealRow;
  entry: PaymentHistoryEntry | null;
}) {
  if (!entry) {
    return <p className="text-sm text-[#6b7280]">Select a payment to review proofs and notes.</p>;
  }

  return (
    <div>
      <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af]">
        Payment detail
      </p>
      <p className="mt-2 text-[14px] font-bold text-[#111827]">
        {formatQuoteAmount(entry.amount)} received
        {(entry.extraAmount ?? 0) > 0 ? (
          <span className="ml-1 text-[12px] font-semibold text-violet-700">
            · Extra {formatQuoteAmount(entry.extraAmount ?? 0)} to Finance
          </span>
        ) : null}
        {entry.paymentKind ? (
          <span className="ml-1 text-[12px] font-semibold text-[#059669]">
            · {formatPaymentKind(entry.paymentKind)}
          </span>
        ) : null}
      </p>
      <p className="mt-1 text-[12px] text-[#6b7280]">
        {formatHistoryDate(entry.createdAt)}
        {paymentHistoryMetaLine(entry) ? ` · ${paymentHistoryMetaLine(entry)}` : ""}
      </p>
      {entry.gatewayPaymentId ? (
        <p className="mt-1 text-[11px] text-[#6b7280]">Gateway id {entry.gatewayPaymentId}</p>
      ) : null}
      {entry.notes ? (
        <div className="mt-3 rounded-lg border border-[#e5e7eb] bg-[#f9fafb] p-3">
          <p className="text-[10px] font-bold uppercase tracking-wide text-[#9ca3af]">Notes</p>
          <p className="mt-1 text-[12px] leading-relaxed text-[#374151]">{entry.notes}</p>
        </div>
      ) : null}
      <div className="mt-4">
        <p className="text-[10px] font-bold uppercase tracking-[0.1em] text-[#9ca3af]">
          Payment proofs
        </p>
        {entry.proofs.length === 0 ? (
          <p className="mt-2 text-[12px] text-[#9ca3af]">No screenshots attached.</p>
        ) : (
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {entry.proofs.map((proof) => (
              <PaymentProofThumbnail
                key={proof.id}
                recordId={deal.id}
                proofId={proof.id}
                fileName={proof.originalFileName}
                mimeType={proof.mimeType}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
