"use client";

import { useMemo, useState } from "react";
import { proportionalLeadAllocation } from "@/lib/bulk-assign-allocation";
import {
  HUB_ASSIGNEE_CHART_COLORS,
  HUB_BRAND_TERTIARY,
  HUB_BRAND_TERTIARY_BORDER,
  HUB_BRAND_TERTIARY_SOFT,
} from "@/lib/hub-brand-colors";

type AssigneeUser = {
  userId: number;
  name: string;
  role: string;
};

type LeadTypeMix = { label: string; count: number };

export type RecoveryBulkAssignModalProps = {
  selectedCount: number;
  leadTypeMix: LeadTypeMix[];
  hasMixedLeadTypes: boolean;
  filteredAssignees: AssigneeUser[];
  bulkAssignShowsRolePicker: boolean;
  bulkAssignTeamLabel: string | null;
  assigneeRoleFilter: string;
  onAssigneeRoleFilterChange: (role: string) => void;
  assignmentMode: "MANUAL" | "AUTO";
  onAssignmentModeChange: (mode: "MANUAL" | "AUTO") => void;
  selectedAssigneeIds: number[];
  onSelectedAssigneeIdsChange: (ids: number[]) => void;
  manualPercentages: Record<number, number>;
  onManualPercentagesChange: (
    updater: (prev: Record<number, number>) => Record<number, number>,
  ) => void;
  bulkAssignNeedsReason: boolean;
  bulkReassignReason: string;
  onBulkReassignReasonChange: (value: string) => void;
  assignmentError: string;
  isPreviewLoading: boolean;
  isExecuteLoading: boolean;
  previewResult: Record<string, unknown> | null;
  previewDistribution: Array<Record<string, unknown>>;
  previewSuccess: boolean;
  onClose: () => void;
  onPreview: () => void;
  onExecute: () => void;
  /** Total Leads flow: require successful Hub preview before Assign (legacy behavior). */
  requirePreviewSuccessToAssign?: boolean;
};

function roleLabel(role: string): string {
  return role.replace(/_/g, " ");
}

export default function RecoveryBulkAssignModal({
  selectedCount,
  leadTypeMix,
  hasMixedLeadTypes,
  filteredAssignees,
  bulkAssignShowsRolePicker,
  bulkAssignTeamLabel,
  assigneeRoleFilter,
  onAssigneeRoleFilterChange,
  assignmentMode,
  onAssignmentModeChange,
  selectedAssigneeIds,
  onSelectedAssigneeIdsChange,
  manualPercentages,
  onManualPercentagesChange,
  bulkAssignNeedsReason,
  bulkReassignReason,
  onBulkReassignReasonChange,
  assignmentError,
  isPreviewLoading,
  isExecuteLoading,
  previewResult,
  previewDistribution,
  previewSuccess,
  onClose,
  onPreview,
  onExecute,
  requirePreviewSuccessToAssign = false,
}: RecoveryBulkAssignModalProps) {
  const [showMixLeadTypes, setShowMixLeadTypes] = useState(false);
  const [showClientPreview, setShowClientPreview] = useState(false);

  const selectedUsers = useMemo(
    () =>
      filteredAssignees.filter((u) => selectedAssigneeIds.includes(u.userId)),
    [filteredAssignees, selectedAssigneeIds],
  );

  const weights = useMemo(
    () =>
      selectedUsers.map((u) =>
        assignmentMode === "AUTO" ? 1 : Number(manualPercentages[u.userId] ?? 0),
      ),
    [selectedUsers, assignmentMode, manualPercentages],
  );

  const totalLeadAllocation = useMemo(
    () => proportionalLeadAllocation(selectedCount, weights),
    [selectedCount, weights],
  );

  const totalManualPercentage = selectedAssigneeIds.reduce(
    (sum, userId) => sum + Number(manualPercentages[userId] ?? 0),
    0,
  );

  const displayTotalPct =
    assignmentMode === "AUTO"
      ? selectedUsers.length > 0
        ? 100
        : 0
      : totalManualPercentage;

  const percentagesOk =
    assignmentMode === "AUTO" || totalManualPercentage === 100;

  const canAssign =
    selectedCount > 0 &&
    selectedUsers.length > 0 &&
    percentagesOk &&
    (!bulkAssignNeedsReason || bulkReassignReason.trim().length >= 3) &&
    !isPreviewLoading &&
    !isExecuteLoading &&
    (!requirePreviewSuccessToAssign ||
      (previewResult != null && previewSuccess));

  const toggleUser = (userId: number) => {
    onSelectedAssigneeIdsChange(
      selectedAssigneeIds.includes(userId)
        ? selectedAssigneeIds.filter((id) => id !== userId)
        : [...new Set([...selectedAssigneeIds, userId])],
    );
  };

  const balanceTo100 = () => {
    const ids = selectedAssigneeIds;
    if (ids.length === 0) return;
    const shares = proportionalLeadAllocation(100, ids.map(() => 1));
    onManualPercentagesChange((prev) => {
      const next = { ...prev };
      ids.forEach((id, i) => {
        next[id] = shares[i] ?? 0;
      });
      return next;
    });
  };

  const footerDetail =
    selectedUsers.length > 0 && percentagesOk
      ? `${selectedCount} leads → ${selectedUsers.length} ${
          selectedUsers.length === 1 ? "person" : "people"
        } · ${totalLeadAllocation.join(" / ")}`
      : `${selectedCount} leads selected`;

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(9,14,30,0.55)] px-2 py-3 backdrop-blur-[4px]">
      <div className="flex w-[min(760px,96vw)] max-h-[min(90vh,880px)] flex-col overflow-hidden rounded-[18px] border border-[#E3E8F0] bg-white shadow-[0_28px_64px_rgba(15,23,42,0.30)]">
        <div className="flex shrink-0 items-start justify-between border-b border-[#E3E8F0] bg-[#F1F2F6] px-5 pb-3 pt-3.5">
          <div className="min-w-0 pr-4">
            <h3 className="text-[17px] font-semibold leading-tight text-[#32261C]">
              Bulk assign leads
            </h3>
            <p className="mt-1 text-[12px] font-normal text-[#7A6B5F]">
              Scroll the people list, the summary stays put
            </p>
          </div>
          <button
            type="button"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E3E8F0] bg-white text-lg font-light leading-none text-[#7A6B5F] transition hover:bg-[#EEF1F6] hover:text-[#32261C]"
            onClick={onClose}
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="shrink-0 border-b border-[#E3E8F0] bg-[#F9F3ED] px-5 py-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <span className="text-[14px] font-semibold text-[#32261C]">
              {selectedUsers.length > 0
                ? `${selectedCount} leads → ${selectedUsers.length} ${
                    selectedUsers.length === 1 ? "person" : "people"
                  }`
                : "Pick at least one person"}
            </span>
            {hasMixedLeadTypes ? (
              <button
                type="button"
                className="cursor-pointer rounded-full border border-[#E3E8F0] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#32261C]"
                onClick={() => setShowMixLeadTypes((v) => !v)}
              >
                {leadTypeMix.length} lead types · runs once per type{" "}
                <span className="text-[#7A6B5F]">{showMixLeadTypes ? "▴" : "▾"}</span>
              </button>
            ) : null}
          </div>

          {selectedUsers.length > 0 ? (
            <>
              <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full bg-[#E3E8F0]">
                {selectedUsers.map((user, i) => {
                  const share =
                    assignmentMode === "AUTO"
                      ? 100 / selectedUsers.length
                      : Number(manualPercentages[user.userId] ?? 0);
                  if (share <= 0) return null;
                  return (
                    <div
                      key={user.userId}
                      className="min-w-[2px]"
                      style={{
                        flex: share,
                        backgroundColor: HUB_ASSIGNEE_CHART_COLORS[i % HUB_ASSIGNEE_CHART_COLORS.length],
                      }}
                    />
                  );
                })}
                {assignmentMode === "MANUAL" && totalManualPercentage < 100 ? (
                  <div
                    className="min-w-[2px]"
                    style={{ flex: 100 - totalManualPercentage, backgroundColor: "#E3E8F0" }}
                  />
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]">
                {selectedUsers.map((user, i) => {
                  const pct =
                    assignmentMode === "AUTO"
                      ? Math.round((100 / selectedUsers.length) * 10) / 10
                      : Number(manualPercentages[user.userId] ?? 0);
                  if (pct <= 0 && assignmentMode === "MANUAL") return null;
                  return (
                    <span key={user.userId} className="inline-flex items-center gap-1">
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{
                          backgroundColor: HUB_ASSIGNEE_CHART_COLORS[i % HUB_ASSIGNEE_CHART_COLORS.length],
                        }}
                      />
                      {user.name}{" "}
                      {assignmentMode === "AUTO" ? `${pct}%` : `${pct}%`}
                    </span>
                  );
                })}
                <span
                  className={`ml-auto font-semibold ${
                    percentagesOk ? "text-[#00B0ED]" : "text-[#EF0101]"
                  }`}
                >
                  Total {displayTotalPct}%
                  {assignmentMode === "MANUAL" && !percentagesOk ? " · must be 100%" : ""}
                </span>
                {assignmentMode === "MANUAL" && !percentagesOk && selectedUsers.length > 0 ? (
                  <button
                    type="button"
                    className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-[#00B0ED]"
                    onClick={balanceTo100}
                  >
                    Balance to 100%
                  </button>
                ) : null}
              </div>
            </>
          ) : null}

          {showMixLeadTypes && hasMixedLeadTypes ? (
            <div className="mt-2 flex flex-wrap items-center gap-1 text-[11px] text-[#7A6B5F]">
              {leadTypeMix.map((m) => (
                <span
                  key={m.label}
                  className="rounded-full border border-[#E3E8F0] bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#32261C]"
                >
                  {m.count} {m.label}
                </span>
              ))}
              <span>Each type is split on its own.</span>
            </div>
          ) : null}

          {showClientPreview && selectedUsers.length > 0 && percentagesOk ? (
            <div className="mt-2 overflow-x-auto rounded-lg border border-[#E3E8F0] bg-white p-2 text-[11px]">
              <table className="w-full border-collapse">
                <thead>
                  <tr>
                    <th className="pb-1 text-left text-[10px] font-semibold tracking-wide text-[#7A6B5F]">
                      LEAD TYPE
                    </th>
                    {selectedUsers.map((u) => (
                      <th
                        key={u.userId}
                        className="px-2 pb-1 text-right text-[10px] font-semibold tracking-wide text-[#7A6B5F]"
                      >
                        {u.name.toUpperCase()}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {leadTypeMix.map((mix) => {
                    const rowAlloc = proportionalLeadAllocation(mix.count, weights);
                    return (
                      <tr key={mix.label}>
                        <td className="border-t border-[#E3E8F0] py-1 pr-2">
                          {mix.label} ({mix.count})
                        </td>
                        {rowAlloc.map((n, idx) => (
                          <td
                            key={`${mix.label}-${selectedUsers[idx]?.userId ?? idx}`}
                            className="border-t border-[#E3E8F0] px-2 py-1 text-right"
                          >
                            {n}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                  <tr>
                    <td className="border-t border-[#E3E8F0] py-1 font-semibold">
                      <b>Total</b>
                    </td>
                    {totalLeadAllocation.map((n, idx) => (
                      <td
                        key={`tot-${selectedUsers[idx]?.userId ?? idx}`}
                        className="border-t border-[#E3E8F0] px-2 py-1 text-right font-semibold"
                      >
                        {n}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}

          {previewResult ? (
            <div
              className="mt-3 rounded-xl border p-3"
              style={{ borderColor: HUB_BRAND_TERTIARY_BORDER, backgroundColor: HUB_BRAND_TERTIARY_SOFT }}
            >
              <p className="text-[12px] font-semibold" style={{ color: HUB_BRAND_TERTIARY }}>
                Hub assignment preview
              </p>
              <p
                className={`mt-1 text-[12px] font-medium ${
                  previewSuccess ? "text-[#155724]" : "text-[#721c24]"
                }`}
              >
                {previewSuccess ? "Ready to assign on Hub." : "Preview reported warnings or errors."}
              </p>
              {previewDistribution.length > 0 ? (
                <ul className="mt-2 space-y-1 text-[12px] text-[#32261C]">
                  {previewDistribution.map((item, idx) => (
                    <li key={`${item.userId ?? idx}`}>
                      {String(item.assigneeName ?? `User ${item.userId ?? idx}`)}:{" "}
                      {String(item.leadCount ?? 0)} leads
                    </li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-5 pt-2.5">
          <div className="flex shrink-0 flex-wrap items-end justify-between gap-2 gap-y-2 text-[13px] text-[var(--crm-text-primary)]">
            <div className="min-w-0">
              <p className="mb-0.5 text-[13px] font-semibold text-[var(--crm-text-muted)]">Role</p>
              {bulkAssignShowsRolePicker ? (
                <select
                  className="box-border h-8 w-[min(100%,10.75rem)] max-w-full cursor-pointer rounded-[8px] border border-[#E3E8F0] bg-white py-0 pl-2 pr-7 text-[13px] leading-tight text-[var(--crm-text-primary)] outline-none focus:border-[#00B0ED]"
                  value={assigneeRoleFilter}
                  onChange={(e) => onAssigneeRoleFilterChange(e.target.value)}
                >
                  <option value="ALL">All Roles</option>
                  <option value="SALES_MANAGER">Sales Manager</option>
                  <option value="SALES_EXECUTIVE">Sales Executive</option>
                  <option value="PRESALES_MANAGER">Presales Manager</option>
                  <option value="PRESALES_EXECUTIVE">Presales Executive</option>
                </select>
              ) : (
                <p className="box-border flex h-8 w-[min(100%,10.75rem)] max-w-full items-center truncate rounded-[8px] border border-[#E3E8F0] bg-[#F7F0EA] px-2 text-[13px] font-medium leading-tight text-[var(--crm-text-primary)]">
                  {bulkAssignTeamLabel ?? "Your team"}
                </p>
              )}
            </div>
            <div className="inline-flex h-8 shrink-0 items-center rounded-[8px] bg-[#EEF1F6] p-0.5 sm:ml-2">
              <button
                type="button"
                className={`flex h-full items-center rounded-[7px] px-2.5 text-[13px] leading-none ${
                  assignmentMode === "MANUAL"
                    ? "border border-[#E3E8F0] bg-white font-semibold text-[var(--crm-text-primary)]"
                    : "font-normal text-[var(--crm-text-muted)]"
                }`}
                onClick={() => onAssignmentModeChange("MANUAL")}
              >
                Manual %
              </button>
              <button
                type="button"
                className={`flex h-full items-center rounded-[7px] px-2.5 text-[13px] leading-none ${
                  assignmentMode === "AUTO"
                    ? "border border-[#E3E8F0] bg-white font-semibold text-[var(--crm-text-primary)]"
                    : "font-normal text-[var(--crm-text-muted)]"
                }`}
                onClick={() => onAssignmentModeChange("AUTO")}
              >
                Auto %
              </button>
            </div>
          </div>

          <p className="mb-1 mt-1.5 shrink-0 text-[13px] font-normal text-[var(--crm-text-muted)]">
            {filteredAssignees.length} active team member
            {filteredAssignees.length === 1 ? "" : "s"} available
          </p>

          <div className="min-h-0 max-h-[min(280px,40vh)] flex-1 overflow-y-auto pr-1 text-[13px] [scrollbar-color:#E3E8F0_transparent] [scrollbar-width:thin]">
            {filteredAssignees.length === 0 ? (
              <p className="font-normal text-[var(--crm-text-muted)]">No one with this role.</p>
            ) : (
              filteredAssignees.map((user) => {
                const selected = selectedAssigneeIds.includes(user.userId);
                const allocIdx = selectedUsers.findIndex((u) => u.userId === user.userId);
                const gets = allocIdx >= 0 ? totalLeadAllocation[allocIdx] : 0;
                return (
                  <div
                    key={user.userId}
                    role="button"
                    tabIndex={0}
                    className={`mt-2 flex cursor-pointer items-center gap-2.5 rounded-[11px] border px-3 py-2 ${
                      selected
                        ? "border-[#B3E8F7] bg-[#E0F5FD]"
                        : "border-[#E3E8F0] bg-white"
                    }`}
                    onClick={() => toggleUser(user.userId)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggleUser(user.userId);
                      }
                    }}
                  >
                    <span
                      className={`flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-md text-[11px] text-white ${
                        selected ? "border border-[#00B0ED] bg-[#00B0ED]" : "border border-[#E3E8F0] bg-white"
                      }`}
                    >
                      {selected ? "✓" : null}
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#E0F5FD] text-[13px] font-semibold text-[#00B0ED]">
                      {user.name.trim().charAt(0).toUpperCase() || "U"}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold leading-tight text-[var(--crm-text-primary)]">{user.name}</p>
                      <p className="font-normal leading-tight text-[var(--crm-text-muted)]">{roleLabel(user.role)}</p>
                    </div>
                    {selected ? (
                      <div
                        className="flex items-center gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {assignmentMode === "MANUAL" ? (
                          <span className="flex items-center gap-1.5 font-normal text-[var(--crm-text-muted)]">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              className="w-[58px] rounded-[8px] border border-[#E3E8F0] bg-white px-2 py-1 text-right text-[13px] outline-none focus:border-[#00B0ED]"
                              value={manualPercentages[user.userId] ?? 0}
                              onChange={(e) => {
                                const v = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                onManualPercentagesChange((prev) => ({
                                  ...prev,
                                  [user.userId]: v,
                                }));
                              }}
                              aria-label={`Percent for ${user.name}`}
                            />
                            %
                          </span>
                        ) : null}
                        <span className="min-w-[64px] whitespace-nowrap rounded-[8px] border border-[#B3E8F7] bg-[#E0F5FD] px-2 py-0.5 text-center text-[13px] font-semibold text-[#00B0ED]">
                          {gets} leads
                        </span>
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>

          {bulkAssignNeedsReason ? (
            <div className="mt-4 rounded-xl border border-[#f6c58f] bg-[#fff8eb] p-3">
              <label className="mb-1.5 block text-[13px] font-semibold text-[#555555]">
                Reassign reason <span className="text-[#b45309]">*</span>
              </label>
              <textarea
                className="min-h-[72px] w-full rounded-lg border border-[#d1d5db] bg-white px-3 py-2 text-[14px] outline-none focus:border-[#00B0ED]"
                value={bulkReassignReason}
                onChange={(e) => onBulkReassignReasonChange(e.target.value)}
                placeholder="Required for verified G/M/Website leads moving to presales (min 3 characters)"
              />
            </div>
          ) : null}

          {assignmentError ? (
            <p className="mt-3 rounded-lg border border-[#f5c2c7] bg-[#f8d7da] p-2 text-[12px] font-medium text-[#721c24]">
              {assignmentError}
            </p>
          ) : null}
        </div>

        <div className="mt-0 flex shrink-0 flex-wrap items-center gap-2 border-t border-[#E3E8F0] px-5 py-3">
          <p className="min-w-[140px] flex-1 text-[13px] font-normal text-[var(--crm-text-muted)]">{footerDetail}</p>
          <button
            type="button"
            className="inline-flex h-[38px] items-center rounded-[11px] border border-[#E3E8F0] bg-white px-[18px] text-[13px] font-semibold text-[#32261C]"
            onClick={onClose}
            disabled={isPreviewLoading || isExecuteLoading}
          >
            Cancel
          </button>
          <button
            type="button"
            className={`inline-flex h-[38px] items-center rounded-[11px] border px-[18px] text-[13px] font-semibold ${
              showClientPreview
                ? "border-[#B3E8F7] bg-[#E0F5FD] text-[#00B0ED]"
                : "border-[#00B0ED] text-[#00B0ED]"
            }`}
            onClick={() => {
              setShowClientPreview((v) => !v);
              if (!previewResult) void onPreview();
            }}
            disabled={isPreviewLoading || isExecuteLoading}
          >
            {isPreviewLoading ? "Calculating…" : "Preview distribution"}
          </button>
          <button
            type="button"
            className="inline-flex h-[38px] items-center rounded-[11px] border border-[#00B0ED] bg-[#00B0ED] px-[18px] text-[13px] font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
            onClick={() => void onExecute()}
            disabled={!canAssign}
          >
            {isExecuteLoading ? "Assigning…" : "Assign"}
          </button>
        </div>
      </div>
    </div>
  );
}