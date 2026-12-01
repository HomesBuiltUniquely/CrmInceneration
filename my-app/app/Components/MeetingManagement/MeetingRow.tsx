"use client";

import { format } from "date-fns";
import { formatMeetingValue, type MeetingRecord } from "@/lib/meeting-management-data";
import { meetingKindBadgeLabel, meetingProgressTone, resolveMeetingKind } from "@/lib/meeting-progress";
import { focusRing } from "./motion";
import { RowActionsMenu } from "./RowActionsMenu";

const AVATAR: Record<MeetingRecord["avatarTone"], string> = {
  blue: "bg-[#E0ECFF] text-[#1E40AF]",
  green: "bg-[#F0FDF4] text-[#14532D]",
  violet: "bg-[#F3E8FF] text-[#6B21A8]",
  amber: "bg-[#FEF3C7] text-[#92400E]",
  rose: "bg-[#FEF3F2] text-[#B42318]",
};

function StatusChip({ tone }: { tone: { bg: string; text: string; dot: string; label: string } }) {
  const { title, detail } = splitProgressLabel(tone.label);
  return (
    <span
      className="inline-flex w-full max-w-full items-start gap-2 rounded-xl border px-2.5 py-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.7)]"
      style={{
        background: tone.bg,
        color: tone.text,
        borderColor: withAlpha(tone.dot, 0.22),
      }}
      title={tone.label}
    >
      <span
        className="mt-[5px] h-2 w-2 shrink-0 rounded-full ring-2 ring-white/90"
        style={{
          background: tone.dot,
          boxShadow: `0 0 0 3px ${withAlpha(tone.dot, 0.16)}`,
        }}
      />
      <span className="min-w-0 text-left">
        <span className="block text-[11.5px] font-bold leading-tight tracking-[-0.01em]">{title}</span>
        {detail ? (
          <span className="mt-0.5 block text-[10.5px] font-semibold leading-snug opacity-75">{detail}</span>
        ) : null}
      </span>
    </span>
  );
}

/** Split "Meeting Successful · Quote pending" into title + detail for a cleaner chip. */
function splitProgressLabel(label: string): { title: string; detail?: string } {
  const normalized = label.replace(/\s*[-–—|:]\s*/g, " · ").replace(/\s+·\s+/g, " · ").trim();
  const idx = normalized.indexOf(" · ");
  if (idx <= 0) return { title: label.trim() || "—" };
  const title = normalized.slice(0, idx).trim();
  const detail = normalized.slice(idx + 3).trim();
  if (!title || !detail) return { title: label.trim() || "—" };
  return { title, detail };
}

function withAlpha(hex: string, alpha: number): string {
  const raw = hex.replace("#", "").trim();
  if (!/^[0-9a-fA-F]{6}$/.test(raw)) return hex;
  const r = Number.parseInt(raw.slice(0, 2), 16);
  const g = Number.parseInt(raw.slice(2, 4), 16);
  const b = Number.parseInt(raw.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

function KindBadge({ row }: { row: MeetingRecord }) {
  const kind = resolveMeetingKind({
    meetingKind: row.meetingKind,
    meetingLabel: row.meetingLabel,
    meetingLevel: row.meetingLevel,
    milestoneSubStage: row.milestoneSubStage,
  });
  const label = meetingKindBadgeLabel(kind);
  if (!label || kind === "OTHER" || kind === "DESIGN_ONLY") return null;
  const drr = kind === "DRR";
  return (
    <span
      className={`inline-flex h-5 shrink-0 items-center rounded-md px-1.5 text-[10px] font-bold tracking-wide ${
        drr ? "bg-[#EEF2FF] text-[#3730A3]" : "bg-[#ECFDF5] text-[#047857]"
      }`}
    >
      {label}
    </span>
  );
}

export function MeetingRow({
  row,
  sequence,
  now,
  historyExpanded,
  historyLoading,
  historyCount,
  onView,
  onReschedule,
  onToggleHistory,
  nested,
}: {
  row: MeetingRecord;
  sequence: number;
  now: number;
  historyExpanded?: boolean;
  historyLoading?: boolean;
  historyCount?: number;
  onView: () => void;
  onReschedule: () => void;
  onToggleHistory?: () => void;
  nested?: boolean;
}) {
  void now;
  const progress = meetingProgressTone(
    row.meetingStatus === "CANCELLED" ? "CANCELLED" : row.progress,
    row.meetingStatus === "CANCELLED" ? row.progressLabel || "Cancelled" : row.progressLabel,
  );
  const delay = row.quoteDelayed === true;
  const dateLabel = row.dayOffset === 0 ? "Today" : row.dayOffset === 1 ? "Tomorrow" : format(new Date(`${row.date}T00:00:00`), "d MMM yyyy");
  const dateGreen = row.dayOffset === 0 || row.dayOffset === 1;
  const olderCount = historyCount ?? row.historyCount ?? 0;
  const canExpand = Boolean(onToggleHistory) && olderCount > 0;
  return (
    <tr
      tabIndex={0}
      onClick={onView}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onView();
        }
      }}
      className={`meeting-row group relative z-0 cursor-pointer outline-none hover:z-10 focus-visible:z-10 ${focusRing} ${
        nested ? "meeting-row-nested" : ""
      }`}
    >
      <td className="border-b border-[#E3E8EE] py-2.5 pl-4 pr-1 align-middle">
        {nested ? (
          <span className="inline-flex h-7 min-w-7 items-center justify-center text-[11px] font-semibold text-[#94A3B8]">·</span>
        ) : (
          <span className="inline-flex h-7 min-w-7 items-center justify-center rounded-lg bg-[#F4F6F8] px-1.5 text-[12px] font-bold text-[#334155]">
            {sequence}
          </span>
        )}
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        <span className={`block whitespace-nowrap text-[13px] font-bold leading-tight ${dateGreen ? "text-[#047857]" : "text-[#0F172A]"}`}>{dateLabel}</span>
        <span className="block whitespace-nowrap text-[12px] font-normal leading-tight text-[#5B6778]">{clock(row.startMin)}</span>
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        <div className="flex items-center gap-2">
          <span className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${AVATAR[row.avatarTone]}`}>
            {row.initials}
          </span>
          <span className="min-w-0">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[14px] font-bold leading-tight text-[#0F172A]">{row.customer}</span>
              <KindBadge row={row} />
            </span>
            {canExpand ? (
              <button
                type="button"
                className={`mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline ${focusRing}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onToggleHistory?.();
                }}
              >
                <svg
                  viewBox="0 0 16 16"
                  className={`h-3 w-3 transition-transform ${historyExpanded ? "rotate-90" : ""}`}
                  fill="none"
                  aria-hidden
                >
                  <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {historyLoading ? "Loading…" : historyExpanded ? "Hide history" : `+${olderCount} history`}
              </button>
            ) : nested ? (
              <span className="mt-0.5 block text-[11px] font-medium text-[#94A3B8]">Earlier attempt</span>
            ) : null}
          </span>
        </div>
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle text-[13px] font-semibold text-[#0F172A]">
        <span className="block truncate">{row.assignedSalesName?.trim() || "—"}</span>
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-semibold text-[#0F172A]">
          <MeetingTypeIcon type={row.meetingType} />
          {row.meetingType || "—"}
        </span>
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle text-[13px] font-semibold text-[#0F172A]">
        <span className="block truncate">{designerName(row.assignee)}</span>
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle text-[13px] font-bold tabular-nums text-[#0F172A]">{formatMeetingValue(row.budget)}</td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        {row.quoteValue > 0 ? (
          <span className="inline-flex h-7 items-center text-[13px] font-bold tabular-nums text-[#0F172A]">{formatMeetingValue(row.quoteValue)}</span>
        ) : row.quoteGenerated || row.quoteFollow || row.quoteSent ? (
          <span className="inline-flex h-7 items-center text-[13px] font-semibold tabular-nums text-[#94A3B8]">—</span>
        ) : (
          <span className="inline-flex h-7 items-center rounded-full bg-[#F4F6F8] px-2.5 text-[12px] font-semibold text-[#94A3B8]">No quote</span>
        )}
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        {delay ? (
          <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#FECACA] bg-[#FEF3F2] px-2.5 text-[11.5px] font-bold text-[#B42318]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#DC2626]" aria-hidden />
            Delayed
          </span>
        ) : (
          <span className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-2.5 text-[11.5px] font-semibold text-[#15803D]">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" aria-hidden />
            On time
          </span>
        )}
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        <StatusChip tone={progress} />
      </td>
      <td className="border-b border-[#E3E8EE] px-3 py-2.5 align-middle">
        {nested ? null : <RowActionsMenu customer={row.customer} onView={onView} onReschedule={onReschedule} />}
      </td>
    </tr>
  );
}

function designerName(assignee: string | undefined): string {
  const name = assignee?.trim();
  if (!name || name === "Unassigned") return "-";
  return name;
}

function clock(startMin: number) {
  const hour = Math.floor(startMin / 60);
  const minute = startMin % 60;
  const suffix = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

function MeetingTypeIcon({ type }: { type: string }) {
  if (type.toLowerCase().includes("virtual")) {
    return (
      <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#1D4ED8]" fill="none" aria-hidden>
        <rect x="3" y="6" width="12" height="12" rx="2" stroke="currentColor" strokeWidth="1.7" />
        <path d="M15 10.5L20 8v8l-5-2.5" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4 text-[#14532D]" fill="none" aria-hidden>
      <path d="M4 20V9l8-5 8 5v11" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" />
      <path d="M10 20v-6h4v6" stroke="currentColor" strokeWidth="1.7" />
    </svg>
  );
}
