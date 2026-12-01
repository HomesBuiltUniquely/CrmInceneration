"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { ApiLead, CrmLeadType, LeadRowModel, LeadSourceCounts, SpringPage } from "@/lib/leads-filter";
import { CRM_LEAD_TYPES } from "@/lib/leads-filter";
import {
  asCrmLeadType,
  crmLeadAssigneeLabel,
  crmLeadTopLevelStage,
  isCrmLeadVerified,
  mapApiLeadToRow,
  parseLeadSortTimestamp,
} from "@/lib/leads-filter";
import {
  collectHierarchyUserAssigneeAliases,
  hierarchyUserDisplayName,
  normalizeLegacyHierarchyUser,
  resolveAssigneeScopeForDisplayName,
  resolveHierarchyUserByDisplayName,
} from "@/lib/hierarchy-user-display";
import { fetchCrmPipeline } from "@/lib/crm-pipeline";
import {
  applyStoredPresalesMilestoneToApiLead,
} from "@/lib/lead-presales-milestone-store";
import {
  computeLeadTypeCountsFromRows,
  overlayIvrLeadTypeCountsFromRows,
  pickPrimarySourceRows,
} from "@/lib/primary-source-leads";
import {
  adminByLeadTypeToSourceCounts,
  fetchAllAdminLeads,
  fetchAdminLeadsCounts,
  fetchAdminLeadsHeatmapData,
  fetchAdminLeadsMilestoneFiltered,
  fetchAdminLeadsPage,
  fetchAllSalesFilterMergeLeads,
  milestoneCountsFromLeads,
  presalesSummaryMetricsFromLeads,
  salesJourneySummaryFromMilestoneCounts,
  usesAdminLeadsApi,
  usesAdminSalesPoolForAssigneeScope,
} from "@/lib/admin-leads-api";
import {
  pickLeadTypeCountsFromHeatmap,
  buildCrossPoolHeatmapFilterInput,
  type CrossPoolLeadTypeCounts,
} from "@/lib/lead-type-tile-pool";
import {
  appendLeadPoolQuery,
  appendWorkspaceMilestoneFilterQuery,
  defaultVerificationForLeadTypeFilter,
  filterLeadsForClientWorkspaceInbox,
  isDedicatedFilterLeadType,
  leadMatchesWorkspaceMilestoneFilter,
  pipelineRoleForWorkspace,
  usesClientWorkspaceInboxFilter,
  type CrmWorkspace,
} from "@/lib/crm-workspace";
import { canUsePresalesHierarchyFilters, crmPipelineRoleParam } from "@/lib/roleUtils";
import { nestedStageForSelection } from "@/lib/milestone-filter-tree";
import type { CrmNestedStage } from "@/types/crm-pipeline";
import { getCrmAuthHeaders, readStoredCrmToken } from "@/lib/crm-client-auth";
import { assignmentApi } from "@/lib/assignment-api";
import { recoveryPoolApi } from "@/lib/recovery-pool-api";
import {
  filterRecoveryRowsBySearch,
  mapRecoveryLeadToRow,
  numericLeadIdFromRecoveryRow,
  recoveryPoolSummaryTotals,
} from "@/lib/recovery-pool-rows";
import type { RecoveryPoolLead } from "@/lib/recovery-pool-api";
import {
  assigneeRoleFromLead,
  isPresalesAssigneeRole,
  requiresReassignReason,
  shouldPromptNotifyCustomer,
  validateReassignReason,
} from "@/lib/assignment-reassign";
import { useAssignNotifyCustomerPrompt } from "@/app/Components/Shared/useAssignNotifyCustomerPrompt";
import { crmLeadTypeToAssignmentLabel } from "@/lib/crm-lead-type-label";
import { adminPanelApi } from "@/lib/admin-panel-api";
import {
  canLoadAllUsers,
  CRM_ROLE_STORAGE_KEY,
  fetchSalesExecutivesForManager,
  getAuthApiBaseUrl,
  normalizeRole,
} from "@/lib/auth/api";
import { isPresalesRole } from "@/lib/crm-role-access";
import { shouldPresalesExecutiveSeeLeadInCrmPool } from "@/lib/presales-lead-visibility";
import { trustPresalesUpstreamLeadScope } from "@/lib/presales-leads-pool";
import LeadsTable from "./LeadsTable";
import LeadsToolbar from "./LeadsToolbar";
import { LEADS_PAGE_CONTAINER_CLASS } from "./leads-page-layout";
import { useGlobalNotifier } from "../Shared/GlobalNotifier";
import {
  assigneeAliasNorms,
  computeFollowUpInsightCounts,
  filterLeadsForInsightMode,
  isFirstCallDelayedLead,
  normalizeInsightCountOpts,
  readEffectiveFollowUpDateRaw,
  type InsightTableMode,
} from "@/lib/lead-follow-up-insights";
import { parseFollowUpTimestampMs } from "@/lib/follow-up-date";
import {
  computeAutoFollowUpDateToPersist,
  persistAutoFollowUpDatesForLeads,
} from "@/lib/lead-follow-up-persist";
import {
  computeLostSegmentCounts,
  isLeadsListFilterActiveForLostPath,
  isLostPathLead,
  isLostSegmentInsightMode,
  paginateLeadsForTableInventory,
  shouldExcludeLostPathFromTablePagination,
  shouldShowLostPathLeadsInTable,
} from "@/lib/lead-lost-segment";
import { isExecutiveAssigneeRole, includeInactiveExecutivesInHierarchyFilters, isUserActive } from "@/lib/user-active";
import {
  mergeSalesPoolInsightCounts,
  roleUsesAdminPoolInsightTiles,
  salesAdminPoolInsightOpts,
  salesInsightCountLeads,
} from "@/lib/sales-admin-insight-tiles";
import {
  countSalesManagerMineVsTeam,
  filterLeadsToSalesManagerBucket,
  type SalesManagerBucketScope,
} from "@/lib/sales-manager-lead-scope";
import { computeMilestoneTileCounts } from "@/lib/lead-milestone-insight-tiles";
import {
  CRM_SE_FOLLOWUP_START_EVENT,
  type SeFollowUpStartDetail,
  readSeFollowUpViewerKey,
} from "@/lib/sales-executive-followup-day";
import { readTodaySnapshotLeadKeySet } from "@/lib/sales-executive-followup-day-client";
import {
  filterLeadsByAssigneeScope,
  formatAssigneeAliasSetQuery,
  formatAssigneeUserIdsQuery,
} from "@/lib/admin-assignee-match";
import { leadAssignedToPresalesExecNameSet } from "@/lib/presales-heatmap-helpers";
import {
  setEffectiveNewCrmStartDate,
} from "@/lib/new-crm-cutoff";
import {
  appendCrmDateFilters,
  isToolbarDateFilterActive,
  preferFilteredLeadInventoryOverHubCounts,
  type CrmDateFieldSelection,
} from "@/lib/crm-date-field-filter";
import {
  appendIvrLeadSourceFilter,
  filterIvrCallLeads,
  hubLeadTypeForFilterKey,
  isIvrCallFilterKey,
  isIvrLeadTypeKey,
} from "@/lib/ivr-lead-source";
import {
  deleteApiLeadTypeForRow,
  deleteIvrInboundLeads,
  deleteIvrLeads,
  isIvrLeadDeleteTarget,
  IVR_DELETE_CONFIRM_BODY,
  IVR_DELETE_CONFIRM_TITLE,
} from "@/lib/ivr-lead-delete";
import { requestLeadDetailOverlayClose } from "@/lib/lead-detail-overlay-close";

type Props = {
  search: string;
  leadType: string;
  sort: string;
  assignee: string;
  dateFrom: string;
  dateTo: string;
  dateField: CrmDateFieldSelection;
  milestoneStage: string;
  milestoneStageCategory: string;
  milestoneSubStage: string;
  reinquiry: string;
  leadView?: "default" | "my" | "team" | "combined";
  currentUserName?: string;
  currentUserAliases?: string[];
  currentUserId?: number;
  managerTeamNamesFromHeader?: string[];
  /** From layout; avoids empty-role first paint so filter badge does not count forced exec assignee. */
  authRole?: string;
  /** Optional CRM filter; forwarded to `/api/crm/leads` as `verificationStatus`. */
  verificationStatus?: string;
  /** Resolved server-side to calendar month (`crmMonthWindow=current`) — do not set toolbar dates. */
  crmMonthWindow?: string;
  /** Clear parent presales tab when toolbar reset runs (optional). */
  onPresalesSummaryClear?: () => void;
  /** Presales manager “Team verified” tab — list only executives under the manager, not the manager’s own leads. */
  presalesTeamExecutivesOnly?: boolean;
  presalesTeamExecDisplayNames?: string[];
  onLeadTypeChange: (next: string) => void;
  onSortChange: (next: string) => void;
  onAssigneeChange: (next: string) => void;
  onDateFromChange: (next: string) => void;
  onDateToChange: (next: string) => void;
  onDateFieldChange: (next: CrmDateFieldSelection) => void;
  onMilestoneStageChange: (next: string) => void;
  onMilestoneStageCategoryChange: (next: string) => void;
  onMilestoneSubStageChange: (next: string) => void;
  onReinquiryChange: (next: string) => void;
  /** Keeps Journey Phase Heatmap assignee filter aligned with toolbar (Sales Exec, etc.). */
  onHeatmapAssigneeSync?: (effectiveAssignee: string) => void;
  /** Manager filters resolve to a team scope instead of a single assignee. */
  onHeatmapAssigneeScopeSync?: (assignees: string[]) => void;
  /** Fast Lead / Opportunity totals for the heatmap summary cards. */
  onHeatmapSummarySync?: (summary: { lead: number; opportunity: number } | null) => void;
  /** Admin pool milestone breakdown for heatmap (avoids duplicate /counts calls). */
  onAdminMilestoneCountsSync?: (
    counts: Record<string, number> | undefined,
    workspace: CrmWorkspace,
  ) => void;
  /** Presales admin Total / Verified cards (from shared /counts). */
  onAdminPresalesSummarySync?: (metrics: {
    totalMonth: number;
    verifiedMonth: number;
    teamVerifiedMonth: number;
  }) => void;
  /** Keeps heatmap phase counts aligned with the active insight filter (e.g. Team Leads). */
  onInsightTableModeChange?: (mode: InsightTableMode) => void;
  /** Super-admin `/presales-leads`: restrict merged list + counts to these assignee display names (PM + PE). */
  superAdminPresalesAssigneeNames?: string[];
  /** Resets search and all header filters (passed up to Header). */
  onResetAll?: () => void;
  /** Clears only the global search query (keeps other filters). */
  onClearSearch?: () => void;
  /** Route workspace: sales `/Leads` vs presales `/presales-leads`. */
  leadsWorkspace?: CrmWorkspace;
  /**
   * leadIdentifier coming from a notification click (e.g. "AL-A77LRS30RU").
   * LeadsDataSection forwards it to LeadsTable which scrolls to + highlights the row.
   */
  highlightLeadIdentifier?: string;
  /** Called by LeadsTable once the highlight animation has been armed, so Header can reset the value. */
  onHighlightConsumed?: () => void;
};

type SubStatusResp = {
  mappings?: Array<{ stage: string; stageCategory: string; subStageName: string }>;
};
type HierarchyUser = {
  id: number;
  fullName?: string;
  name?: string;
  username?: string;
  email?: string;
  managerId?: number | null;
  role?: string;
  active?: boolean;
};

/** Prefer real manager links; auth users-by-role often uses parentId. */
function readHierarchyManagerId(row: Record<string, unknown> | HierarchyUser): number | null {
  const r = row as Record<string, unknown>;
  for (const key of ["managerId", "parentId", "reportingManagerId", "manager_id", "parent_id"]) {
    const n = Number(r[key] ?? 0);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function coerceHierarchyUser(row: Record<string, unknown> | HierarchyUser): HierarchyUser {
  const r = row as Record<string, unknown>;
  const id = Number(r.id ?? 0);
  const managerId = readHierarchyManagerId(r);
  return {
    id,
    fullName: String(r.fullName ?? "").trim() || undefined,
    name: String(r.name ?? "").trim() || undefined,
    username: String(r.username ?? "").trim() || undefined,
    email: String(r.email ?? "").trim() || undefined,
    managerId,
    role: String(r.role ?? "").trim() || undefined,
    active:
      r.active === undefined && r.isActive === undefined && r.enabled === undefined
        ? true
        : Boolean(r.active ?? r.isActive ?? r.enabled),
  };
}

type AssigneeUser = {
  userId: number;
  name: string;
  role: string;
};

import {
  buildLeadsListCacheKey,
  clearLeadsScrollRestoreFlag,
  getLeadsScrollRoot,
  getPersistedLeadsScrollY,
  mergeLeadsViewPersistedState,
  readLeadsListCache,
  readLeadsViewPersistedState,
  scheduleLeadsListScrollRestore,
  shouldRestoreLeadsListScroll,
  writeLeadsListCache,
  type LeadsViewPersistedState,
} from "@/lib/leads-view-persist";

function isHierarchyAdminRole(role?: string): boolean {
  return includeInactiveExecutivesInHierarchyFilters(role);
}

async function fetchMergedSalesExecutivesForFilters(
  authHeaders: HeadersInit,
  includeInactive = false,
): Promise<HierarchyUser[]> {
  const authBase = getAuthApiBaseUrl();
  const [byRoleRes, legacyRes] = await Promise.all([
    fetch(`${authBase}/api/auth/users-by-role?role=${encodeURIComponent("SALES_EXECUTIVE")}`, {
      cache: "no-store",
      headers: authHeaders,
      credentials: "include",
    }),
    fetch(`/api/sales-executive/all`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders({ Accept: "application/json" }),
    }),
  ]);

  const byRoleRows: HierarchyUser[] = [];
  if (byRoleRes.ok) {
    const j = (await byRoleRes.json().catch(() => [])) as unknown;
    byRoleRows.push(...(Array.isArray(j) ? (j as HierarchyUser[]) : []));
  }

  const legacyRows: HierarchyUser[] = [];
  if (legacyRes.ok) {
    const j = (await legacyRes.json().catch(() => [])) as unknown;
    const raw = Array.isArray(j)
      ? j
      : j && typeof j === "object" && Array.isArray((j as { data?: unknown }).data)
        ? ((j as { data: unknown[] }).data ?? [])
        : [];
    for (const row of raw) {
      if (!row || typeof row !== "object") continue;
      legacyRows.push(normalizeLegacyHierarchyUser(row as Record<string, unknown>));
    }
  }

  const byId = new Map<number, HierarchyUser>();
  // REAL BUG: spreading later rows with managerId:null wiped a good byRole/legacy link,
  // so SA→Kulwant team collapsed to manager-only → Fresh Lead stuck at ~5.
  for (const row of [...byRoleRows, ...legacyRows]) {
    const next = coerceHierarchyUser(row as HierarchyUser);
    const id = Number(next.id ?? 0);
    if (id <= 0) continue;
    const prev = byId.get(id);
    byId.set(id, {
      ...prev,
      ...next,
      id,
      fullName:
        hierarchyUserDisplayName(next) ||
        hierarchyUserDisplayName(prev ?? {}) ||
        prev?.fullName,
      name: next.name ?? prev?.name,
      username: next.username ?? prev?.username,
      email: next.email ?? prev?.email,
      managerId: next.managerId ?? prev?.managerId ?? null,
    });
  }
  const merged = [...byId.values()].filter((u) => Number(u.id ?? 0) > 0);
  return includeInactive ? merged : merged.filter((u) => isUserActive(u));
}

function getAllowedRoleQueries(role?: string): string[] {
  switch (normalizeRole(role ?? "")) {
    case "SUPER_ADMIN":
    case "ADMIN":
    case "SALES_ADMIN":
      return [
        "SALES_ADMIN",
        "SALES_MANAGER",
        "SALES_EXECUTIVE",
        "PRESALES_MANAGER",
        "PRESALES_EXECUTIVE",
        "PRE_SALES",
      ];
    case "SALES_MANAGER":
      return ["SALES_EXECUTIVE", "PRESALES_MANAGER"];
    case "PRESALES_MANAGER":
      return ["PRESALES_EXECUTIVE"];
    case "PRESALES_EXECUTIVE":
    case "PRE_SALES":
    default:
      return [];
  }
}

function mapRowToAssigneeUser(
  row: Record<string, unknown>,
  roleOverride?: string,
): AssigneeUser | null {
  const role = normalizeRole(roleOverride ?? String(row.role ?? ""));
  if (isExecutiveAssigneeRole(role) && !isUserActive(row as { active?: boolean; isActive?: boolean })) {
    return null;
  }
  const userId = Number(row.id ?? row.userId ?? 0);
  if (userId <= 0) return null;
  const name = String(row.fullName ?? row.name ?? row.username ?? `User ${userId}`).trim();
  return {
    userId,
    name: name || `User ${userId}`,
    role,
  };
}

function dedupeAssigneeUsers(users: AssigneeUser[]): AssigneeUser[] {
  return [...new Map(users.map((u) => [u.userId, u])).values()];
}

async function fetchAssigneesByRoleQuery(role: string): Promise<AssigneeUser[]> {
  const res = await fetch(
    `${getAuthApiBaseUrl()}/api/auth/users-by-role?role=${encodeURIComponent(role)}`,
    { headers: getCrmAuthHeaders(), credentials: "include", cache: "no-store" },
  );
  if (!res.ok) return [];
  const data = (await res.json().catch(() => [])) as unknown;
  if (!Array.isArray(data)) return [];
  return dedupeAssigneeUsers(
    data
      .map((row) => mapRowToAssigneeUser(row as Record<string, unknown>, role))
      .filter((u): u is AssigneeUser => Boolean(u)),
  );
}

async function fetchManagerSalesExecutivesForAssign(
  managerUserId: number,
): Promise<AssigneeUser[]> {
  const fromRole = await fetchAssigneesByRoleQuery("SALES_EXECUTIVE");
  if (fromRole.length > 0) return fromRole;

  const merged: AssigneeUser[] = [];
  const token = readStoredCrmToken();
  if (token) {
    const fromManagerApi = await fetchSalesExecutivesForManager(token);
    for (const row of fromManagerApi) {
      const user = mapRowToAssigneeUser(row, "SALES_EXECUTIVE");
      if (user) merged.push(user);
    }
  }

  if (managerUserId > 0) {
    try {
      const legacyRes = await fetch(`/api/sales-executive/all`, {
        cache: "no-store",
        credentials: "include",
        headers: getCrmAuthHeaders({ Accept: "application/json" }),
      });
      if (legacyRes.ok) {
        const j = (await legacyRes.json().catch(() => [])) as unknown;
        const raw = Array.isArray(j)
          ? j
          : j && typeof j === "object" && Array.isArray((j as { data?: unknown }).data)
            ? ((j as { data: unknown[] }).data ?? [])
            : [];
        for (const row of raw) {
          if (!row || typeof row !== "object") continue;
          const rec = row as Record<string, unknown>;
          if (Number(rec.managerId ?? 0) !== Number(managerUserId)) continue;
          const user = mapRowToAssigneeUser(
            normalizeLegacyHierarchyUser(rec) as unknown as Record<string, unknown>,
            "SALES_EXECUTIVE",
          );
          if (user) merged.push(user);
        }
      }
    } catch {
      // Legacy roster is optional.
    }
  }

  return dedupeAssigneeUsers(merged);
}

type AssignmentMode = "AUTO" | "MANUAL";
type RowAssignLead = {
  id: string;
  name: string;
  leadType: string;
  currentAssignee: string;
  verified: boolean;
  currentAssigneeRole: string;
};

const EMPTY_ASSIGNEE_SCOPE: string[] = [];

function normText(value: string): string {
  return value.trim().toLowerCase();
}

function looseNameToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function namesLooselyEqual(left: string, right: string): boolean {
  const a = looseNameToken(left);
  const b = looseNameToken(right);
  if (!a || !b) return false;
  if (a === b) return true;
  // Handles common variant like "kulwant" vs "kulwanth".
  return a === `${b}h` || b === `${a}h`;
}

function resolveHierarchyUsersForFilter<T extends HierarchyUser>(
  displayName: string,
  users: T[],
): T[] {
  const exact = resolveHierarchyUserByDisplayName(displayName, users);
  if (exact.length > 0) return exact;
  return users.filter((u) =>
    collectHierarchyUserAssigneeAliases(u).some((alias) =>
      namesLooselyEqual(alias, displayName),
    ),
  );
}

type HierarchyPersonFetchSeed = {
  displayName: string;
  aliases: string[];
  userId: number;
};

type HierarchyScopedTeam = {
  aliases: string[];
  userIds: number[];
  /** One Hub assignee query per person — never pin the whole team to the manager name. */
  personFetchSeeds: HierarchyPersonFetchSeed[];
};

function buildHierarchyScopedTeam(args: {
  workspace: CrmWorkspace;
  salesManagerFilter: string;
  salesExecFilter: string;
  presalesManagerFilter: string;
  presalesExecFilter: string;
  salesManagers: HierarchyUser[];
  salesExecs: HierarchyUser[];
  presalesManagers: HierarchyUser[];
  presalesExecs: HierarchyUser[];
}): HierarchyScopedTeam {
  const empty: HierarchyScopedTeam = { aliases: [], userIds: [], personFetchSeeds: [] };
  if (args.salesExecFilter.trim() || args.presalesExecFilter.trim()) return empty;
  const salesManagerName = args.salesManagerFilter.trim();
  const presalesManagerName = args.presalesManagerFilter.trim();
  if (!salesManagerName && !presalesManagerName) return empty;

  let salesExecUnderManager: HierarchyUser[] = [];
  let presalesMgrUnderManager: HierarchyUser[] = [];
  let presalesExecUnderManager: HierarchyUser[] = [];
  let selectedPeople: HierarchyUser[] = [];
  const managerNames: string[] = [];

  if (salesManagerName) {
    const selectedManagers = resolveHierarchyUsersForFilter(
      salesManagerName,
      args.salesManagers,
    ).filter((u) => Number(u.id ?? 0) > 0);
    if (selectedManagers.length > 0) {
      const managerIds = new Set(selectedManagers.map((u) => Number(u.id)));
      for (const manager of selectedManagers) {
        managerNames.push(...collectHierarchyUserAssigneeAliases(manager));
      }
      salesExecUnderManager = args.salesExecs.filter((u) =>
        managerIds.has(Number(readHierarchyManagerId(u) ?? 0)),
      );
      selectedPeople = [...selectedManagers, ...salesExecUnderManager];
      if (args.workspace === "presales") {
        presalesMgrUnderManager = args.presalesManagers.filter((u) =>
          managerIds.has(Number(readHierarchyManagerId(u) ?? 0)),
        );
        const presalesMgrIds = new Set(
          presalesMgrUnderManager.map((u) => Number(u.id)).filter((id) => id > 0),
        );
        presalesExecUnderManager = args.presalesExecs.filter((u) => {
          const mid = Number(u.managerId ?? 0);
          return mid > 0 && presalesMgrIds.has(mid);
        });
        selectedPeople = [
          ...selectedPeople,
          ...presalesMgrUnderManager,
          ...presalesExecUnderManager,
        ];
      }
    }
  } else if (presalesManagerName) {
    const selectedPresalesManagers = resolveHierarchyUsersForFilter(
      presalesManagerName,
      args.presalesManagers,
    ).filter((u) => Number(u.id ?? 0) > 0);
    if (selectedPresalesManagers.length > 0) {
      const presalesManagerIds = new Set(
        selectedPresalesManagers.map((u) => Number(u.id)),
      );
      for (const manager of selectedPresalesManagers) {
        managerNames.push(...collectHierarchyUserAssigneeAliases(manager));
      }
      presalesExecUnderManager = args.presalesExecs.filter((u) =>
        presalesManagerIds.has(Number(readHierarchyManagerId(u) ?? 0)),
      );
      selectedPeople = [...selectedPresalesManagers, ...presalesExecUnderManager];
    }
  }

  const aliases = Array.from(
    new Set(
      [
        ...managerNames,
        ...salesExecUnderManager.flatMap((u) => collectHierarchyUserAssigneeAliases(u)),
        ...presalesMgrUnderManager.flatMap((u) => collectHierarchyUserAssigneeAliases(u)),
        ...presalesExecUnderManager.flatMap((u) =>
          collectHierarchyUserAssigneeAliases(u),
        ),
      ].filter(Boolean),
    ),
  );
  const userIds = Array.from(
    new Set(
      selectedPeople
        .map((u) => Number(u.id ?? 0))
        .filter((id) => Number.isFinite(id) && id > 0),
    ),
  );
  const personByKey = new Map<string, HierarchyPersonFetchSeed>();
  for (const u of selectedPeople) {
    const personAliases = collectHierarchyUserAssigneeAliases(u);
    const displayName = hierarchyUserDisplayName(u).trim() || personAliases[0] || "";
    if (!displayName) continue;
    const userId = Number(u.id ?? 0);
    const key = userId > 0 ? `id:${userId}` : `name:${displayName.toLowerCase()}`;
    const prev = personByKey.get(key);
    const mergedAliases = Array.from(
      new Set([...(prev?.aliases ?? []), ...personAliases, displayName].filter(Boolean)),
    );
    personByKey.set(key, {
      displayName: prev?.displayName || displayName,
      aliases: mergedAliases,
      userId: userId > 0 ? userId : prev?.userId ?? 0,
    });
  }
  return { aliases, userIds, personFetchSeeds: [...personByKey.values()] };
}

function leadStableIdentifier(lead: ApiLead): string {
  const row = lead as Record<string, unknown>;
  const fromFields = String(
    row.leadId ?? row.lead_identifier ?? row.leadIdentifier ?? row.uniqueId ?? "",
  ).trim();
  if (fromFields) return fromFields.toLowerCase();
  if (lead.id !== undefined && lead.id !== null) return String(lead.id);
  return "";
}

function dedupeAdminPoolLeads(leads: ApiLead[]): ApiLead[] {
  const byId = new Map<string, ApiLead>();
  let noIdSeq = 0;
  for (const lead of leads) {
    const leadIdentifier = leadStableIdentifier(lead);
    const key = leadIdentifier || `__noid_${noIdSeq++}`;
    const existing = byId.get(key);
    // Keep the newest touch (reinquiry / re-assign) — first-wins buried latest rows.
    if (!existing || parseLeadSortTimestamp(lead) >= parseLeadSortTimestamp(existing)) {
      byId.set(key, lead);
    }
  }
  return [...byId.values()];
}

/**
 * Lead / Opportunity card totals — same canonical stage map as journey heatmap phases.
 * Inventory = id-merged Hub rows; blank milestone counts as Fresh Lead.
 */
function computeJourneySummaryCounts(leads: ApiLead[]): { lead: number; opportunity: number } {
  return salesJourneySummaryFromMilestoneCounts(milestoneCountsFromLeads(leads, "sales"));
}

/**
 * Total Leads badge = full id-merged inventory (incl. lost path).
 * Prefer totalRowCount / uniquePrimaryTotal — never lost-excluded `totalElements` pager,
 * and do not collapse to Lead+Opp only (SE Assigned 341 vs Lead+Opp 108).
 */
function journeyBadgeTotalFromPage(pageJson: {
  summaryTotals?: { lead?: number; opportunity?: number } | null;
  uniquePrimaryTotal?: number | null;
  totalRowCount?: number | null;
  totalElements?: number | null;
}): number {
  const rows = Number(pageJson.totalRowCount ?? 0);
  if (rows > 0) return rows;
  const unique = Number(pageJson.uniquePrimaryTotal ?? 0);
  if (unique > 0) return unique;
  const st = pageJson.summaryTotals;
  const fromSummary =
    st && Number.isFinite(st.lead) && Number.isFinite(st.opportunity)
      ? Number(st.lead) + Number(st.opportunity)
      : 0;
  if (fromSummary > 0) return fromSummary;
  return Number(pageJson.totalElements ?? 0);
}

function appendAssigneeFilterQuery(
  qs: URLSearchParams,
  assignee: string,
  assigneeAliasSet?: string[],
  assigneeUserIds?: number[],
  /**
   * Optional act-as id. Only sent when caller proved Hub support.
   * Hub currently ignores this for Sales Admin (filter returns org-wide;
   * SM my-leads/team return 403) — do not use for SA→SM Fresh parity.
   */
  salesManagerId?: number,
) {
  const smId = Number(salesManagerId ?? 0);
  if (Number.isFinite(smId) && smId > 0) {
    qs.set("salesManagerId", String(smId));
    qs.set("actAsUserId", String(smId));
    qs.set("managerUserId", String(smId));
  }
  // Keep Hub `assignee` pin when present — aliasSet alone forces a full-pool download.
  // Always send aliases/ids even with salesManagerId: if Hub ignores SM id, BFF can still narrow.
  if (assignee.trim()) {
    qs.set("assignee", assignee.trim());
  }
  if (assigneeAliasSet && assigneeAliasSet.length > 0) {
    qs.set("assigneeAliasSet", formatAssigneeAliasSetQuery(assigneeAliasSet));
  }
  if (assigneeUserIds && assigneeUserIds.length > 0) {
    qs.set("assigneeUserIds", formatAssigneeUserIdsQuery(assigneeUserIds));
  }
}

/**
 * SM my-leads includes blank-assignee Hub rows that assignee-name filters drop.
 * - Fresh: walk-in queue (WI-*)
 * - Later stages: other blanks with verificationStatus=VERIFIED
 */
function isUnassignedSalesInboxLead(lead: ApiLead): boolean {
  if (crmLeadAssigneeLabel(lead).trim()) return false;
  const vs = String(
    (lead as { verificationStatus?: unknown }).verificationStatus ?? "",
  )
    .trim()
    .toUpperCase();
  if (vs !== "VERIFIED") return false;

  const stage = crmLeadTopLevelStage(lead).trim() || "Fresh Lead";
  if (stage === "Fresh Lead") {
    const leadId = String(
      (lead as { leadId?: unknown; uniqueId?: unknown }).leadId ??
        (lead as { uniqueId?: unknown }).uniqueId ??
        "",
    )
      .trim()
      .toUpperCase();
    const lt = String(lead.leadType ?? lead.leadSource ?? "")
      .trim()
      .toLowerCase();
    return leadId.startsWith("WI-") || lt.includes("walk");
  }
  return true;
}

async function fetchMergedPage(
  page: number,
  size: number,
  leadType: string,
  sort: string,
  search: string,
  assignee: string,
  dateFrom: string,
  dateTo: string,
  dateField: CrmDateFieldSelection,
  milestoneStage: string,
  milestoneStageCategory: string,
  milestoneSubStage: string,
  reinquiry: string,
  leadView: "default" | "my" | "team" | "combined" = "default",
  verificationStatus = "",
  crmMonthWindow = "",
  leadsWorkspace: CrmWorkspace = "sales",
  viewerRole = "",
  assigneeAliasSet?: string[],
  assigneeUserIds?: number[],
  salesManagerId?: number,
  /**
   * Super Admin with no assignee aliases uses `/admin/sales`, which omits blank-assignee
   * walk-in / source rows that SM my-leads still returns. Force filter merge for those pulls.
   */
  forceFilterMerge = false,
  /**
   * Insight tiles (Lost Segment, Quote Sent Lost) need lost-path rows.
   * Default inbox table still excludes them via `excludeLostPath`.
   */
  includeLostPath = false,
  /** Drop leads that belong to another SM/SE bucket (Hub my∪team leaks). */
  smBucketScope: SalesManagerBucketScope | null = null,
): Promise<SpringPage<ApiLead>> {
  const normalizedLeadType = leadType.trim().toLowerCase();
  const normalizedViewerRole = normalizeRole(viewerRole);
  const usesRoleEndpoint = leadView === "my" || leadView === "team";
  const hubSalesManagerId =
    Number.isFinite(salesManagerId) && (salesManagerId ?? 0) > 0 ? Number(salesManagerId) : 0;
  const explicitVerification = verificationStatus.trim();
  // Global search must return verified + unverified (IVR intake, etc.).
  // CRM inbox still defaults to verified when the search box is empty.
  const resolvedVerification =
    normalizedLeadType === "verified"
      ? "verified"
      : search.trim()
        ? ""
        : explicitVerification ||
          defaultVerificationForLeadTypeFilter(
            normalizedLeadType,
            leadsWorkspace,
            verificationStatus,
            viewerRole,
          );

  /**
   * IVR Lead tile: keep every IVR row (incl. Decision/Closed), plus legacy
   * addlead + IVR Call. Do not phone-collapse before filtering — that hid IVRs
   * when an earlier non-IVR shared the phone (Aman IVR 3 vs Hub 6).
   */
  if (isIvrCallFilterKey(normalizedLeadType)) {
    const pageFromIvrLeads = (leads: ApiLead[]): SpringPage<ApiLead> => {
      const sorted = [...leads].sort(
        (a, b) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
      );
      // Id-merge only — never pickPrimarySourceRows before IVR filter.
      const countBasis =
        leadsWorkspace === "sales" ? dedupeAdminPoolLeads(sorted) : sorted;
      const filtered = filterIvrCallLeads(countBasis);
      const totalElements = filtered.length;
      const start = Math.max(0, page * size);
      return {
        content: filtered.slice(start, start + size),
        totalElements,
        uniquePrimaryTotal: totalElements,
        totalRowCount: filtered.length,
        totalPages: Math.max(1, Math.ceil(totalElements / Math.max(1, size))),
        number: page,
        size,
      };
    };

    const managerAssigneePoolScope = usesAdminSalesPoolForAssigneeScope(
      viewerRole,
      leadsWorkspace,
      assigneeAliasSet?.length ?? 0,
    );

    if (
      (usesAdminLeadsApi(viewerRole) || managerAssigneePoolScope) &&
      !usesRoleEndpoint
    ) {
      const poolInput = {
        workspace: leadsWorkspace,
        search,
        assignee,
        sort,
        dateFrom,
        dateTo,
        dateField,
        crmMonthWindow,
        verificationStatus: resolvedVerification,
        reinquiry,
        milestoneStage,
        milestoneStageCategory,
        milestoneSubStage,
        leadType: "all" as const,
        assigneeAliasSet,
      };
      // Sales: filter mergeAll matches Hub counts scope (admin/sales omits stages).
      const { leads } =
        leadsWorkspace === "sales"
          ? await fetchAllSalesFilterMergeLeads(poolInput, getCrmAuthHeaders()).catch(() =>
              fetchAllAdminLeads(poolInput, getCrmAuthHeaders()),
            )
          : await fetchAllAdminLeads(poolInput, getCrmAuthHeaders());
      return pageFromIvrLeads(leads);
    }

    // One large page: BFF rebuilds full mergeAll per request — avoid N×500 rebuilds.
    const pageSize = 50_000;
    const all: ApiLead[] = [];
    let totalPages = 1;
    for (let pageNum = 0; pageNum < totalPages; pageNum += 1) {
      const qs = new URLSearchParams();
      qs.set("mergeAll", "1");
      qs.set("leadType", "all");
      qs.set("milestoneScope", "crm");
      qs.set("page", String(pageNum));
      qs.set("size", String(pageSize));
      qs.set("sort", sort);
      if (search.trim()) qs.set("search", search.trim());
      appendAssigneeFilterQuery(qs, assignee, assigneeAliasSet, assigneeUserIds, hubSalesManagerId);
      appendCrmDateFilters(qs, { dateFrom, dateTo, dateField, crmMonthWindow });
      appendWorkspaceMilestoneFilterQuery(
        qs,
        leadsWorkspace,
        milestoneStage,
        milestoneStageCategory,
        milestoneSubStage,
      );
      if (reinquiry.trim()) qs.set("reinquiry", reinquiry.trim());
      if (resolvedVerification) qs.set("verificationStatus", resolvedVerification);
      if (usesRoleEndpoint) qs.set("roleView", leadView);
      appendIvrLeadSourceFilter(qs, normalizedLeadType);
      appendLeadPoolQuery(qs, leadsWorkspace);
      const res = await fetch(`/api/crm/leads?${qs.toString()}`, {
        cache: "no-store",
        credentials: "include",
        headers: getCrmAuthHeaders(),
      });
      if (!res.ok) {
        const text = await res.text();
        if (res.status === 401) throw new Error("Session expired. Please login again.");
        if (res.status === 403) throw new Error("You don't have access to this lead view.");
        throw new Error(text || `HTTP ${res.status}`);
      }
      const pageJson = (await res.json()) as SpringPage<ApiLead>;
      const chunk = Array.isArray(pageJson.content) ? pageJson.content : [];
      all.push(...chunk);
      totalPages = Math.max(1, Number(pageJson.totalPages ?? 1));
      if (chunk.length < pageSize) break;
    }

    let scoped = dedupeAdminPoolLeads(all);
    if (usesClientWorkspaceInboxFilter(leadsWorkspace, normalizedViewerRole)) {
      scoped = filterLeadsForClientWorkspaceInbox(
        scoped,
        leadsWorkspace,
        resolvedVerification,
      );
    }
    return pageFromIvrLeads(scoped);
  }

  /** Walk-in / WhatsApp live on dedicated Hub resources — always use merge filter route. */
  if (isDedicatedFilterLeadType(normalizedLeadType)) {
    const qs = new URLSearchParams();
    qs.set("mergeAll", "1");
    qs.set("leadType", hubLeadTypeForFilterKey(normalizedLeadType));
    qs.set("milestoneScope", "crm");
    qs.set("page", String(page));
    qs.set("size", String(size));
    qs.set("sort", sort);
    if (search.trim()) qs.set("search", search.trim());
    appendAssigneeFilterQuery(qs, assignee, assigneeAliasSet, assigneeUserIds, hubSalesManagerId);
    appendCrmDateFilters(qs, { dateFrom, dateTo, dateField, crmMonthWindow });
    appendWorkspaceMilestoneFilterQuery(
      qs,
      leadsWorkspace,
      milestoneStage,
      milestoneStageCategory,
      milestoneSubStage,
    );
    if (reinquiry.trim()) qs.set("reinquiry", reinquiry.trim());
    if (resolvedVerification) qs.set("verificationStatus", resolvedVerification);
    appendLeadPoolQuery(qs, leadsWorkspace);
    const res = await fetch(`/api/crm/leads?${qs.toString()}`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders(),
    });
    if (!res.ok) {
      const text = await res.text();
      if (res.status === 401) throw new Error("Session expired. Please login again.");
      if (res.status === 403) throw new Error("You don't have access to this lead view.");
      throw new Error(text || `HTTP ${res.status}`);
    }
    const pageJson = (await res.json()) as SpringPage<ApiLead>;
    return {
      ...pageJson,
      content: Array.isArray(pageJson.content) ? pageJson.content : [],
      apiUnavailable: pageJson.apiUnavailable,
      message: pageJson.message,
    };
  }

  if (
    ((normalizedViewerRole === "SALES_MANAGER" || normalizedViewerRole === "MANAGER") ||
      (usesAdminLeadsApi(normalizedViewerRole) && hubSalesManagerId > 0)) &&
    leadView === "combined"
  ) {
    const fetchRoleViewAllPages = async (roleView: "my" | "team"): Promise<ApiLead[]> => {
      // One large page: BFF rebuilds full mergeAll per request — avoid N×500 rebuilds.
      const pageSize = 50_000;
      const all: ApiLead[] = [];
      let totalPages = 1;
      for (let pageNum = 0; pageNum < totalPages; pageNum += 1) {
        const qs = new URLSearchParams();
        qs.set("mergeAll", "1");
        qs.set("page", String(pageNum));
        qs.set("size", String(pageSize));
        qs.set("sort", sort);
        qs.set("leadType", hubLeadTypeForFilterKey(normalizedLeadType));
        qs.set("milestoneScope", "crm");
        qs.set("roleView", roleView);
        if (search.trim()) qs.set("search", search.trim());
        appendAssigneeFilterQuery(qs, assignee, assigneeAliasSet, assigneeUserIds, hubSalesManagerId);
        appendCrmDateFilters(qs, { dateFrom, dateTo, dateField, crmMonthWindow });
        appendWorkspaceMilestoneFilterQuery(
          qs,
          leadsWorkspace,
          milestoneStage,
          milestoneStageCategory,
          milestoneSubStage,
        );
        if (reinquiry.trim()) qs.set("reinquiry", reinquiry.trim());
        if (resolvedVerification) qs.set("verificationStatus", resolvedVerification);
        appendIvrLeadSourceFilter(qs, normalizedLeadType);
        appendLeadPoolQuery(qs, leadsWorkspace);
        const res = await fetch(`/api/crm/leads?${qs.toString()}`, {
          cache: "no-store",
          credentials: "include",
          headers: getCrmAuthHeaders(),
        });
        if (!res.ok) {
          const text = await res.text();
          if (res.status === 401) throw new Error("Session expired. Please login again.");
          if (res.status === 403) throw new Error("You don't have access to this lead view.");
          throw new Error(text || `HTTP ${res.status}`);
        }
        const pageJson = (await res.json()) as SpringPage<ApiLead>;
        const chunk = Array.isArray(pageJson.content) ? pageJson.content : [];
        all.push(...chunk);
        totalPages = Math.max(1, Number(pageJson.totalPages ?? 1));
        if (chunk.length < pageSize) break;
      }
      return all;
    };

    const [myRows, teamRows] = await Promise.all([
      fetchRoleViewAllPages("my"),
      fetchRoleViewAllPages("team"),
    ]);
    const byId = new Map<string, ApiLead>();
    let noIdSeq = 0;
    for (const row of [...myRows, ...teamRows]) {
      const leadIdentifier = leadStableIdentifier(row);
      const key = leadIdentifier || `__noid_${noIdSeq++}`;
      if (!byId.has(key)) byId.set(key, row);
    }
    const merged = [...byId.values()].sort(
      (a, b) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
    );
    /**
     * Hub my-leads ∪ team-leads is the base SM inventory, but Hub can leak another
     * manager's SE (e.g. Razi) into this bucket. Allowlist by managerId + team userIds
     * / exact aliases; keep blank-assignee Fresh. Do NOT use loose name prefix matching.
     */
    const workspaceScoped = filterLeadsToSalesManagerBucket(merged, smBucketScope);
    /**
     * Journey inventory = Hub rows after id-merge (same as SQL / Insights blank→Fresh).
     * Do NOT phone-collapse (`pickMilestoneRepresentativeRows`): that prefers non-blank
     * milestone siblings and drops blank Fresh rows (DB Fresh 23 → UI ~16).
     */
    const fullJourney = workspaceScoped;
    const hasMilestoneToolbarFilter = Boolean(
      milestoneStage.trim() ||
        milestoneStageCategory.trim() ||
        milestoneSubStage.trim(),
    );
    const filteredJourney = hasMilestoneToolbarFilter
      ? fullJourney.filter((lead) =>
          leadMatchesWorkspaceMilestoneFilter(
            lead,
            leadsWorkspace,
            milestoneStage,
            milestoneStageCategory,
            milestoneSubStage,
          ),
        )
      : fullJourney;
    /**
     * Total Leads includes lost-path rows — table must page the same inventory.
     * Excluding lost left ~5 pages at size 100 while Total showed ~1492 (SM).
     * Insight `includeLostPath` and default SM/SE inbox both keep lost in the pager.
     */
    const excludeLostFromTable = false;
    const paged = paginateLeadsForTableInventory(
      filteredJourney,
      page,
      size,
      excludeLostFromTable,
    );
    const summaryTotals = computeJourneySummaryCounts(fullJourney);
    return {
      content: paged.content,
      totalElements: paged.totalElements,
      // Total Leads = full id-merged inventory (incl. lost); pager matches Total.
      uniquePrimaryTotal: fullJourney.length,
      totalRowCount: fullJourney.length,
      totalPages: paged.totalPages,
      number: paged.number,
      size: paged.size,
      // Lead Types tiles (Google/Meta/…) use full journey — never lost-excluded table inventory.
      sourceCounts: computeLeadTypeCountsFromRows(fullJourney),
      summaryTotals,
      milestoneCounts: milestoneCountsFromLeads(fullJourney, leadsWorkspace),
    };
  }

  const managerAssigneePoolScope = usesAdminSalesPoolForAssigneeScope(
    viewerRole,
    leadsWorkspace,
    assigneeAliasSet?.length ?? 0,
  );
  /**
   * SA/SuperAdmin/Admin sales inventory: always filter `mergeAll` (never Hub `/admin/sales`).
   * `/admin/sales` omits walk-in / blank-assignee rows → heatmap Fresh ≫ table after phase click
   * (e.g. card 30/70 vs Total Leads 13). Same pool as Journey Phase Heatmap + SM my∪team.
   */
  const adminTeamScopeUseFilterMerge =
    usesAdminLeadsApi(normalizedViewerRole) && leadsWorkspace === "sales";

  if (
    (usesAdminLeadsApi(viewerRole) || managerAssigneePoolScope) &&
    !usesRoleEndpoint &&
    !isDedicatedFilterLeadType(normalizedLeadType) &&
    !adminTeamScopeUseFilterMerge
  ) {
    const adminGlobalSearchAcrossPools =
      usesAdminLeadsApi(viewerRole) && search.trim().length > 0;
    if (adminGlobalSearchAcrossPools) {
      const primaryWorkspace: CrmWorkspace = leadsWorkspace === "presales" ? "presales" : "sales";
      const secondaryWorkspace: CrmWorkspace =
        primaryWorkspace === "sales" ? "presales" : "sales";
      const poolSearchInput = (workspace: CrmWorkspace) => ({
        search,
        assignee: "",
        sort,
        dateFrom,
        dateTo,
        dateField,
        crmMonthWindow,
        // Both pools: no verified/unverified filter while searching.
        verificationStatus: "",
        reinquiry,
        milestoneStage: "",
        milestoneStageCategory: "",
        milestoneSubStage: "",
        leadType: hubLeadTypeForFilterKey(normalizedLeadType),
      });
      const [primaryAll, secondaryAll] = await Promise.all([
        fetchAllAdminLeads(
          { ...poolSearchInput(primaryWorkspace), workspace: primaryWorkspace },
          getCrmAuthHeaders(),
        ),
        fetchAllAdminLeads(
          { ...poolSearchInput(secondaryWorkspace), workspace: secondaryWorkspace },
          getCrmAuthHeaders(),
        ),
      ]);
      const primarySorted = [...(primaryAll.leads ?? [])].sort(
        (a, b) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
      );
      const secondarySorted = [...(secondaryAll.leads ?? [])].sort(
        (a, b) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
      );

      const primaryPoolLeads = dedupeAdminPoolLeads(primarySorted);
      const secondaryPoolLeads = dedupeAdminPoolLeads(secondarySorted);
      const deduped = new Map<string, ApiLead>();
      let noIdSeq = 0;
      for (const lead of [...primarySorted, ...secondarySorted]) {
        const leadIdentifier = leadStableIdentifier(lead);
        const key = leadIdentifier || `__noid_${noIdSeq++}`;
        if (!deduped.has(key)) deduped.set(key, lead);
      }
      const merged = [...deduped.values()];
      const primaryMerged = pickPrimarySourceRows(merged);
      const salesPoolTotal =
        primaryWorkspace === "sales" ? primaryPoolLeads.length : secondaryPoolLeads.length;
      const presalesPoolTotal =
        primaryWorkspace === "presales" ? primaryPoolLeads.length : secondaryPoolLeads.length;
      const start = Math.max(0, page * size);
      const pageRows = merged.slice(start, start + size);
      return {
        content: pageRows,
        totalElements: merged.length,
        uniquePrimaryTotal: primaryMerged.length,
        totalRowCount: merged.length,
        totalPages: Math.max(1, Math.ceil(merged.length / Math.max(1, size))),
        number: page,
        size,
        sourceCounts: computeLeadTypeCountsFromRows(merged),
        salesSearchTotal: salesPoolTotal,
        presalesSearchTotal: presalesPoolTotal,
      };
    }
    const pageJson = await fetchAdminLeadsPage(
      {
        workspace: leadsWorkspace,
        page,
        size,
        sort,
        search,
        assignee: assigneeAliasSet?.[0]?.trim() || assignee,
        assigneeAliasSet,
        dateFrom,
        dateTo,
        dateField,
        crmMonthWindow,
        verificationStatus: resolvedVerification,
        reinquiry,
        milestoneStage,
        milestoneStageCategory,
        milestoneSubStage,
        leadType: hubLeadTypeForFilterKey(normalizedLeadType),
      },
      getCrmAuthHeaders(),
    );
    return pageJson;
  }

  const qs = new URLSearchParams();
  const excludeLostFromTable =
    !includeLostPath &&
    shouldExcludeLostPathFromTablePagination({
      search,
      dateField,
      dateFrom,
      dateTo,
      crmMonthWindow,
      leadType: normalizedLeadType,
      assignee,
      milestoneStage,
      milestoneStageCategory,
      milestoneSubStage,
      reinquiry,
    });
  /**
   * Always merge when we must drop lost-path before pagination. Thin Hub `/filter`
   * proxy paginates first; client hide-lost then yields short pages (20→11, 100→18).
   */
  const shouldMerge =
    usesRoleEndpoint ||
    leadView === "combined" ||
    normalizedLeadType === "all" ||
    normalizedLeadType === "verified" ||
    excludeLostFromTable ||
    includeLostPath;
  const effectiveDateFrom = dateFrom.trim() || null;
  const effectiveDateTo = dateTo.trim() || null;
  const isNewCrmGlobalSearchMode = search.trim().length > 0;
  qs.set("mergeAll", shouldMerge ? "1" : "0");
  qs.set("page", usesRoleEndpoint ? "0" : String(page));
  qs.set("size", usesRoleEndpoint ? "500" : String(size));
  qs.set("sort", sort);
  qs.set("leadType", hubLeadTypeForFilterKey(normalizedLeadType) || "all");
  qs.set("milestoneScope", "crm");
  if (isNewCrmGlobalSearchMode) qs.set("newCrmGlobalSearch", "true");
  if (search.trim()) qs.set("search", search.trim());
  appendAssigneeFilterQuery(qs, assignee, assigneeAliasSet, assigneeUserIds, hubSalesManagerId);
  appendCrmDateFilters(qs, {
    dateFrom: effectiveDateFrom,
    dateTo: effectiveDateTo,
    dateField,
    crmMonthWindow,
  });
  appendWorkspaceMilestoneFilterQuery(
    qs,
    leadsWorkspace,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
  );
  if (reinquiry.trim()) qs.set("reinquiry", reinquiry.trim());
  if (resolvedVerification) qs.set("verificationStatus", resolvedVerification);
  if (usesRoleEndpoint) qs.set("roleView", leadView);
  appendIvrLeadSourceFilter(qs, normalizedLeadType);
  appendLeadPoolQuery(qs, leadsWorkspace);
  if (excludeLostFromTable) {
    qs.set("excludeLostPath", "1");
  }

  const res = await fetch(
    `/api/crm/leads?${qs.toString()}`,
    { cache: "no-store", credentials: "include", headers: getCrmAuthHeaders() }
  );
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 401) {
      throw new Error("Session expired. Please login again.");
    }
    if (res.status === 403) {
      throw new Error("You don't have access to this lead view.");
    }
    throw new Error(text || `HTTP ${res.status}`);
  }
  const pageJson = (await res.json()) as SpringPage<ApiLead>;
  const pageContent = Array.isArray(pageJson.content) ? pageJson.content : [];
  /**
   * Safety net: if Hub/proxy ignored excludeLostPath, rebuilding from a large
   * merge page avoids paginate-then-hide short pages.
   */
  if (
    excludeLostFromTable &&
    pageContent.some((lead) => isLostPathLead(lead))
  ) {
    const fullQs = new URLSearchParams(qs);
    fullQs.set("mergeAll", "1");
    fullQs.set("page", "0");
    fullQs.set("size", "50000");
    fullQs.set("excludeLostPath", "1");
    const fullRes = await fetch(`/api/crm/leads?${fullQs.toString()}`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders(),
    });
    if (fullRes.ok) {
      const fullJson = (await fullRes.json()) as SpringPage<ApiLead>;
      const inventory = Array.isArray(fullJson.content) ? fullJson.content : [];
      const paged = paginateLeadsForTableInventory(inventory, page, size, true);
      return {
        ...fullJson,
        ...paged,
        summaryTotals: fullJson.summaryTotals ?? pageJson.summaryTotals,
        sourceCounts: fullJson.sourceCounts ?? pageJson.sourceCounts,
        milestoneCounts: fullJson.milestoneCounts ?? pageJson.milestoneCounts,
      };
    }
  }
  return {
    ...pageJson,
    content: pageContent,
  };
}

async function fetchFilterOptions(
  leadView: "default" | "my" | "team" | "combined" = "default",
  viewerRole = "",
): Promise<{
  assignees: string[];
  stages: string[];
  categories: string[];
  subStages: string[];
}> {
  const leadsQs = new URLSearchParams({
    mergeAll: "1",
    milestoneScope: "crm",
    page: "0",
    size: "250",
    sort: "updatedAt,desc",
  });
  setEffectiveNewCrmStartDate(leadsQs, "");
  if (leadView === "my" || leadView === "team") {
    leadsQs.set("roleView", leadView);
  }
  // "combined" uses merged filter without roleView (same as default)
  const pipelineRole = crmPipelineRoleParam(normalizeRole(viewerRole));
  const subStatusQs = new URLSearchParams({ resource: "sub-status" });
  if (pipelineRole) subStatusQs.set("role", pipelineRole);

  const [leadsRes, subRes] = await Promise.all([
    fetch(`/api/crm/leads?${leadsQs.toString()}`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders(),
    }),
    fetch(`/api/milestone-count?${subStatusQs.toString()}`, {
      cache: "no-store",
      credentials: "include",
      headers: getCrmAuthHeaders(),
    }),
  ]);

  const assignees = new Set<string>();
  if (leadsRes.ok) {
    const leads = (await leadsRes.json()) as SpringPage<ApiLead>;
    for (const lead of leads.content ?? []) {
      const t = crmLeadAssigneeLabel(lead);
      if (t) assignees.add(t);
    }
  }

  const stages = new Set<string>();
  const categories = new Set<string>();
  const subStages = new Set<string>();
  if (subRes.ok) {
    const data = (await subRes.json()) as SubStatusResp;
    for (const m of data.mappings ?? []) {
      const s = (m.stage ?? "").trim();
      const c = (m.stageCategory ?? "").trim();
      const sub = (m.subStageName ?? "").trim();
      if (s) stages.add(s);
      if (c) categories.add(c);
      if (sub) subStages.add(sub);
    }
  }

  return {
    assignees: [...assignees].sort((a, b) => a.localeCompare(b)),
    stages: [...stages].sort((a, b) => a.localeCompare(b)),
    categories: [...categories].sort((a, b) => a.localeCompare(b)),
    subStages: [...subStages].sort((a, b) => a.localeCompare(b)),
  };
}

function toAssignmentLeadType(leadType: string): string {
  return crmLeadTypeToAssignmentLabel(leadType);
}

function deleteBucketForRow(row: LeadRowModel): string {
  return deleteApiLeadTypeForRow(row.leadType, row.leadSource);
}

function groupRowsByLeadType(rows: LeadRowModel[]): Map<string, LeadRowModel[]> {
  const grouped = new Map<string, LeadRowModel[]>();
  for (const row of rows) {
    const list = grouped.get(row.leadType) ?? [];
    list.push(row);
    grouped.set(row.leadType, list);
  }
  return grouped;
}

function mergeBulkAssignPreviewResults(
  results: Array<Record<string, unknown>>,
): Record<string, unknown> {
  const byUser = new Map<string, Record<string, unknown>>();
  let allSuccess = true;
  let firstErrorMessage = "";

  for (const res of results) {
    if (res.success === false) {
      allSuccess = false;
      if (!firstErrorMessage && typeof res.message === "string") {
        firstErrorMessage = res.message;
      }
    }
    const distribution = Array.isArray(res.distribution) ? res.distribution : [];
    for (const item of distribution as Array<Record<string, unknown>>) {
      const key = String(item.userId ?? item.assigneeName ?? byUser.size);
      const prev = byUser.get(key);
      if (prev) {
        prev.leadCount = Number(prev.leadCount ?? 0) + Number(item.leadCount ?? 0);
      } else {
        byUser.set(key, { ...item });
      }
    }
  }

  return {
    success: allSuccess,
    message: firstErrorMessage || undefined,
    distribution: [...byUser.values()],
  };
}

function toAdminBulkDeletePath(leadType: string): string {
  if (leadType === "formlead") return "bulk-delete-formleads";
  if (leadType === "glead") return "bulk-delete-gleads";
  if (leadType === "mlead") return "bulk-delete-mleads";
  if (leadType === "addlead") return "bulk-delete-addleads";
  if (leadType === "quikrlead") return "bulk-delete-quikrleads";
  if (isIvrLeadTypeKey(leadType)) return "bulk-delete-ivrleads";
  if (leadType === "walkinlead") return "bulk-delete-walkinleads";
  if (leadType === "whatsapplead") return "bulk-delete-whatsappleads";
  return "bulk-delete-websiteleads";
}

function toAdminDeleteAllPath(leadType: string): string {
  if (leadType === "formlead") return "delete-all-formleads";
  if (leadType === "glead") return "delete-all-gleads";
  if (leadType === "mlead") return "delete-all-mleads";
  if (leadType === "addlead") return "delete-all-addleads";
  if (leadType === "quikrlead") return "delete-all-quikrleads";
  if (isIvrLeadTypeKey(leadType)) return "delete-all-ivrleads";
  if (leadType === "walkinlead") return "delete-all-walkinleads";
  if (leadType === "whatsapplead") return "delete-all-whatsappleads";
  return "delete-all-websiteleads";
}

function formatRoleForDeleteNotice(role: string): string {
  const normalized = normalizeRole(role);
  if (normalized === "SUPER_ADMIN") return "SuperAdmin";
  if (normalized === "SALES_ADMIN") return "SalesAdmin";
  if (!normalized) return "User";
  return normalized
    .split("_")
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(" ");
}

function deleteNoticeText(role: string, scope = "Delete All"): string {
  const actor = formatRoleForDeleteNotice(role);
  const time = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });
  return `${scope} done by ${actor} at ${time}`;
}

async function deleteLeadRowsByType(leadType: string, ids: Array<number | string>) {
  if (isIvrLeadTypeKey(leadType)) {
    return deleteIvrLeads(ids);
  }
  const numericIds = ids
    .map((id) => (typeof id === "number" ? id : Number(id)))
    .filter((id) => Number.isInteger(id) && id > 0);
  const res = await fetch(`/api/admin/${toAdminBulkDeletePath(leadType)}`, {
    method: "DELETE",
    credentials: "include",
    headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ ids: numericIds }),
  });
  const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.ok && body.success !== false) {
    return body;
  }
  // Fallback for unstable bulk-delete backend endpoints (observed on addlead in production):
  // retry selected IDs one-by-one through the proven lead DELETE route.
  if (numericIds.length > 0) {
    const failedIds: number[] = [];
    await Promise.all(
      numericIds.map(async (id) => {
        const single = await fetch(`/api/crm/lead/${leadType}/${id}`, {
          method: "DELETE",
          credentials: "include",
          headers: getCrmAuthHeaders(),
          cache: "no-store",
        });
        if (!single.ok) failedIds.push(id);
      }),
    );
    if (failedIds.length === 0) {
      return {
        success: true,
        message:
          "Bulk delete endpoint failed; deleted selected leads using safe fallback.",
      } as Record<string, unknown>;
    }
    throw new Error(
      typeof body.message === "string"
        ? body.message
        : `Delete failed for lead IDs: ${failedIds.join(", ")}.`,
    );
  }
  throw new Error(typeof body.message === "string" ? body.message : "Delete failed");
}

export default function LeadsDataSection({
  search,
  leadType,
  sort,
  assignee,
  dateFrom,
  dateTo,
  dateField,
  milestoneStage,
  milestoneStageCategory,
  milestoneSubStage,
  reinquiry,
  leadView = "default",
  currentUserName = "",
  currentUserAliases = [],
  currentUserId = 0,
  managerTeamNamesFromHeader = [],
  authRole: authRoleProp,
  verificationStatus: verificationStatusFromHeader = "",
  crmMonthWindow: crmMonthWindowProp = "",
  leadsWorkspace = "sales",
  onPresalesSummaryClear,
  presalesTeamExecutivesOnly = false,
  presalesTeamExecDisplayNames = [],
  onLeadTypeChange,
  onSortChange,
  onAssigneeChange,
  onDateFromChange,
  onDateToChange,
  onDateFieldChange,
  onMilestoneStageChange,
  onMilestoneStageCategoryChange,
  onMilestoneSubStageChange,
  onReinquiryChange,
  onHeatmapAssigneeSync,
  onHeatmapAssigneeScopeSync,
  onHeatmapSummarySync,
  onAdminMilestoneCountsSync,
  onAdminPresalesSummarySync,
  onInsightTableModeChange,
  superAdminPresalesAssigneeNames,
  onResetAll,
  onClearSearch,
  highlightLeadIdentifier,
  onHighlightConsumed,
}: Props) {
  const persistedView = readLeadsViewPersistedState();
  const [page, setPage] = useState(
    Number.isFinite(Number(persistedView.page)) ? Math.max(0, Number(persistedView.page)) : 0,
  );
  const [size, setSize] = useState(
    Number.isFinite(Number(persistedView.size)) && Number(persistedView.size) > 0
      ? Number(persistedView.size)
      : 20,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SpringPage<ApiLead> | null>(null);
  const [lastRefreshTime, setLastRefreshTime] = useState<Date | null>(null);
  const [stageOrder, setStageOrder] = useState<string[]>([]);
  const [debouncedSearch, setDebouncedSearch] = useState(search);
  const [assigneeOptions, setAssigneeOptions] = useState<string[]>([]);
  const [pipelineNested, setPipelineNested] = useState<CrmNestedStage[]>([]);
  const [leadTypeCounts, setLeadTypeCounts] = useState<Record<string, number>>({});
  const [leadTypeCountsPrimary, setLeadTypeCountsPrimary] = useState<LeadSourceCounts | null>(
    null,
  );
  const [leadTypeCountsAllRows, setLeadTypeCountsAllRows] = useState<LeadSourceCounts | null>(
    null,
  );
  const [visibleFilteredTotal, setVisibleFilteredTotal] = useState<number | null>(null);
  const [adminPoolDisplayTotals, setAdminPoolDisplayTotals] = useState<{
    uniquePrimary: number;
    totalRows: number;
  } | null>(null);
  const [superAdminSearchPoolTotals, setSuperAdminSearchPoolTotals] = useState<{
    sales: number;
    presales: number;
  } | null>(null);
  const [crossPoolLeadTypeCounts, setCrossPoolLeadTypeCounts] =
    useState<CrossPoolLeadTypeCounts | null>(null);
  /** Admin + milestone toolbar filter: full pool scanned client-side (RDS `milestone_stage`). */
  const [adminMilestoneTableLeads, setAdminMilestoneTableLeads] = useState<ApiLead[] | null>(
    null,
  );
  /** Full primary-source pool for insight tiles (overdue, lost segment, etc.) — same source as tile counts. */
  const [insightTablePoolLeads, setInsightTablePoolLeads] = useState<ApiLead[] | null>(null);
  const [insightPoolRefreshNonce, setInsightPoolRefreshNonce] = useState(0);
  const [insightTableMode, setInsightTableMode] = useState<InsightTableMode>(() => {
    const mode = persistedView.insightTableMode;
    return (mode as InsightTableMode | null | undefined) ?? null;
  });
  const onHeatmapSummarySyncRef = useRef(onHeatmapSummarySync);
  onHeatmapSummarySyncRef.current = onHeatmapSummarySync;
  const onAdminMilestoneCountsSyncRef = useRef(onAdminMilestoneCountsSync);
  onAdminMilestoneCountsSyncRef.current = onAdminMilestoneCountsSync;
  const onAdminPresalesSummarySyncRef = useRef(onAdminPresalesSummarySync);
  onAdminPresalesSummarySyncRef.current = onAdminPresalesSummarySync;
  const lastHeatmapSummaryKeyRef = useRef("");
  const lastAssigneeScopeKeyRef = useRef("");
  const lastAdminMilestoneCountsKeyRef = useRef("");

  useEffect(() => {
    onInsightTableModeChange?.(insightTableMode);
  }, [insightTableMode, onInsightTableModeChange]);

  useEffect(() => {
    const onSeFollowUpStart = (event: Event) => {
      const detail = (event as CustomEvent<SeFollowUpStartDetail>).detail;
      const mode: InsightTableMode =
        detail?.scope === "todayPending" ? "followUpTodayPending" : "followUpToday";
      setInsightTableMode(mode);
      setPage(0);
      window.requestAnimationFrame(() => {
        document.getElementById("crm-se-followup-table-anchor")?.scrollIntoView({
          behavior: "smooth",
          block: "start",
        });
      });
    };
    window.addEventListener(CRM_SE_FOLLOWUP_START_EVENT, onSeFollowUpStart);
    return () => window.removeEventListener(CRM_SE_FOLLOWUP_START_EVENT, onSeFollowUpStart);
  }, []);
  const [viewerRole, setViewerRole] = useState(() =>
    typeof window === "undefined"
      ? ""
      : normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? ""),
  );
  const [salesAdminFilter, setSalesAdminFilter] = useState(
    persistedView.salesAdminFilter ?? "",
  );
  const [salesManagerFilter, setSalesManagerFilter] = useState(
    persistedView.salesManagerFilter ?? "",
  );
  const [salesExecFilter, setSalesExecFilter] = useState(
    persistedView.salesExecFilter ?? "",
  );
  const [presalesManagerFilter, setPresalesManagerFilter] = useState(
    persistedView.presalesManagerFilter ?? "",
  );
  const [presalesExecFilter, setPresalesExecFilter] = useState(
    persistedView.presalesExecFilter ?? "",
  );
  const [salesAdmins, setSalesAdmins] = useState<HierarchyUser[]>([]);
  const [salesManagers, setSalesManagers] = useState<HierarchyUser[]>([]);
  const [salesExecs, setSalesExecs] = useState<HierarchyUser[]>([]);
  /** Extra execs for selected SM from `/api/sales-executive/all` (authoritative managerId). */
  const [salesManagerTeamExecs, setSalesManagerTeamExecs] = useState<HierarchyUser[]>([]);
  const [presalesManagers, setPresalesManagers] = useState<HierarchyUser[]>([]);
  const [presalesExecs, setPresalesExecs] = useState<HierarchyUser[]>([]);
  const [selectedRowIds, setSelectedRowIds] = useState<string[]>([]);
  /** Keep selected row models across pages so Assign/Delete/count stay correct. */
  const selectedRowsByIdRef = useRef<Map<string, LeadRowModel>>(new Map());
  const [assigneeUsers, setAssigneeUsers] = useState<AssigneeUser[]>([]);
  const [assignmentMode, setAssignmentMode] = useState<AssignmentMode>("AUTO");
  const [assigneeRoleFilter, setAssigneeRoleFilter] = useState<string>("ALL");
  const [selectedAssigneeIds, setSelectedAssigneeIds] = useState<number[]>([]);
  const [manualPercentages, setManualPercentages] = useState<Record<number, number>>({});
  const [previewResult, setPreviewResult] = useState<Record<string, unknown> | null>(null);
  const [assignmentError, setAssignmentError] = useState<string>("");
  const [showAssignModal, setShowAssignModal] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [recoveryRows, setRecoveryRows] = useState<LeadRowModel[]>([]);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoverySummaryCount, setRecoverySummaryCount] = useState<number | undefined>(undefined);
  const [recoverySummaryLoading, setRecoverySummaryLoading] = useState(false);
  const [includeGhostAssignees] = useState(true);
  const [recoveryPoolError, setRecoveryPoolError] = useState<string | null>(null);
  const [deleteModalType, setDeleteModalType] = useState<"row" | "selected" | "all" | null>(null);
  const [deleteRowCandidate, setDeleteRowCandidate] = useState<LeadRowModel | null>(null);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [isPreviewLoading, setIsPreviewLoading] = useState(false);
  const [isExecuteLoading, setIsExecuteLoading] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [currentRole, setCurrentRole] = useState(() =>
    typeof window === "undefined"
      ? ""
      : normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? ""),
  );
  const [rowAssignModalOpen, setRowAssignModalOpen] = useState(false);
  const [rowAssignLead, setRowAssignLead] = useState<RowAssignLead | null>(null);
  const [rowAssignUsers, setRowAssignUsers] = useState<AssigneeUser[]>([]);
  const [rowAssignUserId, setRowAssignUserId] = useState<number | null>(null);
  const [rowAssignLoadingUsers, setRowAssignLoadingUsers] = useState(false);
  const [rowAssignSubmitting, setRowAssignSubmitting] = useState(false);
  const [rowAssignError, setRowAssignError] = useState("");
  const [rowReassignReason, setRowReassignReason] = useState("");
  const [bulkReassignReason, setBulkReassignReason] = useState("");
  const { notifySuccess, notifyError, notifyInfo } = useGlobalNotifier();
  const { confirmNotifyCustomer, notifyModal } = useAssignNotifyCustomerPrompt();
  const [managerTeamNames, setManagerTeamNames] = useState<string[]>([]);
  const [relativeTime, setRelativeTime] = useState<string>("Never");
  const [isMinimized, setIsMinimized] = useState(false);
  const lastActivityRef = useRef<number>(Date.now());
  const isFirstMountRef = useRef(true);

  const formatRelativeTime = useCallback((date: Date | null): string => {
    if (!date) return "Never";
    const now = new Date();
    const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

    if (diffInSeconds < 5) return "just now";
    if (diffInSeconds < 60) return `${diffInSeconds} seconds ago`;

    const diffInMinutes = Math.floor(diffInSeconds / 60);
    if (diffInMinutes === 1) return "1 minute ago";
    if (diffInMinutes < 60) return `${diffInMinutes} minutes ago`;

    const diffInHours = Math.floor(diffInMinutes / 60);
    if (diffInHours === 1) return "1 hour ago";
    if (diffInHours < 24) return `${diffInHours} hours ago`;

    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays === 1) return "Yesterday";
    return `${diffInDays} days ago`;
  }, []);

  useEffect(() => {
    const update = () => setRelativeTime(formatRelativeTime(lastRefreshTime));
    update();
    const timer = setInterval(update, 10000); 
    
    const activityTimer = setInterval(() => {
      if (!isMinimized && Date.now() - lastActivityRef.current > 5000) {
        setIsMinimized(true);
      }
    }, 1000);

    return () => {
      clearInterval(timer);
      clearInterval(activityTimer);
    };
  }, [lastRefreshTime, formatRelativeTime, isMinimized]);

  const handleActivity = useCallback(() => {
    lastActivityRef.current = Date.now();
    if (isMinimized) setIsMinimized(false);
  }, [isMinimized]);

  const handleResetAll = useCallback(() => {
    setPage(0);
    setSize(20);
    setInsightTableMode(null);
    setSalesAdminFilter("");
    setSalesManagerFilter("");
    setSalesExecFilter("");
    setPresalesManagerFilter("");
    setPresalesExecFilter("");
    onResetAll?.();
  }, [onResetAll]);

  useEffect(() => {
    if (leadsWorkspace === "sales") {
      if (presalesManagerFilter) setPresalesManagerFilter("");
      if (presalesExecFilter) setPresalesExecFilter("");
      if (reinquiry) onReinquiryChange("");
      return;
    }
    if (salesAdminFilter) setSalesAdminFilter("");
    if (salesManagerFilter) setSalesManagerFilter("");
    if (salesExecFilter) setSalesExecFilter("");
    if (assignee) onAssigneeChange("");
  }, [
    leadsWorkspace,
    presalesManagerFilter,
    presalesExecFilter,
    reinquiry,
    salesAdminFilter,
    salesManagerFilter,
    salesExecFilter,
    assignee,
    onAssigneeChange,
    onReinquiryChange,
  ]);

  const loadAssignableUsers = useCallback(async () => {
    const roleKey = normalizeRole(currentRole);
    try {
      if (canLoadAllUsers(roleKey)) {
        const rows = await adminPanelApi.listAllUsers();
        const eligibleRoles = new Set([
          "SALES_EXECUTIVE",
          "SALES_MANAGER",
          "PRESALES_MANAGER",
          "PRESALES_EXECUTIVE",
        ]);
        const mapped = dedupeAssigneeUsers(
          rows
            .filter((row) => {
              const role = normalizeRole(String(row.role ?? ""));
              if (!eligibleRoles.has(role)) return false;
              if (isExecutiveAssigneeRole(role)) {
                return isUserActive(row as { active?: boolean; isActive?: boolean });
              }
              return true;
            })
            .map((row) =>
              mapRowToAssigneeUser(row as Record<string, unknown>, String(row.role ?? "")),
            )
            .filter((u): u is AssigneeUser => Boolean(u)),
        );
        setAssigneeUsers(mapped);
        return mapped;
      }

      if (roleKey === "SALES_ADMIN" || roleKey === "ADMIN") {
        const roles = [
          "SALES_EXECUTIVE",
          "SALES_MANAGER",
          "PRESALES_MANAGER",
          "PRESALES_EXECUTIVE",
        ];
        const mapped = dedupeAssigneeUsers(
          (await Promise.all(roles.map((r) => fetchAssigneesByRoleQuery(r)))).flat(),
        );
        setAssigneeUsers(mapped);
        return mapped;
      }

      if (roleKey === "SALES_MANAGER" || roleKey === "MANAGER") {
        const mapped = await fetchManagerSalesExecutivesForAssign(currentUserId);
        setAssigneeUsers(mapped);
        return mapped;
      }

      if (roleKey === "PRESALES_MANAGER") {
        let mapped = await fetchAssigneesByRoleQuery("PRESALES_EXECUTIVE");
        if (mapped.length === 0) {
          mapped = await fetchAssigneesByRoleQuery("PRE_SALES");
        }
        setAssigneeUsers(mapped);
        return mapped;
      }

      setAssigneeUsers([]);
      return [];
    } catch {
      setAssigneeUsers([]);
      return [];
    }
  }, [currentRole, currentUserId]);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedSearch(search), 350);
    return () => window.clearTimeout(t);
  }, [search]);

  useEffect(() => {
    const role = window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "";
    setViewerRole(normalizeRole(role));
  }, []);

  useEffect(() => {
    if (isFirstMountRef.current) {
      isFirstMountRef.current = false;
      return;
    }
    setPage(0);
  }, [
    assignee,
    dateFrom,
    dateTo,
    leadType,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    sort,
    debouncedSearch,
    verificationStatusFromHeader,
    crmMonthWindowProp,
    presalesTeamExecutivesOnly,
  ]);

  useEffect(() => {
    setPage(0);
  }, [size]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setCurrentRole(normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY)));
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (currentRole !== "SALES_MANAGER" || !currentUserId) {
      setManagerTeamNames([]);
      return;
    }
    const token = readStoredCrmToken();
    if (!token) {
      setManagerTeamNames([]);
      return;
    }
    void (async () => {
      try {
        const [users, legacyRes] = await Promise.all([
          fetchSalesExecutivesForManager(token),
          fetch(`/api/sales-executive/all`, {
            cache: "no-store",
            credentials: "include",
            headers: getCrmAuthHeaders({ Accept: "application/json" }),
          }),
        ]);
        if (cancelled) return;
        const names = new Set<string>();
        for (const u of users) {
          const n = hierarchyUserDisplayName(u as HierarchyUser);
          if (n) names.add(n);
        }
        if (legacyRes.ok) {
          const j = (await legacyRes.json().catch(() => [])) as unknown;
          const raw = Array.isArray(j)
            ? j
            : j && typeof j === "object" && Array.isArray((j as { data?: unknown }).data)
              ? ((j as { data: unknown[] }).data ?? [])
              : [];
          for (const row of raw) {
            if (!row || typeof row !== "object") continue;
            const rec = row as Record<string, unknown>;
            if (Number(rec.managerId ?? 0) !== Number(currentUserId)) continue;
            const n = hierarchyUserDisplayName(normalizeLegacyHierarchyUser(rec));
            if (n) names.add(n);
          }
        }
        setManagerTeamNames([...names]);
      } catch {
        if (!cancelled) setManagerTeamNames([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUserId]);


  useEffect(() => {
    if (currentRole === "SALES_MANAGER" || currentRole === "MANAGER") {
      setAssigneeRoleFilter("SALES_EXECUTIVE");
    } else if (currentRole === "PRESALES_MANAGER") {
      setAssigneeRoleFilter("PRESALES_EXECUTIVE");
    } else if (
      currentRole === "SUPER_ADMIN" ||
      currentRole === "ADMIN" ||
      currentRole === "SALES_ADMIN"
    ) {
      setAssigneeRoleFilter("ALL");
    }
  }, [currentRole]);

  useEffect(() => {
    let cancelled = false;
    void loadAssignableUsers()
      .then(() => {
        if (cancelled) return;
      })
      .catch(() => {
        if (!cancelled) setAssigneeUsers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [loadAssignableUsers]);

  const clearSelection = useCallback(() => {
    setSelectedRowIds([]);
    selectedRowsByIdRef.current.clear();
    setShowAssignModal(false);
    setDeleteModalType(null);
    setDeleteRowCandidate(null);
    setDeleteConfirmText("");
    setSelectedAssigneeIds([]);
    setManualPercentages({});
    setPreviewResult(null);
    setAssignmentError("");
    setRowAssignModalOpen(false);
    setRowAssignLead(null);
    setRowAssignUserId(null);
    setRowAssignError("");
    setRowReassignReason("");
    setBulkReassignReason("");
  }, []);

  const loadRowAssignUsers = useCallback(async () => {
    setRowAssignLoadingUsers(true);
    setRowAssignError("");
    try {
      const roleKey = normalizeRole(currentRole);
      if (roleKey === "SALES_MANAGER" || roleKey === "MANAGER") {
        const scoped = await fetchManagerSalesExecutivesForAssign(currentUserId);
        setRowAssignUsers(scoped);
        if (rowAssignUserId && !scoped.some((u) => u.userId === rowAssignUserId)) {
          setRowAssignUserId(null);
          setRowAssignError("Selected assignee is inactive now. Please choose another active user.");
        }
        return;
      }
      if (roleKey === "PRESALES_MANAGER") {
        let scoped = await fetchAssigneesByRoleQuery("PRESALES_EXECUTIVE");
        if (scoped.length === 0) scoped = await fetchAssigneesByRoleQuery("PRE_SALES");
        setRowAssignUsers(scoped);
        if (rowAssignUserId && !scoped.some((u) => u.userId === rowAssignUserId)) {
          setRowAssignUserId(null);
          setRowAssignError("Selected assignee is inactive now. Please choose another active user.");
        }
        return;
      }

      const roles = ["SALES_EXECUTIVE", "PRESALES_MANAGER", "PRESALES_EXECUTIVE", "PRE_SALES"];
      const responses = await Promise.all(
        roles.map((role) =>
          fetch(`${getAuthApiBaseUrl()}/api/auth/users-by-role?role=${encodeURIComponent(role)}`, {
            headers: getCrmAuthHeaders(),
            credentials: "include",
            cache: "no-store",
          }).then(async (res) => {
            if (!res.ok) return [];
            const data = (await res.json().catch(() => [])) as unknown;
            return Array.isArray(data) ? data : [];
          })
        )
      );
      const merged = responses.flat();
      const mapped = merged
        .map((row) => {
          const item = row as Record<string, unknown>;
          const active =
            item.active === undefined && item.isActive === undefined
              ? true
              : Boolean(item.active ?? item.isActive);
          return {
            userId: Number(item.id ?? 0),
            name: String(item.fullName ?? item.name ?? item.username ?? `User ${item.id}`),
            role: normalizeRole(item.role),
            active,
          };
        })
        .filter((row) => row.userId > 0 && row.active);
      const unique = Array.from(new Map(mapped.map((u) => [u.userId, u])).values());
      setRowAssignUsers(unique.map(({ userId, name, role }) => ({ userId, name, role })));
      if (rowAssignUserId && !unique.some((u) => u.userId === rowAssignUserId)) {
        setRowAssignUserId(null);
        setRowAssignError("Selected assignee is inactive now. Please choose another active user.");
      }
    } catch {
      setRowAssignUsers([]);
      setRowAssignError("Failed to load assignee list.");
    } finally {
      setRowAssignLoadingUsers(false);
    }
  }, [currentRole, currentUserId, rowAssignUserId]);

  useEffect(() => {
    const onStatusChanged = () => {
      void loadAssignableUsers().catch(() => setAssigneeUsers([]));
      if (rowAssignModalOpen) {
        void loadRowAssignUsers();
      }
    };
    window.addEventListener("crm:sales-executive-status-changed", onStatusChanged as EventListener);
    return () => {
      window.removeEventListener("crm:sales-executive-status-changed", onStatusChanged as EventListener);
    };
  }, [loadAssignableUsers, loadRowAssignUsers, rowAssignModalOpen]);

  useEffect(() => {
    clearSelection();
  }, [clearSelection, leadType, page, size, debouncedSearch, assignee, dateFrom, dateTo, dateField, milestoneStage, milestoneStageCategory, milestoneSubStage]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (rowAssignModalOpen) {
        setRowAssignModalOpen(false);
        setRowAssignLead(null);
      }
      if (showAssignModal) {
        setShowAssignModal(false);
      }
      if (deleteModalType) {
        setDeleteModalType(null);
        setDeleteRowCandidate(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [deleteModalType, rowAssignModalOpen, showAssignModal]);

  useEffect(() => {
    let cancelled = false;
    const auth = getCrmAuthHeaders();
    const authBase = getAuthApiBaseUrl();
    const rolesToFetch = getAllowedRoleQueries(currentRole);
    if (rolesToFetch.length === 0) {
      setSalesAdmins([]);
      setSalesManagers([]);
      setSalesExecs([]);
      setPresalesManagers([]);
      setPresalesExecs([]);
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        const pairs = await Promise.all(
          rolesToFetch.map(async (roleName) => {
            try {
              const res = await fetch(
                `${authBase}/api/auth/users-by-role?role=${encodeURIComponent(roleName)}`,
                { cache: "no-store", headers: auth, credentials: "include" },
              );
              if (res.status === 403) {
                console.warn(`[RBAC] users-by-role 403 role=${roleName}, viewerRole=${currentRole}`);
                return [roleName, [] as HierarchyUser[]] as const;
              }
              if (!res.ok) {
                console.warn(`[RBAC] users-by-role failed role=${roleName}, status=${res.status}`);
                return [roleName, [] as HierarchyUser[]] as const;
              }
              const j = (await res.json().catch(() => [])) as unknown;
              const rows = Array.isArray(j) ? (j as HierarchyUser[]) : [];
              return [roleName, rows] as const;
            } catch (err) {
              console.warn(`[RBAC] users-by-role request failed role=${roleName}`, err);
              return [roleName, [] as HierarchyUser[]] as const;
            }
          }),
        );
        if (cancelled) return;

        let mergedSalesExecs: HierarchyUser[] = [];
        const includeInactiveExecs = includeInactiveExecutivesInHierarchyFilters(currentRole);
        if (isHierarchyAdminRole(currentRole)) {
          mergedSalesExecs = await fetchMergedSalesExecutivesForFilters(
            auth,
            includeInactiveExecs,
          );
        }

        const byRole = new Map<string, HierarchyUser[]>(pairs);
        const coerceList = (rows: HierarchyUser[]) =>
          rows.map((u) => coerceHierarchyUser(u as HierarchyUser));
        const saJ = coerceList(byRole.get("SALES_ADMIN") ?? []);
        const smJ = coerceList(byRole.get("SALES_MANAGER") ?? []);
        const seJ = coerceList(byRole.get("SALES_EXECUTIVE") ?? []);
        const pmJ = coerceList(byRole.get("PRESALES_MANAGER") ?? []);
        const peJ = coerceList(byRole.get("PRESALES_EXECUTIVE") ?? []);
        const preJ = coerceList(byRole.get("PRE_SALES") ?? []);

        const salesExecList =
          mergedSalesExecs.length > 0
            ? mergedSalesExecs
            : seJ;

        setSalesAdmins(saJ.filter((u) => isUserActive(u)));
        setSalesManagers(smJ);
        setSalesExecs(
          includeInactiveExecs
            ? salesExecList.filter((u) => Number(u.id ?? 0) > 0)
            : salesExecList.filter((u) => Number(u.id ?? 0) > 0 && isUserActive(u)),
        );
        setPresalesManagers(pmJ);
        const mergedPresalesExecs = [...peJ, ...preJ];
        const dedupedPresalesExecs = Array.from(
          new Map(mergedPresalesExecs.map((u) => [u.id, u])).values(),
        );
        setPresalesExecs(
          includeInactiveExecs
            ? dedupedPresalesExecs
            : dedupedPresalesExecs.filter((u) => isUserActive(u)),
        );
      } catch {
        if (cancelled) return;
        setSalesAdmins([]);
        setSalesManagers([]);
        setSalesExecs([]);
        setPresalesManagers([]);
        setPresalesExecs([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currentRole]);

  useEffect(() => {
    let cancelled = false;
    if (currentRole !== "PRESALES_MANAGER") return;
    const auth = getCrmAuthHeaders();
    const authBase = getAuthApiBaseUrl();
    void fetch(`${authBase}/api/auth/users-by-role?role=PRESALES_EXECUTIVE`, {
      cache: "no-store",
      headers: auth,
      credentials: "include",
    })
      .then(async (pe) => {
        const parse = async (r: Response): Promise<HierarchyUser[]> => {
          if (!r.ok) return [];
          const j = (await r.json().catch(() => [])) as unknown;
          return Array.isArray(j) ? (j as HierarchyUser[]) : [];
        };
        const peJ = await parse(pe);
        let rows = peJ;
        if (rows.length === 0) {
          // Backend may block PRE_SALES role query for manager; try admin fallbacks.
          const [adminPe, adminPre, preSalesRes] = await Promise.all([
            fetch("/api/admin/users-by-role?role=PRESALES_EXECUTIVE", {
              cache: "no-store",
              headers: auth,
              credentials: "include",
            }).catch(() => null),
            fetch("/api/admin/users-by-role?role=PRE_SALES", {
              cache: "no-store",
              headers: auth,
              credentials: "include",
            }).catch(() => null),
            fetch("/api/admin/pre-sales", {
              cache: "no-store",
              headers: auth,
              credentials: "include",
            }).catch(() => null),
          ]);
          const adminRows = [
            ...(adminPe ? await parse(adminPe) : []),
            ...(adminPre ? await parse(adminPre) : []),
            ...(preSalesRes ? await parse(preSalesRes) : []),
          ];
          rows = adminRows;
        }
        if (cancelled) return;
        const mergedPresalesExecs = rows.filter((u) => {
          if (u.active === false) return false;
          if (normalizeRole(String(u.role ?? "")) !== "PRESALES_EXECUTIVE") return false;
          if (currentUserId > 0) return Number(u.managerId ?? 0) === Number(currentUserId);
          return true;
        });
        const dedupedPresalesExecs = Array.from(
          new Map(mergedPresalesExecs.map((u) => [u.id, u])).values(),
        );
        setPresalesExecs(dedupedPresalesExecs);
      })
      .catch(() => {
        if (cancelled) return;
        setPresalesExecs([]);
      });
    return () => {
      cancelled = true;
    };
  }, [currentRole, currentUserId]);

  const userName = hierarchyUserDisplayName;
  const meNorm = (currentUserName ?? "").trim().toLowerCase();
  const meAliasSet = useMemo(
    () =>
      new Set(
        [meNorm, ...currentUserAliases.map((v) => v.trim().toLowerCase())].filter(Boolean)
      ),
    [currentUserAliases, meNorm]
  );
  const leadAssignedToSelfById = useCallback((lead: ApiLead): boolean => {
    if (!Number.isFinite(currentUserId) || currentUserId <= 0) return false;
    const r = lead as Record<string, unknown>;
    const assigneeObj =
      r.assignee && typeof r.assignee === "object" && !Array.isArray(r.assignee)
        ? (r.assignee as Record<string, unknown>)
        : null;
    const salesOwnerObj =
      r.salesOwner && typeof r.salesOwner === "object" && !Array.isArray(r.salesOwner)
        ? (r.salesOwner as Record<string, unknown>)
        : null;
    const idCandidates = [
      r.assigneeId,
      r.assignedToId,
      r.salesExecutiveId,
      r.salesOwnerId,
      r.userId,
      assigneeObj?.id,
      salesOwnerObj?.id,
    ];
    return idCandidates.some((v) => Number(v ?? 0) === Number(currentUserId));
  }, [currentUserId]);
  const leadAssignedToSelf = useCallback((lead: ApiLead): boolean => {
    if (leadAssignedToSelfById(lead)) return true;
    if (meAliasSet.size === 0) return false;
    const aliases = assigneeAliasNorms(lead);
    for (const meAlias of meAliasSet) {
      if (aliases.has(meAlias)) return true;
    }
    return false;
  }, [leadAssignedToSelfById, meAliasSet]);
  const canViewLeadByRole = useCallback(
    (lead: ApiLead, roleRaw: string) => {
      const roleKey = normalizeRole(roleRaw);
      if (roleKey === "SUPER_ADMIN" || roleKey === "ADMIN" || roleKey === "SALES_ADMIN") return true;

      const leadAliases = assigneeAliasNorms(lead);
      const isSelf = leadAssignedToSelf(lead);

      if (roleKey === "SALES_EXECUTIVE") {
        return isSelf;
      }

      if (roleKey === "PRESALES_EXECUTIVE" || roleKey === "PRE_SALES") {
        return shouldPresalesExecutiveSeeLeadInCrmPool(lead, {
          currentUserId,
          verificationStatusFilter: verificationStatusFromHeader,
          isSelfLead: leadAssignedToSelf,
        });
      }

      if (roleKey === "SALES_MANAGER" || roleKey === "MANAGER") {
        const scopedTeam =
          managerTeamNamesFromHeader.length > 0 ? managerTeamNamesFromHeader : managerTeamNames;
        const teamSet = new Set(scopedTeam.map((n) => n.trim().toLowerCase()).filter(Boolean));
        // Include all known aliases for manager-owned sales execs to match lead assignee variants.
        if (currentUserId > 0) {
          for (const exec of salesExecs) {
            if (Number(exec.managerId ?? 0) !== Number(currentUserId)) continue;
            for (const alias of collectHierarchyUserAssigneeAliases(exec)) {
              const n = alias.trim().toLowerCase();
              if (n) teamSet.add(n);
            }
          }
        }
        if (teamSet.size === 0) return isSelf;
        for (const alias of leadAliases) {
          if (teamSet.has(alias)) return true;
        }
        return isSelf;
      }

      if (roleKey === "PRESALES_MANAGER") {
        const teamFromHeader = presalesTeamExecDisplayNames
          .map((n) => n.trim().toLowerCase())
          .filter(Boolean);
        const teamFromHierarchy = presalesExecs
          .filter((u) => Number(u.managerId ?? 0) === Number(currentUserId))
          .map((u) => userName(u).trim().toLowerCase())
          .filter(Boolean);
        const presalesTeamSet = new Set([...teamFromHeader, ...teamFromHierarchy]);
        if (presalesTeamSet.size === 0) return isSelf;
        for (const alias of leadAliases) {
          if (presalesTeamSet.has(alias)) return true;
        }
        return isSelf;
      }

      return false;
    },
    [
      managerTeamNames,
      managerTeamNamesFromHeader,
      presalesExecs,
      presalesTeamExecDisplayNames,
      salesExecs,
      currentUserId,
      verificationStatusFromHeader,
      leadAssignedToSelf,
    ]
  );
  const clientScopeRoleKey = normalizeRole(authRoleProp ?? currentRole);
  const showPresalesHierarchyFilters = canUsePresalesHierarchyFilters(clientScopeRoleKey);
  /** PM can filter to a team Presales Executive (same as SM → Sales Exec). */
  const allowPresalesExecFilter =
    showPresalesHierarchyFilters || clientScopeRoleKey === "PRESALES_MANAGER";
  const effectivePresalesManagerFilter = showPresalesHierarchyFilters ? presalesManagerFilter : "";
  const effectivePresalesExecFilter = allowPresalesExecFilter ? presalesExecFilter : "";

  useEffect(() => {
    if (allowPresalesExecFilter) {
      // Admins keep both hierarchy picks; PM only uses Presales Exec — drop Mgr pick.
      if (!showPresalesHierarchyFilters && presalesManagerFilter) {
        setPresalesManagerFilter("");
      }
      return;
    }
    if (presalesManagerFilter) setPresalesManagerFilter("");
    if (presalesExecFilter) setPresalesExecFilter("");
  }, [
    allowPresalesExecFilter,
    showPresalesHierarchyFilters,
    presalesManagerFilter,
    presalesExecFilter,
  ]);
  const managerTeamRoster =
    managerTeamNamesFromHeader.length > 0 ? managerTeamNamesFromHeader : managerTeamNames;
  /** Strict SM bucket: own team only — blocks other SM/SE leads (e.g. Razi) from this inbox. */
  const smBucketScope = useMemo((): SalesManagerBucketScope | null => {
    if (
      clientScopeRoleKey !== "SALES_MANAGER" &&
      clientScopeRoleKey !== "MANAGER"
    ) {
      return null;
    }
    const myExecs = salesExecs.filter(
      (u) => Number(u.managerId ?? 0) === Number(currentUserId),
    );
    const foreignExecs = salesExecs.filter((u) => {
      const mid = Number(u.managerId ?? 0);
      return mid > 0 && mid !== Number(currentUserId);
    });
    const teamAliases = new Set<string>();
    for (const name of managerTeamRoster) {
      if (name.trim()) teamAliases.add(name.trim());
    }
    for (const u of myExecs) {
      for (const a of collectHierarchyUserAssigneeAliases(u)) {
        if (a.trim()) teamAliases.add(a.trim());
      }
    }
    const foreignSeAliases = new Set<string>();
    for (const u of foreignExecs) {
      for (const a of collectHierarchyUserAssigneeAliases(u)) {
        if (a.trim()) foreignSeAliases.add(a.trim());
      }
    }
    const foreignManagerAliases = new Set<string>();
    for (const u of salesManagers) {
      if (Number(u.id ?? 0) === Number(currentUserId)) continue;
      for (const a of collectHierarchyUserAssigneeAliases(u)) {
        if (a.trim()) foreignManagerAliases.add(a.trim());
      }
    }
    const managerAliases = [
      currentUserName ?? "",
      ...currentUserAliases,
    ].filter((s) => s.trim());
    return {
      managerUserId: currentUserId,
      managerAliases,
      teamUserIds: myExecs.map((u) => Number(u.id ?? 0)).filter((id) => id > 0),
      teamAliases: [...teamAliases],
      foreignSeUserIds: foreignExecs
        .map((u) => Number(u.id ?? 0))
        .filter((id) => id > 0),
      foreignSeAliases: [...foreignSeAliases],
      foreignManagerAliases: [...foreignManagerAliases],
    };
  }, [
    clientScopeRoleKey,
    currentUserId,
    currentUserName,
    currentUserAliases,
    managerTeamRoster,
    salesExecs,
    salesManagers,
  ]);
  const salesExecOptionsResolved = useMemo(() => {
    const uniqueCaseInsensitive = (names: string[]) => {
      // Prefer longer / Title-case display when "meghana" vs "Meghana" collide
      const map = new Map<string, string>();
      for (const raw of names) {
        const t = raw.trim();
        if (!t) continue;
        const key = t.toLowerCase();
        const prev = map.get(key);
        if (!prev) {
          map.set(key, t);
          continue;
        }
        const prefer =
          t.length > prev.length ||
          (t.length === prev.length && t[0] === t[0]?.toUpperCase() && prev[0] === prev[0]?.toLowerCase())
            ? t
            : prev;
        map.set(key, prefer);
      }
      return Array.from(map.values()).sort((a, b) =>
        a.localeCompare(b, undefined, { sensitivity: "base" }),
      );
    };

    const fromHierarchy = salesExecs.map(userName).filter(Boolean);
    const fromAssigneeUsers = assigneeUsers
      .filter((u) => u.role === "SALES_EXECUTIVE")
      .map((u) => u.name.trim())
      .filter(Boolean);
    const fromUsers =
      fromHierarchy.length > 0
        ? fromHierarchy
        : fromAssigneeUsers.length > 0
          ? fromAssigneeUsers
          : [];

    const isSalesManagerScope =
      clientScopeRoleKey === "SALES_MANAGER" || clientScopeRoleKey === "MANAGER";
    const isAdminScope = isHierarchyAdminRole(clientScopeRoleKey);

    // SM only: one label per team executive (never dump alias strings into the filter UI).
    // Matching still expands aliases when filtering leads — separate path.
    if (isSalesManagerScope) {
      const underManager = currentUserId
        ? salesExecs.filter((u) => Number(u.managerId ?? 0) === Number(currentUserId))
        : [];
      // Prefer under-manager hierarchy display names; fall back to team roster (display labels).
      const labels =
        underManager.length > 0
          ? underManager.map(userName).filter(Boolean)
          : managerTeamRoster;
      // If both exist, union by display name (id-backed list wins first, roster fills gaps)
      if (underManager.length > 0 && managerTeamRoster.length > 0) {
        return uniqueCaseInsensitive([...labels, ...managerTeamRoster]);
      }
      return uniqueCaseInsensitive(labels);
    }

    if (isAdminScope) {
      return uniqueCaseInsensitive([...fromUsers, ...assigneeOptions]);
    }

    if (fromUsers.length > 0) return uniqueCaseInsensitive(fromUsers);
    if (fromAssigneeUsers.length > 0) return uniqueCaseInsensitive(fromAssigneeUsers);
    return uniqueCaseInsensitive(assigneeOptions);
  }, [
    salesExecs,
    assigneeUsers,
    managerTeamRoster,
    clientScopeRoleKey,
    assigneeOptions,
    currentUserId,
  ]);
  const requiresClientScopedDataset =
    clientScopeRoleKey === "SALES_MANAGER" ||
    clientScopeRoleKey === "MANAGER" ||
    clientScopeRoleKey === "SALES_EXECUTIVE" ||
    clientScopeRoleKey === "PRESALES_MANAGER" ||
    clientScopeRoleKey === "PRESALES_EXECUTIVE" ||
    clientScopeRoleKey === "PRE_SALES";
  const isGlobalSearchActive = debouncedSearch.trim().length > 0;
  /** Admin roles: search both sales + presales pools (IVR/intake live in presales). */
  const adminGlobalSearchAcrossPools =
    usesAdminLeadsApi(clientScopeRoleKey) && isGlobalSearchActive;
  /** SUPER_ADMIN UI: Sales/Presales pool match pills during cross-pool search. */
  const superAdminGlobalSearchActive =
    clientScopeRoleKey === "SUPER_ADMIN" && isGlobalSearchActive;
  const superAdminPresalesPoolSet = useMemo(
    () =>
      new Set(
        (superAdminPresalesAssigneeNames ?? [])
          .map((n) => n.trim().toLowerCase())
          .filter(Boolean),
      ),
    [superAdminPresalesAssigneeNames],
  );
  /** Hub `presales-search` scopes presales; client assignee-name filter dropped wrong rows. */
  const superAdminPresalesPoolActive = false;
  const leadViewKey: "default" | "my" | "team" | "combined" =
    leadView === "my" || leadView === "team" || leadView === "combined" ? leadView : "default";
  const filterOptionsView =
    leadView === "my" || leadView === "team" ? leadView : "default";
  const insightLeadView: "default" | "my" | "team" =
    leadView === "my" || leadView === "team" ? leadView : "default";
  const effectiveAssignee =
    salesExecFilter ||
    effectivePresalesExecFilter ||
    salesManagerFilter ||
    effectivePresalesManagerFilter ||
    salesAdminFilter ||
    assignee;

  // When SA picks a Sales Manager, reload that manager's exec roster from legacy API
  // (same managerId source Admin Panel uses). users-by-role alone often has no managerId.
  useEffect(() => {
    let cancelled = false;
    const managerName = salesManagerFilter.trim();
    if (!managerName || !usesAdminLeadsApi(clientScopeRoleKey) || salesExecFilter.trim()) {
      setSalesManagerTeamExecs([]);
      return;
    }
    const selectedManagers = resolveHierarchyUsersForFilter(managerName, salesManagers).filter(
      (u) => Number(u.id ?? 0) > 0,
    );
    if (selectedManagers.length === 0) {
      setSalesManagerTeamExecs([]);
      return;
    }
    const managerIds = new Set(selectedManagers.map((u) => Number(u.id)));
    void (async () => {
      try {
        const legacyRes = await fetch(`/api/sales-executive/all`, {
          cache: "no-store",
          credentials: "include",
          headers: getCrmAuthHeaders({ Accept: "application/json" }),
        });
        if (!legacyRes.ok || cancelled) return;
        const j = (await legacyRes.json().catch(() => [])) as unknown;
        const raw = Array.isArray(j)
          ? j
          : j && typeof j === "object" && Array.isArray((j as { data?: unknown }).data)
            ? ((j as { data: unknown[] }).data ?? [])
            : [];
        const team: HierarchyUser[] = [];
        for (const row of raw) {
          if (!row || typeof row !== "object") continue;
          const user = coerceHierarchyUser(
            normalizeLegacyHierarchyUser(row as Record<string, unknown>),
          );
          if (Number(user.id ?? 0) <= 0) continue;
          if (!managerIds.has(Number(readHierarchyManagerId(user) ?? 0))) continue;
          team.push(user);
        }
        if (!cancelled) setSalesManagerTeamExecs(team);
      } catch {
        if (!cancelled) setSalesManagerTeamExecs([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [salesManagerFilter, salesExecFilter, salesManagers, clientScopeRoleKey]);

  const salesExecsForHierarchy = useMemo(() => {
    if (salesManagerTeamExecs.length === 0) return salesExecs;
    const byId = new Map<number, HierarchyUser>();
    for (const u of [...salesExecs, ...salesManagerTeamExecs]) {
      const id = Number(u.id ?? 0);
      if (id <= 0) continue;
      const prev = byId.get(id);
      byId.set(id, {
        ...prev,
        ...u,
        id,
        managerId: u.managerId ?? prev?.managerId ?? null,
      });
    }
    return [...byId.values()];
  }, [salesExecs, salesManagerTeamExecs]);

  const hierarchyScopedTeam = useMemo(
    () =>
      buildHierarchyScopedTeam({
        workspace: leadsWorkspace,
        salesManagerFilter,
        salesExecFilter,
        presalesManagerFilter: effectivePresalesManagerFilter,
        presalesExecFilter: effectivePresalesExecFilter,
        salesManagers,
        salesExecs: salesExecsForHierarchy,
        presalesManagers,
        presalesExecs,
      }),
    [
      leadsWorkspace,
      salesManagerFilter,
      salesExecFilter,
      effectivePresalesManagerFilter,
      effectivePresalesExecFilter,
      salesManagers,
      salesExecsForHierarchy,
      presalesManagers,
      presalesExecs,
    ],
  );
  const hierarchyScopedAssignees = hierarchyScopedTeam.aliases;
  const hierarchyScopedUserIds = hierarchyScopedTeam.userIds;
  const hierarchyPersonFetchSeeds = hierarchyScopedTeam.personFetchSeeds;
  const singleExecScopedAssignees = useMemo(() => {
    if (hierarchyScopedAssignees.length > 0) return [];
    if (salesExecFilter.trim()) {
      return resolveAssigneeScopeForDisplayName(salesExecFilter, salesExecs);
    }
    if (effectivePresalesExecFilter.trim()) {
      return resolveAssigneeScopeForDisplayName(effectivePresalesExecFilter, presalesExecs);
    }
    return [];
  }, [
    hierarchyScopedAssignees,
    salesExecFilter,
    effectivePresalesExecFilter,
    salesExecs,
    presalesExecs,
  ]);
  const singleExecScopedUserIds = useMemo(() => {
    if (hierarchyScopedUserIds.length > 0) return [] as number[];
    const name = salesExecFilter.trim() || effectivePresalesExecFilter.trim();
    if (!name) return [] as number[];
    const pool = salesExecFilter.trim() ? salesExecs : presalesExecs;
    return resolveHierarchyUsersForFilter(name, pool)
      .map((u) => Number(u.id ?? 0))
      .filter((id) => Number.isFinite(id) && id > 0);
  }, [
    hierarchyScopedUserIds,
    salesExecFilter,
    effectivePresalesExecFilter,
    salesExecs,
    presalesExecs,
  ]);
  const effectiveAssigneeScope = useMemo(
    () =>
      hierarchyScopedAssignees.length > 0
        ? hierarchyScopedAssignees
        : singleExecScopedAssignees.length > 0
          ? singleExecScopedAssignees
          : EMPTY_ASSIGNEE_SCOPE,
    [hierarchyScopedAssignees, singleExecScopedAssignees],
  );
  const effectiveAssigneeUserIds = useMemo(
    () =>
      hierarchyScopedUserIds.length > 0
        ? hierarchyScopedUserIds
        : singleExecScopedUserIds,
    [hierarchyScopedUserIds, singleExecScopedUserIds],
  );
  const effectiveAssigneeScopeKey = effectiveAssigneeScope.join("\0");
  const activeAssigneeScope = useMemo(() => {
    if (effectiveAssigneeScope.length > 0) return effectiveAssigneeScope;
    const fallbacks: string[] = [];
    if (salesExecFilter.trim()) fallbacks.push(salesExecFilter.trim());
    if (effectivePresalesExecFilter.trim()) fallbacks.push(effectivePresalesExecFilter.trim());
    if (salesManagerFilter.trim()) fallbacks.push(salesManagerFilter.trim());
    if (effectivePresalesManagerFilter.trim()) fallbacks.push(effectivePresalesManagerFilter.trim());
    if (salesAdminFilter.trim()) fallbacks.push(salesAdminFilter.trim());
    if (assignee.trim()) fallbacks.push(assignee.trim());
    return fallbacks;
  }, [
    effectiveAssigneeScope,
    salesExecFilter,
    effectivePresalesExecFilter,
    salesManagerFilter,
    effectivePresalesManagerFilter,
    salesAdminFilter,
    assignee,
  ]);
  const activeAssigneeScopeKey = activeAssigneeScope.join("\0");
  const salesHierarchyFilterActive =
    leadsWorkspace === "sales" &&
    usesAdminLeadsApi(clientScopeRoleKey) &&
    Boolean(
      salesManagerFilter.trim() ||
        salesExecFilter.trim() ||
        salesAdminFilter.trim() ||
        assignee.trim(),
    );

  useEffect(() => {
    onHeatmapAssigneeSync?.(effectiveAssignee);
  }, [effectiveAssignee, onHeatmapAssigneeSync]);

  useEffect(() => {
    if (lastAssigneeScopeKeyRef.current === effectiveAssigneeScopeKey) return;
    lastAssigneeScopeKeyRef.current = effectiveAssigneeScopeKey;
    onHeatmapAssigneeScopeSync?.(effectiveAssigneeScope);
  }, [effectiveAssigneeScope, effectiveAssigneeScopeKey, onHeatmapAssigneeScopeSync]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const payload: LeadsViewPersistedState = {
      page,
      size,
      salesAdminFilter,
      salesManagerFilter,
      salesExecFilter,
      presalesManagerFilter,
      presalesExecFilter,
      insightTableMode,
    };
    mergeLeadsViewPersistedState(payload);
  }, [
    page,
    size,
    salesAdminFilter,
    salesManagerFilter,
    salesExecFilter,
    presalesManagerFilter,
    presalesExecFilter,
    insightTableMode,
  ]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    let timer = 0;
    let root: HTMLElement | null = null;

    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        const el = getLeadsScrollRoot();
        const scrollY = el && el.scrollHeight > el.clientHeight + 1 ? el.scrollTop : window.scrollY;
        mergeLeadsViewPersistedState({ scrollY });
      }, 120);
    };

    const bind = () => {
      root = getLeadsScrollRoot();
      if (!root) return false;
      root.addEventListener("scroll", onScroll, { passive: true });
      window.addEventListener("scroll", onScroll, { passive: true });
      return true;
    };

    let retryTimer = 0;
    if (!bind()) {
      retryTimer = window.setTimeout(() => bind(), 0);
    }

    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(retryTimer);
      root?.removeEventListener("scroll", onScroll);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useLayoutEffect(() => {
    if (!shouldRestoreLeadsListScroll()) return;
    const scrollY = getPersistedLeadsScrollY();
    if (scrollY !== null) scheduleLeadsListScrollRestore(scrollY);
  }, []);

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted || !shouldRestoreLeadsListScroll()) return;
      const scrollY = getPersistedLeadsScrollY();
      if (scrollY !== null) scheduleLeadsListScrollRestore(scrollY);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const pipelineRole = pipelineRoleForWorkspace(leadsWorkspace);
    void (async () => {
      try {
        const [o, p] = await Promise.all([
          fetchFilterOptions(filterOptionsView, authRoleProp ?? currentRole),
          fetchCrmPipeline({ nested: true, role: pipelineRole }),
        ]);
        if (cancelled) return;
        setAssigneeOptions(o.assignees);
        setPipelineNested(p.nested ?? []);
        setStageOrder(p.nested?.map((n) => n.stage.trim()).filter(Boolean) ?? []);
      } catch {
        if (cancelled) return;
        setAssigneeOptions([]);
        setPipelineNested([]);
        setStageOrder([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [authRoleProp, currentRole, filterOptionsView, leadsWorkspace]);

  useEffect(() => {
    if (pipelineNested.length === 0) return;
    if (leadsWorkspace === "presales") {
      if (!milestoneStage.trim()) {
        if (milestoneStageCategory.trim()) onMilestoneStageCategoryChange("");
        if (milestoneSubStage.trim()) onMilestoneSubStageChange("");
      }
      return;
    }
    if (!milestoneStage.trim()) {
      if (milestoneStageCategory.trim()) onMilestoneStageCategoryChange("");
      if (milestoneSubStage.trim()) onMilestoneSubStageChange("");
      return;
    }
    const node = nestedStageForSelection(pipelineNested, milestoneStage);
    if (!node) {
      onMilestoneStageChange("");
      onMilestoneStageCategoryChange("");
      onMilestoneSubStageChange("");
      return;
    }
    const catList = node.categories.map((c) => c.stageCategory.trim());
    const catOk =
      Boolean(milestoneStageCategory.trim()) &&
      catList.includes(milestoneStageCategory.trim());
    if (!catOk) {
      if (milestoneStageCategory.trim() || milestoneSubStage.trim()) {
        onMilestoneStageCategoryChange("");
        onMilestoneSubStageChange("");
      }
      return;
    }
    const cat = node.categories.find(
      (c) => c.stageCategory.trim() === milestoneStageCategory.trim(),
    );
    const subList = (cat?.subStages ?? []).map((s) => s.trim());
    const subOk =
      !milestoneSubStage.trim() || subList.includes(milestoneSubStage.trim());
    if (!subOk) onMilestoneSubStageChange("");
  }, [
    pipelineNested,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    onMilestoneStageChange,
    onMilestoneStageCategoryChange,
    onMilestoneSubStageChange,
    leadsWorkspace,
  ]);

  const fetchScopedMergedPage = useCallback(
    async (
      targetPage: number,
      targetSize: number,
      targetLeadType: string,
      targetSort: string,
    ): Promise<SpringPage<ApiLead>> => {
      /**
       * SA → SM inventory (frontend-only until Hub Option A/B).
       * Do NOT use salesManagerId / act-as: Hub ignores it for SA (org-wide totals)
       * and SM my-leads/team-leads return 403. That produced wrong Fresh vs SM.
       * Use hierarchy team roster + unassigned Fresh (blank assignee) that SM inbox includes.
       */
      const useTeamPersonFetch =
        salesHierarchyFilterActive && hierarchyPersonFetchSeeds.length > 0;
      /** Unassigned Fresh appear in SM my-leads; name/alias filters drop them (Fresh 1 vs 12). */
      const includeUnassignedFreshForSmParity =
        salesHierarchyFilterActive &&
        Boolean(salesManagerFilter.trim()) &&
        !salesExecFilter.trim() &&
        leadsWorkspace === "sales";
      const bffAssigneeAliasSet =
        !useTeamPersonFetch && effectiveAssigneeScope.length > 0
          ? effectiveAssigneeScope
          : undefined;
      const useUnifiedAssigneeScopeFetch =
        !useTeamPersonFetch && effectiveAssigneeScope.length > 0;
      /** Single SE/PE hierarchy pick must match that exec's own dashboard (no prefix drift). */
      const exactPersonAssigneeMatch = Boolean(
        salesExecFilter.trim() || effectivePresalesExecFilter.trim(),
      );
      const assigneeMatchOpts = {
        userIds: effectiveAssigneeUserIds,
        exact: exactPersonAssigneeMatch,
      };
      const applyAssigneeScopeFilter = (leads: ApiLead[]) => {
        return activeAssigneeScope.length > 0 || effectiveAssigneeUserIds.length > 0
          ? filterLeadsByAssigneeScope(leads, activeAssigneeScope, assigneeMatchOpts)
          : leads;
      };
      const fetchAllPagesForAssignee = async (
        assigneeName: string,
        aliasSetForRequest?: string[],
        userIdsForRequest?: number[],
        stageOverride?: string,
        skipAssigneeScopeFilter = false,
        forceFilterMerge = false,
      ): Promise<ApiLead[]> => {
        const queryAssignee = adminGlobalSearchAcrossPools ? "" : assigneeName;
        const stageForReq =
          stageOverride !== undefined ? stageOverride : milestoneStage;
        // SM combined / PE-PM: one large page avoids N× BFF merge rebuilds (~20–30s each).
        const pageSize =
          (leadViewKey === "combined" &&
            (clientScopeRoleKey === "SALES_MANAGER" || clientScopeRoleKey === "MANAGER")) ||
          trustPresalesUpstreamLeadScope(clientScopeRoleKey)
            ? 50_000
            : 500;
        const firstPage = await fetchMergedPage(
          0,
          pageSize,
          targetLeadType,
          targetSort,
          debouncedSearch,
          queryAssignee,
          dateFrom,
          dateTo,
          dateField,
          stageForReq,
          stageOverride !== undefined ? "" : milestoneStageCategory,
          stageOverride !== undefined ? "" : milestoneSubStage,
          reinquiry,
          leadViewKey,
          verificationStatusFromHeader,
          crmMonthWindowProp,
          leadsWorkspace,
          clientScopeRoleKey,
          aliasSetForRequest !== undefined ? aliasSetForRequest : bffAssigneeAliasSet,
          userIdsForRequest !== undefined ? userIdsForRequest : undefined,
          0,
          forceFilterMerge,
          false,
          smBucketScope,
        );
        const allLeads = Array.isArray(firstPage.content) ? [...firstPage.content] : [];
        const totalPages = Math.max(1, Number(firstPage.totalPages ?? 1));
        if (totalPages <= 1) {
          return skipAssigneeScopeFilter ? allLeads : applyAssigneeScopeFilter(allLeads);
        }

        const remainingPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, idx) =>
            fetchMergedPage(
              idx + 1,
              pageSize,
              targetLeadType,
              targetSort,
              debouncedSearch,
              queryAssignee,
              dateFrom,
              dateTo,
              dateField,
              stageForReq,
              stageOverride !== undefined ? "" : milestoneStageCategory,
              stageOverride !== undefined ? "" : milestoneSubStage,
              reinquiry,
              leadViewKey,
              verificationStatusFromHeader,
              crmMonthWindowProp,
              leadsWorkspace,
              clientScopeRoleKey,
              aliasSetForRequest !== undefined ? aliasSetForRequest : bffAssigneeAliasSet,
              userIdsForRequest !== undefined ? userIdsForRequest : undefined,
              0,
              forceFilterMerge,
              false,
              smBucketScope,
            ),
          ),
        );

        for (const page of remainingPages) {
          allLeads.push(...(Array.isArray(page.content) ? page.content : []));
        }
        return skipAssigneeScopeFilter ? allLeads : applyAssigneeScopeFilter(allLeads);
      };
      const fetchUnassignedSmInboxLeads = async (): Promise<ApiLead[]> => {
        // No Hub stage filter — blank milestone Fresh must come back (Fresh Lead filter drops them).
        // forceFilterMerge: Super Admin empty-assignee must not use /admin/sales.
        const raw = await fetchAllPagesForAssignee("", undefined, undefined, "", true, true);
        return raw.filter(isUnassignedSalesInboxLead);
      };
      const assigneeFetchSeed =
        effectiveAssigneeScope[0] ?? activeAssigneeScope[0] ?? effectiveAssignee;
      const buildVisiblePage = (allLeads: ApiLead[]): SpringPage<ApiLead> => {
        const trustPresalesScope =
          trustPresalesUpstreamLeadScope(clientScopeRoleKey) ||
          (leadsWorkspace === "presales" &&
            (clientScopeRoleKey === "SUPER_ADMIN" || clientScopeRoleKey === "ADMIN"));
        const trustHubSmCombinedInventory =
          leadViewKey === "combined" &&
          (clientScopeRoleKey === "SALES_MANAGER" || clientScopeRoleKey === "MANAGER");
        const skipClientRoleFilter =
          useTeamPersonFetch ||
          useUnifiedAssigneeScopeFetch ||
          trustPresalesScope ||
          !requiresClientScopedDataset ||
          isGlobalSearchActive ||
          // Hub my∪team is already SM membership — re-filtering by Header team names
          // drops rows (empty table / "No leads found") while Lead/Opp cards stay full.
          trustHubSmCombinedInventory;
        // Global search may return unverified / presales IVR rows — do not strip them
        // with the sales verified-inbox filter (same reason Presales search finds them).
        // SM combined: Hub my∪team is authoritative — same trust as fetchMergedPage combined.
        const inboxScoped =
          usesClientWorkspaceInboxFilter(leadsWorkspace, clientScopeRoleKey) &&
          !isGlobalSearchActive &&
          !trustHubSmCombinedInventory
            ? filterLeadsForClientWorkspaceInbox(
                allLeads,
                leadsWorkspace,
                verificationStatusFromHeader,
              )
            : allLeads;
        let roleScopedLeads = skipClientRoleFilter
          ? inboxScoped
          : inboxScoped.filter((lead) => canViewLeadByRole(lead, clientScopeRoleKey));
        if (superAdminPresalesPoolActive) {
          roleScopedLeads = roleScopedLeads.filter((lead) =>
            leadAssignedToPresalesExecNameSet(lead, superAdminPresalesPoolSet),
          );
        }
        if (
          milestoneStage.trim() ||
          milestoneStageCategory.trim() ||
          milestoneSubStage.trim()
        ) {
          roleScopedLeads = roleScopedLeads.filter((lead) =>
            leadMatchesWorkspaceMilestoneFilter(
              lead,
              leadsWorkspace,
              milestoneStage,
              milestoneStageCategory,
              milestoneSubStage,
            ),
          );
        }
        const visibleMerged = roleScopedLeads.sort(
          (a, b) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
        );
        const scopedIdRows =
          leadsWorkspace === "sales"
            ? dedupeAdminPoolLeads(visibleMerged as ApiLead[])
            : visibleMerged;
        /** Id-merge inventory (blank → Fresh); no phone collapse — same as SM Total Leads. */
        const journeyRows = scopedIdRows;
        // Same inventory as Total Leads (incl. lost) so size=100 → pages = ceil(Total/100).
        const paged = paginateLeadsForTableInventory(
          journeyRows,
          targetPage,
          targetSize,
          false,
        );
        const summaryTotals = computeJourneySummaryCounts(journeyRows);
        return {
          content: paged.content,
          totalElements: paged.totalElements,
          uniquePrimaryTotal: journeyRows.length,
          totalRowCount: journeyRows.length,
          totalPages: paged.totalPages,
          number: paged.number,
          size: paged.size,
          // Lead Types tiles use full journey (incl. lost) — same basis as insight effect.
          sourceCounts: computeLeadTypeCountsFromRows(journeyRows),
          summaryTotals,
          // Phase cards for SE/SM: same map as Lead/Opp (id-merge + blank→Fresh + canonical).
          milestoneCounts: milestoneCountsFromLeads(journeyRows, leadsWorkspace),
        };
      };
      /** SE/SM/PE must always use full id-merge journey (never trust Hub page totalElements while only
       * filtering the current page content) or Lead/Opp/phase/Total cards diverge (e.g. 308 vs 287 vs 412).
       * Exception: SM combined — Hub my∪team + BFF page meta already match cards; downloading the
       * full inventory on every table load hung on "Loading leads…" then client canView emptied rows.
       * Exception: PE/PM — Hub JWT + BFF presales-search already scopes the pool; N× mergeAll
       * page walks (each ~20–30s) hung executives/managers on "Loading leads…" / missing counts.
       */
      const trustHubSmCombinedPaged =
        leadViewKey === "combined" &&
        (clientScopeRoleKey === "SALES_MANAGER" || clientScopeRoleKey === "MANAGER") &&
        !salesHierarchyFilterActive &&
        !useTeamPersonFetch &&
        activeAssigneeScope.length === 0 &&
        !superAdminPresalesPoolActive;
      const trustHubPresalesPaged =
        trustPresalesUpstreamLeadScope(clientScopeRoleKey) &&
        !salesHierarchyFilterActive &&
        !useTeamPersonFetch &&
        activeAssigneeScope.length === 0 &&
        !superAdminPresalesPoolActive;
      const requiresFullyVisiblePage =
        activeAssigneeScope.length > 1 ||
        salesHierarchyFilterActive ||
        useTeamPersonFetch ||
        (requiresClientScopedDataset && !trustHubSmCombinedPaged && !trustHubPresalesPaged) ||
        superAdminPresalesPoolActive;

      if (useTeamPersonFetch) {
        const teamAliases = effectiveAssigneeScope;
        const teamUserIds = effectiveAssigneeUserIds;
        // Per-person Hub pin (name only on Hub; team scope + ids on client/BFF).
        const hubQueryJobs = hierarchyPersonFetchSeeds.flatMap((person) => {
          const names = Array.from(
            new Set(
              [person.displayName, ...person.aliases]
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          );
          const preferred = names.filter(
            (n, idx) =>
              idx === 0 ||
              n.includes("_") ||
              (!n.includes(" ") && n === n.toLowerCase()),
          );
          const queryNames = (preferred.length > 0 ? preferred : names).slice(0, 2);
          const personIds = person.userId > 0 ? [person.userId] : teamUserIds;
          return queryNames.map((name) =>
            // No person-only aliasSet — that dropped id-matched Fresh at BFF.
            fetchAllPagesForAssignee(name, teamAliases, personIds),
          );
        });
        const [personChunks, teamFilterPool, freshPool, unassignedInbox] = await Promise.all([
          Promise.all(hubQueryJobs),
          // Filter-merge (not admin/sales) — blank Fresh lives here for SA JWT.
          fetchAllPagesForAssignee("", teamAliases, teamUserIds),
          // Explicit Fresh stage pull — matches SM Fresh Lead card.
          fetchAllPagesForAssignee("", teamAliases, teamUserIds, "Fresh Lead"),
          includeUnassignedFreshForSmParity
            ? fetchUnassignedSmInboxLeads()
            : Promise.resolve([] as ApiLead[]),
        ]);
        const mergedTeamRows = dedupeAdminPoolLeads([
          ...(personChunks.flat() as ApiLead[]),
          ...teamFilterPool,
          ...freshPool,
          ...unassignedInbox,
        ]);
        return buildVisiblePage(
          mergedTeamRows.sort(
            (a: ApiLead, b: ApiLead) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
          ),
        );
      }

      if (activeAssigneeScope.length <= 1 || useUnifiedAssigneeScopeFetch) {
        if (!requiresFullyVisiblePage) {
          const pageJson = await fetchMergedPage(
            targetPage,
            targetSize,
            targetLeadType,
            targetSort,
            debouncedSearch,
            assigneeFetchSeed,
            dateFrom,
            dateTo,
            dateField,
            milestoneStage,
            milestoneStageCategory,
            milestoneSubStage,
            reinquiry,
            leadViewKey,
            verificationStatusFromHeader,
            crmMonthWindowProp,
            leadsWorkspace,
            clientScopeRoleKey,
            bffAssigneeAliasSet,
            effectiveAssigneeUserIds.length > 0 ? effectiveAssigneeUserIds : undefined,
            0,
            false,
            false,
            smBucketScope,
          );
          if (activeAssigneeScope.length === 0) {
            // Same as origin/main: trust Hub/BFF page meta (full pool totals).
            // SM combined: Hub my∪team already scoped — do not re-strip with inbox/canView.
            // Never filter-only the current page (keeps Hub totals but short rows: 20→11).
            // Inbox / canView stripping belongs in buildVisiblePage (requiresFullyVisiblePage).
              return pageJson;
            }
          // BFF already received assigneeAliasSet — trust paginated content.
          // Re-filtering then re-slicing a single Hub page caused empty/short pages.
          return pageJson;
        }
        const allLeads = await fetchAllPagesForAssignee(assigneeFetchSeed);
        if (includeUnassignedFreshForSmParity) {
          const unassignedInbox = await fetchUnassignedSmInboxLeads();
          return buildVisiblePage(
            dedupeAdminPoolLeads([...allLeads, ...unassignedInbox]),
          );
        }
        return buildVisiblePage(allLeads);
      }
      const chunks = await Promise.all(
        activeAssigneeScope.map((assigneeName) => fetchAllPagesForAssignee(assigneeName)),
      );
      const mergedScopeRows = dedupeAdminPoolLeads(chunks.flat() as ApiLead[]);
      if (includeUnassignedFreshForSmParity) {
        const unassignedInbox = await fetchUnassignedSmInboxLeads();
        return buildVisiblePage(
          dedupeAdminPoolLeads([...mergedScopeRows, ...unassignedInbox]),
        );
      }
      return buildVisiblePage(mergedScopeRows);
    },
    [
      authRoleProp,
      canViewLeadByRole,
      clientScopeRoleKey,
      currentRole,
      requiresClientScopedDataset,
      isGlobalSearchActive,
      superAdminGlobalSearchActive,
      adminGlobalSearchAcrossPools,
      activeAssigneeScope,
      activeAssigneeScopeKey,
      effectiveAssigneeScope,
      effectiveAssigneeUserIds,
      hierarchyPersonFetchSeeds,
      salesManagerFilter,
      salesExecFilter,
      effectivePresalesExecFilter,
      salesHierarchyFilterActive,
      superAdminPresalesPoolActive,
      superAdminPresalesPoolSet,
      debouncedSearch,
      effectiveAssignee,
      dateFrom,
      dateTo,
      dateField,
      milestoneStage,
      milestoneStageCategory,
      milestoneSubStage,
      reinquiry,
      leadViewKey,
      verificationStatusFromHeader,
      crmMonthWindowProp,
      leadsWorkspace,
      smBucketScope,
    ],
  );

  const fetchAllScopedMergedLeads = useCallback(
    async (
      targetLeadType: string,
      targetSort: string,
      opts?: { ignoreMilestoneFilter?: boolean; includeLostPath?: boolean },
    ): Promise<ApiLead[]> => {
      /**
       * SA → SM heatmap: hierarchy team + unassigned Fresh (Hub act-as unusable for SA).
       */
      const useTeamPersonFetch =
        salesHierarchyFilterActive && hierarchyPersonFetchSeeds.length > 0;
      const includeUnassignedFreshForSmParity =
        salesHierarchyFilterActive &&
        Boolean(salesManagerFilter.trim()) &&
        !salesExecFilter.trim() &&
        leadsWorkspace === "sales";
      const includeLostPath = Boolean(opts?.includeLostPath);
      const bffAssigneeAliasSet =
        !useTeamPersonFetch && effectiveAssigneeScope.length > 0
          ? effectiveAssigneeScope
          : undefined;
      const useUnifiedAssigneeScopeFetch =
        !useTeamPersonFetch && effectiveAssigneeScope.length > 0;
      const exactPersonAssigneeMatch = Boolean(
        salesExecFilter.trim() || effectivePresalesExecFilter.trim(),
      );
      const assigneeMatchOpts = {
        userIds: effectiveAssigneeUserIds,
        exact: exactPersonAssigneeMatch,
      };
      const applyAssigneeScopeFilter = (leads: ApiLead[]) => {
        return activeAssigneeScope.length > 0 || effectiveAssigneeUserIds.length > 0
          ? filterLeadsByAssigneeScope(leads, activeAssigneeScope, assigneeMatchOpts)
          : leads;
      };
      const applySuperAdminPool = (list: ApiLead[]) =>
        superAdminPresalesPoolActive
          ? list.filter((lead) =>
              leadAssignedToPresalesExecNameSet(lead, superAdminPresalesPoolSet),
            )
          : list;
      const assigneeFetchSeed =
        effectiveAssigneeScope[0] ?? activeAssigneeScope[0] ?? effectiveAssignee;
      const stageForFetch = opts?.ignoreMilestoneFilter ? "" : milestoneStage;
      const categoryForFetch = opts?.ignoreMilestoneFilter ? "" : milestoneStageCategory;
      const subStageForFetch = opts?.ignoreMilestoneFilter ? "" : milestoneSubStage;
      const fetchAllPagesForAssignee = async (
        assigneeName: string,
        aliasSetForRequest?: string[],
        userIdsForRequest?: number[],
        stageOverride?: string,
        skipAssigneeScopeFilter = false,
        forceFilterMerge = false,
      ): Promise<ApiLead[]> => {
        const queryAssignee = adminGlobalSearchAcrossPools ? "" : assigneeName;
        const requestAliasSet =
          aliasSetForRequest !== undefined ? aliasSetForRequest : bffAssigneeAliasSet;
        const stageForReq =
          stageOverride !== undefined ? stageOverride : stageForFetch;
        const categoryForReq =
          stageOverride !== undefined ? "" : categoryForFetch;
        const subForReq = stageOverride !== undefined ? "" : subStageForFetch;
        const pageSize =
          (leadViewKey === "combined" &&
            (clientScopeRoleKey === "SALES_MANAGER" || clientScopeRoleKey === "MANAGER")) ||
          trustPresalesUpstreamLeadScope(clientScopeRoleKey)
            ? 50_000
            : 500;
        const firstPage = await fetchMergedPage(
          0,
          pageSize,
          targetLeadType,
          targetSort,
          debouncedSearch,
          queryAssignee,
          dateFrom,
          dateTo,
          dateField,
          stageForReq,
          categoryForReq,
          subForReq,
          reinquiry,
          leadViewKey,
          verificationStatusFromHeader,
          crmMonthWindowProp,
          leadsWorkspace,
          clientScopeRoleKey,
          requestAliasSet,
          userIdsForRequest,
          0,
          forceFilterMerge,
          includeLostPath,
          smBucketScope,
        );
        const allLeads = Array.isArray(firstPage.content) ? [...firstPage.content] : [];
        const totalPages = Math.max(1, Number(firstPage.totalPages ?? 1));
        if (totalPages <= 1) {
          return skipAssigneeScopeFilter ? allLeads : applyAssigneeScopeFilter(allLeads);
        }

        const remainingPages = await Promise.all(
          Array.from({ length: totalPages - 1 }, (_, idx) =>
            fetchMergedPage(
              idx + 1,
              pageSize,
              targetLeadType,
              targetSort,
              debouncedSearch,
              queryAssignee,
              dateFrom,
              dateTo,
              dateField,
              stageForReq,
              categoryForReq,
              subForReq,
              reinquiry,
              leadViewKey,
              verificationStatusFromHeader,
              crmMonthWindowProp,
              leadsWorkspace,
              clientScopeRoleKey,
              requestAliasSet,
              userIdsForRequest,
              0,
              forceFilterMerge,
              includeLostPath,
              smBucketScope,
            ),
          ),
        );

        for (const page of remainingPages) {
          allLeads.push(...(Array.isArray(page.content) ? page.content : []));
        }
        return skipAssigneeScopeFilter ? allLeads : applyAssigneeScopeFilter(allLeads);
      };
      const fetchUnassignedSmInboxLeads = async (): Promise<ApiLead[]> => {
        const raw = await fetchAllPagesForAssignee("", undefined, undefined, "", true, true);
        return raw.filter(isUnassignedSalesInboxLead);
      };

      if (superAdminGlobalSearchActive || adminGlobalSearchAcrossPools) {
        return applySuperAdminPool(await fetchAllPagesForAssignee(""));
      }

      if (useTeamPersonFetch) {
        const teamAliases = effectiveAssigneeScope;
        const teamUserIds = effectiveAssigneeUserIds;
        const hubQueryJobs = hierarchyPersonFetchSeeds.flatMap((person) => {
          const names = Array.from(
            new Set(
              [person.displayName, ...person.aliases]
                .map((s) => s.trim())
                .filter(Boolean),
            ),
          );
          const preferred = names.filter(
            (n, idx) =>
              idx === 0 ||
              n.includes("_") ||
              (!n.includes(" ") && n === n.toLowerCase()),
          );
          const queryNames = (preferred.length > 0 ? preferred : names).slice(0, 2);
          const personIds = person.userId > 0 ? [person.userId] : teamUserIds;
          return queryNames.map((name) =>
            fetchAllPagesForAssignee(name, teamAliases, personIds),
          );
        });
        const [personChunks, teamFilterPool, freshPool, unassignedInbox] = await Promise.all([
          Promise.all(hubQueryJobs),
          fetchAllPagesForAssignee("", teamAliases, teamUserIds),
          fetchAllPagesForAssignee("", teamAliases, teamUserIds, "Fresh Lead"),
          includeUnassignedFreshForSmParity
            ? fetchUnassignedSmInboxLeads()
            : Promise.resolve([] as ApiLead[]),
        ]);
        const mergedTeamRows = dedupeAdminPoolLeads([
          ...(personChunks.flat() as ApiLead[]),
          ...teamFilterPool,
          ...freshPool,
          ...unassignedInbox,
        ]);
        return applySuperAdminPool(
          mergedTeamRows.sort(
            (a: ApiLead, b: ApiLead) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
          ),
        );
      }

      if (activeAssigneeScope.length <= 1 || useUnifiedAssigneeScopeFetch) {
        const base = await fetchAllPagesForAssignee(assigneeFetchSeed);
        if (includeUnassignedFreshForSmParity) {
          const unassignedInbox = await fetchUnassignedSmInboxLeads();
          return applySuperAdminPool(
            dedupeAdminPoolLeads([...base, ...unassignedInbox]).sort(
              (a: ApiLead, b: ApiLead) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
            ),
          );
        }
        return applySuperAdminPool(base);
      }

      const chunks = await Promise.all(
        activeAssigneeScope.map((assigneeName) => fetchAllPagesForAssignee(assigneeName)),
      );
      const mergedScopeRows = dedupeAdminPoolLeads(chunks.flat() as ApiLead[]);
      if (includeUnassignedFreshForSmParity) {
        const unassignedInbox = await fetchUnassignedSmInboxLeads();
        return applySuperAdminPool(
          dedupeAdminPoolLeads([...mergedScopeRows, ...unassignedInbox]).sort(
            (a: ApiLead, b: ApiLead) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
          ),
        );
      }
      return applySuperAdminPool(
        mergedScopeRows.sort(
          (a: ApiLead, b: ApiLead) => parseLeadSortTimestamp(b) - parseLeadSortTimestamp(a),
        ),
      );
    },
    [
      authRoleProp,
      crmMonthWindowProp,
      currentRole,
      dateFrom,
      dateTo,
      dateField,
      debouncedSearch,
      effectiveAssignee,
      activeAssigneeScope,
      effectiveAssigneeScope,
      effectiveAssigneeUserIds,
      hierarchyPersonFetchSeeds,
      salesManagerFilter,
      salesExecFilter,
      effectivePresalesExecFilter,
      salesHierarchyFilterActive,
      leadViewKey,
      milestoneStage,
      milestoneStageCategory,
      milestoneSubStage,
      reinquiry,
      verificationStatusFromHeader,
      superAdminPresalesPoolActive,
      superAdminPresalesPoolSet,
      leadsWorkspace,
      superAdminGlobalSearchActive,
      adminGlobalSearchAcrossPools,
      clientScopeRoleKey,
      smBucketScope,
    ],
  );

  useEffect(() => {
    const roleKey = normalizeRole(authRoleProp ?? currentRole);
    if (!usesAdminLeadsApi(roleKey)) {
      setAdminPoolDisplayTotals(null);
      return;
    }
    if (roleKey !== "SUPER_ADMIN" && roleKey !== "SALES_ADMIN") {
      setAdminPoolDisplayTotals(null);
    }

    let cancelled = false;
    void (async () => {
      try {
        const summaryLeadTypeRaw = leadType.trim().toLowerCase() || "all";
        const summaryLeadType =
          summaryLeadTypeRaw === "verified" || summaryLeadTypeRaw === "ivr_call"
            ? "all"
            : summaryLeadTypeRaw;
        const salesScopedAssigneeFilterActive =
          leadsWorkspace === "sales" && salesHierarchyFilterActive;
        if (salesScopedAssigneeFilterActive) {
          const resolvedVerificationForScope =
            summaryLeadType === "verified"
              ? "verified"
              : debouncedSearch.trim()
                ? ""
                : verificationStatusFromHeader.trim() ||
                  defaultVerificationForLeadTypeFilter(
                    summaryLeadType,
                    leadsWorkspace,
                    verificationStatusFromHeader,
                    roleKey,
                  );
          // Journey rows for heatmap phases; Hub `/counts` for Total + byLeadType (IVR).
          const [scopedRows, hubCounts] = await Promise.all([
            fetchAllScopedMergedLeads(summaryLeadType, "updatedAt,desc", {
              ignoreMilestoneFilter: true,
            }),
            fetchAdminLeadsCounts(
              {
                workspace: "sales",
                search: debouncedSearch,
                assignee: effectiveAssignee,
                assigneeAliasSet:
                  activeAssigneeScope.length > 0 ? activeAssigneeScope : undefined,
                dateFrom,
                dateTo,
                dateField,
                crmMonthWindow: crmMonthWindowProp,
                verificationStatus: resolvedVerificationForScope,
                reinquiry,
                milestoneStage: "",
                milestoneStageCategory: "",
                milestoneSubStage: "",
                leadType: summaryLeadType,
              },
              getCrmAuthHeaders(),
            ).catch(() => null),
          ]);
          if (cancelled) return;
          const journeyRows = dedupeAdminPoolLeads(scopedRows);
          const fromRows = computeLeadTypeCountsFromRows(journeyRows);
          const hubByLeadType = hubCounts?.byLeadType;
          const hubHasByLeadType = Boolean(
            hubByLeadType && Object.keys(hubByLeadType).length > 0,
          );
          const hubTotal = Number(hubCounts?.totalElements ?? 0);
          const milestoneToolbarActive = Boolean(
            milestoneStage.trim() ||
              milestoneStageCategory.trim() ||
              milestoneSubStage.trim(),
          );
          const preferFilteredInventory = preferFilteredLeadInventoryOverHubCounts({
            dateField,
            dateFrom,
            dateTo,
            crmMonthWindow: crmMonthWindowProp,
            assignee: effectiveAssignee,
            assigneeAliasSet:
              activeAssigneeScope.length > 0 ? activeAssigneeScope : undefined,
            search: debouncedSearch,
            reinquiry,
            milestoneStage,
            milestoneStageCategory,
            milestoneSubStage,
            leadType: summaryLeadType,
          });
          const baseCounts =
            !preferFilteredInventory && hubHasByLeadType
            ? adminByLeadTypeToSourceCounts(
                hubByLeadType,
                Math.max(hubTotal, fromRows.all, journeyRows.length),
              )
            : fromRows;
          if (!preferFilteredInventory && hubHasByLeadType) {
            baseCounts.all = Math.max(hubTotal, Number(baseCounts.all ?? 0), fromRows.all);
            for (const t of CRM_LEAD_TYPES) {
              baseCounts[t] = Math.max(
                Number(hubByLeadType?.[t] ?? 0),
                Number(fromRows[t] ?? 0),
              );
            }
          }
          const ivrRaised = overlayIvrLeadTypeCountsFromRows(baseCounts, journeyRows);
          const verifiedCount = journeyRows.filter((lead) => isCrmLeadVerified(lead)).length;
          const summaryTotals = computeJourneySummaryCounts(journeyRows);
          const milestoneMap = milestoneCountsFromLeads(journeyRows, "sales");
          setLeadTypeCountsPrimary(ivrRaised);
          setLeadTypeCountsAllRows(ivrRaised);
          const adminInsightOpts = salesAdminPoolInsightOpts(
            currentUserName ?? "",
            activeAssigneeScope.length > 0
              ? activeAssigneeScope
              : managerTeamNamesFromHeader.length > 0
                ? managerTeamNamesFromHeader
                : managerTeamNames,
            dateFrom,
            dateTo,
          );
          const insightPool =
            activeAssigneeScope.length > 0
              ? filterLeadsByAssigneeScope(journeyRows, activeAssigneeScope, {
                  userIds: effectiveAssigneeUserIds,
                  exact: Boolean(
                    salesExecFilter.trim() || effectivePresalesExecFilter.trim(),
                  ),
                })
              : journeyRows;
          const countsWithInsights = roleUsesAdminPoolInsightTiles(roleKey)
            ? mergeSalesPoolInsightCounts(ivrRaised, insightPool, adminInsightOpts)
            : { ...ivrRaised };
          setLeadTypeCounts({
            ...countsWithInsights,
            verified: verifiedCount,
          });
          const summaryKey = `${summaryTotals.lead}:${summaryTotals.opportunity}:${journeyRows.length}`;
          if (lastHeatmapSummaryKeyRef.current !== summaryKey) {
            lastHeatmapSummaryKeyRef.current = summaryKey;
            onHeatmapSummarySyncRef.current?.(summaryTotals);
          }
          const milestoneKey = Object.keys(milestoneMap).length
            ? JSON.stringify(milestoneMap)
            : "";
          if (lastAdminMilestoneCountsKeyRef.current !== milestoneKey) {
            lastAdminMilestoneCountsKeyRef.current = milestoneKey;
            onAdminMilestoneCountsSyncRef.current?.(milestoneMap, leadsWorkspace);
          }
          /**
           * Phase cards stay on the full SE/SM pool (`ignoreMilestoneFilter`).
           * Total Leads must follow Stage/Category/Sub Stage when those are set —
           * otherwise the pill stays at the unfiltered pool (e.g. 221) while the
           * table shows Discovery Won only. Also covers my/team views where the
           * milestone table effect does not run.
           */
          const displayTotal = milestoneToolbarActive
            ? journeyRows.filter((lead) =>
                leadMatchesWorkspaceMilestoneFilter(
                  lead,
                  leadsWorkspace,
                  milestoneStage,
                  milestoneStageCategory,
                  milestoneSubStage,
                ),
              ).length
            : preferFilteredInventory
              ? Math.max(
                  journeyRows.length,
                  ivrRaised.all || 0,
                  summaryTotals.lead + summaryTotals.opportunity,
                )
              : Math.max(hubTotal, journeyRows.length, ivrRaised.all || 0);
          setVisibleFilteredTotal(displayTotal);
          setAdminPoolDisplayTotals({
            uniquePrimary: displayTotal,
            totalRows: displayTotal,
          });
          return;
        }
        const resolvedVerification =
          summaryLeadType === "verified"
            ? "verified"
            : debouncedSearch.trim()
              ? ""
              : verificationStatusFromHeader.trim() ||
                defaultVerificationForLeadTypeFilter(
                  summaryLeadType,
                  leadsWorkspace,
                  verificationStatusFromHeader,
                  roleKey,
                );
        if (salesHierarchyFilterActive) {
          return;
        }
        const filterInput = {
          workspace: leadsWorkspace,
          search: debouncedSearch,
          assignee: effectiveAssignee,
          dateFrom,
          dateTo,
          dateField,
          crmMonthWindow: crmMonthWindowProp,
          verificationStatus: resolvedVerification,
          reinquiry,
          milestoneStage: "",
          milestoneStageCategory: "",
          milestoneSubStage: "",
          leadType: summaryLeadType,
        };
        const authHeaders = getCrmAuthHeaders();
        const fetchCrossPoolCounts = roleKey === "SUPER_ADMIN";
        let heatmapData;
        if (fetchCrossPoolCounts) {
          const crossPoolShared = {
            search: debouncedSearch,
            assignee: effectiveAssignee,
            dateFrom,
            dateTo,
            dateField,
            crmMonthWindow: crmMonthWindowProp,
            summaryLeadType,
            verificationStatusProp: debouncedSearch.trim()
              ? ""
              : verificationStatusFromHeader,
            reinquiry,
            roleKey,
            viewerWorkspace: leadsWorkspace,
          };
          const [salesData, presalesData] = await Promise.all([
            fetchAdminLeadsHeatmapData(
              buildCrossPoolHeatmapFilterInput("sales", crossPoolShared),
              authHeaders,
            ),
            fetchAdminLeadsHeatmapData(
              buildCrossPoolHeatmapFilterInput("presales", crossPoolShared),
              authHeaders,
            ),
          ]);
          if (cancelled) return;
          setCrossPoolLeadTypeCounts({
            sales: pickLeadTypeCountsFromHeatmap(salesData),
            presales: pickLeadTypeCountsFromHeatmap(presalesData),
          });
          heatmapData = leadsWorkspace === "presales" ? presalesData : salesData;
        } else {
          setCrossPoolLeadTypeCounts(null);
          heatmapData = await fetchAdminLeadsHeatmapData(filterInput, authHeaders);
        }
        if (cancelled) return;
        const preferFilteredInventory = preferFilteredLeadInventoryOverHubCounts({
          dateField,
          dateFrom,
          dateTo,
          crmMonthWindow: crmMonthWindowProp,
          assignee: effectiveAssignee,
          assigneeAliasSet:
            activeAssigneeScope.length > 0 ? activeAssigneeScope : undefined,
          search: debouncedSearch,
          reinquiry,
          leadType: summaryLeadType,
        });
        const poolTotal = Number(heatmapData.totalElements ?? heatmapData.leads.length ?? 0);
        const uniquePrimaryPool = Number(
          heatmapData.uniquePrimaryTotal ?? heatmapData.pipelineTotal ?? poolTotal,
        );
        const milestoneToolbarActive = Boolean(
          milestoneStage.trim() ||
            milestoneStageCategory.trim() ||
            milestoneSubStage.trim(),
        );
        // Full-pool heatmap must not overwrite Total Leads when stage/category/substage
        // filter is on (milestone table effect owns that total — Super Admin + Sales Admin).
        if (
          (roleKey === "SUPER_ADMIN" || roleKey === "SALES_ADMIN") &&
          !salesHierarchyFilterActive &&
          activeAssigneeScope.length === 0 &&
          !milestoneToolbarActive &&
          // Lead-type / IVR tile filters own table totals — do not reset to full pool.
          summaryLeadTypeRaw === "all"
        ) {
          const customers =
            leadsWorkspace === "sales"
              ? Math.max(poolTotal, uniquePrimaryPool)
              : uniquePrimaryPool > 0
                ? uniquePrimaryPool
                : poolTotal;
          // Sales: Total Leads = Hub `/counts` when unfiltered; filtered → journey pool.
          const rows =
            leadsWorkspace === "sales"
              ? Math.max(poolTotal, customers)
              : Math.max(poolTotal, customers);
          if (customers > 0 || rows > 0 || preferFilteredInventory) {
            setAdminPoolDisplayTotals({ uniquePrimary: customers, totalRows: rows });
            setVisibleFilteredTotal(customers);
          }
        }
        const primaryTypes = heatmapData.leadTypeCountsPrimaryUnique;
        const allRowTypes = heatmapData.leadTypeCountsAllRows;
        setLeadTypeCountsPrimary(primaryTypes?.all > 0 ? primaryTypes : null);
        setLeadTypeCountsAllRows(allRowTypes?.all > 0 ? allRowTypes : null);
        const base =
          primaryTypes?.all > 0
            ? { ...primaryTypes }
            : heatmapData.leadTypeCounts?.all > 0
              ? { ...heatmapData.leadTypeCounts }
              : adminByLeadTypeToSourceCounts(undefined, poolTotal);
        const milestoneMap = heatmapData.milestoneCounts;
        const summaryTotals =
          leadsWorkspace === "sales"
            ? (heatmapData.summaryTotals ??
              salesJourneySummaryFromMilestoneCounts(milestoneMap))
            : {
                lead: heatmapData.uniquePrimaryTotal ?? heatmapData.pipelineTotal ?? poolTotal,
                opportunity: 0,
              };
        const superAdminCrossPoolSearch =
          roleKey === "SUPER_ADMIN" && debouncedSearch.trim().length > 0;
        if (!superAdminCrossPoolSearch) {
          const summaryKey = `${poolTotal}:${summaryTotals.lead}:${summaryTotals.opportunity}`;
          if (lastHeatmapSummaryKeyRef.current !== summaryKey) {
            lastHeatmapSummaryKeyRef.current = summaryKey;
            onHeatmapSummarySyncRef.current?.(summaryTotals);
          }
        }
        const milestoneKey = Object.keys(milestoneMap).length
          ? JSON.stringify(milestoneMap)
          : "";
        if (lastAdminMilestoneCountsKeyRef.current !== milestoneKey) {
          lastAdminMilestoneCountsKeyRef.current = milestoneKey;
          onAdminMilestoneCountsSyncRef.current?.(milestoneMap, leadsWorkspace);
        }
        if (leadsWorkspace === "presales") {
          onAdminPresalesSummarySyncRef.current?.(
            heatmapData.leads.length > 0
              ? presalesSummaryMetricsFromLeads(heatmapData.leads)
              : {
                  totalMonth: poolTotal,
                  verifiedMonth: heatmapData.verifiedCount,
                  teamVerifiedMonth: 0,
                },
          );
        }
        const adminInsightOpts = salesAdminPoolInsightOpts(
          currentUserName ?? "",
          managerTeamNamesFromHeader.length > 0
            ? managerTeamNamesFromHeader
            : managerTeamNames,
          dateFrom,
          dateTo,
        );
        const adminInsightPool =
          heatmapData.primaryRows.length > 0
            ? heatmapData.primaryRows
            : salesInsightCountLeads(heatmapData.leads);
        const ivrPool =
          heatmapData.primaryRows.length > 0
            ? heatmapData.primaryRows
            : heatmapData.leads;
        const ivrAdjustedBase = overlayIvrLeadTypeCountsFromRows(base, ivrPool);
        const countsWithInsights =
          roleUsesAdminPoolInsightTiles(roleKey) && leadsWorkspace === "sales"
            ? mergeSalesPoolInsightCounts(ivrAdjustedBase, adminInsightPool, adminInsightOpts)
            : { ...ivrAdjustedBase };
        setLeadTypeCounts({
          ...countsWithInsights,
          verified: Number(heatmapData.verifiedCount ?? 0),
        });
      } catch {
        if (!cancelled) {
          setLeadTypeCounts({});
          setLeadTypeCountsPrimary(null);
          setLeadTypeCountsAllRows(null);
          setAdminPoolDisplayTotals(null);
          setCrossPoolLeadTypeCounts(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    authRoleProp,
    currentRole,
    currentUserName,
    managerTeamNames,
    managerTeamNamesFromHeader,
    activeAssigneeScope,
    debouncedSearch,
    leadType,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    reinquiry,
    verificationStatusFromHeader,
    crmMonthWindowProp,
    dateFrom,
    dateTo,
    dateField,
    effectiveAssignee,
    activeAssigneeScope,
    fetchAllScopedMergedLeads,
    salesHierarchyFilterActive,
    salesExecFilter,
    salesManagerFilter,
    salesAdminFilter,
    assignee,
    leadsWorkspace,
  ]);

  useEffect(() => {
    const roleKey = normalizeRole(authRoleProp ?? currentRole);
    const milestoneToolbarActive = Boolean(
      milestoneStage.trim() || milestoneStageCategory.trim() || milestoneSubStage.trim(),
    );
    const useAdminMilestoneTable =
      usesAdminLeadsApi(roleKey) &&
      leadViewKey !== "my" &&
      leadViewKey !== "team" &&
      milestoneToolbarActive;

    if (!useAdminMilestoneTable) {
      setAdminMilestoneTableLeads(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    void (async () => {
      try {
        const summaryLeadTypeRaw = leadType.trim().toLowerCase() || "all";
        const summaryLeadType =
          summaryLeadTypeRaw === "verified" || summaryLeadTypeRaw === "ivr_call"
            ? "all"
            : summaryLeadTypeRaw;
        const resolvedVerification =
          summaryLeadType === "verified"
            ? "verified"
            : debouncedSearch.trim()
              ? ""
              : verificationStatusFromHeader.trim() ||
                defaultVerificationForLeadTypeFilter(
                  summaryLeadType,
                  leadsWorkspace,
                  verificationStatusFromHeader,
                  roleKey,
                );
        const milestoneAliasSet =
          effectiveAssigneeScope.length > 0
            ? effectiveAssigneeScope
            : activeAssigneeScope.length > 0
              ? activeAssigneeScope
              : undefined;

        let leads: ApiLead[];
        let total: number;

        /** SALES_ADMIN + Sales Mgr/Exec toolbar: use same scoped pool as heatmap (not manager name only). */
        if (salesHierarchyFilterActive) {
          const scopedRows = await fetchAllScopedMergedLeads(summaryLeadType, sort);
          const inventoryRows =
            leadsWorkspace === "sales"
              ? dedupeAdminPoolLeads(scopedRows)
              : scopedRows;
          leads = inventoryRows.filter((lead) =>
            leadMatchesWorkspaceMilestoneFilter(
              lead,
              leadsWorkspace,
              milestoneStage,
              milestoneStageCategory,
              milestoneSubStage,
            ),
          );
          total = leads.length;
        } else {
          const result = await fetchAdminLeadsMilestoneFiltered(
            {
              workspace: leadsWorkspace,
              search: debouncedSearch,
              assignee: milestoneAliasSet?.[0]?.trim() || effectiveAssignee,
              assigneeAliasSet: milestoneAliasSet,
              dateFrom,
              dateTo,
              dateField,
              crmMonthWindow: crmMonthWindowProp,
              verificationStatus: resolvedVerification,
              reinquiry,
              leadType: summaryLeadType,
            },
            milestoneStage,
            milestoneStageCategory,
            milestoneSubStage,
            getCrmAuthHeaders(),
          );
          leads = result.leads;
          total = result.total;
        }

        if (cancelled) return;
        setAdminMilestoneTableLeads(leads);
        setVisibleFilteredTotal(total);
        if (
          roleKey === "SUPER_ADMIN" ||
          roleKey === "SALES_ADMIN" ||
          roleKey === "ADMIN" ||
          roleKey === "SALES_MANAGER" ||
          roleKey === "MANAGER"
        ) {
          // Journey inventory is id-merge — same basis as phase cards (not phone primary).
          setAdminPoolDisplayTotals({
            uniquePrimary: total,
            totalRows: total,
          });
        }
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : "Failed to load filtered leads";
        setError(msg);
        setAdminMilestoneTableLeads([]);
        setVisibleFilteredTotal(0);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    authRoleProp,
    currentRole,
    leadViewKey,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    debouncedSearch,
    leadType,
    reinquiry,
    verificationStatusFromHeader,
    crmMonthWindowProp,
    dateFrom,
    dateTo,
    dateField,
    effectiveAssignee,
    effectiveAssigneeScope,
    activeAssigneeScope,
    salesHierarchyFilterActive,
    fetchAllScopedMergedLeads,
    sort,
    leadsWorkspace,
  ]);

  useEffect(() => {
    const roleKey = normalizeRole(authRoleProp ?? currentRole);
    if (usesAdminLeadsApi(roleKey)) return;
    /**
     * PE/PM: table `load()` already syncs Total / phase / Lead Types from one BFF page.
     * A second full-pool walk raced the table and kept "Loading leads…" / counts spinning.
     * Still run when assignee scope needs a client inventory rebuild.
     */
    if (
      trustPresalesUpstreamLeadScope(roleKey) &&
      activeAssigneeScope.length === 0 &&
      !salesHierarchyFilterActive
    ) {
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const managerScopedTeam =
          effectiveAssigneeScope.length > 0
            ? effectiveAssigneeScope
            : managerTeamNamesFromHeader.length > 0
              ? managerTeamNamesFromHeader
              : managerTeamNames;
        const summaryLeadTypeRaw = leadType.trim().toLowerCase() || "all";
        const summaryLeadType =
          summaryLeadTypeRaw === "verified" || summaryLeadTypeRaw === "ivr_call"
            ? "all"
            : summaryLeadTypeRaw;
        // Must include lost-path rows — default inbox fetch strips them via excludeLostPath.
        const raw = await fetchAllScopedMergedLeads(summaryLeadType, "updatedAt,desc", {
          includeLostPath: true,
        });
        if (cancelled) return;
        const scopedTeam =
          managerScopedTeam.length > 0
            ? managerScopedTeam
            : managerTeamNamesFromHeader.length > 0
              ? managerTeamNamesFromHeader
              : managerTeamNames;
        const inboxScoped =
          usesClientWorkspaceInboxFilter(leadsWorkspace, roleKey) &&
          !isGlobalSearchActive &&
          !(
            leadViewKey === "combined" &&
            (roleKey === "SALES_MANAGER" || roleKey === "MANAGER")
          )
            ? filterLeadsForClientWorkspaceInbox(
              raw,
              leadsWorkspace,
              verificationStatusFromHeader,
            )
          : raw;
        const scoped =
          isGlobalSearchActive ||
          trustPresalesUpstreamLeadScope(roleKey) ||
          (leadViewKey === "combined" &&
            (roleKey === "SALES_MANAGER" || roleKey === "MANAGER"))
            ? inboxScoped
            : inboxScoped.filter((lead) => canViewLeadByRole(lead, roleKey));
        // Same id-merge as table/heatmap — without this SE My Assigned (341) diverged from
        // Lead+Opp Total (108) when mergeAll returned duplicate lead ids across sources.
        const journeyScoped =
          leadsWorkspace === "sales" ? dedupeAdminPoolLeads(scoped) : scoped;
        const base = computeLeadTypeCountsFromRows(journeyScoped);
        const summaryTotals = computeJourneySummaryCounts(journeyScoped);
        const milestoneMap = milestoneCountsFromLeads(journeyScoped, leadsWorkspace);
        // Total + My Assigned = full id-merged pool incl. lost (not Lead+Opp-only).
        // Lead/Opp cards still use summaryTotals (open journey phases).
        {
          const displayTotal = journeyScoped.length;
          setVisibleFilteredTotal(displayTotal);
          if (
            roleKey === "SALES_MANAGER" ||
            roleKey === "MANAGER" ||
            roleKey === "SALES_EXECUTIVE"
          ) {
            setAdminPoolDisplayTotals({
              uniquePrimary: displayTotal,
              totalRows: displayTotal,
            });
          }
          const summaryKey = `${summaryTotals.lead}:${summaryTotals.opportunity}:${journeyScoped.length}`;
          if (lastHeatmapSummaryKeyRef.current !== summaryKey) {
            lastHeatmapSummaryKeyRef.current = summaryKey;
            onHeatmapSummarySyncRef.current?.(summaryTotals);
          }
          const milestoneKey = Object.keys(milestoneMap).length
            ? JSON.stringify(milestoneMap)
            : "";
          if (lastAdminMilestoneCountsKeyRef.current !== milestoneKey) {
            lastAdminMilestoneCountsKeyRef.current = milestoneKey;
            onAdminMilestoneCountsSyncRef.current?.(milestoneMap, leadsWorkspace);
          }
        }

        if (isPresalesRole(roleKey) || superAdminPresalesPoolActive) {
          setLeadTypeCounts({
            ...base,
            all: journeyScoped.length,
            verified: 0,
          });
          return;
        }

        const smMineTeam =
          roleKey === "SALES_MANAGER"
            ? countSalesManagerMineVsTeam(
                journeyScoped,
                currentUserName ?? "",
                scopedTeam,
              )
            : { managerMine: 0, teamLeads: 0 };
        const insightViewerRole =
          roleKey === "SALES_ADMIN" ? "SALES_MANAGER" : roleKey;
        const insightLeadViewForRole: "default" | "my" | "team" =
          roleKey === "SALES_ADMIN" ? "default" : insightLeadView;
        const insightPool = salesInsightCountLeads(journeyScoped);
        const insightCountOpts = {
          viewerRole: insightViewerRole,
          currentUserName: currentUserName ?? "",
          managerTeamNames: scopedTeam,
          leadView: insightLeadViewForRole,
          dateFrom,
          dateTo,
          ...(roleKey === "SALES_EXECUTIVE"
            ? {
                assigneeUserId: currentUserId,
                assigneeAliasNorms: currentUserAliases,
              }
            : {}),
        };
        const insights = computeFollowUpInsightCounts(insightPool, insightCountOpts);
        const milestoneTiles = computeMilestoneTileCounts(insightPool, insightCountOpts);
        // Raw journey pool: lost-aware dedupe inside computeLostSegmentCounts.
        const lostSegment = computeLostSegmentCounts(journeyScoped, insightCountOpts);
        setLeadTypeCounts({
          ...base,
          // My Assigned / Leads for Month = Total Leads (full inventory incl. lost).
          all: journeyScoped.length,
          ...insights,
          ...milestoneTiles,
          ...lostSegment,
          managerMine: smMineTeam.managerMine,
          team: smMineTeam.teamLeads,
        });
      } catch {
        if (!cancelled) {
          setLeadTypeCounts({});
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    authRoleProp,
    currentRole,
    currentUserName,
    managerTeamNames,
    managerTeamNamesFromHeader,
    canViewLeadByRole,
    fetchAllScopedMergedLeads,
    debouncedSearch,
    leadType,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    reinquiry,
    verificationStatusFromHeader,
    crmMonthWindowProp,
    dateFrom,
    dateTo,
    insightLeadView,
    isGlobalSearchActive,
    effectiveAssigneeScopeKey,
    activeAssigneeScope.length,
    salesHierarchyFilterActive,
    superAdminPresalesPoolActive,
    leadsWorkspace,
  ]);

  const load = useCallback(async (opts?: { forceNetwork?: boolean }) => {
    const roleKeyForLoad = normalizeRole(authRoleProp ?? currentRole);
    /** Insight tiles use a dedicated full-pool effect (not paged Hub fetches). */
    if (insightTableMode !== null) {
      return;
    }

    setInsightTablePoolLeads(null);

    const requestPage = page;
    const requestSize = size;
    const requestLeadType = leadType;
    const cacheKey = buildLeadsListCacheKey({
      requestPage,
      requestSize,
      requestLeadType,
      sort,
      debouncedSearch,
      dateFrom,
      dateTo,
      dateField,
      milestoneStage,
      milestoneStageCategory,
      milestoneSubStage,
      reinquiry,
      leadViewKey,
      verificationStatusFromHeader,
      crmMonthWindowProp,
      activeAssigneeScopeKey,
      leadsWorkspace,
      roleKeyForLoad,
      insightModeActive: false,
      /** Bust caches: PE/PM trust Hub paged (avoid stale full-inventory hang caches). */
      tablePagination: "exclude-lost-before-slice-v10-presales-hub-paged",
    });
    const cached = opts?.forceNetwork ? null : readLeadsListCache(cacheKey);

    setError(null);
    if (cached) {
      setData(cached.data);
      // Prefer Lead+Opp from cached page meta — old caches stored lost-excluded pager size.
      const cachedBadge = journeyBadgeTotalFromPage(cached.data);
      if (cachedBadge > 0) {
        setVisibleFilteredTotal(cachedBadge);
      } else if (cached.visibleFilteredTotal !== null) {
        setVisibleFilteredTotal(cached.visibleFilteredTotal);
      }
      setLoading(false);
      if (shouldRestoreLeadsListScroll()) {
        const scrollY = getPersistedLeadsScrollY();
        if (scrollY !== null) scheduleLeadsListScrollRestore(scrollY);
      }
    } else if (!opts?.forceNetwork) {
      setLoading(true);
      setData(null);
    }

    try {

      const applyAdminTotalsFromTablePage = (pageJson: SpringPage<ApiLead>) => {
        const pageContentLen = Array.isArray(pageJson.content) ? pageJson.content.length : 0;
        const totalRows = Number(pageJson.totalRowCount ?? pageJson.totalElements ?? 0);
        const uniquePrimary = journeyBadgeTotalFromPage(pageJson);
        const pageSizeHint = Number(pageJson.size ?? 0);
        /**
         * Hub/BFF sometimes echoes the current page size as totalElements (e.g. 20 of 20).
         * Do not treat a real short page (e.g. 4 IVR rows of 4 total) as that bug.
         * Filtered pools often fit on one page — always trust total when list filters are on.
         */
        const preferFilteredInventory = preferFilteredLeadInventoryOverHubCounts({
          dateField,
          dateFrom,
          dateTo,
          crmMonthWindow: crmMonthWindowProp,
          assignee: effectiveAssignee,
          assigneeAliasSet:
            activeAssigneeScope.length > 0 ? activeAssigneeScope : undefined,
          search: debouncedSearch,
          reinquiry,
          milestoneStage,
          milestoneStageCategory,
          milestoneSubStage,
          leadType: requestLeadType,
        });
        const looksLikePageSizedTotal =
          !preferFilteredInventory &&
          pageSizeHint > 0 &&
          pageContentLen === pageSizeHint &&
          totalRows === pageSizeHint &&
          uniquePrimary === pageSizeHint;

        if (looksLikePageSizedTotal) {
          // Keep heatmap-driven pool totals; do not overwrite with page size (e.g. 20).
          return;
        }

        // Sales hierarchy (e.g. Aman): Hub `/counts.totalElements` owns Total —
        // do not replace with incomplete merge page length (34 vs 37).
        // When Stage/Category/date/search narrow the pool, prefer page inventory.
        if (
          leadsWorkspace === "sales" &&
          salesHierarchyFilterActive &&
          !preferFilteredInventory &&
          !isIvrCallFilterKey(requestLeadType) &&
          (requestLeadType.trim().toLowerCase() || "all") === "all"
        ) {
          return;
        }

        setVisibleFilteredTotal(
          Number.isFinite(uniquePrimary) && uniquePrimary > 0
            ? uniquePrimary
            : Number.isFinite(totalRows)
              ? totalRows
              : 0,
        );
        if (
          roleKeyForLoad === "SUPER_ADMIN" ||
          roleKeyForLoad === "SALES_ADMIN" ||
          roleKeyForLoad === "SALES_MANAGER" ||
          roleKeyForLoad === "MANAGER"
        ) {
          setAdminPoolDisplayTotals({
            uniquePrimary:
              Number.isFinite(uniquePrimary) && uniquePrimary >= 0
                ? uniquePrimary
                : totalRows,
            totalRows: Math.max(totalRows, uniquePrimary || 0),
          });
        }
      };

      const applyLoadedPageMeta = (pageJson: SpringPage<ApiLead>, usePageMetaForUi: boolean) => {
        setData(pageJson);
        const preferFilteredInventory = preferFilteredLeadInventoryOverHubCounts({
          dateField,
          dateFrom,
          dateTo,
          crmMonthWindow: crmMonthWindowProp,
          assignee: effectiveAssignee,
          assigneeAliasSet:
            activeAssigneeScope.length > 0 ? activeAssigneeScope : undefined,
          search: debouncedSearch,
          reinquiry,
          milestoneStage,
          milestoneStageCategory,
          milestoneSubStage,
          leadType: requestLeadType,
        });
        const superAdminCrossPoolSearch =
          roleKeyForLoad === "SUPER_ADMIN" && debouncedSearch.trim().length > 0;
        if (superAdminCrossPoolSearch) {
          setSuperAdminSearchPoolTotals({
            sales: Number(pageJson.salesSearchTotal ?? 0),
            presales: Number(pageJson.presalesSearchTotal ?? 0),
          });
        } else {
          setSuperAdminSearchPoolTotals(null);
        }
        if (usePageMetaForUi) {
          if (isIvrCallFilterKey(requestLeadType)) {
            const ivrTotal = Number(pageJson.totalElements ?? 0);
            setVisibleFilteredTotal(ivrTotal);
            if (
              roleKeyForLoad === "SUPER_ADMIN" ||
              roleKeyForLoad === "SALES_ADMIN" ||
              roleKeyForLoad === "SALES_MANAGER" ||
              roleKeyForLoad === "MANAGER"
            ) {
              setAdminPoolDisplayTotals({
                uniquePrimary: ivrTotal,
                totalRows: Number(pageJson.totalRowCount ?? ivrTotal),
              });
            }
          } else if (
            usesAdminLeadsApi(roleKeyForLoad) &&
            leadViewKey !== "my" &&
            leadViewKey !== "team"
          ) {
            // Milestone phase table owns Total Leads (= card count). Do not overwrite with
            // unscoped merge/admin page totals while STAGE filter is active.
            const milestoneToolbarActive = Boolean(
              milestoneStage.trim() ||
                milestoneStageCategory.trim() ||
                milestoneSubStage.trim(),
            );
            if (!milestoneToolbarActive || preferFilteredInventory) {
              applyAdminTotalsFromTablePage(pageJson);
            }
          } else {
            /**
             * SM/SE/PM client inventory: Total Leads badge = Lead+Opp journey summary.
             * `totalElements` is the lost-excluded table pager (was stuck at ~474 while
             * cards showed 1129+361). Prefer summaryTotals / uniquePrimaryTotal.
             */
            const badgeTotal = journeyBadgeTotalFromPage(pageJson);
            setVisibleFilteredTotal(badgeTotal);
            if (
              roleKeyForLoad === "SALES_MANAGER" ||
              roleKeyForLoad === "MANAGER" ||
              roleKeyForLoad === "SALES_EXECUTIVE" ||
              trustPresalesUpstreamLeadScope(roleKeyForLoad)
            ) {
              setAdminPoolDisplayTotals({
                uniquePrimary: badgeTotal,
                totalRows: Math.max(
                  Number(pageJson.totalRowCount ?? 0),
                  badgeTotal,
                ),
              });
            }
            // PE/PM: BFF page meta owns Total + phase counts (no second full-pool walk).
            if (
              trustPresalesUpstreamLeadScope(roleKeyForLoad) &&
              leadsWorkspace === "presales" &&
              badgeTotal >= 0
            ) {
              onAdminPresalesSummarySyncRef.current?.({
                totalMonth: badgeTotal,
                verifiedMonth: 0,
                teamVerifiedMonth: 0,
              });
            }
          }
        } else if (
          preferFilteredInventory ||
          Boolean(
            milestoneStage.trim() ||
              milestoneStageCategory.trim() ||
              milestoneSubStage.trim(),
          )
        ) {
          // List filters: prefer Lead+Opp summary when present (matches heatmap cards).
          const filteredTotal = journeyBadgeTotalFromPage(pageJson);
          setVisibleFilteredTotal(filteredTotal);
          if (
            preferFilteredInventory &&
            (roleKeyForLoad === "SUPER_ADMIN" ||
              roleKeyForLoad === "SALES_ADMIN" ||
              roleKeyForLoad === "SALES_MANAGER" ||
              roleKeyForLoad === "MANAGER")
          ) {
            setAdminPoolDisplayTotals({
              uniquePrimary: filteredTotal,
              totalRows: Number(pageJson.totalRowCount ?? filteredTotal),
            });
          }
        } else {
          /**
           * Unfiltered admin/SM: Total Leads = Lead+Opp journey summary first,
           * then uniquePrimaryTotal. Never prefer lost-excluded `totalElements`.
           */
          const journeyTotal = journeyBadgeTotalFromPage(pageJson);
          if (journeyTotal > 0) {
            setVisibleFilteredTotal(journeyTotal);
            if (
              roleKeyForLoad === "SUPER_ADMIN" ||
              roleKeyForLoad === "SALES_ADMIN" ||
              roleKeyForLoad === "SALES_MANAGER" ||
              roleKeyForLoad === "MANAGER"
            ) {
              setAdminPoolDisplayTotals({
                uniquePrimary: journeyTotal,
                totalRows: Math.max(
                  Number(pageJson.totalRowCount ?? 0),
                  journeyTotal,
                ),
              });
            }
          } else {
          setVisibleFilteredTotal(null);
          }
        }
        /**
         * SM/SE: insight effect owns Lead Types from the id-merged full journey.
         * Never merge paged `sourceCounts` — that inflated SE My Assigned (341) above
         * Lead+Opp Total (108) when duplicates raced with the table page.
         * PE/PM: Hub JWT scope + BFF merge meta is authoritative — apply sourceCounts
         * so Lead Types populate without a competing full-pool download.
         */
        if (
          usePageMetaForUi &&
          pageJson.sourceCounts &&
          (!requiresClientScopedDataset ||
            trustPresalesUpstreamLeadScope(roleKeyForLoad))
        ) {
          const sourceCounts = pageJson.sourceCounts;
          if (preferFilteredInventory) {
            // Keep insight tiles (lost segment / follow-up / meetings) computed in parallel.
            setLeadTypeCounts((prev) => ({
              ...prev,
              ...sourceCounts,
              all: Number(sourceCounts.all ?? pageJson.totalElements ?? 0),
            }));
          } else {
          // Never lower Hub Total / IVR with incomplete merge page meta (Aman 34/3).
          setLeadTypeCounts((prev) => {
            const nextAll = Math.max(
              Number(prev.all ?? 0),
              Number(sourceCounts.all ?? pageJson.totalElements ?? 0),
            );
            const nextIvr = Math.max(
              Number(prev.ivrlead ?? 0),
              Number(sourceCounts.ivrlead ?? 0),
            );
            return {
              ...prev,
              ...sourceCounts,
              all: nextAll,
              ivrlead: nextIvr,
            };
          });
          }
        } else if (preferFilteredInventory && pageJson.sourceCounts) {
          const sourceCounts = pageJson.sourceCounts;
          setLeadTypeCounts((prev) => ({
            ...prev,
            ...sourceCounts,
            all: Number(sourceCounts.all ?? pageJson.totalElements ?? 0),
          }));
        }
        if (pageJson.accessDeniedLeadTypes?.length) {
          notifyError(
            `Could not load lead types: ${pageJson.accessDeniedLeadTypes.join(", ")}. Check your role or sign in again.`,
          );
        }
        if (pageJson.apiUnavailable && pageJson.message?.trim()) {
          setError(pageJson.message.trim());
        }
        if (
          usePageMetaForUi &&
          pageJson.summaryTotals &&
          !superAdminCrossPoolSearch &&
          !salesHierarchyFilterActive
        ) {
          const st = pageJson.summaryTotals;
          const summaryKey = `${st.lead}:${st.opportunity}`;
          if (lastHeatmapSummaryKeyRef.current !== summaryKey) {
            lastHeatmapSummaryKeyRef.current = summaryKey;
            onHeatmapSummarySyncRef.current?.(st);
          }
        } else if (
          !usePageMetaForUi &&
          pageJson.summaryTotals &&
          (roleKeyForLoad === "SALES_MANAGER" ||
            roleKeyForLoad === "MANAGER" ||
            roleKeyForLoad === "SUPER_ADMIN" ||
            roleKeyForLoad === "SALES_ADMIN" ||
            roleKeyForLoad === "ADMIN") &&
          !superAdminCrossPoolSearch
        ) {
          // Page merge returns journey summary — sync Lead/Opp cards without waiting on heatmap.
          const st = pageJson.summaryTotals;
          const summaryKey = `${st.lead}:${st.opportunity}`;
          if (lastHeatmapSummaryKeyRef.current !== summaryKey) {
            lastHeatmapSummaryKeyRef.current = summaryKey;
            onHeatmapSummarySyncRef.current?.(st);
          }
        }
        // SE / SM / PE: phase cards must use same id-merge milestone map as Lead/Opp/Total.
        const mc = pageJson.milestoneCounts;
        if (
          mc &&
          Object.keys(mc).length > 0 &&
          (roleKeyForLoad === "SALES_EXECUTIVE" ||
            roleKeyForLoad === "SALES_MANAGER" ||
            roleKeyForLoad === "MANAGER" ||
            roleKeyForLoad === "PRESALES_EXECUTIVE" ||
            roleKeyForLoad === "PRESALES_MANAGER" ||
            roleKeyForLoad === "PRE_SALES")
        ) {
          const milestoneKey = JSON.stringify(mc);
          if (lastAdminMilestoneCountsKeyRef.current !== milestoneKey) {
            lastAdminMilestoneCountsKeyRef.current = milestoneKey;
            onAdminMilestoneCountsSyncRef.current?.(mc, leadsWorkspace);
          }
        }
      };

      const usePageMetaForUi =
        // SE/SM/PE journey pages build client inventory totals — always use them.
        requiresClientScopedDataset ||
        activeAssigneeScope.length > 1 ||
        salesHierarchyFilterActive ||
        isGlobalSearchActive ||
        trustPresalesUpstreamLeadScope(normalizeRole(authRoleProp ?? currentRole));
      const requested = {
        page: requestPage,
        size: requestSize,
        leadType: requestLeadType,
        milestoneStage,
      };
      console.info("[crm:leads] request", requested);
      const json = await fetchScopedMergedPage(
        requestPage,
        requestSize,
        requestLeadType,
        sort,
      );
      console.info("[crm:leads] response", {
        ...requested,
        contentLength: (json.content ?? []).length,
        totalElements: json.totalElements ?? 0,
      });
      if ((json.content?.length ?? 0) === 0 && page > 0) {
        const fallbackPage = page - 1;
        const fallbackRequested = { ...requested, page: fallbackPage };
        console.info("[crm:leads] empty page fallback", fallbackRequested);
        const fallbackJson = await fetchScopedMergedPage(
          fallbackPage,
          size,
          leadType,
          sort,
        );
        console.info("[crm:leads] fallback response", {
          ...fallbackRequested,
          contentLength: (fallbackJson.content ?? []).length,
          totalElements: fallbackJson.totalElements ?? 0,
        });
        setPage(fallbackPage);
        applyLoadedPageMeta(fallbackJson, usePageMetaForUi);
        writeLeadsListCache(
          cacheKey,
          fallbackJson,
          journeyBadgeTotalFromPage(fallbackJson),
        );
        return;
      }
      applyLoadedPageMeta(json, usePageMetaForUi);
      // Cache Total badge as Lead+Opp — never lost-excluded table pager size.
      writeLeadsListCache(cacheKey, json, journeyBadgeTotalFromPage(json));
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load leads";
      if (msg.toLowerCase().includes("session expired")) {
        window.dispatchEvent(new Event("crm:auth-expired"));
        return;
      }
      setError(msg);
      setData(null);
      setAdminPoolDisplayTotals(null);
    } finally {
      setLoading(false);
      if (shouldRestoreLeadsListScroll()) {
        const scrollY = getPersistedLeadsScrollY();
        if (scrollY !== null) scheduleLeadsListScrollRestore(scrollY);
        clearLeadsScrollRestoreFlag();
      }
    }
  }, [
    dateFrom,
    dateTo,
    debouncedSearch,
    activeAssigneeScopeKey,
    activeAssigneeScope,
    salesHierarchyFilterActive,
    effectiveAssigneeScopeKey,
    fetchScopedMergedPage,
    fetchAllScopedMergedLeads,
    leadType,
    milestoneStage,
    milestoneStageCategory,
    milestoneSubStage,
    reinquiry,
    insightTableMode,
    page,
    size,
    sort,
    leadViewKey,
    isGlobalSearchActive,
    requiresClientScopedDataset,
    verificationStatusFromHeader,
    crmMonthWindowProp,
    superAdminPresalesPoolActive,
    notifyError,
    authRoleProp,
    leadViewKey,
  ]);

  useEffect(() => {
    if (insightTableMode === null) {
      setInsightTablePoolLeads(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);
    setPage(0);
    void (async () => {
      try {
        const summaryLeadTypeRaw = leadType.trim().toLowerCase() || "all";
        const summaryLeadType =
          summaryLeadTypeRaw === "verified" || summaryLeadTypeRaw === "ivr_call"
            ? "all"
            : summaryLeadTypeRaw;
        const needsLostPathPool =
          isLostSegmentInsightMode(insightTableMode) ||
          insightTableMode === "lostQuoteSent";
        const scopedRows = await fetchAllScopedMergedLeads(summaryLeadType, sort, {
          includeLostPath: needsLostPathPool,
        });
        if (cancelled) return;
        // Lost Segment / lost quote drill-down: keep lost rows (no earliest-created collapse).
        let pool = needsLostPathPool
          ? scopedRows
          : salesInsightCountLeads(scopedRows);
        if (activeAssigneeScope.length > 0 || effectiveAssigneeUserIds.length > 0) {
          pool = filterLeadsByAssigneeScope(pool, activeAssigneeScope, {
            userIds: effectiveAssigneeUserIds,
            exact: Boolean(
              salesExecFilter.trim() || effectivePresalesExecFilter.trim(),
            ),
          });
        }
        setInsightTablePoolLeads(pool);
        setData({
          content: pool,
          totalElements: pool.length,
          totalPages: Math.max(1, Math.ceil(pool.length / Math.max(1, size))),
          size,
          number: 0,
        } as SpringPage<ApiLead>);
        setVisibleFilteredTotal(pool.length);
      } catch (e) {
        if (cancelled) return;
        const msg = e instanceof Error ? e.message : "Failed to load insight leads";
        setError(msg);
        setInsightTablePoolLeads([]);
        setVisibleFilteredTotal(0);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    insightTableMode,
    leadType,
    sort,
    dateFrom,
    dateTo,
    dateField,
    debouncedSearch,
    crmMonthWindowProp,
    verificationStatusFromHeader,
    reinquiry,
    leadViewKey,
    leadsWorkspace,
    activeAssigneeScope,
    size,
    fetchAllScopedMergedLeads,
    insightPoolRefreshNonce,
  ]);

  useEffect(() => {
    const roleKey = normalizeRole(authRoleProp ?? currentRole);
    const milestoneToolbarActive = Boolean(
      milestoneStage.trim() || milestoneStageCategory.trim() || milestoneSubStage.trim(),
    );
    if (
      usesAdminLeadsApi(roleKey) &&
      leadViewKey !== "my" &&
      leadViewKey !== "team" &&
      milestoneToolbarActive
    ) {
      return;
    }
    if (insightTableMode !== null) {
      return;
    }
    if (recoveryMode) {
      return;
    }
    void load();
  }, [load, authRoleProp, currentRole, leadViewKey, milestoneStage, milestoneStageCategory, milestoneSubStage, insightTableMode, recoveryMode]);

  const refreshRecoverySummary = useCallback(async () => {
    const roleKey = normalizeRole(authRoleProp ?? currentRole);
    const adminWorkspace =
      leadsWorkspace === "sales" || leadsWorkspace === "presales";
    if (
      (roleKey !== "SUPER_ADMIN" && roleKey !== "SALES_ADMIN") ||
      !adminWorkspace
    ) {
      return;
    }
    setRecoverySummaryLoading(true);
    try {
      // Toolbar pill: stable count (ghosts on) independent of recovery-pool filter toggle.
      const res = await recoveryPoolApi.summary(true);
      if (res.countRecovery !== undefined) {
        setRecoverySummaryCount(res.countRecovery);
      } else if (res.countEmptyAssignee !== undefined) {
        setRecoverySummaryCount(res.countEmptyAssignee);
      }
    } catch {
      setRecoverySummaryCount(undefined);
    } finally {
      setRecoverySummaryLoading(false);
    }
  }, [authRoleProp, currentRole, leadsWorkspace]);

  const loadRecoveryPool = useCallback(async () => {
    setRecoveryLoading(true);
    setRecoveryPoolError(null);
    try {
      const res = await recoveryPoolApi.list({
        includeGhostAssignees,
      });
      const raw = (Array.isArray(res.leads) ? res.leads : []) as RecoveryPoolLead[];
      setRecoveryRows(raw.map(mapRecoveryLeadToRow));
      onHeatmapSummarySyncRef.current?.(recoveryPoolSummaryTotals(raw));
      if (typeof res.count === "number") {
        setRecoverySummaryCount(res.count);
      }
      clearSelection();
      setPage(0);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Failed to load recovery pool";
      setRecoveryPoolError(msg);
      setRecoveryRows([]);
      onHeatmapSummarySyncRef.current?.({ lead: 0, opportunity: 0 });
    } finally {
      setRecoveryLoading(false);
    }
  }, [clearSelection, includeGhostAssignees]);

  useEffect(() => {
    void refreshRecoverySummary();
  }, [refreshRecoverySummary]);

  useEffect(() => {
    if (!recoveryMode) return;
    void loadRecoveryPool();
  }, [recoveryMode, loadRecoveryPool]);

  const toggleRecoveryMode = useCallback(() => {
    setRecoveryMode((prev) => {
      const next = !prev;
      if (next) {
        onPresalesSummaryClear?.();
      } else {
        setRecoveryPoolError(null);
        clearSelection();
        onHeatmapSummarySyncRef.current?.(null);
        void load();
      }
      return next;
    });
  }, [clearSelection, load, onPresalesSummaryClear]);

  const whatsappListActive = leadType.trim().toLowerCase() === "whatsapplead";

  /** MSG91 inbound hits Hub immediately — refresh on focus when WhatsApp list is open. */
  useEffect(() => {
    if (!whatsappListActive) return;
    const refreshWhatsappList = () => {
      void load({ forceNetwork: true });
      setLastRefreshTime(new Date());
    };
    const onVisibility = () => {
      if (document.visibilityState === "visible") refreshWhatsappList();
    };
    window.addEventListener("focus", refreshWhatsappList);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("focus", refreshWhatsappList);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [whatsappListActive, load]);

  useEffect(() => {
    const onInvalidate = () => {
      if (insightTableMode !== null) {
        setInsightPoolRefreshNonce((n) => n + 1);
      } else {
        void load({ forceNetwork: true });
      }
      setLastRefreshTime(new Date());
    };
    window.addEventListener("crm:leads-invalidate", onInvalidate);
    return () => window.removeEventListener("crm:leads-invalidate", onInvalidate);
  }, [load, insightTableMode]);

  const handleRefresh = useCallback(async () => {
    setError(null);
    if (insightTableMode !== null) {
      setInsightPoolRefreshNonce((n) => n + 1);
      setLastRefreshTime(new Date());
      return;
    }
    handleResetAll();
    await load();
    setLastRefreshTime(new Date());
  }, [load, handleResetAll, insightTableMode]);

  const adminMilestoneTableActive = adminMilestoneTableLeads !== null;
  const insightTablePoolActive = insightTablePoolLeads !== null;
  const showLostPathLeadsInTable =
    shouldShowLostPathLeadsInTable({
      searchActive: isGlobalSearchActive,
      insightTableMode,
      milestoneStageCategory,
      milestoneSubStage,
      // Same scope as buildVisiblePage / fetch — not toolbar `assignee` alone
      // (Sales Exec / hierarchy filters must count as listFiltersActive).
      listFiltersActive: isLeadsListFilterActiveForLostPath({
        dateField,
        dateFrom,
        dateTo,
        crmMonthWindow: crmMonthWindowProp,
        leadType,
        assignee: effectiveAssignee,
        milestoneStage,
        milestoneStageCategory,
        milestoneSubStage,
        reinquiry,
      }),
    }) || isIvrCallFilterKey(leadType);
  const adminMilestoneInventory =
    adminMilestoneTableActive && !showLostPathLeadsInTable
      ? adminMilestoneTableLeads.filter((lead) => !isLostPathLead(lead))
      : adminMilestoneTableLeads;
  const contentFromApi = adminMilestoneTableActive
    ? (adminMilestoneInventory ?? []).slice(page * size, page * size + size)
    : insightTablePoolActive
      ? insightTablePoolLeads
      : (data?.content ?? []);
  const scopedTeamForInsight =
    managerTeamNamesFromHeader.length > 0 ? managerTeamNamesFromHeader : managerTeamNames;
  const scopeRoleKey = normalizeRole(authRoleProp ?? currentRole);
  const presalesExecNormSet = useMemo(
    () =>
      new Set(
        presalesTeamExecDisplayNames.map((n) => n.trim().toLowerCase()).filter(Boolean),
      ),
    [presalesTeamExecDisplayNames],
  );

  const isClientScopedRole = requiresClientScopedDataset;
  const trustPresalesScope = trustPresalesUpstreamLeadScope(scopeRoleKey);
  const trustHubSmCombinedInventory =
    leadView === "combined" &&
    (scopeRoleKey === "SALES_MANAGER" || scopeRoleKey === "MANAGER");
  /** Server/BFF (or buildVisiblePage) already scoped this page — do not shrink it again. */
  const pagedFromApi = !adminMilestoneTableActive && !insightTablePoolActive;
  const workspaceInboxFiltered = useMemo(() => {
    if (
      pagedFromApi ||
      !usesClientWorkspaceInboxFilter(leadsWorkspace, scopeRoleKey) ||
      isGlobalSearchActive ||
      trustHubSmCombinedInventory
    ) {
      return contentFromApi;
    }
    return filterLeadsForClientWorkspaceInbox(
      contentFromApi,
      leadsWorkspace,
      verificationStatusFromHeader,
    );
  }, [
    contentFromApi,
    isGlobalSearchActive,
    leadsWorkspace,
    pagedFromApi,
    scopeRoleKey,
    trustHubSmCombinedInventory,
    verificationStatusFromHeader,
  ]);
  const roleScopedContent =
    !pagedFromApi &&
    isClientScopedRole &&
    !isGlobalSearchActive &&
    !trustPresalesScope &&
    !trustHubSmCombinedInventory
      ? workspaceInboxFiltered.filter((lead) => canViewLeadByRole(lead, clientScopeRoleKey))
      : workspaceInboxFiltered;
  const hasMilestoneFilter = Boolean(
    milestoneStage.trim() || milestoneStageCategory.trim() || milestoneSubStage.trim(),
  );
  const dedicatedFilterTableView = isDedicatedFilterLeadType(leadType);
  const content = adminMilestoneTableActive
    ? contentFromApi
    : !pagedFromApi && hasMilestoneFilter && !dedicatedFilterTableView
      ? roleScopedContent.filter((lead) =>
          leadMatchesWorkspaceMilestoneFilter(
            lead,
            leadsWorkspace,
            milestoneStage,
            milestoneStageCategory,
            milestoneSubStage,
          ),
        )
      : roleScopedContent;
  /**
   * Lost-path must be excluded before pagination (fetch/BFF / full-pool paths).
   * Never strip lost from an already-sliced Hub page — that yields 20→11 / 100→18.
   * Insight pool is a full inventory (local slice happens in visibleRows).
   */
  const tableContent = showLostPathLeadsInTable
    ? content
    : insightTablePoolActive
      ? content.filter((lead) => !isLostPathLead(lead))
      : content;
  const leadTypeFallbackForPersist = asCrmLeadType(
    leadType,
    (leadType.trim().toLowerCase() === "all" || leadType.trim().toLowerCase() === "verified"
      ? "formlead"
      : leadType.trim().toLowerCase()) as CrmLeadType,
  );
  const autoFollowUpPersistSignature = useMemo(
    () =>
      content
        .map((lead) => {
          const followUp = computeAutoFollowUpDateToPersist(lead);
          if (!followUp) return "";
          const lt = asCrmLeadType(lead.leadType, leadTypeFallbackForPersist);
          return `${lt}:${lead.id}`;
        })
        .filter(Boolean)
        .sort()
        .join("|"),
    [content, leadTypeFallbackForPersist],
  );
  useEffect(() => {
    if (!autoFollowUpPersistSignature) return;
    void persistAutoFollowUpDatesForLeads(content, leadTypeFallbackForPersist);
  }, [autoFollowUpPersistSignature, content, leadTypeFallbackForPersist]);
  const roleKeyForInsight = normalizeRole(authRoleProp ?? currentRole);
  const insightOpts = normalizeInsightCountOpts({
    viewerRole: roleKeyForInsight === "SALES_ADMIN" ? "SALES_MANAGER" : roleKeyForInsight,
    currentUserName: currentUserName ?? "",
    managerTeamNames: scopedTeamForInsight,
    leadView: roleKeyForInsight === "SALES_ADMIN" ? "default" : insightLeadView,
    dateFrom,
    dateTo,
    pendingSnapshotLeadKeys:
      insightTableMode === "followUpTodayPending"
        ? readTodaySnapshotLeadKeySet(readSeFollowUpViewerKey())
        : null,
  });
  let insightFilteredContent = filterLeadsForInsightMode(
    tableContent,
    insightTableMode,
    insightOpts,
  );
  if (
    insightTableMode === "followUpToday" ||
    insightTableMode === "followUpTodayPending"
  ) {
    insightFilteredContent = [...insightFilteredContent].sort(
      (a, b) =>
        (parseFollowUpTimestampMs(readEffectiveFollowUpDateRaw(a)) ?? 0) -
        (parseFollowUpTimestampMs(readEffectiveFollowUpDateRaw(b)) ?? 0),
    );
  }
  const baseRows = insightFilteredContent.map((lead) => {
    const sourceLt = asCrmLeadType(
      lead.leadType,
      (leadType.trim().toLowerCase() === "all" || leadType.trim().toLowerCase() === "verified"
        ? "formlead"
        : leadType.trim().toLowerCase()) as CrmLeadType,
    );
    const mergedLead = applyStoredPresalesMilestoneToApiLead(lead, sourceLt);
    const quoteInsight = insightTableMode === "lostQuoteSent";
    const lostPath = isLostPathLead(lead);
    return {
      ...mapApiLeadToRow(mergedLead, sourceLt, stageOrder, scopeRoleKey, leadsWorkspace),
      callDelayed: isFirstCallDelayedLead(lead),
      lostPathHighlight: lostPath,
      lostQuoteHighlight: quoteInsight && lostPath,
    };
  });
  const norm = (v: string) => v.trim().toLowerCase();
  const myName = norm(currentUserName);
  const scopedTeamNames = managerTeamNamesFromHeader.length > 0 ? managerTeamNamesFromHeader : managerTeamNames;
  const teamSet = new Set(scopedTeamNames.map(norm));
  const rows = recoveryMode
    ? filterRecoveryRowsBySearch(recoveryRows, debouncedSearch)
    : baseRows;
  const managerScopedView =
    currentRole === "SALES_MANAGER" &&
    (leadView === "my" || leadView === "team" || leadView === "combined");
  const visibleRows =
    recoveryMode
      ? rows.slice(page * size, page * size + size)
      : insightTableMode !== null
        ? rows.slice(page * size, page * size + size)
        : rows;
  const ivrCallFilterActive = isIvrCallFilterKey(leadType);
  /** Stage filter on: prefer filtered pool total (not stale full-pool badge). */
  const clientSideMilestoneFilterActive =
    hasMilestoneFilter && !adminMilestoneTableActive && !dedicatedFilterTableView;
  const journeyBadgeFromData =
    data != null ? journeyBadgeTotalFromPage(data) : 0;
  /**
   * Client-filtered milestone inventory length (SM/SE full pool), not a Hub page slice.
   * Never prefer stale `visibleFilteredTotal` from an unfiltered heatmap pass.
   */
  const clientMilestoneFilteredTotal = !pagedFromApi
    ? tableContent.length
    : visibleFilteredTotal !== null
      ? visibleFilteredTotal
      : rows.length;
  const total =
    recoveryMode
      ? rows.length
      : insightTableMode !== null
      ? rows.length
      : adminMilestoneTableActive
        ? (adminMilestoneInventory ?? []).length
        : clientSideMilestoneFilterActive
          ? clientMilestoneFilteredTotal
          : ivrCallFilterActive
            ? Number(data?.totalElements ?? visibleFilteredTotal ?? rows.length)
            : (visibleFilteredTotal ??
              (journeyBadgeFromData > 0 ? journeyBadgeFromData : null) ??
              data?.uniquePrimaryTotal ??
              data?.totalRowCount ??
              data?.totalElements ??
              rows.length);
  /**
   * Page count always follows Total Leads (`total`) ÷ page size.
   * Previously used lost-excluded `data.totalPages` when Total > table inventory
   * (SM: Total 1492 / size 100 → only 5 pages). Table now pages the same full inventory.
   */
  const tablePagerPages =
    data?.totalPages && Number(data.totalPages) > 0 ? Number(data.totalPages) : null;
  const totalPages =
    insightTableMode !== null ||
    adminMilestoneTableActive ||
    clientSideMilestoneFilterActive ||
    visibleFilteredTotal !== null
      ? Math.max(1, Math.ceil(total / Math.max(1, size)))
      : ivrCallFilterActive
        ? Math.max(
            1,
            Number(data?.totalPages) > 0
              ? Number(data?.totalPages)
              : Math.ceil(total / Math.max(1, size)),
          )
        : tablePagerPages !== null
          ? tablePagerPages
          : Math.max(1, Math.ceil(total / Math.max(1, size)));
  const start = total === 0 ? 0 : page * size + 1;
  const end = Math.min(total, page * size + visibleRows.length);
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  for (const row of rows) {
    if (selectedRowIds.includes(row.id)) {
      selectedRowsByIdRef.current.set(row.id, row);
    }
  }
  for (const id of [...selectedRowsByIdRef.current.keys()]) {
    if (!selectedRowIds.includes(id)) selectedRowsByIdRef.current.delete(id);
  }
  const selectedLeads = selectedRowIds
    .map((id) => selectedRowsByIdRef.current.get(id) ?? rowsById.get(id))
    .filter((row): row is NonNullable<typeof row> => Boolean(row));
  /** Count selected IDs (not only those still on the current page). */
  const selectedCount = selectedRowIds.length;
  const selectedAreAllIvr =
    selectedCount > 0 &&
    selectedLeads.every((row) => isIvrLeadDeleteTarget(row.leadType, row.leadSource));
  const insightSelectAllRowIds =
    insightTableMode !== null ? rows.map((row) => row.id) : undefined;
  const isBulkBarVisible = selectedCount > 0;
  const selectedLeadsByType = useMemo(
    () => groupRowsByLeadType(selectedLeads),
    [selectedLeads],
  );
  const hasMixedLeadTypes = selectedLeadsByType.size > 1;
  const selectedLeadTypeSummary = useMemo(
    () =>
      [...selectedLeadsByType.entries()]
        .map(([type, rows]) => `${rows.length} ${toAssignmentLeadType(type)}`)
        .join(" · "),
    [selectedLeadsByType],
  );
  // Presales Manager can transfer Meta Ads / Google / Form / etc. — same assign UI for all types.
  const canBulkAssign =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "ADMIN" ||
    currentRole === "SALES_ADMIN" ||
    currentRole === "SALES_MANAGER" ||
    currentRole === "PRESALES_MANAGER";
  const bulkAssignShowsRolePicker =
    currentRole === "SUPER_ADMIN" ||
    currentRole === "ADMIN" ||
    currentRole === "SALES_ADMIN";
  const bulkAssignTeamLabel =
    currentRole === "SALES_MANAGER" || currentRole === "MANAGER"
      ? "Your team — Sales Executives"
      : currentRole === "PRESALES_MANAGER"
        ? "Your team — Presales Executives"
        : null;
  // Super Admin only. Admin no longer sees lead delete or Delete All.
  const canBulkDelete = currentRole === "SUPER_ADMIN";
  const showDeleteAll = false;
  const canDeleteAll = showDeleteAll;
  const deleteAllConfirmPhrase =
    leadType === "all"
      ? "DELETE ALL"
      : leadType === "quikrlead"
        ? "DELETE QUIKR"
      : `DELETE ${toAssignmentLeadType(leadType).toUpperCase()}`;
  const previewSuccess = previewResult?.success === true;
  const previewDistribution = Array.isArray(previewResult?.distribution)
    ? (previewResult.distribution as Array<Record<string, unknown>>)
    : [];
  const filteredAssignees = bulkAssignShowsRolePicker
    ? assigneeRoleFilter === "ALL"
      ? assigneeUsers
      : assigneeUsers.filter((user) => user.role === assigneeRoleFilter)
    : assigneeUsers;
  const totalManualPercentage = selectedAssigneeIds.reduce(
    (sum, userId) => sum + Number(manualPercentages[userId] ?? 0),
    0
  );

  const resolveApiLeadForRow = useCallback(
    (row: LeadRowModel): ApiLead | undefined => {
      const pool = adminMilestoneTableActive
        ? (adminMilestoneTableLeads ?? [])
        : content;
      return pool.find(
        (l) =>
          String(l.id) === String(row.id) &&
          asCrmLeadType(
            l.leadType,
            row.leadType,
          ) === row.leadType,
      );
    },
    [adminMilestoneTableActive, adminMilestoneTableLeads, content],
  );

  const rowAssignNeedsReason = useMemo(() => {
    if (!rowAssignLead || !rowAssignUserId) return false;
    const newUser = rowAssignUsers.find((u) => u.userId === rowAssignUserId);
    if (!newUser) return false;
    return requiresReassignReason({
      leadType: rowAssignLead.leadType,
      verified: rowAssignLead.verified,
      currentAssigneeRole: rowAssignLead.currentAssigneeRole,
      newAssigneeRole: newUser.role,
    });
  }, [rowAssignLead, rowAssignUserId, rowAssignUsers]);

  const bulkAssignNeedsReason = useMemo(() => {
    if (selectedLeads.length === 0 || selectedAssigneeIds.length === 0) return false;
    const targets = selectedAssigneeIds
      .map((id) => assigneeUsers.find((u) => u.userId === id))
      .filter((u): u is AssigneeUser => Boolean(u));
    if (targets.length === 0 || !targets.every((u) => isPresalesAssigneeRole(u.role))) {
      return false;
    }
    const newRole = targets[0]!.role;
    return selectedLeads.some((row) => {
      const apiLead = resolveApiLeadForRow(row);
      if (!apiLead) return false;
      return requiresReassignReason({
        leadType: String(apiLead.leadType ?? row.leadType),
        verified: isCrmLeadVerified(apiLead),
        currentAssigneeRole: assigneeRoleFromLead(apiLead),
        newAssigneeRole: newRole,
      });
    });
  }, [selectedLeads, selectedAssigneeIds, assigneeUsers, resolveApiLeadForRow]);

  const buildAssignmentPayloadForGroup = (
    groupLeadType: string,
    groupLeads: LeadRowModel[],
    notifyCustomer?: boolean,
  ) => {
    const assignees = selectedAssigneeIds.map((userId) => ({
      userId,
      percentage: assignmentMode === "MANUAL" ? Number(manualPercentages[userId] ?? 0) : undefined,
    }));
    const payload: {
      leadType: string;
      leadIds: number[];
      assignmentMode: string;
      assignees: Array<{ userId: number; percentage?: number }>;
      reassignReason?: string;
      notifyCustomer?: boolean;
      recoveryPool?: boolean;
    } = {
      leadType: toAssignmentLeadType(groupLeadType),
      leadIds: groupLeads.map((lead) =>
        recoveryMode ? numericLeadIdFromRecoveryRow(lead) : Number(lead.id),
      ),
      assignmentMode,
      assignees,
    };
    if (recoveryMode) {
      payload.recoveryPool = true;
      const last =
        groupLeads.length === 1
          ? groupLeads[0]!.recoveryLastAssignee?.trim() || "UNKNOWN"
          : "MIXED";
      const reason =
        bulkReassignReason.trim() ||
        `RECOVERY_POOL: last=${last}`;
      payload.reassignReason = reason;
    } else if (bulkAssignNeedsReason && bulkReassignReason.trim()) {
      payload.reassignReason = bulkReassignReason.trim();
    }
    if (typeof notifyCustomer === "boolean") {
      payload.notifyCustomer = notifyCustomer;
    }
    return payload;
  };

  const bulkNeedsNotifyPrompt = useMemo(() => {
    return selectedAssigneeIds.some((id) => {
      const u = assigneeUsers.find((row) => row.userId === id);
      return Boolean(u && shouldPromptNotifyCustomer(u.role));
    });
  }, [selectedAssigneeIds, assigneeUsers]);

  const validateBulkAssignForm = (): string | null => {
    if (selectedLeads.length === 0) return "Select at least one lead.";
    if (selectedAssigneeIds.length === 0) return "Select at least one assignee.";
    if (assignmentMode === "MANUAL") {
      const totalPercentage = selectedAssigneeIds.reduce(
        (sum, userId) => sum + Number(manualPercentages[userId] ?? 0),
        0,
      );
      if (totalPercentage !== 100) {
        return "Percentages must sum to exactly 100%.";
      }
    }
    if (bulkAssignNeedsReason) {
      return validateReassignReason(bulkReassignReason);
    }
    return null;
  };

  const handlePreview = async () => {
    try {
      setAssignmentError("");
      setPreviewResult(null);
      const validationErr = validateBulkAssignForm();
      if (validationErr) {
        setAssignmentError(validationErr);
        return;
      }
      setIsPreviewLoading(true);
      const grouped = groupRowsByLeadType(selectedLeads);
      const results = await Promise.all(
        [...grouped.entries()].map(([, leads]) =>
          assignmentApi.bulkAssignPreview(
            buildAssignmentPayloadForGroup(leads[0]!.leadType, leads),
          ),
        ),
      );
      const merged = mergeBulkAssignPreviewResults(results);
      setPreviewResult(merged);
      if (merged.success === false) {
        setAssignmentError(
          typeof merged.message === "string" ? merged.message : "Preview failed.",
        );
      }
    } catch (e) {
      setAssignmentError(e instanceof Error ? e.message : "Preview failed.");
    } finally {
      setIsPreviewLoading(false);
    }
  };

  const handleExecute = async () => {
    try {
      const validationErr = validateBulkAssignForm();
      if (validationErr) {
        setAssignmentError(validationErr);
        return;
      }
      let notifyCustomer: boolean | undefined;
      if (bulkNeedsNotifyPrompt) {
        const choice = await confirmNotifyCustomer();
        if (choice === null) return;
        notifyCustomer = choice;
      }
      setIsExecuteLoading(true);
      const grouped = groupRowsByLeadType(selectedLeads);
      for (const [, leads] of grouped.entries()) {
        const res = await assignmentApi.bulkAssignExecute(
          buildAssignmentPayloadForGroup(leads[0]!.leadType, leads, notifyCustomer),
        );
        if (res.success === false) {
          setAssignmentError(typeof res.message === "string" ? res.message : "Bulk assign failed.");
          return;
        }
      }
      clearSelection();
      setShowAssignModal(false);
      if (recoveryMode) {
        await Promise.all([loadRecoveryPool(), refreshRecoverySummary()]);
      } else {
        await load();
      }
      notifySuccess(
        hasMixedLeadTypes
          ? `Bulk assign completed (${selectedLeadTypeSummary}).`
          : "Bulk assign completed.",
      );
    } catch (e) {
      setAssignmentError(e instanceof Error ? e.message : "Bulk assign failed.");
    } finally {
      setIsExecuteLoading(false);
    }
  };

  const executeDeleteLeadRow = async (row: LeadRowModel) => {
    try {
      setIsDeleting(true);
      const bucket = deleteBucketForRow(row);
      const n = Number(row.id);
      const deleteId = Number.isInteger(n) && n > 0 ? n : row.id;
      const body = await deleteLeadRowsByType(bucket, [deleteId]);
      requestLeadDetailOverlayClose();
      await load();
      const displayName = row.name.trim() || `Lead #${row.id}`;
      const hubMessage =
        body && typeof body === "object" && typeof (body as { message?: unknown }).message === "string"
          ? String((body as { message: string }).message).trim()
          : "";
      notifySuccess(
        hubMessage ||
          (isIvrLeadDeleteTarget(row.leadType, row.leadSource)
            ? "IVR lead deleted successfully"
            : `${displayName} deleted successfully.`),
      );
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setIsDeleting(false);
    }
  };

  const requestDeleteLeadRow = (row: LeadRowModel) => {
    if (!canBulkDelete) {
      setError("Access denied. Only Super Admin can delete leads.");
      return;
    }
    setDeleteRowCandidate(row);
    setDeleteModalType("row");
  };

  const openRowAssignModal = async (row: LeadRowModel) => {
    const apiLead = resolveApiLeadForRow(row);
    setRowAssignLead({
      id: row.id,
      name: row.name,
      leadType: row.leadType,
      currentAssignee: row.owner.name,
      verified: apiLead ? isCrmLeadVerified(apiLead) : row.verificationTag === "verified",
      currentAssigneeRole: apiLead ? assigneeRoleFromLead(apiLead) : "SALES_EXECUTIVE",
    });
    setRowAssignUserId(null);
    setRowAssignError("");
    setRowReassignReason("");
    setRowAssignModalOpen(true);
    await loadRowAssignUsers();
  };

  const submitRowAssign = async () => {
    if (!rowAssignLead) return;
    if (!rowAssignUserId) {
      setRowAssignError("Please select an assignee.");
      return;
    }
    const newUser = rowAssignUsers.find((u) => u.userId === rowAssignUserId);
    if (!newUser) {
      setRowAssignError("Please select an assignee.");
      return;
    }
    const needsReason = requiresReassignReason({
      leadType: rowAssignLead.leadType,
      verified: rowAssignLead.verified,
      currentAssigneeRole: rowAssignLead.currentAssigneeRole,
      newAssigneeRole: newUser.role,
    });
    if (needsReason) {
      const reasonErr = validateReassignReason(rowReassignReason);
      if (reasonErr) {
        setRowAssignError(reasonErr);
        return;
      }
    }
    let notifyCustomer: boolean | undefined;
    if (shouldPromptNotifyCustomer(newUser.role)) {
      const choice = await confirmNotifyCustomer();
      if (choice === null) return;
      notifyCustomer = choice;
    }
    try {
      setRowAssignSubmitting(true);
      setRowAssignError("");
      const res = await assignmentApi.assign({
        leadType: toAssignmentLeadType(rowAssignLead.leadType),
        leadId: Number(rowAssignLead.id),
        salesExecutiveId: rowAssignUserId,
        ...(needsReason ? { reassignReason: rowReassignReason.trim() } : {}),
        ...(typeof notifyCustomer === "boolean" ? { notifyCustomer } : {}),
      });
      if (res.success === false) {
        const msg = typeof res.message === "string" ? res.message : "Assign failed.";
        if (/inactive|not active|cannot assign lead to inactive user/i.test(msg)) {
          setRowAssignError("This assignee is inactive. Please select an active user and try again.");
        } else {
          setRowAssignError(msg);
        }
        return;
      }
      setRowAssignModalOpen(false);
      setRowAssignLead(null);
      setRowAssignUserId(null);
      await load();
      notifySuccess(typeof res.message === "string" ? res.message : "Lead assigned successfully.");
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Assign failed.";
      if (/inactive|not active|cannot assign lead to inactive user/i.test(msg)) {
        setRowAssignError("This assignee is inactive. Please select an active user and try again.");
      } else {
        setRowAssignError(msg);
      }
    } finally {
      setRowAssignSubmitting(false);
    }
  };

  const executeBulkDeleteSelected = async () => {
    if (selectedLeads.length === 0 || !canBulkDelete) return;
    try {
      setIsDeleting(true);
      const grouped = new Map<string, Array<number | string>>();
      for (const row of selectedLeads) {
        const type = deleteBucketForRow(row);
        const n = Number(row.id);
        const deleteId = Number.isInteger(n) && n > 0 ? n : row.id;
        const list = grouped.get(type) ?? [];
        list.push(deleteId);
        grouped.set(type, list);
      }
      for (const [type, ids] of grouped.entries()) {
        await deleteLeadRowsByType(type, ids);
      }
      clearSelection();
      requestLeadDetailOverlayClose();
      await load();
      notifySuccess("Selected leads deleted successfully.");
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Bulk delete failed");
    } finally {
      setIsDeleting(false);
    }
  };

  const executeDeleteAllByType = async () => {
    if (!canDeleteAll) return;
    try {
      setIsDeleting(true);
      if (leadType !== "all") {
        if (isIvrCallFilterKey(leadType)) {
          const res = await fetch(`/api/admin/${toAdminDeleteAllPath("ivrlead")}`, {
            method: "DELETE",
            credentials: "include",
            headers: getCrmAuthHeaders(),
          });
          if (!res.ok) throw new Error("Delete-all failed.");
          const scopedRows = await fetchAllScopedMergedLeads("all", "updatedAt,desc");
          const legacyIvrAddLeads = scopedRows.filter(
            (lead) => isIvrLeadDeleteTarget(lead.leadType, lead.leadSource) && !isIvrLeadTypeKey(lead.leadType),
          );
          if (legacyIvrAddLeads.length > 0) {
            await deleteIvrInboundLeads(
              legacyIvrAddLeads.map((lead) => ({
                id: lead.id ?? "",
                leadType: lead.leadType,
                leadSource: (lead as Record<string, unknown>).leadSource,
              })),
            );
          }
        } else {
          const deleteAllType = isIvrLeadTypeKey(leadType) ? "ivrlead" : leadType;
          const res = await fetch(`/api/admin/${toAdminDeleteAllPath(deleteAllType)}`, {
            method: "DELETE",
            credentials: "include",
            headers: getCrmAuthHeaders(),
          });
          if (!res.ok) throw new Error("Delete-all failed.");
        }
        notifyInfo(deleteNoticeText(currentRole, `Delete All (${toAssignmentLeadType(leadType)})`));
      } else {
        const targets = [
          "formlead",
          "glead",
          "mlead",
          "addlead",
          "quikrlead",
          "ivrlead",
          "websitelead",
          "walkinlead",
          "whatsapplead",
        ] as const;
        const results = await Promise.all(
          targets.map(async (t) => {
            const res = await fetch(`/api/admin/${toAdminDeleteAllPath(t)}`, {
              method: "DELETE",
              credentials: "include",
              headers: getCrmAuthHeaders(),
            });
            const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
            return {
              type: toAssignmentLeadType(t),
              ok: res.ok && body.success !== false,
              message: typeof body.message === "string" ? body.message : "",
            };
          })
        );
        const successTypes = results.filter((r) => r.ok).map((r) => r.type);
        const failedTypes = results.filter((r) => !r.ok).map((r) => r.type);
        if (failedTypes.length === 0) {
          notifyInfo(deleteNoticeText(currentRole, "Delete All"));
        } else if (successTypes.length === 0) {
          throw new Error(`Delete failed for: ${failedTypes.join(", ")}`);
        } else {
          notifyInfo(
            `${deleteNoticeText(currentRole, "Delete All")} — Deleted ${successTypes.join(", ")}. Failed: ${failedTypes.join(", ")}.`
          );
        }
      }
      await load();
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Delete-all failed");
    } finally {
      setIsDeleting(false);
    }
  };

  const insightBannerText =
    insightTableMode === "followUpActive"
      ? currentRole === "SALES_MANAGER"
        ? "Active follow up date — team (Discovery · Connection)"
        : "Active follow up date (Discovery · Connection)"
      : insightTableMode === "followUpClosure"
        ? currentRole === "SALES_MANAGER"
          ? "Closure follow up date — team (Experience & Design → Closed)"
          : "Closure follow up date (Experience & Design → Closed)"
        : insightTableMode === "followUpToday"
          ? "Today's follow-up (Discovery · Connection · Experience & Design → Closed)"
          : insightTableMode === "followUpTodayPending"
            ? "Pending for today — will go overdue tonight if not completed"
            : insightTableMode === "overdueActive"
          ? "Lead Overdue (Discovery · Connection)"
          : insightTableMode === "overdueClosure"
            ? "Opportunity Overdue (Experience & Design → Closed)"
            : insightTableMode === "callDelayed"
              ? "First Call Delayed"
            : insightTableMode === "totalCalls"
              ? "Total Calls"
            : insightTableMode === "overdue"
              ? "Overdue follow-ups"
          : insightTableMode === "teamLeads"
            ? "Team leads — assigned to your sales executives"
            : insightTableMode === "meetingScheduled"
              ? "Meeting Scheduled — substage filter"
              : insightTableMode === "meetingRescheduled"
                ? "Meeting Rescheduled — substage filter"
                : insightTableMode === "meetingCancelled"
                  ? "Meeting Cancelled — substage filter"
                  : insightTableMode === "quoteSent" || insightTableMode === "lostQuoteSent"
                    ? "Quote Sent"
                    : insightTableMode === "meetingSuccessful"
                      ? "Meeting Successful — substage filter"
                      : insightTableMode === "lostDiscovery"
                        ? "Lost Segment — Discovery Lost"
                        : insightTableMode === "lostConnection"
                          ? "Lost Segment — Connection Lost"
                          : insightTableMode === "lostExperienceDesign"
                            ? "Lost Segment — Experience & Design Lost"
                            : insightTableMode === "lostDecision"
                              ? "Lost Segment — Decision Lost"
                              : insightTableMode === "lostClosed"
                                ? "Lost Segment — Closed Lost"
                                : null;

  const insightBannerFollowUpNote =
    insightTableMode === "followUpActive" ||
    insightTableMode === "followUpClosure" ||
    insightTableMode === "followUpToday" ||
    insightTableMode === "followUpTodayPending" ||
    insightTableMode === "overdue" ||
    insightTableMode === "overdueActive" ||
    insightTableMode === "overdueClosure" ||
    insightTableMode === "callDelayed";

  // ── Notification highlight: resolve Hub numeric id from ApiLead pool ──────
  // LeadRowModel only carries the numeric Hub id. The leadIdentifier (e.g. "AL-A77LRS30RU")
  // is on the raw ApiLead under lead_identifier / leadIdentifier / leadId / uniqueId.
  // We resolve it here while we still have the ApiLead pool, then pass the numeric id
  // to LeadsTable so it can scroll to and ring the correct row.
  const highlightRowId = useMemo(() => {
    if (!highlightLeadIdentifier) return "";
    const needle = highlightLeadIdentifier.trim().toUpperCase();
    // Search the visible content pool (ApiLead[])
    const pool = adminMilestoneTableActive
      ? (adminMilestoneTableLeads ?? [])
      : content;
    const found = pool.find((lead) => {
      const raw = lead as Record<string, unknown>;
      const li = String(
        raw.leadIdentifier ??
        raw.lead_identifier ??
        raw.leadId ??
        raw.uniqueId ??
        "",
      ).trim().toUpperCase();
      return li && li === needle;
    });
    return found ? String(found.id ?? "") : "";
  }, [highlightLeadIdentifier, content, adminMilestoneTableActive, adminMilestoneTableLeads]);

  return (
    <>
      {insightBannerText ? (
        <div className={`${LEADS_PAGE_CONTAINER_CLASS} flex flex-col gap-2 pt-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3`}>
          <p className="min-w-0 text-[13px] font-semibold text-[var(--crm-text-primary)]">
            {insightBannerText}
            {insightBannerFollowUpNote ? (
              <span className="ml-2 text-[12px] font-medium text-[var(--crm-text-muted)]">
                — matches your browser&apos;s local calendar day using each lead&apos;s{" "}
                <code className="rounded bg-[var(--crm-surface-subtle)] px-1">followUpDate</code>.
              </span>
            ) : null}
          </p>
          <div className="flex flex-wrap items-center gap-2 sm:justify-end">
            <button
              type="button"
              onClick={() => setInsightTableMode(null)}
              className="rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-1.5 text-[11px] font-semibold text-[var(--crm-text-secondary)] hover:bg-[var(--crm-surface-subtle)]"
            >
              Clear insight
            </button>
          </div>
        </div>
      ) : null}
      <LeadsToolbar
        rangeStart={start}
        rangeEnd={end}
        totalCount={total}
        loading={loading}
        leadTypeCounts={leadTypeCounts}
        leadTypeCountsPrimary={leadTypeCountsPrimary ?? undefined}
        leadTypeCountsAllRows={
          normalizeRole(authRoleProp ?? currentRole) === "SUPER_ADMIN"
            ? leadTypeCountsAllRows ?? undefined
            : undefined
        }
        adminTotalLeadsDisplay={
          (() => {
            const rk = normalizeRole(authRoleProp ?? currentRole);
            if (rk !== "SUPER_ADMIN" && rk !== "SALES_ADMIN") return undefined;
            /**
             * Milestone Stage/Category/Sub Stage: pill must follow filtered inventory,
             * not stale heatmap `adminPoolDisplayTotals` from the full SE/SM pool.
             */
            if (adminMilestoneTableActive) {
              const n = (adminMilestoneInventory ?? []).length;
              return { uniquePrimary: n, totalRows: n };
            }
            return adminPoolDisplayTotals ?? undefined;
          })()
        }
        superAdminSearchPoolTotals={superAdminSearchPoolTotals ?? undefined}
        superAdminCrossPoolSearchActive={
          normalizeRole(authRoleProp ?? currentRole) === "SUPER_ADMIN" &&
          debouncedSearch.trim().length > 0
        }
        crossPoolLeadTypeCounts={crossPoolLeadTypeCounts ?? undefined}
        leadsWorkspace={leadsWorkspace}
        viewerRole={viewerRole}
        authRole={authRoleProp ?? ""}
        leadType={leadType}
        sort={sort}
        assignee={assignee}
        dateFrom={dateFrom}
        dateTo={dateTo}
        dateField={dateField}
        milestoneStage={milestoneStage}
        milestoneStageCategory={milestoneStageCategory}
        milestoneSubStage={milestoneSubStage}
        reinquiry={reinquiry}
        salesAdminFilter={salesAdminFilter}
        salesManagerFilter={salesManagerFilter}
        salesExecFilter={salesExecFilter}
        presalesManagerFilter={presalesManagerFilter}
        presalesExecFilter={presalesExecFilter}
        salesAdminOptions={
          salesAdmins.length
            ? salesAdmins.map((u) => userName(u)).filter(Boolean)
            : assigneeUsers.filter((u) => u.role === "SALES_ADMIN").map((u) => u.name).length
              ? assigneeUsers.filter((u) => u.role === "SALES_ADMIN").map((u) => u.name)
              : assigneeOptions
        }
        salesManagerOptions={
          salesManagers.length
            ? salesManagers.map((u) => userName(u)).filter(Boolean)
            : assigneeUsers.filter((u) => u.role === "SALES_MANAGER").map((u) => u.name).length
              ? assigneeUsers.filter((u) => u.role === "SALES_MANAGER").map((u) => u.name)
              : assigneeOptions
        }
        salesExecOptions={salesExecOptionsResolved}
        presalesManagerOptions={
          presalesManagers.length
            ? presalesManagers.map((u) => userName(u)).filter(Boolean)
            : assigneeUsers.filter((u) => u.role === "PRESALES_MANAGER").map((u) => u.name).length
              ? assigneeUsers.filter((u) => u.role === "PRESALES_MANAGER").map((u) => u.name)
              : assigneeOptions
        }
        presalesExecOptions={
          (() => {
            const fromHierarchy = presalesExecs
              .map((u) => userName(u))
              .filter(Boolean);
            if (clientScopeRoleKey === "PRESALES_MANAGER") {
              // PM: team executives only (hierarchy under managerId ∪ header roster).
              const fromHeader = (presalesTeamExecDisplayNames ?? [])
                .map((n) => n.trim())
                .filter(Boolean);
              const merged = Array.from(
                new Map(
                  [...fromHierarchy, ...fromHeader].map((n) => [n.toLowerCase(), n]),
                ).values(),
              );
              return merged.length > 0 ? merged : fromHierarchy;
            }
            if (fromHierarchy.length > 0) return fromHierarchy;
            const fromAssignees = assigneeUsers
              .filter((u) => u.role === "PRESALES_EXECUTIVE" || u.role === "PRE_SALES")
              .map((u) => u.name)
              .filter(Boolean);
            return fromAssignees.length > 0 ? fromAssignees : assigneeOptions;
          })()
        }
        assigneeOptions={assigneeOptions}
        pipelineNested={pipelineNested}
        onLeadTypeChange={onLeadTypeChange}
        onSortChange={onSortChange}
        onResetAll={handleResetAll}
        onAssigneeChange={(next) => {
          setSalesAdminFilter("");
          setSalesManagerFilter("");
          setSalesExecFilter("");
          setPresalesManagerFilter("");
          setPresalesExecFilter("");
          onAssigneeChange(next);
        }}
        onDateFromChange={onDateFromChange}
        onDateToChange={onDateToChange}
        onDateFieldChange={onDateFieldChange}
        onMilestoneStageChange={onMilestoneStageChange}
        onMilestoneStageCategoryChange={onMilestoneStageCategoryChange}
        onMilestoneSubStageChange={onMilestoneSubStageChange}
        onReinquiryChange={onReinquiryChange}
        onSalesAdminFilterChange={(next) => {
          setSalesAdminFilter(next);
          onAssigneeChange("");
          setSalesManagerFilter("");
          setSalesExecFilter("");
          setPresalesManagerFilter("");
          setPresalesExecFilter("");
        }}
        onSalesManagerFilterChange={(next) => {
          setSalesManagerFilter(next);
          onAssigneeChange("");
          setSalesAdminFilter("");
          setSalesExecFilter("");
          setPresalesManagerFilter("");
          setPresalesExecFilter("");
        }}
        onSalesExecFilterChange={(next) => {
          setSalesExecFilter(next);
          onAssigneeChange("");
          setSalesAdminFilter("");
          setSalesManagerFilter("");
          setPresalesManagerFilter("");
          setPresalesExecFilter("");
        }}
        onPresalesManagerFilterChange={(next) => {
          setPresalesManagerFilter(next);
          onAssigneeChange("");
          setSalesAdminFilter("");
          setSalesManagerFilter("");
          setSalesExecFilter("");
          setPresalesExecFilter("");
        }}
        onPresalesExecFilterChange={(next) => {
          setPresalesExecFilter(next);
          onAssigneeChange("");
          setSalesAdminFilter("");
          setSalesManagerFilter("");
          setSalesExecFilter("");
          setPresalesManagerFilter("");
        }}
        insightActive={insightTableMode}
        onInsightNavigate={(mode) =>
          setInsightTableMode((prev) => (prev === mode ? null : mode))
        }
        hideTotalLeadsPill={isPresalesRole(authRoleProp ?? currentRole)}
        showUnassignedPill={
          (clientScopeRoleKey === "SUPER_ADMIN" || clientScopeRoleKey === "SALES_ADMIN") &&
          (leadsWorkspace === "sales" || leadsWorkspace === "presales")
        }
        unassignedRecoveryCount={
          recoverySummaryCount !== undefined
            ? recoverySummaryCount.toLocaleString()
            : undefined
        }
        unassignedRecoveryLoading={recoverySummaryLoading}
        recoveryModeActive={recoveryMode}
        onUnassignedPillClick={toggleRecoveryMode}
        onResetPresalesSummary={onPresalesSummaryClear}
        showDeleteAllButton={showDeleteAll}
        deleteAllLabel={leadType === "all" ? "Delete All" : `Delete All (${toAssignmentLeadType(leadType)})`}
        deleteAllDisabled={isDeleting || !canDeleteAll}
        onDeleteAllClick={() => setDeleteModalType("all")}
      />
      {isGlobalSearchActive ? (
        <div
          className={`${LEADS_PAGE_CONTAINER_CLASS} pt-2`}
          role="status"
          aria-live="polite"
        >
          <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--crm-accent-ring)] bg-[var(--crm-accent-soft)] px-3 py-1.5">
            <p className="min-w-0 truncate text-[12px] font-semibold text-[var(--crm-text-primary)]">
              <span className="mr-2 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--crm-accent)]">
                Search
              </span>
              Showing results for{" "}
              <span className="rounded bg-white/80 px-1.5 py-0.5 font-bold text-[var(--crm-accent)]">
                “{debouncedSearch.trim()}”
              </span>
              {loading ? (
                <span className="ml-1.5 font-medium text-[var(--crm-text-secondary)]">
                  · Searching…
                </span>
              ) : null}
            </p>
            <button
              type="button"
              onClick={() => onClearSearch?.()}
              className="shrink-0 rounded-md border border-[var(--crm-accent-ring)] bg-white px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide text-[var(--crm-accent)] hover:bg-[var(--crm-accent-soft)]"
            >
              Clear
            </button>
          </div>
        </div>
      ) : null}
      {isBulkBarVisible ? (
      <section className={`${LEADS_PAGE_CONTAINER_CLASS} sticky top-2 z-20 mt-3`}>
        <div className="rounded-2xl border border-emerald-200 bg-[#dcefe8] px-4 py-2.5 shadow-[0_6px_18px_rgba(16,24,40,0.08)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md border border-[#2f80ed] bg-[#2f80ed] text-[12px] font-bold text-white shadow-sm">
              ✓
            </div>
            <div>
              <p className="text-[14px] font-semibold leading-tight text-[#1f2937]">
                {selectedCount} lead selected
              </p>
              <p className="mt-0.5 text-[11px] leading-tight text-[#4b5563]">
                Distribute these leads with a single tap.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canBulkAssign ? (
            <button
              type="button"
              disabled={selectedCount === 0 || isPreviewLoading || isExecuteLoading}
              onClick={() => {
                setAssignmentError("");
                setPreviewResult(null);
                void loadAssignableUsers();
                setShowAssignModal(true);
              }}
              className="h-9 rounded-lg bg-[#35a853] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#2f9a4c] disabled:cursor-not-allowed disabled:opacity-50"
            >
              📋 Assign Selected
            </button>
            ) : null}
            {canBulkDelete ? (
            <button
              type="button"
              disabled={selectedCount === 0 || isDeleting}
              onClick={() => setDeleteModalType("selected")}
              className="h-9 rounded-lg bg-[#e85246] px-4 text-[13px] font-semibold text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-[#dc4639] disabled:cursor-not-allowed disabled:opacity-50"
            >
              🗑 Delete Selected
            </button>
            ) : null}
            <button
              type="button"
              onClick={clearSelection}
              className="h-9 rounded-lg border border-emerald-300 bg-transparent px-4 text-[13px] font-semibold text-[#0f766e] transition hover:bg-white/60"
            >
              Clear Selection
            </button>
          </div>
          </div>
        </div>
      </section>
      ) : null}
      {error && !recoveryMode ? (
        <div className={`${LEADS_PAGE_CONTAINER_CLASS} mt-2 text-[12px] text-[var(--crm-danger-text)]`}>
          {error}
          {process.env.NODE_ENV === "development" ? (
            <span className="mt-1 block text-[var(--crm-text-muted)]">
              Set <code className="rounded bg-[var(--crm-surface-subtle)] px-1">CRM_DEV_BEARER_TOKEN</code> in{" "}
              <code className="rounded bg-[var(--crm-surface-subtle)] px-1">.env.local</code> or store a token in{" "}
              <code className="rounded bg-[var(--crm-surface-subtle)] px-1">localStorage</code> as{" "}
              <code className="rounded bg-[var(--crm-surface-subtle)] px-1">crm_token</code> (login) or{" "}
              <code className="rounded bg-[var(--crm-surface-subtle)] px-1">access_token</code>.
            </span>
          ) : null}
        </div>
      ) : null}
      <div id="crm-se-followup-table-anchor" className="scroll-mt-4" />
      <LeadsTable
        rows={visibleRows}
        loading={recoveryMode ? recoveryLoading : loading}
        page={page}
        totalPages={totalPages}
        pageSize={size}
        onPageChange={(next) => setPage(Math.max(0, Math.min(totalPages - 1, next)))}
        onPageSizeChange={(nextSize) => setSize(nextSize)}
        selectedRowIds={selectedRowIds}
        onSelectedRowIdsChange={setSelectedRowIds}
        selectAllRowIds={insightSelectAllRowIds}
        onDeleteRow={canBulkDelete ? (row) => void requestDeleteLeadRow(row) : undefined}
        onAssignRow={canBulkAssign ? (row) => void openRowAssignModal(row) : undefined}
        leadsWorkspace={leadsWorkspace}
        searchQuery={debouncedSearch}
        emptyStateError={recoveryMode ? recoveryPoolError : null}
        recoveryModeActive={recoveryMode}
        highlightRowId={highlightRowId}
        onHighlightConsumed={onHighlightConsumed}
      />
      {rowAssignModalOpen && rowAssignLead ? (
        <div className="fixed inset-0 z-[75] flex items-center justify-center bg-[rgba(9,14,30,0.55)] backdrop-blur-[4px] px-3 py-4">
          <div
            className="w-full max-w-[500px] overflow-hidden rounded-[12px] border border-[#d7dff0] bg-[#f6f8fc] shadow-[0_24px_54px_rgba(15,23,42,0.30)]"
          >
            <div className="border-b border-[#6a7be4] bg-gradient-to-r from-[#5b73e8] to-[#8a57d1] px-4 py-3.5">
              <h3 className="text-[20px] font-bold text-white">Assign Lead</h3>
              <p className="mt-1 text-[12px] font-medium text-[#eef1ff]">
                Lead: {rowAssignLead.name} | Type: {toAssignmentLeadType(rowAssignLead.leadType)}
              </p>
            </div>
            <div className="space-y-3 p-4">
              <div className="rounded-[8px] border border-[#e2e8f3] bg-white p-3">
                <p className="text-[13px] font-semibold text-[#555555]">Current assignee</p>
                <p className="mt-1 text-[14px] font-normal text-[#333333]">{rowAssignLead.currentAssignee || "Unassigned"}</p>
                <p className="mt-1 text-[12px] font-medium text-[#6f7f98]">Lead ID: {rowAssignLead.id}</p>
              </div>
              <div>
                <label className="mb-1.5 block text-[13px] font-semibold text-[#555555]">New assignee</label>
                <select
                  className="h-10 w-full rounded-[8px] border border-[#d1d5db] bg-white px-3 text-[14px] font-normal text-[#333333] outline-none transition focus:border-[#4f64d0] focus:ring-2 focus:ring-[#cfd8ff]"
                  value={rowAssignUserId ?? ""}
                  onChange={(e) => setRowAssignUserId(e.target.value ? Number(e.target.value) : null)}
                  disabled={rowAssignLoadingUsers || rowAssignSubmitting}
                >
                  <option value="">-- Select assignee --</option>
                  {rowAssignUsers.map((user) => (
                    <option key={user.userId} value={user.userId}>
                      {user.name} ({user.role.replace(/_/g, " ")})
                    </option>
                  ))}
                </select>
                <p className="mt-2 text-[12px] font-medium text-[#6f7f98]">
                  Role/hierarchy restrictions are validated by backend automatically.
                </p>
              </div>
              {rowAssignNeedsReason ? (
                <div>
                  <label className="mb-1.5 block text-[13px] font-semibold text-[#555555]">
                    Reassign reason <span className="text-[#b45309]">*</span>
                  </label>
                  <textarea
                    className="min-h-[72px] w-full rounded-[8px] border border-[#d1d5db] bg-white px-3 py-2 text-[14px] text-[#333333] outline-none transition focus:border-[#4f64d0] focus:ring-2 focus:ring-[#cfd8ff]"
                    value={rowReassignReason}
                    onChange={(e) => setRowReassignReason(e.target.value)}
                    placeholder="Required: verified G/M/Website lead moving from sales to presales (min 3 characters)"
                    disabled={rowAssignSubmitting}
                  />
                </div>
              ) : null}
              {rowAssignError ? (
                <div className="rounded-[8px] border border-[#f5c2c7] bg-[#f8d7da] px-3 py-2 text-[12px] font-medium text-[#721c24]">
                  {rowAssignError}
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#dfe6f3] bg-[#f6f8fc] px-4 py-2.5">
              <button
                className="h-[38px] rounded-[8px] border border-[#d1d5db] bg-white px-5 text-[14px] font-medium text-[#6b7280] transition hover:bg-[#f9fafb]"
                onClick={() => {
                  setRowAssignModalOpen(false);
                  setRowAssignLead(null);
                }}
                disabled={rowAssignSubmitting}
              >
                Cancel
              </button>
              <button
                className="h-[38px] rounded-[8px] border border-[#7f83d5] bg-gradient-to-r from-[#8d95dd] to-[#a67fd9] px-5 text-[14px] font-semibold text-white shadow-[0_8px_18px_rgba(141,149,221,0.28)] transition hover:from-[#7d86d8] hover:to-[#976ed5] disabled:opacity-60"
                onClick={() => void submitRowAssign()}
                disabled={rowAssignLoadingUsers || rowAssignSubmitting}
              >
                {rowAssignSubmitting ? "Assigning..." : "Assign"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
      {showAssignModal ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(9,14,30,0.55)] backdrop-blur-[4px] px-2 py-3">
          <div
            className="w-[min(610px,90vw)] overflow-hidden rounded-[12px] border border-[#d7dff0] bg-[#f6f8fc] shadow-[0_28px_64px_rgba(15,23,42,0.30)]"
          >
            <div className="flex items-start justify-between bg-gradient-to-r from-[#5b73e8] to-[#8a57d1] px-4 py-3.5">
              <div>
                <h3 className="text-[20px] font-bold text-white">Bulk Assign Leads</h3>
                <p className="mt-1 text-[12px] font-medium text-[#eef1ff]">Selected: {selectedCount} leads</p>
              </div>
              <button className="text-xl text-white/90 transition hover:text-white" onClick={() => setShowAssignModal(false)}>
                ×
              </button>
            </div>
            <div className="max-h-[58vh] space-y-2.5 overflow-y-auto p-3">
              <div className="rounded-[10px] border border-[#9ec4f5] bg-gradient-to-r from-[#5f78ea] to-[#825dd1] px-4 py-3 shadow-[0_8px_20px_rgba(91,115,232,0.28)]">
                <p className="text-[13px] font-semibold text-[#eef1ff]">Selected Leads</p>
                <p className="text-[20px] font-bold text-white">{selectedCount}</p>
              </div>

              <div className="rounded-[10px] border border-[#e2e8f3] bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.06)]">
                <p className="text-[13px] font-semibold text-[#555555]">🧑‍💼 Select Role:</p>
                {bulkAssignShowsRolePicker ? (
                  <select
                    className="mt-1.5 h-10 w-full rounded-[8px] border border-[#d1d5db] bg-white px-3 text-[14px] font-normal text-[#333333] outline-none transition focus:border-[#3b82f6] focus:ring-2 focus:ring-[#bfdbfe]"
                    value={assigneeRoleFilter}
                    onChange={(e) => setAssigneeRoleFilter(e.target.value)}
                  >
                    <option value="ALL">All Roles</option>
                    <option value="SALES_MANAGER">Sales Manager</option>
                    <option value="SALES_EXECUTIVE">Sales Executive</option>
                    <option value="PRESALES_MANAGER">Presales Manager</option>
                    <option value="PRESALES_EXECUTIVE">Presales Executive</option>
                  </select>
                ) : (
                  <p className="mt-1.5 rounded-[8px] border border-[#d1d5db] bg-[#f8fafc] px-3 py-2 text-[14px] font-medium text-[#333333]">
                    {bulkAssignTeamLabel}
                  </p>
                )}
                <p className="mt-2 text-[12px] font-medium text-[#6f7f98]">
                  {filteredAssignees.length} active team member{filteredAssignees.length === 1 ? "" : "s"} available
                </p>
              </div>

              <div>
                <p className="mb-1.5 text-[13px] font-semibold text-[#555555]">Assignment Mode:</p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAssignmentMode("MANUAL")}
                    className={`flex h-[78px] flex-col items-center justify-center rounded-[8px] border px-4 text-[14px] font-semibold transition ${
                      assignmentMode === "MANUAL"
                        ? "border-[#6c7eea] bg-[#ecefff] text-[#2f3f8e] shadow-[inset_0_0_0_1px_rgba(108,126,234,0.15)]"
                        : "border-[#d7deec] bg-white text-[#6b7280]"
                    }`}
                  >
                    <span className="text-[18px] leading-none">🧍</span>
                    <span className="mt-1">Manual</span>
                    <span className="text-[12px] font-medium">By %</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setAssignmentMode("AUTO")}
                    className={`flex h-[78px] flex-col items-center justify-center rounded-[8px] border px-4 text-[14px] font-semibold transition ${
                      assignmentMode === "AUTO"
                        ? "border-[#6c7eea] bg-[#ecefff] text-[#2f3f8e] shadow-[inset_0_0_0_1px_rgba(108,126,234,0.15)]"
                        : "border-[#d7deec] bg-white text-[#6b7280]"
                    }`}
                  >
                    <span className="text-[18px] leading-none">📊</span>
                    <span className="mt-1">Auto</span>
                    <span className="text-[12px] font-medium">By %</span>
                  </button>
                </div>
              </div>

              <div className="rounded-[10px] border border-[#e2e8f3] bg-white p-3 shadow-[0_1px_2px_rgba(16,24,40,0.06)]">
                <p className="mb-2 text-[13px] font-semibold text-[#555555]">👥 Select Users & Set Percentages:</p>
                <div className="rounded-[8px] border border-[#e7edf8] bg-[#f7f9fc] p-2">
                  <div className="grid gap-2">
                    {filteredAssignees.length === 0 ? (
                      <p className="rounded-[8px] border border-[#f6c58f] bg-[#fff8eb] px-3 py-2 text-[12px] font-medium text-[#b45309]">
                        No team members loaded. Refresh the page or contact admin if your team roster is empty.
                      </p>
                    ) : null}
                    {filteredAssignees.map((user) => (
                      <label key={user.userId} className="flex items-center justify-between rounded-[8px] border border-[#dde5f3] bg-white px-3 py-2 transition hover:border-[#cfdaf0] hover:bg-[#fbfcff]">
                        <div className="flex items-center gap-2">
                          <input
                            type="checkbox"
                            checked={selectedAssigneeIds.includes(user.userId)}
                            onChange={(e) =>
                              setSelectedAssigneeIds((prev) =>
                                e.target.checked
                                  ? [...new Set([...prev, user.userId])]
                                  : prev.filter((id) => id !== user.userId)
                              )
                            }
                          />
                          <div className="flex items-center gap-2">
                            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#6f7fe3] text-[12px] font-semibold text-white">
                              {user.name.trim().charAt(0).toUpperCase() || "U"}
                            </span>
                            <p className="text-[14px] font-semibold text-[#1f2736]">{user.name}</p>
                            <p className="text-[12px] font-medium text-[#7f8c8d]">{user.role.replace(/_/g, " ")}</p>
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            className="w-[78px] rounded-[8px] border border-[#d1d5db] bg-[#f8fafc] px-2 py-1 text-right text-[14px] outline-none focus:border-[#3b82f6]"
                            value={manualPercentages[user.userId] ?? 0}
                            disabled={assignmentMode === "AUTO"}
                            onChange={(e) =>
                              setManualPercentages((prev) => ({
                                ...prev,
                                [user.userId]: Number(e.target.value),
                              }))
                            }
                          />
                          <span className="text-[14px] text-[#333333]">%</span>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>
                {assignmentMode === "MANUAL" ? (
                  <div className="mt-3 rounded-[8px] border border-[#f0cb58] bg-[#fff3c8] p-3">
                    <p className="text-[12px] font-medium text-[#8a6a08]">Total Percentage</p>
                    <p className={`text-[20px] font-bold ${totalManualPercentage === 100 ? "text-[#155724]" : "text-[#c01621]"}`}>
                      {totalManualPercentage}
                    </p>
                    <p className="text-[12px] font-medium text-[#8a6a08]">Select users and set percentages (must total 100%)</p>
                  </div>
                ) : (
                  <div className="mt-3 rounded-[8px] border border-[#b7e4c7] bg-[#d4edda] p-3">
                    <p className="text-[12px] font-medium text-[#155724]">Selected assignees</p>
                    <p className="text-[20px] font-bold text-[#155724]">{selectedAssigneeIds.length}</p>
                    <p className="text-[12px] font-medium text-[#155724]">Auto distribution will split evenly.</p>
                  </div>
                )}
              </div>

              {bulkAssignNeedsReason ? (
                <div className="rounded-[10px] border border-[#f6c58f] bg-[#fff8eb] p-3">
                  <label className="mb-1.5 block text-[13px] font-semibold text-[#555555]">
                    Reassign reason <span className="text-[#b45309]">*</span>
                  </label>
                  <textarea
                    className="min-h-[72px] w-full rounded-[8px] border border-[#d1d5db] bg-white px-3 py-2 text-[14px] text-[#333333] outline-none transition focus:border-[#4f64d0] focus:ring-2 focus:ring-[#cfd8ff]"
                    value={bulkReassignReason}
                    onChange={(e) => setBulkReassignReason(e.target.value)}
                    placeholder="Required for verified G/M/Website leads moving to presales (min 3 characters)"
                  />
                </div>
              ) : null}

              {hasMixedLeadTypes ? (
                <p className="mt-3 rounded-[8px] border border-[#b9d5f3] bg-[#e9f3ff] p-2 text-[12px] font-medium text-[#27476a]">
                  Mixed lead types selected — assign runs once per type ({selectedLeadTypeSummary}).
                </p>
              ) : null}
              {assignmentError ? (
                <p className="mt-3 rounded-[8px] border border-[#f5c2c7] bg-[#f8d7da] p-2 text-[12px] font-medium text-[#721c24]">
                  {assignmentError}
                </p>
              ) : null}

              {previewResult ? (
                <div className="rounded-[10px] border border-[#b9d5f3] bg-[#e9f3ff] p-3.5">
                  <div className="mb-2 flex items-center justify-between">
                    <p className="text-[13px] font-semibold text-[#27476a]">👁️ Assignment Preview</p>
                    <span className="rounded-full bg-[#6f7fe3] px-2 py-1 text-[12px] font-semibold text-white">
                      {selectedCount} Leads
                    </span>
                  </div>
                  {previewDistribution.map((item, idx) => (
                    <div key={`${item.userId ?? idx}`} className="mb-2 rounded-[8px] border border-[#cfe1f5] bg-white px-3 py-2 text-[14px]">
                      <div className="flex items-center justify-between">
                        <p className="font-semibold text-[#1f2736]">{String(item.assigneeName ?? `User ${item.userId ?? idx}`)}</p>
                        <p className="rounded-full bg-[#eef2ff] px-2 py-0.5 text-[12px] font-semibold text-[#4b5fc4]">
                          {String(item.leadCount ?? 0)} leads
                        </p>
                      </div>
                      <p className="mt-1 text-[12px] font-medium text-[#7f8c8d]">
                        {item.percentage !== undefined ? `${String(item.percentage)}%` : "AUTO"} • Limit status shown by backend
                      </p>
                    </div>
                  ))}
                  <div
                    className={`rounded-[8px] p-2 text-[12px] font-medium ${
                      previewSuccess
                        ? "border border-[#b7e4c7] bg-[#d4edda] text-[#155724]"
                        : "border border-[#f5c2c7] bg-[#f8d7da] text-[#721c24]"
                    }`}
                  >
                    {previewSuccess ? "Ready to assign leads." : "Preview has warnings/errors."}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="sticky bottom-0 flex items-center justify-between border-t border-[#dfe6f3] bg-[#f6f8fc] px-3 py-2.5">
              <p className="text-[12px] font-medium text-[#6f7f98]">{selectedCount} selected</p>
              <div className="flex items-center gap-2">
              <button
                className="h-[38px] rounded-[8px] border border-[#d1d5db] bg-white px-5 text-[14px] font-medium text-[#6b7280] transition hover:-translate-y-px hover:bg-[#f9fafb]"
                onClick={() => setShowAssignModal(false)}
                disabled={isPreviewLoading || isExecuteLoading}
              >
                Cancel
              </button>
              <button
                className="h-[38px] rounded-[8px] border border-[#5063cf] bg-[#5d72df] px-5 text-[14px] font-semibold text-white shadow-[0_8px_18px_rgba(93,114,223,0.28)] transition hover:-translate-y-px hover:bg-[#4f64d0] disabled:opacity-60"
                onClick={() => void handlePreview()}
                disabled={isPreviewLoading || isExecuteLoading}
              >
                {isPreviewLoading ? "Calculating..." : "👁️ Preview Distribution"}
              </button>
              <button
                className="h-[38px] rounded-[8px] border border-[#7f83d5] bg-gradient-to-r from-[#8d95dd] to-[#a67fd9] px-5 text-[14px] font-semibold text-white shadow-[0_8px_18px_rgba(141,149,221,0.28)] transition hover:-translate-y-px hover:from-[#7d86d8] hover:to-[#976ed5] disabled:opacity-60"
                onClick={() => void handleExecute()}
                disabled={isPreviewLoading || isExecuteLoading || !previewResult || previewResult.success === false}
              >
                {isExecuteLoading ? "Assigning..." : "✨ Assign"}
              </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}
      {deleteModalType ? (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] px-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-100 bg-white p-5 shadow-[0_25px_60px_rgba(15,23,42,0.25)]">
            <h3 className="text-sm font-bold text-slate-800">
              {deleteModalType === "row"
                ? isIvrLeadDeleteTarget(
                    deleteRowCandidate?.leadType,
                    deleteRowCandidate?.leadSource,
                  )
                  ? IVR_DELETE_CONFIRM_TITLE
                  : `Delete lead #${deleteRowCandidate?.id ?? ""}?`
                : deleteModalType === "all"
                  ? leadType === "all"
                    ? "Delete all lead types (global)?"
                    : `Delete all ${toAssignmentLeadType(leadType)} records?`
                  : selectedAreAllIvr
                    ? IVR_DELETE_CONFIRM_TITLE
                    : "Delete selected leads?"}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {(deleteModalType === "row" &&
                isIvrLeadDeleteTarget(
                  deleteRowCandidate?.leadType,
                  deleteRowCandidate?.leadSource,
                )) ||
              (deleteModalType === "selected" && selectedAreAllIvr)
                ? IVR_DELETE_CONFIRM_BODY
                : "This action cannot be undone."}
            </p>
            {deleteModalType === "all" ? (
              <div className="mt-3">
                <p className="text-[11px] font-semibold text-slate-700">
                  Type <span className="font-bold">{deleteAllConfirmPhrase}</span> to confirm.
                </p>
                <input
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => setDeleteConfirmText(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-[12px] text-slate-800 outline-none focus:border-slate-500"
                  placeholder={deleteAllConfirmPhrase}
                />
              </div>
            ) : null}
            {deleteModalType === "selected" ? (
              <p className="mt-2 text-xs font-semibold text-slate-700">Selected: {selectedCount}</p>
            ) : null}
            <div className="mt-4 flex justify-end gap-2">
              <button
                className="rounded-xl border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
                onClick={() => {
                  setDeleteModalType(null);
                  setDeleteRowCandidate(null);
                  setDeleteConfirmText("");
                }}
                disabled={isDeleting}
              >
                Cancel
              </button>
              <button
                className="rounded-xl bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-rose-700 disabled:opacity-50"
                onClick={() => {
                  if (deleteModalType === "row" && deleteRowCandidate) {
                    void executeDeleteLeadRow(deleteRowCandidate);
                  } else if (deleteModalType === "all") {
                    if (deleteConfirmText.trim().toUpperCase() !== deleteAllConfirmPhrase) {
                      setError(`Please type "${deleteAllConfirmPhrase}" to confirm.`);
                      return;
                    }
                    void executeDeleteAllByType();
                  } else {
                    void executeBulkDeleteSelected();
                  }
                  setDeleteModalType(null);
                  setDeleteRowCandidate(null);
                  setDeleteConfirmText("");
                }}
                disabled={
                  isDeleting ||
                  (deleteModalType === "all" &&
                    deleteConfirmText.trim().toUpperCase() !== deleteAllConfirmPhrase)
                }
              >
                {isDeleting ? "Deleting..." : "Confirm Delete"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          "fixed bottom-10 z-[100] transition-all duration-500 ease-in-out",
          isMinimized ? "-right-6 opacity-60 hover:opacity-100" : "right-10 opacity-100"
        )}
        onMouseEnter={handleActivity}
        onClick={handleActivity}
      >
        <button
          onClick={(e) => {
            if (isMinimized) {
              e.stopPropagation();
              setIsMinimized(false);
              handleActivity();
            } else {
              handleRefresh();
            }
          }}
          title={
            isMinimized
              ? "Expand Refresh Button"
              : whatsappListActive
                ? lastRefreshTime
                  ? `Last sync: ${relativeTime}. Refresh after MSG91 inbound if the list is stale.`
                  : "Refresh leads after MSG91 inbound."
                : lastRefreshTime
                  ? `Last sync: ${relativeTime}`
                  : "Refresh Leads"
          }
          className={cn(
            "flex h-11 w-11 items-center justify-center rounded-full bg-blue-600 text-white shadow-xl transition-all duration-300 hover:scale-110 active:scale-95 group",
            isMinimized ? "cursor-e-resize" : "cursor-pointer"
          )}
        >
          {isMinimized ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" className="h-4 w-4 -ml-4">
              <path d="m15 18-6-6 6-6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`h-5 w-5 ${loading ? "animate-spin" : ""}`}
            >
              <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
              <path d="M21 3v5h-5" />
            </svg>
          )}
        </button>
      </div>
      {notifyModal}
    </>
  );
}
