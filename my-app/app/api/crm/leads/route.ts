import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import type { ApiLead, LeadSourceCounts, LeadSummaryTotals, SpringPage } from "@/lib/leads-filter";
import {
  CRM_LEAD_TYPES,
  crmLeadTopLevelStage,
  isCrmLeadVerified,
  parseLeadSortTimestamp,
} from "@/lib/leads-filter";
import { upstreamAuthHeaders, withActAsUserHeaders } from "@/lib/crm-proxy-auth";
import { getAllowedLeadTypesForRole } from "@/lib/crm-role-access";
import { getRoleFromUser, normalizeRole, unwrapAuthUserPayload } from "@/lib/auth/api";
import { getLocalMonthRangeIsoDates } from "@/lib/presales-heatmap-helpers";
import {
  readLeadCreatedAtRaw,
  readLeadDateRawForCrmDateField,
} from "@/lib/lead-follow-up-insights";
import {
  augmentLeadSourceCountsWithWalkIn,
  fetchWalkInLeadsForMerge,
  walkInHubUnavailableMessage,
} from "@/lib/crm-walkin-leads";
import {
  augmentLeadSourceCountsWithWhatsapp,
  fetchWhatsappLeadsForMerge,
  whatsappHubUnavailableMessage,
} from "@/lib/crm-whatsapp-leads";
import { leadAssignedTimestampForPresalesMonthWindow } from "@/lib/presales-heatmap-helpers";
import { isLostPathLead, paginateLeadsForTableInventory, readExcludeLostPathParam, sortLeadsActiveFirstLostLast } from "@/lib/lead-lost-segment";
import { computeLeadTypeCountsFromRows, normalizeLeadTypeKey } from "@/lib/primary-source-leads";
import { isCrmLeadReinquiry } from "@/lib/lead-source-utils";
import { isPresalesRole } from "@/lib/roleUtils";
import {
  leadMatchesWorkspaceMilestoneFilter,
  isDedicatedFilterLeadType,
  defaultVerificationForLeadTypeFilter,
  filterLeadsForSalesClientInbox,
  type CrmWorkspace,
} from "@/lib/crm-workspace";
import {
  filterLeadsByAssigneeScope,
  parseAssigneeAliasSetQuery,
  parseAssigneeUserIdsQuery,
} from "@/lib/admin-assignee-match";
import {
  rawInInclusiveDateRange,
  resolveEffectiveDateField,
} from "@/lib/crm-date-field-filter";
import { hubLeadTypeForFilterKey } from "@/lib/ivr-lead-source";
import { milestoneCountsFromLeads, toCanonicalSalesMilestone } from "@/lib/admin-leads-api";

/**
 * Coalesce concurrent identical presales merges (table + heatmap + insight)
 * so PE/PM do not rebuild Hub inventory 3× and hang on "Loading leads…".
 */
const PRESALES_MERGE_TTL_MS = 8_000;
const presalesMergeCache = new Map<
  string,
  { at: number; leads: ApiLead[] }
>();
const presalesMergeInflight = new Map<string, Promise<ApiLead[]>>();

function presalesMergeCacheKey(req: NextRequest, url: URL, sort: string, search: string): string {
  const auth =
    req.headers.get("authorization") ??
    req.headers.get("cookie") ??
    "";
  const filterBits = [
    sort,
    search,
    url.searchParams.get("dateFrom") ?? "",
    url.searchParams.get("dateTo") ?? "",
    url.searchParams.get("dateField") ?? "",
    url.searchParams.get("crmMonthWindow") ?? "",
    url.searchParams.get("assignee") ?? "",
    url.searchParams.get("assigneeAliasSet") ?? "",
    url.searchParams.get("milestoneStage") ?? "",
    url.searchParams.get("milestoneStageCategory") ?? "",
    url.searchParams.get("milestoneSubStage") ?? "",
    url.searchParams.get("verificationStatus") ?? "",
    url.searchParams.get("reinquiry") ?? "",
    url.searchParams.get("leadType") ?? "all",
    url.searchParams.get("newCrmGlobalSearch") ?? "",
  ].join("|");
  return `${auth.slice(0, 120)}::${filterBits}`;
}

async function loadPresalesMergedInventory(opts: {
  req: NextRequest;
  url: URL;
  effDates: { from: string; to: string };
  sort: string;
  search: string;
  usePresalesSearchPool: boolean;
  isNewCrmGlobalSearchMode: boolean;
  leadTypeParam: string;
  viewerRoleKey: string;
}): Promise<ApiLead[]> {
  const key = presalesMergeCacheKey(opts.req, opts.url, opts.sort, opts.search);
  const hit = presalesMergeCache.get(key);
  if (hit && Date.now() - hit.at < PRESALES_MERGE_TTL_MS) {
    return hit.leads;
  }
  const existing = presalesMergeInflight.get(key);
  if (existing) return existing;

  const promise = (async () => {
    const presalesPerType = 1000;
    const presalesMaxPages = 200;
    const presalesRows = await fetchPresalesSearchLeads(
      opts.req,
      opts.url,
      opts.effDates,
      opts.sort,
      opts.search,
      opts.usePresalesSearchPool,
      opts.isNewCrmGlobalSearchMode,
    );
    const [walkInResult, whatsappResult] = await Promise.all([
      fetchWalkInLeadsForMerge({
        req: opts.req,
        sort: opts.sort,
        search: opts.search,
        effDates: opts.effDates,
        extraParams: buildDedicatedMergeExtraParams(
          opts.url,
          opts.effDates,
          "walkinlead",
          opts.leadTypeParam,
          opts.viewerRoleKey,
          opts.usePresalesSearchPool,
        ),
        perType: presalesPerType,
        maxPages: presalesMaxPages,
      }).catch(() => ({ leads: [] as ApiLead[], accessDenied: false })),
      fetchWhatsappLeadsForMerge({
        req: opts.req,
        sort: opts.sort,
        search: opts.search,
        effDates: opts.effDates,
        extraParams: buildDedicatedMergeExtraParams(
          opts.url,
          opts.effDates,
          "whatsapplead",
          opts.leadTypeParam,
          opts.viewerRoleKey,
          opts.usePresalesSearchPool,
        ),
        perType: presalesPerType,
        maxPages: presalesMaxPages,
      }).catch(() => ({ leads: [] as ApiLead[], accessDenied: false })),
    ]);
    const byId = new Map<string, ApiLead>();
    mergeUniqueLeadsIntoMap(byId, presalesRows, "formlead");
    mergeUniqueLeadsIntoMap(byId, walkInResult.leads, "walkinlead");
    mergeUniqueLeadsIntoMap(byId, whatsappResult.leads, "whatsapplead");
    const merged = filterAndSortMergedLeads(
      [...byId.values()],
      opts.url,
      opts.effDates,
      opts.usePresalesSearchPool,
      opts.search,
      opts.usePresalesSearchPool &&
        opts.search.length > 0 &&
        opts.isNewCrmGlobalSearchMode,
    );
    presalesMergeCache.set(key, { at: Date.now(), leads: merged });
    return merged;
  })().finally(() => {
    presalesMergeInflight.delete(key);
  });

  presalesMergeInflight.set(key, promise);
  return promise;
}

/** Toolbar dates win; otherwise `crmMonthWindow=current` expands to this calendar month (server TZ). */
function effectiveDateRangeFromRequest(url: URL): { from: string; to: string } {
  const rawFrom = (url.searchParams.get("dateFrom") ?? "").trim();
  const rawTo = (url.searchParams.get("dateTo") ?? "").trim();
  const win = (url.searchParams.get("crmMonthWindow") ?? "").trim().toLowerCase();
  if (rawFrom || rawTo) return { from: rawFrom, to: rawTo };
  if (win === "current") {
    const { from, to } = getLocalMonthRangeIsoDates();
    return { from, to };
  }
  return { from: "", to: "" };
}

function extraParamValue(url: URL, key: string, eff: { from: string; to: string }): string {
  if (key === "dateFrom") return eff.from;
  if (key === "dateTo") return eff.to;
  return (url.searchParams.get(key) ?? "").trim();
}

const NEW_CRM_GLOBAL_SEARCH_ROLES = new Set([
  "SUPER_ADMIN",
  "ADMIN",
  "SALES_ADMIN",
  "SALES_MANAGER",
  "SALES_EXECUTIVE",
  "PRESALES_MANAGER",
  "PRESALES_EXECUTIVE",
]);

function parseUpdatedAt(a: ApiLead): number {
  return parseLeadSortTimestamp(a);
}

function norm(v: string | null | undefined) {
  return (v ?? "").trim().toLowerCase();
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

function emptySourceCounts(): LeadSourceCounts {
  return {
    all: 0,
    formlead: 0,
    glead: 0,
    mlead: 0,
    addlead: 0,
    quikrlead: 0,
    ivrlead: 0,
    websitelead: 0,
    walkinlead: 0,
    whatsapplead: 0,
  };
}

function computeSourceCounts(leads: ApiLead[]): LeadSourceCounts {
  return computeLeadTypeCountsFromRows(leads);
}

/** Hub admin pool / mergeAll may omit walk-in + WhatsApp — fold filter counts into `all`. */
async function augmentMergeSourceCounts(
  req: NextRequest,
  url: URL,
  effDates: { from: string; to: string },
  sort: string,
  search: string,
  counts: LeadSourceCounts,
): Promise<LeadSourceCounts> {
  const extraParams = LEADS_EXTRA_PARAMS.map((key) => ({
    key,
    value: extraParamValue(url, key, effDates),
  }));
  const ctx = {
    req,
    sort,
    search,
    effDates,
    extraParams,
  };
  try {
    let augmented = await augmentLeadSourceCountsWithWalkIn(counts, ctx);
    augmented = await augmentLeadSourceCountsWithWhatsapp(augmented, ctx);
    return augmented;
  } catch {
    return counts;
  }
}

const PRESALES_STAGE_KEYS = new Set(["fresh data", "data discovery", "data conversion"]);
const SALES_LEAD_PHASES = new Set(["Fresh Lead", "Discovery", "Connection"]);

/**
 * Lead + Opportunity over the same journey buckets as the heatmap: every sales row
 * lands in one phase (blank / legacy stage → Fresh Lead), so lead + opportunity
 * equals the row count and matches Total Leads.
 */
function computeSummaryTotals(leads: ApiLead[]): LeadSummaryTotals {
  let lead = 0;
  let opportunity = 0;
  for (const item of leads) {
    const raw = crmLeadTopLevelStage(item).trim();
    if (PRESALES_STAGE_KEYS.has(raw.toLowerCase())) continue;
    if (SALES_LEAD_PHASES.has(toCanonicalSalesMilestone(raw))) lead += 1;
    else opportunity += 1;
  }
  return { lead, opportunity };
}

function inDateRange(
  leadDateRaw: string | null | undefined,
  from: string,
  to: string
): boolean {
  return rawInInclusiveDateRange(leadDateRaw, from, to);
}

async function resolveViewerRole(req: NextRequest): Promise<string> {
  try {
    const res = await fetch(`${BASE_URL}/api/auth/me`, {
      headers: upstreamAuthHeaders(req),
      cache: "no-store",
    });
    if (!res.ok) return "";
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    const user = unwrapAuthUserPayload(json);
    return normalizeRole(getRoleFromUser(user));
  } catch {
    return "";
  }
}

const LEADS_EXTRA_PARAMS = [
  "stage",
  "substage",
  "result",
  "dateField",
  "dateFrom",
  "dateTo",
  "assignee",
  "milestoneStage",
  "milestoneStageCategory",
  "milestoneSubStage",
  "presalesMilestoneStage",
  "presalesMilestoneCategory",
  "presalesMilestoneSubStage",
  "verificationStatus",
  "reinquiry",
  "leadSource",
  // SA → SM: Hub manager team scope (same roster as SM my-leads ∪ team-leads when supported).
  "salesManagerId",
  "managerUserId",
  "actAsUserId",
] as const;

function readActAsUserId(url: URL): number {
  for (const key of ["actAsUserId", "salesManagerId", "managerUserId"] as const) {
    const n = Number((url.searchParams.get(key) ?? "").trim());
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

function buildLeadsExtraParams(
  url: URL,
  effDates: { from: string; to: string },
): Array<{ key: string; value: string }> {
  return LEADS_EXTRA_PARAMS.map((key) => ({
    key,
    value: extraParamValue(url, key, effDates),
  }));
}

/**
 * Walk-in / WhatsApp in merged `leadType=all` normally use per-source verification defaults.
 * WhatsApp dual path: sales → verified (includes pin auto-verified); presales → unverified;
 * admins may get an empty filter to see both buckets.
 * When the caller pins `verificationStatus` (sales inbox / heatmap = verified), keep it —
 * clearing it for dedicated sources inflated Fresh (card 70 vs real verified ~30 / table).
 */
function buildDedicatedMergeExtraParams(
  url: URL,
  effDates: { from: string; to: string },
  dedicatedLeadType: "walkinlead" | "whatsapplead",
  leadTypeParam: string,
  viewerRoleKey: string,
  usePresalesSearchPool: boolean,
): Array<{ key: string; value: string }> {
  const params = buildLeadsExtraParams(url, effDates);
  if (leadTypeParam !== "all") return params;
  const pinnedVs = (url.searchParams.get("verificationStatus") ?? "").trim();
  if (pinnedVs) {
    // Sales heatmap + My Leads use verificationStatus=verified for every source.
    return params;
  }
  const workspace: CrmWorkspace = usePresalesSearchPool ? "presales" : "sales";
  const typeVs = defaultVerificationForLeadTypeFilter(
    dedicatedLeadType,
    workspace,
    "",
    viewerRoleKey,
  );
  return params.map((p) =>
    p.key === "verificationStatus" ? { key: p.key, value: typeVs } : p,
  );
}

function mergeUniqueLeadsIntoMap(
  byId: Map<string, ApiLead>,
  leads: ApiLead[],
  fallbackLeadType: (typeof CRM_LEAD_TYPES)[number],
): void {
  for (const lead of leads) {
    const id = leadStableIdentifier(lead);
    if (!id) continue;
    const next: ApiLead = {
      ...lead,
      leadType: normalizeLeadTypeKey(lead.leadType ?? fallbackLeadType),
    };
    const existing = byId.get(id);
    // Keep newest touch so reinquiry / later sync wins over the first-seen sibling.
    if (!existing || parseLeadSortTimestamp(next) >= parseLeadSortTimestamp(existing)) {
      byId.set(id, next);
    }
  }
}

/** Presales inbox: Hub often returns 0 when milestone params are forwarded — filter in BFF only. */
const PRESALES_CLIENT_MILESTONE_KEYS = new Set([
  "presalesMilestoneStage",
  "presalesMilestoneCategory",
  "presalesMilestoneSubStage",
]);

function shouldForwardLeadsExtraParam(
  key: (typeof LEADS_EXTRA_PARAMS)[number],
  usePresalesSearchPool: boolean,
): boolean {
  if (usePresalesSearchPool && PRESALES_CLIENT_MILESTONE_KEYS.has(key)) {
    return false;
  }
  return true;
}

function appendLeadsExtraParams(
  upstream: URL,
  reqUrl: URL,
  effDates: { from: string; to: string },
  usePresalesSearchPool: boolean,
) {
  for (const key of LEADS_EXTRA_PARAMS) {
    if (!shouldForwardLeadsExtraParam(key, usePresalesSearchPool)) continue;
    const v = extraParamValue(reqUrl, key, effDates);
    if (v) upstream.searchParams.set(key, v);
  }
}

/** Hub presales inbox — JWT-scoped list; forwards same filters as `/v1/leads/filter`. */
async function fetchPresalesSearchLeads(
  req: NextRequest,
  url: URL,
  effDates: { from: string; to: string },
  sort: string,
  search: string,
  usePresalesSearchPool = true,
  isNewCrmGlobalSearchMode = false,
): Promise<ApiLead[]> {
  const parseChunk = (json: unknown): Array<{ type?: string; lead?: ApiLead }> => {
    if (!json || typeof json !== "object") return [];
    const rec = json as Record<string, unknown>;
    if (Array.isArray(rec.content)) return rec.content as Array<{ type?: string; lead?: ApiLead }>;
    const data =
      rec.data && typeof rec.data === "object" && !Array.isArray(rec.data)
        ? (rec.data as Record<string, unknown>)
        : null;
    if (data && Array.isArray(data.content)) {
      return data.content as Array<{ type?: string; lead?: ApiLead }>;
    }
    if (Array.isArray(rec.items)) return rec.items as Array<{ type?: string; lead?: ApiLead }>;
    if (Array.isArray(json)) return json as Array<{ type?: string; lead?: ApiLead }>;
    return [];
  };

  const parseTotalPages = (json: unknown): number => {
    if (!json || typeof json !== "object") return 1;
    const rec = json as Record<string, unknown>;
    const direct = Number(rec.totalPages ?? 1);
    if (Number.isFinite(direct) && direct > 0) return Math.floor(direct);
    const data =
      rec.data && typeof rec.data === "object" && !Array.isArray(rec.data)
        ? (rec.data as Record<string, unknown>)
        : null;
    const nested = Number(data?.totalPages ?? 1);
    return Number.isFinite(nested) && nested > 0 ? Math.floor(nested) : 1;
  };

  const searchSize = 500;
  const byId = new Map<string, ApiLead>();
  for (let pageNum = 0; pageNum < 200; pageNum += 1) {
    const upstream = new URL(`${BASE_URL}/v1/leads/presales-search`);
    upstream.searchParams.set("page", String(pageNum));
    upstream.searchParams.set("size", String(searchSize));
    upstream.searchParams.set("sort", sort);
    upstream.searchParams.set("milestoneScope", "crm");
    if (search) upstream.searchParams.set("search", search);
    if (isNewCrmGlobalSearchMode) {
      upstream.searchParams.set("newCrmGlobalSearch", "true");
    }
    appendLeadsExtraParams(upstream, url, effDates, usePresalesSearchPool);
    const res = await fetch(upstream.toString(), {
      headers: upstreamAuthHeaders(req),
      cache: "no-store",
    });
    if (!res.ok) break;
    const pageData = (await res.json().catch(() => ({}))) as unknown;
    const chunk = parseChunk(pageData);
    if (chunk.length === 0) break;
    for (const item of chunk) {
      const lt = String(item.type ?? "").trim().toLowerCase();
      const lead = item.lead;
      if (!lead || typeof lead !== "object") continue;
      const id = leadStableIdentifier(lead as ApiLead);
      const fallbackKey = `noid:${String(
        lead.customerId ??
          lead.phone ??
          lead.phoneNumber ??
          lead.mobile ??
          lead.mobileNumber ??
          lead.email ??
          lead.createdAt ??
          lead.createdDate ??
          "",
      )
        .trim()
        .toLowerCase()}`;
      const key = id || fallbackKey;
      const typed = CRM_LEAD_TYPES.includes(lt as (typeof CRM_LEAD_TYPES)[number])
        ? (lt as (typeof CRM_LEAD_TYPES)[number])
        : "formlead";
      const next: ApiLead = { ...lead, leadType: typed };
      const existing = byId.get(key);
      if (!existing || parseLeadSortTimestamp(next) >= parseLeadSortTimestamp(existing)) {
        byId.set(key, next);
      }
    }
    const totalPages = Math.max(1, parseTotalPages(pageData));
    if (pageNum + 1 >= totalPages) break;
    if (chunk.length < searchSize) break;
  }
  const fromSearch = [...byId.values()];
  if (fromSearch.length > 0) return fromSearch;

  // Fallback: some deployments return empty from presales-search for exec JWT scope.
  // In that case, query filter flow across all lead types and merge.
  const fallbackById = new Map<string, ApiLead>();
  let noIdSeq = 0;
  const pageSize = 500;
  for (const leadType of CRM_LEAD_TYPES) {
    for (let pageNum = 0; pageNum < 200; pageNum += 1) {
      const upstream = new URL(`${BASE_URL}/v1/leads/filter`);
      upstream.searchParams.set("leadType", leadType);
      upstream.searchParams.set("page", String(pageNum));
      upstream.searchParams.set("size", String(pageSize));
      upstream.searchParams.set("sort", sort);
      upstream.searchParams.set("milestoneScope", "crm");
      if (search) upstream.searchParams.set("search", search);
      if (isNewCrmGlobalSearchMode) {
        upstream.searchParams.set("newCrmGlobalSearch", "true");
      }
      appendLeadsExtraParams(upstream, url, effDates, usePresalesSearchPool);
      const res = await fetch(upstream.toString(), {
        headers: upstreamAuthHeaders(req),
        cache: "no-store",
      });
      if (!res.ok) break;
      const pageData = (await res.json().catch(() => ({}))) as SpringPage<ApiLead>;
      const chunk = Array.isArray(pageData.content) ? pageData.content : [];
      if (chunk.length === 0) break;
      for (const lead of chunk) {
        const leadIdentifier = leadStableIdentifier(lead);
        const key = leadIdentifier || `fallback_noid_${noIdSeq++}`;
        if (fallbackById.has(key)) continue;
        fallbackById.set(key, { ...lead, leadType });
      }
      const totalPages = Math.max(1, Number(pageData.totalPages ?? 1));
      if (pageNum + 1 >= totalPages) break;
      if (chunk.length < pageSize) break;
    }
  }
  return [...fallbackById.values()];
}

function filterAndSortMergedLeads(
  leads: ApiLead[],
  url: URL,
  effDates: { from: string; to: string },
  usePresalesMilestoneFilters: boolean,
  search: string,
  trustUpstreamSearch = false,
): ApiLead[] {
  const assignee = (url.searchParams.get("assignee") ?? "").trim().toLowerCase();
  const assigneeAliasSet = parseAssigneeAliasSetQuery(
    url.searchParams.get("assigneeAliasSet"),
  );
  const assigneeUserIds = parseAssigneeUserIdsQuery(
    url.searchParams.get("assigneeUserIds"),
  );
  const skipAssigneeSubstringFilter =
    assigneeAliasSet.length > 0 || assigneeUserIds.length > 0;
  const mStage = (url.searchParams.get("milestoneStage") ?? "").trim();
  const mCat = (url.searchParams.get("milestoneStageCategory") ?? "").trim();
  const mSub = (url.searchParams.get("milestoneSubStage") ?? "").trim();
  const psStage = (url.searchParams.get("presalesMilestoneStage") ?? "").trim();
  const psCat = (url.searchParams.get("presalesMilestoneCategory") ?? "").trim();
  const psSub = (url.searchParams.get("presalesMilestoneSubStage") ?? "").trim();
  const verificationStatus = (url.searchParams.get("verificationStatus") ?? "")
    .trim()
    .toLowerCase();
  const reinquiryFilter = (url.searchParams.get("reinquiry") ?? "").trim().toLowerCase();
  const dateFrom = effDates.from;
  const dateTo = effDates.to;

  const sorted = leads
    .filter((lead) => {
      if (verificationStatus === "verified" && !isCrmLeadVerified(lead)) return false;
      if (verificationStatus === "unverified" && isCrmLeadVerified(lead)) return false;

      if (reinquiryFilter === "true" || reinquiryFilter === "1" || reinquiryFilter === "yes") {
        const r = lead as Record<string, unknown>;
        if (
          !isCrmLeadReinquiry({
            additionalLeadSources: lead.additionalLeadSources,
            leadType: lead.leadType,
            leadSource: r.leadSource,
            LeadSource: r.LeadSource,
            source: r.source,
          })
        ) {
          return false;
        }
      } else if (
        reinquiryFilter === "false" ||
        reinquiryFilter === "0" ||
        reinquiryFilter === "no"
      ) {
        const r = lead as Record<string, unknown>;
        if (
          isCrmLeadReinquiry({
            additionalLeadSources: lead.additionalLeadSources,
            leadType: lead.leadType,
            leadSource: r.leadSource,
            LeadSource: r.LeadSource,
            source: r.source,
          })
        ) {
          return false;
        }
      }

      if (search && !trustUpstreamSearch) {
        const needle = search.toLowerCase();
        const needleDigits = search.replace(/\D/g, "");
        const assigneeText =
          typeof lead.assignee === "string"
            ? lead.assignee
            : (lead.assignee?.name ?? lead.assignee?.fullName ?? "");
        const dynamic =
          lead.dynamicFields && typeof lead.dynamicFields === "object" && !Array.isArray(lead.dynamicFields)
            ? (lead.dynamicFields as Record<string, unknown>)
            : {};
        const hay = [
          lead.name,
          lead.customerName,
          lead.companyName,
          lead.email,
          lead.phone,
          lead.phoneNumber,
          lead.mobile,
          lead.mobileNumber,
          lead.customerId,
          dynamic.customerName,
          dynamic.customerPhone,
          dynamic.phone,
          dynamic.customerEmail,
          assigneeText,
          leadStableIdentifier(lead),
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        const matchesText = hay.includes(needle);

        const phoneLike = [
          lead.phone,
          lead.phoneNumber,
          lead.mobile,
          lead.mobileNumber,
          dynamic.customerPhone,
          dynamic.phone,
        ]
          .map((v) => String(v ?? "").replace(/\D/g, ""))
          .filter(Boolean)
          .join(" ");
        const matchesPhone = Boolean(needleDigits && phoneLike.includes(needleDigits));

        const deepHay = JSON.stringify(lead).toLowerCase();
        const matchesDeep = deepHay.includes(needle);
        if (!matchesText && !matchesPhone && !matchesDeep) return false;
      }

      if (assignee && !skipAssigneeSubstringFilter) {
        const a =
          (typeof lead.assignee === "string" ? lead.assignee : lead.assignee?.name) ??
          (typeof lead.salesOwner === "string" ? lead.salesOwner : lead.salesOwner?.name) ??
          "";
        if (!a.toLowerCase().includes(assignee)) return false;
      }

      // Hub date bounds are unreliable — always filter locally when dates are present.
      const mustLocalDateFilter = Boolean(dateFrom || dateTo);
      if (mustLocalDateFilter) {
        const effField = resolveEffectiveDateField({
          dateFrom,
          dateTo,
          dateField: url.searchParams.get("dateField"),
          crmMonthWindow: url.searchParams.get("crmMonthWindow"),
        });
        const dateFieldRaw =
          effField === "assigned" || usePresalesMilestoneFilters
            ? (() => {
                const assignedTs = leadAssignedTimestampForPresalesMonthWindow(lead);
                return assignedTs > 0
                  ? new Date(assignedTs).toISOString()
                  : readLeadCreatedAtRaw(lead);
              })()
            : readLeadDateRawForCrmDateField(lead, effField || "created");
        if (!inDateRange(dateFieldRaw, dateFrom, dateTo)) return false;
      }

      if (usePresalesMilestoneFilters) {
        if (
          (psStage || psCat || psSub) &&
          !leadMatchesWorkspaceMilestoneFilter(lead, "presales", psStage, psCat, psSub)
        ) {
          return false;
        }
      } else if (
        (mStage || mCat || mSub) &&
        !leadMatchesWorkspaceMilestoneFilter(lead, "sales", mStage, mCat, mSub)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => parseUpdatedAt(b) - parseUpdatedAt(a));
  const ordered = sortLeadsActiveFirstLostLast(sorted);

  // aliasSet used to only skip substring filter — without applying itself, so
  // Hub unscoped merges never narrowed to the SM team. Apply exact/loose scope here.
  // userIds matter for Fresh Lead rows that have assigneeId but blank/odd assignee name.
  //
  // Do NOT skip re-filter when salesManagerId/actAs is set: Hub currently ignores
  // those for Sales Admin (returns org-wide or JWT user pool). Trusting act-as
  // alone inflated discovery; name-only without unassigned Fresh undercount Fresh.
  if (assigneeAliasSet.length > 0 || assigneeUserIds.length > 0) {
    return sortLeadsActiveFirstLostLast(
      filterLeadsByAssigneeScope(ordered, assigneeAliasSet, {
        userIds: assigneeUserIds,
      }),
    );
  }
  return ordered;
}

export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const effDates = effectiveDateRangeFromRequest(url);
  const mergeAll = url.searchParams.get("mergeAll") === "1";
  const roleView = (url.searchParams.get("roleView") ?? "").trim().toLowerCase();
  const page = url.searchParams.get("page") ?? "0";
  const size = url.searchParams.get("size") ?? "20";
  const sort = url.searchParams.get("sort") ?? "updatedAt,desc";
  const leadTypeParam = (url.searchParams.get("leadType") ?? "all").trim().toLowerCase();
  const hubLeadTypeParam = hubLeadTypeForFilterKey(leadTypeParam).trim().toLowerCase();
  const search = (url.searchParams.get("search") ?? "").trim();
  const viewerRole = await resolveViewerRole(req);
  const milestoneScope = (url.searchParams.get("milestoneScope") ?? "").trim().toLowerCase();
  const newCrmGlobalSearch = (url.searchParams.get("newCrmGlobalSearch") ?? "").trim().toLowerCase() === "true";
  const viewerRoleKey = normalizeRole(viewerRole);
  const isNewCrmGlobalSearchMode =
    milestoneScope === "crm" &&
    newCrmGlobalSearch &&
    NEW_CRM_GLOBAL_SEARCH_ROLES.has(viewerRoleKey);
  // Global search: show verified + unverified (do not forward CRM inbox verified filter).
  if (isNewCrmGlobalSearchMode && search.length > 0) {
    url.searchParams.delete("verificationStatus");
  }
  const allowedLeadTypes = isNewCrmGlobalSearchMode
    ? [...CRM_LEAD_TYPES]
    : getAllowedLeadTypesForRole(viewerRoleKey);

  const leadPool = (url.searchParams.get("leadPool") ?? "").trim().toLowerCase();
  const usePresalesSearchPool = isPresalesRole(viewerRoleKey) || leadPool === "presales";
  const usePresalesMilestoneFilters = usePresalesSearchPool;
  // CRM `/Leads` defaults to verified sales pool; IVR intake lives in unverified
  // presales. Global search must merge presales-search (no verified filter) or
  // phone/name matches never appear from CRM even though Presales finds them.
  const includePresalesInGlobalSearch =
    isNewCrmGlobalSearchMode &&
    !usePresalesSearchPool &&
    search.length > 0;

  const managerEndpoint =
    roleView === "my" ? "/v1/leads/sales-manager/my-leads" : roleView === "team" ? "/v1/leads/sales-manager/team-leads" : "";
  const actAsUserId = readActAsUserId(url);
  // Admins may call SM my/team with act-as to mirror that manager's inventory.
  const adminActingAsManager =
    actAsUserId > 0 &&
    (viewerRoleKey === "SALES_ADMIN" ||
      viewerRoleKey === "SUPER_ADMIN" ||
      viewerRoleKey === "ADMIN");

  if (!mergeAll && managerEndpoint) {
    const leadType =
      leadTypeParam === "all"
        ? "formlead"
        : hubLeadTypeParam || leadTypeParam;
    if (
      !adminActingAsManager &&
      !allowedLeadTypes.includes(leadType as (typeof CRM_LEAD_TYPES)[number])
    ) {
      return NextResponse.json(
        { error: `${viewerRoleKey || "Current role"} cannot access ${leadType} in this view.` },
        { status: 403 }
      );
    }
    const upstream = new URL(`${BASE_URL}${managerEndpoint}`);
    upstream.searchParams.set("leadType", leadType);
    upstream.searchParams.set("page", page);
    upstream.searchParams.set("size", size);
    upstream.searchParams.set("sort", sort);
    if (search) upstream.searchParams.set("search", search);
    if (isNewCrmGlobalSearchMode) {
      upstream.searchParams.set("milestoneScope", "crm");
      upstream.searchParams.set("newCrmGlobalSearch", "true");
    }
    for (const key of LEADS_EXTRA_PARAMS) {
      const v = extraParamValue(url, key, effDates);
      if (v) upstream.searchParams.set(key, v);
    }
    if (actAsUserId > 0) {
      if (!upstream.searchParams.get("salesManagerId")) {
        upstream.searchParams.set("salesManagerId", String(actAsUserId));
      }
      if (!upstream.searchParams.get("managerUserId")) {
        upstream.searchParams.set("managerUserId", String(actAsUserId));
      }
    }

    const res = await fetch(upstream.toString(), {
      headers: withActAsUserHeaders(upstreamAuthHeaders(req), actAsUserId),
      cache: "no-store",
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  }

  if (!mergeAll && !managerEndpoint) {
    const leadType =
      leadTypeParam === "all"
        ? "formlead"
        : hubLeadTypeParam || leadTypeParam;
    if (!allowedLeadTypes.includes(leadType as (typeof CRM_LEAD_TYPES)[number])) {
      return NextResponse.json(
        { error: `${viewerRoleKey || "Current role"} cannot access ${leadType} in filter flow.` },
        { status: 403 }
      );
    }
    const upstream = new URL(`${BASE_URL}/v1/leads/filter`);
    upstream.searchParams.set("leadType", leadType);
    upstream.searchParams.set("milestoneScope", "crm");
    if (isNewCrmGlobalSearchMode) {
      upstream.searchParams.set("newCrmGlobalSearch", "true");
    }
    upstream.searchParams.set("page", page);
    upstream.searchParams.set("size", size);
    upstream.searchParams.set("sort", sort);
    if (search) upstream.searchParams.set("search", search);
    const mStage = (url.searchParams.get("milestoneStage") ?? "").trim();
    const mSub = (url.searchParams.get("milestoneSubStage") ?? "").trim();
    if (mStage) upstream.searchParams.set("stage", mStage);
    if (mSub) upstream.searchParams.set("substage", mSub);
    appendLeadsExtraParams(upstream, url, effDates, usePresalesSearchPool);

    const res = await fetch(upstream.toString(), { headers: upstreamAuthHeaders(req), cache: "no-store" });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  }

  if (mergeAll && usePresalesSearchPool && !isDedicatedFilterLeadType(leadTypeParam)) {
    const merged = await loadPresalesMergedInventory({
      req,
      url,
      effDates,
      sort,
      search,
      usePresalesSearchPool,
      isNewCrmGlobalSearchMode,
      leadTypeParam,
      viewerRoleKey,
    });
    const excludeLostPath = readExcludeLostPathParam(url);
    const summaryTotals = computeSummaryTotals(merged);
    const milestoneCounts = milestoneCountsFromLeads(merged, "presales");
    const paged = paginateLeadsForTableInventory(
      merged,
      Number.parseInt(page, 10) || 0,
      Number.parseInt(size, 10) || 20,
      excludeLostPath,
    );
    /** Total Leads = full merge incl. lost; `totalElements` stays lost-excluded table pager. */
    const body: SpringPage<ApiLead> = {
      content: paged.content,
      totalElements: paged.totalElements,
      totalPages: paged.totalPages,
      number: paged.number,
      size: paged.size,
      uniquePrimaryTotal: merged.length,
      totalRowCount: merged.length,
      sourceCounts: await augmentMergeSourceCounts(
        req,
        url,
        effDates,
        sort,
        search,
        computeSourceCounts(merged),
      ),
      summaryTotals,
      milestoneCounts,
    };
    return NextResponse.json(body);
  }

  const selectedTypes =
    leadTypeParam === "all"
      ? allowedLeadTypes
      : CRM_LEAD_TYPES.includes(hubLeadTypeParam as (typeof CRM_LEAD_TYPES)[number])
        ? allowedLeadTypes.includes(hubLeadTypeParam as (typeof CRM_LEAD_TYPES)[number])
          ? ([hubLeadTypeParam] as (typeof CRM_LEAD_TYPES)[number][])
          : []
        : allowedLeadTypes;

  if (selectedTypes.length === 0) {
    return NextResponse.json(
      { error: `${viewerRoleKey || "Current role"} cannot access ${hubLeadTypeParam || leadTypeParam || "this lead type"}.` },
      { status: 403 }
    );
  }

  const isPresalesPool = isPresalesRole(viewerRoleKey);
  const perType = isPresalesPool
    ? 1000
    : Math.min(500, Math.max(100, Number.parseInt(size, 10) * 25 || 200));
  const maxPagesPerType = isPresalesPool ? 200 : 100;

  const fetches = selectedTypes.map(async (leadType) => {
    if (leadType === "walkinlead") {
      try {
        return await fetchWalkInLeadsForMerge({
          req,
          sort,
          search,
          effDates,
          extraParams: buildDedicatedMergeExtraParams(
            url,
            effDates,
            "walkinlead",
            leadTypeParam,
            viewerRoleKey,
            usePresalesSearchPool,
          ),
          perType,
          maxPages: maxPagesPerType,
        });
      } catch {
        return { leads: [] as ApiLead[], accessDenied: false };
      }
    }

    if (leadType === "whatsapplead") {
      try {
        return await fetchWhatsappLeadsForMerge({
          req,
          sort,
          search,
          effDates,
          extraParams: buildDedicatedMergeExtraParams(
            url,
            effDates,
            "whatsapplead",
            leadTypeParam,
            viewerRoleKey,
            usePresalesSearchPool,
          ),
          perType,
          maxPages: maxPagesPerType,
        });
      } catch {
        return { leads: [] as ApiLead[], accessDenied: false };
      }
    }

    const buildUpstream = (pageNum: number) => {
      const upstream = new URL(`${BASE_URL}${managerEndpoint || "/v1/leads/filter"}`);
      upstream.searchParams.set("leadType", leadType);
      if (!managerEndpoint) upstream.searchParams.set("milestoneScope", "crm");
      if (!managerEndpoint && isNewCrmGlobalSearchMode) {
        upstream.searchParams.set("newCrmGlobalSearch", "true");
      }
      upstream.searchParams.set("page", String(pageNum));
      upstream.searchParams.set("size", String(perType));
      upstream.searchParams.set("sort", sort);
      if (search) upstream.searchParams.set("search", search);
      appendLeadsExtraParams(upstream, url, effDates, isPresalesPool);
      if (actAsUserId > 0) {
        if (!upstream.searchParams.get("salesManagerId")) {
          upstream.searchParams.set("salesManagerId", String(actAsUserId));
        }
        if (!upstream.searchParams.get("managerUserId")) {
          upstream.searchParams.set("managerUserId", String(actAsUserId));
        }
      }
      // Only hint Hub assignee from aliasSet when a single alias is present.
      // Multi-person team aliasSets must not pin Hub to aliases[0] (manager) —
      // that drops exec Fresh / assigned leads Sales Admin needs for SM parity.
      // When salesManagerId/actAs is set, Hub owns team membership — do not pin assignee.
      const aliasSetRaw = (url.searchParams.get("assigneeAliasSet") ?? "").trim();
      const assigneeAlreadySet = (url.searchParams.get("assignee") ?? "").trim();
      if (actAsUserId <= 0 && aliasSetRaw && !assigneeAlreadySet) {
        const aliases = aliasSetRaw
          .split("\0")
          .map((s) => s.trim())
          .filter(Boolean);
        if (aliases.length === 1 && aliases[0]) {
          upstream.searchParams.set("assignee", aliases[0]);
        }
      }
      return upstream;
    };

    try {
      const allLeads: ApiLead[] = [];
      let accessDenied = false;
      let upstreamTotalPages = 1;
      const hubAuthHeaders = withActAsUserHeaders(upstreamAuthHeaders(req), actAsUserId);
      for (let pageNum = 0; pageNum < maxPagesPerType; pageNum += 1) {
        const res = await fetch(buildUpstream(pageNum).toString(), {
          headers: hubAuthHeaders,
          cache: "no-store",
        });
        if (!res.ok) {
          if (res.status === 403) accessDenied = true;
          break;
        }
        const pageData = (await res.json()) as SpringPage<ApiLead>;
        upstreamTotalPages = Math.max(1, Number(pageData.totalPages ?? 1));
        const chunk = Array.isArray(pageData.content) ? pageData.content : [];
        if (chunk.length === 0) break;
        allLeads.push(...chunk);
        if (pageNum + 1 >= upstreamTotalPages) break;
        // Hub may cap the page below the requested size. Keep walking while
        // totalPages says more rows remain.
        const upstreamSize = Number(pageData.size ?? 0);
        if (upstreamSize > 0 && chunk.length < upstreamSize && chunk.length < perType) break;
      }
      return { leads: allLeads, accessDenied };
    } catch {
      return { leads: [] as ApiLead[], accessDenied: false };
    }
  });

  const fetchResults = await Promise.all(fetches);
  const accessDeniedLeadTypes = fetchResults
    .map((r, i) => (r.accessDenied ? selectedTypes[i] : null))
    .filter((t): t is (typeof CRM_LEAD_TYPES)[number] => t !== null);
  const dedicatedApiUnavailable =
    isDedicatedFilterLeadType(leadTypeParam) &&
    fetchResults.some((r) => Boolean(r.apiUnavailable));
  const hubUnavailableMessage = dedicatedApiUnavailable
    ? leadTypeParam === "whatsapplead"
      ? whatsappHubUnavailableMessage()
      : leadTypeParam === "walkinlead"
        ? walkInHubUnavailableMessage()
        : undefined
    : undefined;
  const chunks = fetchResults.map((r) => r.leads);
  const byId = new Map<string, ApiLead>();
  for (let i = 0; i < chunks.length; i++) {
    const sourceType = selectedTypes[i];
    for (const lead of chunks[i]) {
      const id = leadStableIdentifier(lead);
      if (!id) continue;
      const next: ApiLead = {
        ...lead,
        leadType: normalizeLeadTypeKey(lead.leadType ?? sourceType),
      };
      const existing = byId.get(id);
      if (!existing || parseLeadSortTimestamp(next) >= parseLeadSortTimestamp(existing)) {
        byId.set(id, next);
      }
    }
  }
  if (includePresalesInGlobalSearch) {
    // Do not forward CRM `verificationStatus=verified` into presales-search —
    // that hides unverified IVR / intake rows the user is looking for.
    const presalesSearchUrl = new URL(url.toString());
    presalesSearchUrl.searchParams.delete("verificationStatus");
    const presalesRows = await fetchPresalesSearchLeads(
      req,
      presalesSearchUrl,
      effDates,
      sort,
      search,
      true,
      isNewCrmGlobalSearchMode,
    );
    for (const lead of presalesRows) {
      const id = leadStableIdentifier(lead);
      if (!id) continue;
      const existing = byId.get(id);
      if (!existing || parseLeadSortTimestamp(lead) >= parseLeadSortTimestamp(existing)) {
        byId.set(id, lead);
      }
    }
  }

  let merged = filterAndSortMergedLeads(
    [...byId.values()],
    url,
    effDates,
    usePresalesMilestoneFilters,
    search,
  );

  // CRM `/Leads` mergeAll (admin SA path) used Hub `/v1/leads/filter` without a sales
  // pool gate — unverified / PRESALES_EXECUTIVE rows inflated Lead + Total counts and
  // showed up in the table with a blue "Sales" badge. Keep global search cross-pool.
  if (!includePresalesInGlobalSearch) {
    const vs = (url.searchParams.get("verificationStatus") ?? "").trim();
    merged = filterLeadsForSalesClientInbox(merged, vs);
  }

  const excludeLostPath = readExcludeLostPathParam(url);
  /** Total Leads = full merge incl. lost; table pager may still exclude lost on default inbox. */
  const summaryTotals = computeSummaryTotals(merged);
  const paged = paginateLeadsForTableInventory(
    merged,
    Number.parseInt(page, 10) || 0,
    Number.parseInt(size, 10) || 20,
    excludeLostPath,
  );
  const sourceCounts = await augmentMergeSourceCounts(
    req,
    url,
    effDates,
    sort,
    search,
    computeSourceCounts(merged),
  );

  const body: SpringPage<ApiLead> = {
    content: paged.content,
    totalElements: paged.totalElements,
    totalPages: paged.totalPages,
    number: paged.number,
    size: paged.size,
    uniquePrimaryTotal: merged.length,
    totalRowCount: merged.length,
    sourceCounts,
    summaryTotals,
    ...(accessDeniedLeadTypes.length > 0
      ? { accessDeniedLeadTypes: [...new Set(accessDeniedLeadTypes)] }
      : {}),
    ...(dedicatedApiUnavailable
      ? { apiUnavailable: true, message: hubUnavailableMessage }
      : {}),
  };

  return NextResponse.json(body);
}
