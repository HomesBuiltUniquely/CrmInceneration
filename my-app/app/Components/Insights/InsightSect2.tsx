"use client";

import { useEffect, useMemo, useState, type CSSProperties } from "react";
import {
  formatInsightsChangePercent,
  formatInsightsCount,
  formatInsightsPercent,
  progressWidthPercent,
  type ConversionPerfCard,
  type InsightsDashboard,
  type LeadToMeetingCard,
  type MeetingToBookingCard,
  type PerformanceCards,
  type TotalLeadsCard,
} from "@/lib/crm-insights-api";

/** Optional FE fallback when Hub money KPIs not present (legacy). */
export type TokenMetricsData = {
  tokenValue: number;
  bookingValue: number;
  futureConversionValue: number;
  tokenCount: number;
  bookingCount: number;
  loading?: boolean;
};

/** Default TOTAL (event window). Flip → NEW cohort detail. */
type Face = "total" | "new";

type Props = {
  kpis: InsightsDashboard["kpis"];
  dashboardLoading?: boolean;
  /** Prefer Hub performanceCards for this strip (event-window counts). */
  performanceCards?: PerformanceCards | null;
  leadToMeeting?: LeadToMeetingCard | null;
  meetingToBooking?: MeetingToBookingCard | null;
  conversion?: ConversionPerfCard | null;
  /**
   * Insights date preset. When `all`, hide flip.
   * NEW face binds Hub valuePercentNew / countDetailNew (real new-lead cohort).
   */
  datePreset?: string;
};

function trendClass(positiveIsGood: boolean, value: number | null | undefined) {
  const v = Number(value ?? 0);
  if (!Number.isFinite(v) || v === 0) return "bg-gray-100 text-gray-600";
  const good = positiveIsGood ? v > 0 : v < 0;
  return good ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700";
}

function barColorFromTrend(positiveIsGood: boolean, value: number | null | undefined) {
  const v = Number(value ?? 0);
  if (!Number.isFinite(v) || v === 0) return "bg-indigo-500";
  const good = positiveIsGood ? v > 0 : v < 0;
  return good ? "bg-emerald-500" : "bg-red-500";
}

function asCount(...values: Array<number | null | undefined>): number {
  for (const value of values) {
    if (value == null) continue;
    const n = Number(value);
    if (Number.isFinite(n)) return Math.max(0, n);
  }
  return 0;
}

/** Prefer Hub countDetail / funnel label / countLabel — never invent math. */
function hubCountLine(
  ...candidates: Array<string | null | undefined>
): string | null {
  for (const value of candidates) {
    const s = String(value ?? "").trim();
    if (s) return s;
  }
  return null;
}

function FaceBadge({ face }: { face: Face }) {
  if (face === "total") {
    return (
      <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[9px] font-extrabold tracking-[0.08em] text-slate-700 ring-1 ring-slate-200/90">
        TOTAL
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-extrabold tracking-[0.08em] text-emerald-700 ring-1 ring-emerald-200/80">
      NEW
    </span>
  );
}

/** Slim icon flip — Total ↔ New (no refetch). Hidden when flip disabled. */
function SharedFlipControl({
  face,
  onFlip,
}: {
  face: Face;
  onFlip: () => void;
}) {
  const now = face === "total" ? "Total" : "New";
  const next = face === "total" ? "New" : "Total";

  return (
    <div className="group relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onFlip();
        }}
        className="inline-flex h-6 w-6 items-center justify-center rounded-full border border-pink-200/70 bg-[#fff5f8] text-[#db2777] shadow-[0_1px_2px_rgba(244,114,182,0.12)] outline-none transition hover:border-pink-300 hover:bg-[#ffe4ec] active:scale-95 focus-visible:ring-2 focus-visible:ring-pink-300"
        aria-label={`Flip all cards to ${next}`}
      >
        <svg
          width="12"
          height="12"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden
          className="transition-transform duration-400 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:rotate-[-20deg]"
        >
          <path
            d="M7 7h7a4 4 0 0 1 4 4v1"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="M9 5 7 7l2 2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17 17H10a4 4 0 0 1-4-4v-1"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="m15 19 2-2-2-2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </button>

      <div
        role="tooltip"
        className="pointer-events-none absolute right-0 top-[calc(100%+6px)] z-20 w-max max-w-[150px] origin-top-right scale-95 rounded-md border border-slate-200/90 bg-white px-2 py-1.5 opacity-0 shadow-[0_6px_16px_rgba(15,23,42,0.08)] transition duration-150 ease-out group-hover:scale-100 group-hover:opacity-100 group-focus-within:scale-100 group-focus-within:opacity-100"
      >
        <p className="text-[10px] font-semibold leading-none text-slate-700">
          Flip all · {now} → {next}
        </p>
        <p className="mt-1 text-[9px] leading-snug text-slate-400">
          Default TOTAL · flip New
        </p>
      </div>
    </div>
  );
}

type FlipCardModel = {
  key: string;
  label: string;
  loading: boolean;
  faceDisplay: string;
  /** Primary funnel count line (countDetail / funnel label). */
  faceCountLabel: string | null;
  /** Optional second line — e.g. Conversion `meetingToClosedLabel`. */
  faceCountExtra: string | null;
  /** Shown on New face only — reminds window TOTAL. */
  detailStrip: string | null;
  faceBarWidth: string;
  faceBarColor: string;
  trend: string;
  trendClass: string;
};

function FlipStatCard({
  model,
  face,
  flipKey,
  flipEnabled,
  showFlipControl,
  onFlip,
}: {
  model: FlipCardModel;
  face: Face;
  flipKey: number;
  flipEnabled: boolean;
  /** Flip icon + click only on Conversion %; still flips every card. */
  showFlipControl: boolean;
  onFlip: () => void;
}) {
  const interactive = flipEnabled && showFlipControl;
  return (
    <div className="h-full min-h-[176px] w-full [perspective:1400px]">
      <article
        key={`${model.key}-${flipKey}`}
        role={interactive ? "button" : undefined}
        tabIndex={interactive ? 0 : undefined}
        onClick={interactive ? onFlip : undefined}
        onKeyDown={
          interactive
            ? (e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onFlip();
                }
              }
            : undefined
        }
        className={`flex h-full min-h-[176px] w-full flex-col rounded-2xl border border-gray-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_10px_28px_rgba(15,23,42,0.05)] outline-none [animation:conv-card-flip_0.65s_cubic-bezier(0.22,1,0.36,1)] ${
          interactive
            ? "cursor-pointer transition hover:border-gray-300/90 focus-visible:ring-2 focus-visible:ring-pink-300"
            : ""
        }`}
        style={{ transformStyle: "preserve-3d" } as CSSProperties}
        aria-label={
          interactive
            ? `${model.label}: ${face === "total" ? "Total" : "New"} face. Click to flip all cards.`
            : model.label
        }
      >
        <div className="flex min-h-[2.5rem] items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase leading-snug tracking-wider text-gray-400">
              {model.label}
            </p>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
              {flipEnabled ? <FaceBadge face={face} /> : null}
              <span
                className={`inline-block max-w-[70%] truncate rounded-full px-2 py-0.5 text-[10px] font-bold tracking-tight ${model.trendClass}`}
                title={model.trend}
              >
                {model.trend}
              </span>
            </div>
          </div>
          {interactive ? <SharedFlipControl face={face} onFlip={onFlip} /> : null}
        </div>

        <span className="mt-3 block min-h-[2.25rem] text-2xl font-extrabold leading-none tracking-tight text-gray-900 sm:min-h-[2.5rem] sm:text-3xl">
          {model.loading ? "…" : model.faceDisplay}
        </span>

        {model.faceCountLabel ? (
          <div className="mt-2 max-w-full rounded-md border border-slate-200 bg-slate-50 px-2 py-1">
            <p className="text-[11px] font-semibold leading-snug tracking-tight text-slate-600">
              {model.loading ? "…" : model.faceCountLabel}
            </p>
            {model.faceCountExtra ? (
              <p className="mt-0.5 text-[10px] font-medium leading-snug tracking-tight text-slate-500">
                {model.loading ? "…" : model.faceCountExtra}
              </p>
            ) : null}
          </div>
        ) : (
          <div className="mt-2 h-[26px]" aria-hidden />
        )}

        {face === "new" && model.detailStrip ? (
          <p className="mt-1.5 truncate text-[10px] font-medium leading-none text-slate-400">
            {model.loading ? "…" : model.detailStrip}
          </p>
        ) : null}

        <div className="mt-auto pt-4">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-gray-100">
            <div
              className={`h-1.5 rounded-full ${model.faceBarColor} transition-[width] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]`}
              style={{ width: model.loading ? "12%" : model.faceBarWidth }}
            />
          </div>
        </div>
      </article>
    </div>
  );
}

export default function InsightSect2({
  kpis,
  dashboardLoading = false,
  performanceCards = null,
  leadToMeeting = null,
  meetingToBooking = null,
  conversion = null,
  datePreset,
}: Props) {
  const cardsBundle = performanceCards?.cards;
  const counts = performanceCards?.counts;
  const totalLeadsCard: TotalLeadsCard | null = cardsBundle?.totalLeads ?? null;
  const l2m = leadToMeeting ?? cardsBundle?.leadToMeeting ?? null;
  const m2b = meetingToBooking ?? cardsBundle?.meetingToBooking ?? null;
  const conv = conversion ?? cardsBundle?.conversion ?? null;

  // Hub sets cards.*.flipEnabled true with event_window_with_new; keep flip for any ranged preset.
  const flipEnabled = datePreset !== "all";
  const [face, setFace] = useState<Face>("total");
  const [flipKey, setFlipKey] = useState(0);

  useEffect(() => {
    if (!flipEnabled && face !== "total") {
      setFace("total");
      setFlipKey((k) => k + 1);
    }
  }, [flipEnabled, face]);

  const flipAll = () => {
    if (!flipEnabled) return;
    setFace((prev) => (prev === "total" ? "new" : "total"));
    setFlipKey((k) => k + 1);
  };

  const models = useMemo(() => {
    const loading = dashboardLoading;
    const funnel = counts?.funnel;

    const totalValue = asCount(
      totalLeadsCard?.value,
      totalLeadsCard?.leadCount,
      counts?.leads,
      l2m?.leadCount,
    );
    const successfulCount = asCount(
      l2m?.successfulCount,
      l2m?.numerator,
      counts?.successful,
      funnel?.successful,
      m2b?.successfulCount,
      m2b?.meetingCount,
    );
    const successfulNew = asCount(
      counts?.successfulNew,
      l2m?.numeratorNew,
      funnel?.successfulNew,
    );
    const bookingCountTotal = asCount(
      kpis.bookingValue?.count,
      kpis.bookingCount?.value,
      m2b?.bookingCount,
      m2b?.numerator,
      conv?.bookingCount,
      conv?.closedCount,
      counts?.bookings,
      funnel?.bookings,
    );
    const tokenCountTotal = asCount(
      kpis.tokenValue?.count,
      kpis.tokenCount?.value,
    );
    // NEW face punch counts — Hub countNew / bookingsNew only (never mirror Total).
    const bookingCountNew = asCount(
      kpis.bookingCount?.countNew,
      kpis.bookingValue?.countNew,
      counts?.bookingsNew,
      m2b?.numeratorNew,
      conv?.numeratorNew,
    );
    const tokenCountNew = asCount(
      kpis.tokenCount?.countNew,
      kpis.tokenValue?.countNew,
    );

    const dealCountLine = (bookings: number, tokens: number) => {
      const bookingPart = `${formatInsightsCount(bookings)} ${
        bookings === 1 ? "booking" : "bookings"
      }`;
      const tokenPart = `${formatInsightsCount(tokens)} ${
        tokens === 1 ? "token" : "tokens"
      }`;
      return `${bookingPart}, ${tokenPart}`;
    };

    const totalLeadsLabel =
      hubCountLine(totalLeadsCard?.countLabel) ||
      `${formatInsightsCount(totalValue)} leads`;
    // Lead→Meeting TOTAL proof: successful count only.
    const l2mCountLineTotal = `${formatInsightsCount(successfulCount)} meeting successful`;
    const l2mCountLineNew =
      hubCountLine(l2m?.countDetailNew) ||
      `${formatInsightsCount(successfulNew)} meeting successful`;
    const m2bCountLineTotal =
      hubCountLine(
        m2b?.countDetail,
        funnel?.meetingToBookingLabel,
        m2b?.countLabel,
      ) ||
      `${formatInsightsCount(bookingCountTotal)} bookings from ${formatInsightsCount(successfulCount)} successful`;
    const m2bCountLineNew =
      hubCountLine(m2b?.countDetailNew) ||
      `${formatInsightsCount(bookingCountNew)} bookings from ${formatInsightsCount(successfulNew)} successful`;

    // TOTAL: Hub valuePercent. NEW: Hub valuePercentNew only — never invent %.
    const l2mPctTotal = Number.isFinite(l2m?.valuePercent)
      ? Number(l2m?.valuePercent)
      : 0;
    const l2mPctNew = Number.isFinite(l2m?.valuePercentNew)
      ? Number(l2m?.valuePercentNew)
      : 0;
    const m2bPctTotal = Number.isFinite(m2b?.valuePercent)
      ? Number(m2b?.valuePercent)
      : 0;
    const m2bPctNew = Number.isFinite(m2b?.valuePercentNew)
      ? Number(m2b?.valuePercentNew)
      : 0;
    const conversionPctTotal = Number.isFinite(conv?.valuePercent)
      ? Number(conv?.valuePercent)
      : Number.isFinite(kpis.conversionPercent.value)
        ? Number(kpis.conversionPercent.value)
        : 0;
    const conversionPctNew = Number.isFinite(conv?.valuePercentNew)
      ? Number(conv?.valuePercentNew)
      : 0;

    const conversionVariance = Number.isFinite(conv?.variancePercent)
      ? Number(conv?.variancePercent)
      : kpis.conversionPercent.changePercent;
    const conversionVarianceLabel =
      conv?.varianceLabel?.trim() ||
      formatInsightsChangePercent(kpis.conversionPercent.changePercent);

    const build = (mode: Face): FlipCardModel[] => {
      const isTotal = mode === "total";
      const bookingN = isTotal ? bookingCountTotal : bookingCountNew;
      const tokenN = isTotal ? tokenCountTotal : tokenCountNew;
      const convCountLine =
        !isTotal && hubCountLine(conv?.countDetailNew)
          ? hubCountLine(conv?.countDetailNew)!
          : dealCountLine(bookingN, tokenN);
      const l2mPct = isTotal ? l2mPctTotal : l2mPctNew;
      const m2bPct = isTotal ? m2bPctTotal : m2bPctNew;
      const conversionPct = isTotal ? conversionPctTotal : conversionPctNew;

      return [
        {
          key: "totalLeads",
          label: totalLeadsCard?.displayTitle?.trim() || "Total Leads",
          loading,
          faceDisplay: formatInsightsCount(totalValue),
          faceCountLabel: totalLeadsLabel,
          faceCountExtra: null,
          detailStrip: null,
          faceBarWidth: progressWidthPercent(1),
          faceBarColor: "bg-indigo-500",
          trend: loading
            ? "…"
            : totalLeadsCard?.varianceLabel?.trim() ||
              formatInsightsChangePercent(kpis.totalLeads.changePercent),
          trendClass: trendClass(
            true,
            totalLeadsCard?.variancePercent ?? kpis.totalLeads.changePercent,
          ),
        },
        {
          key: "leadToMeeting",
          label: l2m?.displayTitle?.trim() || "Lead → Meeting Conv %",
          loading,
          faceDisplay: formatInsightsPercent(l2mPct),
          faceCountLabel: isTotal ? l2mCountLineTotal : l2mCountLineNew,
          faceCountExtra: null,
          detailStrip: null,
          faceBarWidth: progressWidthPercent(l2mPct / 100),
          faceBarColor: barColorFromTrend(true, l2m?.variancePercent ?? 0),
          trend: loading ? "…" : l2m?.varianceLabel ?? "0%",
          trendClass: trendClass(true, l2m?.variancePercent ?? 0),
        },
        {
          key: "meetingToBooking",
          label: m2b?.displayTitle?.trim() || "Meeting → Booking Conv",
          loading,
          faceDisplay: formatInsightsPercent(m2bPct),
          faceCountLabel: isTotal ? m2bCountLineTotal : m2bCountLineNew,
          faceCountExtra: null,
          detailStrip: null,
          faceBarWidth: progressWidthPercent(m2bPct / 100),
          faceBarColor: barColorFromTrend(true, m2b?.variancePercent ?? 0),
          trend: loading ? "…" : m2b?.varianceLabel ?? "0%",
          trendClass: trendClass(true, m2b?.variancePercent ?? 0),
        },
        {
          key: "conversionPercent",
          label: conv?.displayTitle?.trim() || "Conversion %",
          loading,
          faceDisplay: formatInsightsPercent(conversionPct, 1),
          faceCountLabel: convCountLine,
          faceCountExtra: null,
          detailStrip: null,
          faceBarWidth: progressWidthPercent(conversionPct / 100),
          faceBarColor:
            barColorFromTrend(true, conversionVariance) || "bg-emerald-500",
          trend: loading ? "…" : conversionVarianceLabel,
          trendClass: trendClass(true, conversionVariance),
        },
      ];
    };

    return { total: build("total"), new: build("new") };
  }, [
    counts,
    conv,
    dashboardLoading,
    kpis.bookingCount?.countNew,
    kpis.bookingCount?.value,
    kpis.bookingValue?.count,
    kpis.bookingValue?.countNew,
    kpis.conversionPercent.changePercent,
    kpis.conversionPercent.value,
    kpis.tokenCount?.countNew,
    kpis.tokenCount?.value,
    kpis.tokenValue?.count,
    kpis.tokenValue?.countNew,
    kpis.totalLeads.changePercent,
    l2m,
    m2b,
    totalLeadsCard,
  ]);

  const order = [
    "totalLeads",
    "leadToMeeting",
    "meetingToBooking",
    "conversionPercent",
  ] as const;

  const activeFace: Face = flipEnabled ? face : "total";
  const activeModels = models[activeFace];

  return (
    <main>
      <style>{`
        @keyframes conv-card-flip {
          0% { transform: rotateY(-90deg); opacity: 0.55; }
          55% { transform: rotateY(8deg); opacity: 1; }
          100% { transform: rotateY(0deg); opacity: 1; }
        }
      `}</style>

      <div className="mt-6 grid grid-cols-1 items-stretch gap-3.5 px-4 sm:grid-cols-2 sm:px-5 lg:grid-cols-4 lg:px-6">
        {order.map((key) => {
          const model = activeModels.find((c) => c.key === key) ?? activeModels[0];
          return (
            <FlipStatCard
              key={key}
              model={model}
              face={activeFace}
              flipKey={flipKey}
              flipEnabled={flipEnabled}
              showFlipControl={key === "conversionPercent"}
              onFlip={flipAll}
            />
          );
        })}
      </div>
    </main>
  );
}
