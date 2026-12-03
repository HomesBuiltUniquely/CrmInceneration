"use client";

import { Fragment, useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { loadMeetingLeadAttempts } from "@/lib/meeting-management-api";
import { meetingGroupKey, type MeetingRecord } from "@/lib/meeting-management-data";
import { resolveMeetingKind } from "@/lib/meeting-progress";
import { EmptyState } from "./EmptyState";
import { MeetingRow } from "./MeetingRow";
import { Pagination } from "./Pagination";
import { TableSkeleton } from "./TableSkeleton";
import type { PageSize } from "./useMeetingFilters";

const HEADERS = [
  "No.",
  "Date & Time",
  "Customer",
  "Sales",
  "Meeting Mode",
  "Designer",
  "Lead Budget",
  "Quote Value",
  "Status",
  "Progress",
  "Actions",
];

export function MeetingsTable({
  rows,
  loading,
  page,
  pageSize,
  total,
  onPage,
  onPageSize,
  onView,
  onReschedule,
  onClear,
}: {
  rows: MeetingRecord[];
  loading: boolean;
  page: number;
  pageSize: PageSize;
  total: number;
  onPage: (page: number) => void;
  onPageSize: (size: PageSize) => void;
  onView: (row: MeetingRecord) => void;
  onReschedule: (row: MeetingRecord) => void;
  onClear: () => void;
}) {
  const now = useMinuteNow();
  const reduce = useReducedMotion();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, total);
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(() => new Set());
  const [historyByKey, setHistoryByKey] = useState<Record<string, MeetingRecord[]>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(() => new Set());

  const pageSignature = rows.map((row) => `${meetingGroupKey(row)}:${row.appointmentId ?? row.id}`).join("|");
  useEffect(() => {
    setExpandedKeys(new Set());
    setHistoryByKey({});
    setLoadingKeys(new Set());
  }, [page, pageSize, pageSignature]);

  const toggleHistory = async (row: MeetingRecord) => {
    const key = meetingGroupKey(row);
    if (expandedKeys.has(key)) {
      setExpandedKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
      return;
    }
    setExpandedKeys((prev) => new Set(prev).add(key));
    if (historyByKey[key] || !row.leadId) return;
    const leadType = (row.leadTypeCode || row.leadType || "").trim();
    if (!leadType) return;
    const meetingKind = resolveMeetingKind({
      meetingKind: row.meetingKind,
      meetingLabel: row.meetingLabel,
      meetingLevel: row.meetingLevel,
      milestoneSubStage: row.milestoneSubStage,
    });
    setLoadingKeys((prev) => new Set(prev).add(key));
    try {
      const payload = await loadMeetingLeadAttempts({
        leadId: row.leadId,
        leadType,
        meetingKind,
      });
      const latestId = row.appointmentId ?? payload.latest?.appointmentId;
      const history = (payload.history.length > 0 ? payload.history : payload.attempts.slice(1)).filter(
        (attempt) => (attempt.appointmentId ?? attempt.id) !== latestId,
      );
      setHistoryByKey((prev) => ({ ...prev, [key]: history }));
    } catch {
      setHistoryByKey((prev) => ({ ...prev, [key]: [] }));
    } finally {
      setLoadingKeys((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  return (
    <div>
      <style>{`
        .meeting-row td { background: #fff; transition: transform 200ms cubic-bezier(0.2,0.8,0.2,1); }
        .meeting-row:hover td, .meeting-row:focus-visible td { background: #f5faf8; }
        .meeting-row-nested td { background: #F8FAFC; }
        .meeting-row-nested:hover td, .meeting-row-nested:focus-visible td { background: #F1F5F9; }
        @media (prefers-reduced-motion: no-preference) {
          .meeting-row:hover td, .meeting-row:focus-visible td { transform: translateY(-3px); }
          .meeting-row-nested:hover td, .meeting-row-nested:focus-visible td { transform: none; }
        }
        .meeting-row:hover, .meeting-row:focus-visible { filter: drop-shadow(0 8px 12px rgba(15,23,42,0.12)); }
        .meeting-row-nested:hover, .meeting-row-nested:focus-visible { filter: none; }
        .meeting-row:hover td:first-child, .meeting-row:focus-visible td:first-child { border-radius: 12px 0 0 12px; }
        .meeting-row:hover td:last-child, .meeting-row:focus-visible td:last-child { border-radius: 0 12px 12px 0; }
        .meetings-table th:first-child,
        .meetings-table td:first-child { padding-right: 4px; }
        .meetings-table th:nth-child(2),
        .meetings-table td:nth-child(2) { padding-left: 4px; }
      `}</style>
      <div className="overflow-x-auto py-1">
        <table className="meetings-table w-full min-w-[1360px] table-fixed border-separate border-spacing-0 text-left">
          <colgroup>
            <col className="w-[3.5%]" />
            <col className="w-[9%]" />
            <col className="w-[12%]" />
            <col className="w-[9%]" />
            <col className="w-[10%]" />
            <col className="w-[9%]" />
            <col className="w-[8%]" />
            <col className="w-[8%]" />
            <col className="w-[7%]" />
            <col className="w-[16.5%]" />
            <col className="w-[8%]" />
          </colgroup>
          <caption className="sr-only">Meetings</caption>
          <thead>
            <tr className="bg-[#F7F9FA]">
              {HEADERS.map((header) => (
                <th
                  key={header}
                  scope="col"
                  className={`whitespace-nowrap bg-[#F7F9FA] px-3 py-2.5 align-middle text-[12px] font-bold text-[#5B6778] first:rounded-tl-xl last:rounded-tr-xl ${header === "Actions" ? "text-center" : "text-left"}`}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>
          <AnimatePresence mode="wait" initial={false}>
            <motion.tbody
              key={loading ? "loading" : page}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -8 }}
              transition={reduce ? { duration: 0 } : { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] }}
            >
              {loading ? (
                <TableSkeleton />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={11}>
                    <EmptyState onClear={onClear} />
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => {
                  const key = meetingGroupKey(row);
                  const olderCount = row.historyCount ?? 0;
                  const expanded = expandedKeys.has(key);
                  const historyRows = historyByKey[key] ?? [];
                  return (
                    <Fragment key={`${row.appointmentId ?? "lead"}-${key}-${row.date}-${row.startMin}-${index}`}>
                      <MeetingRow
                        row={row}
                        now={now}
                        sequence={(page - 1) * pageSize + index + 1}
                        historyExpanded={expanded}
                        historyLoading={loadingKeys.has(key)}
                        historyCount={olderCount}
                        onView={() => onView(row)}
                        onReschedule={() => onReschedule(row)}
                        onToggleHistory={olderCount > 0 ? () => void toggleHistory(row) : undefined}
                      />
                      {expanded
                        ? historyRows.map((attempt, historyIndex) => (
                            <MeetingRow
                              key={`history-${attempt.appointmentId ?? attempt.id}-${historyIndex}`}
                              row={attempt}
                              now={now}
                              sequence={(page - 1) * pageSize + index + 1}
                              nested
                              onView={() => onView(attempt)}
                              onReschedule={() => onReschedule(attempt)}
                            />
                          ))
                        : null}
                    </Fragment>
                  );
                })
              )}
            </motion.tbody>
          </AnimatePresence>
        </table>
      </div>
      <Pagination
        page={page}
        pageCount={pageCount}
        pageSize={pageSize}
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        total={total}
        onPage={onPage}
        onPageSize={onPageSize}
      />
    </div>
  );
}

function useMinuteNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
