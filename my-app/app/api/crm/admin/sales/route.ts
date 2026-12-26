import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { adminRowMatchesAssigneeQuery } from "@/lib/admin-assignee-match";
import { fetchAdminSalesPoolViaMergeFallback } from "@/lib/admin-pool-merge-fallback";
import { isHubNoResourceResponse } from "@/lib/hub-no-resource";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import {
  flattenAdminListContent,
  type AdminLeadListEnvelope,
} from "@/lib/admin-leads-api";
import {
  adminRowMatchesAssigneeScope,
  parseAssigneeAliasSetQuery,
} from "@/lib/admin-assignee-match";
import { pickPrimarySourceRows } from "@/lib/primary-source-leads";
import { parseLeadSortTimestamp, type ApiLead } from "@/lib/leads-filter";
import { isLostPathLead } from "@/lib/lead-lost-segment";
import { walkAdminHubPages } from "@/lib/admin-hub-page-walk";

function rowUpdatedAtMs(row: unknown): number {
  if (!row || typeof row !== "object") return 0;
  const rec = row as Record<string, unknown>;
  const lead =
    rec.lead && typeof rec.lead === "object" && !Array.isArray(rec.lead)
      ? (rec.lead as ApiLead)
      : null;
  if (!lead) return 0;
  return parseLeadSortTimestamp(lead);
}

export async function GET(req: NextRequest) {
  const params = new URLSearchParams(req.nextUrl.searchParams);
  const sortKey = (params.get("sort") ?? "").trim().toLowerCase();
  const enforceUpdatedDesc = sortKey === "updatedat,desc";

  if (!enforceUpdatedDesc) {
    const q = params.toString();
    const url = `${BASE_URL}/v1/leads/admin/sales${q ? `?${q}` : ""}`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: upstreamAuthHeaders(req),
    });
    const text = await res.text();
    if (isHubNoResourceResponse(res.status, text)) {
      try {
        const fallback = await fetchAdminSalesPoolViaMergeFallback(req, params);
        return NextResponse.json({
          success: true,
          pool: "sales",
          fallback: "mergeAll",
          ...fallback,
          totalPages: 1,
          number: 0,
          size: fallback.content.length,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Admin sales fallback failed";
        return NextResponse.json({ success: false, error: message }, { status: 502 });
      }
    }
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("Content-Type") ?? "application/json" },
    });
  }

  const requestedPage = Math.max(0, Number.parseInt(params.get("page") ?? "0", 10) || 0);
  const requestedSize = Math.max(1, Number.parseInt(params.get("size") ?? "20", 10) || 20);
  const walked = await walkAdminHubPages(req, params, "/v1/leads/admin/sales");
  if (!walked.ok) {
    return NextResponse.json(walked.body, { status: walked.status });
  }
  const rows: unknown[] = [...walked.rows];
  const useMergeFallback = walked.useMergeFallback;

  const assigneeAliasScope = parseAssigneeAliasSetQuery(
    params.get("assigneeAliasSet"),
  );

  if (useMergeFallback) {
    try {
      const fallback = await fetchAdminSalesPoolViaMergeFallback(req, params);
      rows.push(...fallback.content);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Admin sales fallback failed";
      return NextResponse.json({ success: false, error: message }, { status: 502 });
    }
  }

  const assignee = (params.get("assignee") ?? "").trim();
  const filteredRows =
    assigneeAliasScope.length > 0
      ? rows.filter((row) => adminRowMatchesAssigneeScope(row, assigneeAliasScope))
      : assignee
        ? rows.filter((row) => adminRowMatchesAssigneeQuery(row, assignee))
        : rows;

  filteredRows.sort((a, b) => {
    const leadA =
      a && typeof a === "object" && (a as { lead?: ApiLead }).lead
        ? ((a as { lead?: ApiLead }).lead as ApiLead)
        : (a as ApiLead);
    const leadB =
      b && typeof b === "object" && (b as { lead?: ApiLead }).lead
        ? ((b as { lead?: ApiLead }).lead as ApiLead)
        : (b as ApiLead);
    const lostDiff = Number(isLostPathLead(leadA)) - Number(isLostPathLead(leadB));
    if (lostDiff !== 0) return lostDiff;
    return rowUpdatedAtMs(b) - rowUpdatedAtMs(a);
  });
  const flatLeads = flattenAdminListContent(filteredRows as AdminLeadListEnvelope[]);
  const uniquePrimaryTotal = pickPrimarySourceRows(flatLeads).length;
  const start = requestedPage * requestedSize;
  const content = filteredRows.slice(start, start + requestedSize);
  return NextResponse.json({
    success: true,
    pool: "sales",
    content,
    totalElements: filteredRows.length,
    uniquePrimaryTotal,
    totalPages: Math.max(1, Math.ceil(filteredRows.length / requestedSize)),
    number: requestedPage,
    size: requestedSize,
  });
}
