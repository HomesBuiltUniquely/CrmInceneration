/** Hub `meetingKind` values used on board filters / badges. */
export const MEETING_KIND_CODES = ["PRE10", "DRR", "DESIGN_ONLY", "OTHER"] as const;

export type MeetingKind = (typeof MEETING_KIND_CODES)[number];

export const MEETING_KIND_FILTER_OPTIONS: Array<{ id: "PRE10" | "DRR"; label: string }> = [
  { id: "PRE10", label: "Pre-10" },
  { id: "DRR", label: "DRR" },
];

export function normalizeMeetingKind(raw?: string | null): MeetingKind | undefined {
  const key = (raw ?? "").trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (key === "PRE10" || key === "PRE_10" || key === "PRE-10") return "PRE10";
  if (key === "DRR") return "DRR";
  if (key === "DESIGN_ONLY" || key === "DESIGNONLY") return "DESIGN_ONLY";
  if (key === "OTHER") return "OTHER";
  return undefined;
}

export function meetingKindBadgeLabel(kind?: MeetingKind | null): string {
  if (kind === "PRE10") return "Pre-10";
  if (kind === "DRR") return "DRR";
  if (kind === "DESIGN_ONLY") return "Design";
  if (kind === "OTHER") return "Other";
  return "";
}

/** Board `progress` codes from `GET /v1/meetings/board`. */
export const MEETING_PROGRESS_CODES = [
  "SCHEDULED",
  "CANCELLED",
  "SCHEDULED_DRR",
  "IN_PROGRESS",
  "MEETING_ABANDONED",
  "MEETING_SUCCESSFUL_QUOTE_PENDING",
  "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF",
  "QUOTE_SENT_SUCCESSFUL",
  /** Filter-only umbrella: any successful (pending + PNF + quote sent). */
  "MEETING_SUCCESSFUL",
  "MEETING_SUCCESSFUL_DRR",
] as const;

export type MeetingProgress = (typeof MEETING_PROGRESS_CODES)[number];

/** Codes that appear as row badges (not the filter-only umbrella). */
export const MEETING_PROGRESS_ROW_CODES = [
  "SCHEDULED",
  "CANCELLED",
  "IN_PROGRESS",
  "MEETING_ABANDONED",
  "MEETING_SUCCESSFUL_QUOTE_PENDING",
  "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF",
  "QUOTE_SENT_SUCCESSFUL",
] as const;

export type MeetingProgressRow = (typeof MEETING_PROGRESS_ROW_CODES)[number];

export type MeetingProgressTone = {
  bg: string;
  text: string;
  dot: string;
  label: string;
  pill: string;
};

const DEFAULT_LABELS: Record<MeetingProgressRow, string> = {
  SCHEDULED: "Scheduled",
  CANCELLED: "Cancelled",
  IN_PROGRESS: "In Progress",
  MEETING_ABANDONED: "Meeting Never Happened",
  MEETING_SUCCESSFUL_QUOTE_PENDING: "Meeting Successful · Quote pending",
  MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF: "Meeting Successful · Quote pending (PNF)",
  QUOTE_SENT_SUCCESSFUL: "Quote Sent · Successful",
};

const TONES: Record<MeetingProgressRow, MeetingProgressTone> = {
  SCHEDULED: {
    bg: "#E0ECFF",
    text: "#1E40AF",
    dot: "#1D4ED8",
    label: DEFAULT_LABELS.SCHEDULED,
    pill: "bg-[#E0ECFF] text-[#1E40AF]",
  },
  CANCELLED: {
    bg: "#FEE2E2",
    text: "#B91C1C",
    dot: "#DC2626",
    label: DEFAULT_LABELS.CANCELLED,
    pill: "bg-[#FEE2E2] text-[#B91C1C]",
  },
  IN_PROGRESS: {
    bg: "#FEF3C7",
    text: "#92400E",
    dot: "#D97706",
    label: DEFAULT_LABELS.IN_PROGRESS,
    pill: "bg-[#FEF3C7] text-[#92400E]",
  },
  MEETING_ABANDONED: {
    bg: "#FEF3F2",
    text: "#B42318",
    dot: "#B42318",
    label: DEFAULT_LABELS.MEETING_ABANDONED,
    pill: "bg-[#FEF3F2] text-[#B42318]",
  },
  MEETING_SUCCESSFUL_QUOTE_PENDING: {
    bg: "#ECFDF5",
    text: "#047857",
    dot: "#10B981",
    label: DEFAULT_LABELS.MEETING_SUCCESSFUL_QUOTE_PENDING,
    pill: "bg-[#ECFDF5] text-[#047857]",
  },
  MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF: {
    bg: "#FFF7ED",
    text: "#C2410C",
    dot: "#EA580C",
    label: DEFAULT_LABELS.MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF,
    pill: "bg-[#FFF7ED] text-[#C2410C]",
  },
  QUOTE_SENT_SUCCESSFUL: {
    bg: "#F0FDF4",
    text: "#14532D",
    dot: "#15803D",
    label: DEFAULT_LABELS.QUOTE_SENT_SUCCESSFUL,
    pill: "bg-[#F0FDF4] text-[#14532D]",
  },
};

/** Legacy Hub value treated as quote-pending successful. */
const LEGACY_SUCCESSFUL = "MEETING_SUCCESSFUL";

export function normalizeMeetingProgressCode(raw: string): MeetingProgress | undefined {
  const key = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if ((MEETING_PROGRESS_CODES as readonly string[]).includes(key)) {
    return key as MeetingProgress;
  }
  return undefined;
}

export function coerceMeetingProgressRow(
  progress?: string | null,
  progressLabel?: string | null,
): MeetingProgressRow {
  const label = (progressLabel ?? "").trim().toLowerCase();
  if (label.includes("cancel")) return "CANCELLED";
  const code = normalizeMeetingProgressCode(progress ?? "");
  if (code === "CANCELLED") return "CANCELLED";
  if (code === LEGACY_SUCCESSFUL) return "MEETING_SUCCESSFUL_QUOTE_PENDING";
  if (code && (MEETING_PROGRESS_ROW_CODES as readonly string[]).includes(code)) {
    return code as MeetingProgressRow;
  }
  return "SCHEDULED";
}

export function meetingProgressTone(
  progress?: string | null,
  progressLabel?: string | null,
): MeetingProgressTone {
  const code = coerceMeetingProgressRow(progress, progressLabel);
  const tone = TONES[code];
  const label = (progressLabel ?? "").trim() || tone.label;
  return { ...tone, label };
}

export function isMeetingSuccessfulProgress(progress?: string | null): boolean {
  const code = normalizeMeetingProgressCode(progress ?? "");
  return (
    code === LEGACY_SUCCESSFUL ||
    code === "MEETING_SUCCESSFUL_QUOTE_PENDING" ||
    code === "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF" ||
    code === "QUOTE_SENT_SUCCESSFUL"
  );
}

export function isMeetingQuotePendingProgress(progress?: string | null): boolean {
  const code = normalizeMeetingProgressCode(progress ?? "");
  return (
    code === "MEETING_SUCCESSFUL_QUOTE_PENDING" ||
    code === "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF" ||
    code === LEGACY_SUCCESSFUL
  );
}

export function isQuoteSentSuccessfulProgress(progress?: string | null): boolean {
  return normalizeMeetingProgressCode(progress ?? "") === "QUOTE_SENT_SUCCESSFUL";
}

/** Filter chip options shown in Meeting Management (includes umbrella MEETING_SUCCESSFUL). */
export const MEETING_PROGRESS_FILTER_OPTIONS: Array<{ id: MeetingProgress; label: string }> = [
  { id: "SCHEDULED", label: DEFAULT_LABELS.SCHEDULED },
  { id: "CANCELLED", label: DEFAULT_LABELS.CANCELLED },
  { id: "SCHEDULED_DRR", label: "Scheduled (DRR)" },
  { id: "IN_PROGRESS", label: DEFAULT_LABELS.IN_PROGRESS },
  { id: "MEETING_ABANDONED", label: DEFAULT_LABELS.MEETING_ABANDONED },
  { id: "MEETING_SUCCESSFUL_QUOTE_PENDING", label: DEFAULT_LABELS.MEETING_SUCCESSFUL_QUOTE_PENDING },
  { id: "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF", label: DEFAULT_LABELS.MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF },
  { id: "QUOTE_SENT_SUCCESSFUL", label: DEFAULT_LABELS.QUOTE_SENT_SUCCESSFUL },
  { id: "MEETING_SUCCESSFUL", label: "Any Meeting Successful" },
  { id: "MEETING_SUCCESSFUL_DRR", label: "Meeting Successful (DRR)" },
];

/** Progress checkboxes in the Filter panel — DRR codes stay on the ALL status menu only. */
export const MEETING_PROGRESS_PANEL_FILTER_OPTIONS = MEETING_PROGRESS_FILTER_OPTIONS.filter(
  (option) => option.id !== "SCHEDULED_DRR" && option.id !== "MEETING_SUCCESSFUL_DRR",
);

/** True when meetingLabel / meetingLevel / milestone is Design Refinement Round. */
export function isDesignRefinementMeetingLabel(label?: string | null): boolean {
  const raw = (label ?? "").trim().toLowerCase();
  if (!raw) return false;
  return (
    raw.includes("design refinement") ||
    raw === "design_refinement" ||
    raw === "drr" ||
    raw.includes("meeting scheduled(drr)") ||
    raw.includes("meeting scheduled (drr)") ||
    raw.includes("refinement round")
  );
}

type MeetingKindAware = {
  meetingKind?: MeetingKind | string | null;
  meetingLabel?: string | null;
  meetingLevel?: string | null;
  milestoneSubStage?: string | null;
  meetingStatus?: string | null;
  progress?: string | null;
};

export function isDrrMeetingKind(row: MeetingKindAware): boolean {
  const kind = normalizeMeetingKind(
    typeof row.meetingKind === "string" ? row.meetingKind : row.meetingKind ?? "",
  );
  if (kind === "DRR") return true;
  if (kind === "PRE10" || kind === "DESIGN_ONLY" || kind === "OTHER") return false;
  return (
    isDesignRefinementMeetingLabel(row.meetingLabel) ||
    isDesignRefinementMeetingLabel(row.meetingLevel) ||
    isDesignRefinementMeetingLabel(row.milestoneSubStage)
  );
}

/** Infer Pre-10 / DRR when Hub omits `meetingKind`. */
export function resolveMeetingKind(row: MeetingKindAware): MeetingKind {
  const fromHub = normalizeMeetingKind(
    typeof row.meetingKind === "string" ? row.meetingKind : row.meetingKind ?? "",
  );
  if (fromHub) return fromHub;
  if (isDrrMeetingKind(row)) return "DRR";
  const label = (row.meetingLabel ?? "").trim().toLowerCase();
  if (!label || label === "quote_meeting" || label.includes("pre-10") || label.includes("pre10")) {
    return "PRE10";
  }
  return "OTHER";
}

/** Open DRR calendar booking (for Meeting Scheduled (DRR) filter only). */
export function isScheduledDrrMeeting(row: MeetingKindAware & { meetingSuccessful?: boolean | null }): boolean {
  if (!isDrrMeetingKind(row)) return false;
  if (row.meetingStatus === "CANCELLED" || row.meetingStatus === "RESCHEDULED") return false;
  if (row.meetingSuccessful === true || isMeetingSuccessfulProgress(row.progress)) return false;
  if (normalizeMeetingProgressCode(row.progress ?? "") === "MEETING_ABANDONED") return false;
  return row.meetingStatus === "SCHEDULED" || row.meetingStatus == null || row.progress === "SCHEDULED";
}

type MeetingSuccessfulAware = MeetingKindAware & {
  meetingSuccessful?: boolean | null;
};

/** Any successful meeting (Pre-10 / DRR / other) — flag or progress. */
export function isSuccessfulMeetingRow(row: MeetingSuccessfulAware): boolean {
  if (row.meetingStatus === "CANCELLED") return false;
  return (
    row.meetingSuccessful === true || isMeetingSuccessfulProgress(row.progress)
  );
}

/** Pre-10 successful only (Meeting successful KPI). */
export function isSuccessfulPre10Meeting(row: MeetingSuccessfulAware): boolean {
  if (!isSuccessfulMeetingRow(row)) return false;
  return resolveMeetingKind(row) === "PRE10";
}

/** Successful DRR visit (DRR Meeting successful KPI / filter). */
export function isSuccessfulDrrMeeting(row: MeetingSuccessfulAware): boolean {
  if (!isSuccessfulMeetingRow(row)) return false;
  return resolveMeetingKind(row) === "DRR" || isDrrMeetingKind(row);
}

/** CRM Progress column for DRR rows — filters stay separate. */
export function drrProgressDisplayLabel(row: MeetingKindAware): string | undefined {
  if (isSuccessfulDrrMeeting(row)) return "Meeting Successful (DRR)";
  if (isScheduledDrrMeeting(row)) return "Scheduled (DRR)";
  return undefined;
}

/** True when a row matches the selected kind chips (All = empty). */
export function meetingKindMatchesFilter(
  rowKind: MeetingKind | string | undefined,
  selected: Array<"PRE10" | "DRR">,
  row?: MeetingKindAware,
): boolean {
  if (selected.length === 0) return true;
  const kind = resolveMeetingKind({ ...row, meetingKind: rowKind ?? row?.meetingKind });
  return selected.includes(kind as "PRE10" | "DRR");
}

/** True when a row matches the selected progress filters (umbrella expands). */
export function meetingProgressMatchesFilter(
  rowProgress: string | undefined,
  selected: MeetingProgress[],
  row?: MeetingKindAware,
): boolean {
  if (selected.length === 0) return true;
  const code = normalizeMeetingProgressCode(rowProgress ?? "") ?? "SCHEDULED";
  for (const want of selected) {
    if (want === "SCHEDULED_DRR") {
      if (isScheduledDrrMeeting({ ...row, progress: rowProgress })) return true;
      continue;
    }
    if (want === "MEETING_SUCCESSFUL_DRR") {
      if (isSuccessfulDrrMeeting({ ...row, progress: rowProgress })) return true;
      continue;
    }
    if (want === "MEETING_SUCCESSFUL") {
      if (isMeetingSuccessfulProgress(code)) return true;
      continue;
    }
    if (
      want === "MEETING_SUCCESSFUL_QUOTE_PENDING" ||
      want === "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF" ||
      want === "QUOTE_SENT_SUCCESSFUL"
    ) {
      if (isSuccessfulDrrMeeting({ ...row, progress: rowProgress })) continue;
    }
    if (code === want) return true;
    if (want === "MEETING_SUCCESSFUL_QUOTE_PENDING" && code === LEGACY_SUCCESSFUL) return true;
  }
  return false;
}

/** Drop SCHEDULED_DRR before calling Hub (Hub has no such progress code). Prefer `meetingKind`. */
export function hubProgressQueryCodes(selected: MeetingProgress[]): MeetingProgress[] {
  const withoutDrr = selected.filter(
    (code) => code !== "SCHEDULED_DRR" && code !== "MEETING_SUCCESSFUL_DRR",
  );
  const hasSuccessfulDrr = selected.includes("MEETING_SUCCESSFUL_DRR");
  const successfulHubCodes: MeetingProgressRow[] = [
    "MEETING_SUCCESSFUL_QUOTE_PENDING",
    "MEETING_SUCCESSFUL_QUOTE_NOT_SENT_PNF",
    "QUOTE_SENT_SUCCESSFUL",
  ];
  if (withoutDrr.length === 0) {
    // Narrow Hub to successful rows; client keeps only DRR successful.
    if (hasSuccessfulDrr) return successfulHubCodes;
    if (selected.includes("SCHEDULED_DRR")) return ["SCHEDULED"];
    return [];
  }
  const next = [...withoutDrr];
  if (hasSuccessfulDrr && !next.some((code) => isMeetingSuccessfulProgress(code))) {
    next.push(...successfulHubCodes);
  }
  return [...new Set(next)];
}

/** Hub `meetingKind` query values implied by kind chips + DRR progress filters. */
export function hubMeetingKindQueryCodes(
  selectedKinds: Array<"PRE10" | "DRR">,
  selectedProgress: MeetingProgress[] = [],
): Array<"PRE10" | "DRR"> {
  const kinds = new Set<"PRE10" | "DRR">(selectedKinds);
  if (selectedProgress.includes("SCHEDULED_DRR") || selectedProgress.includes("MEETING_SUCCESSFUL_DRR")) {
    kinds.add("DRR");
  }
  return [...kinds];
}
