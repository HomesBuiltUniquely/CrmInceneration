import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { adminRowMatchesAssigneeQuery } from "@/lib/admin-assignee-match";
import { fetchAdminPresalesPoolViaMergeFallback } from "@/lib/admin-pool-merge-fallback";
import { isHubNoResourceResponse } from "@/lib/hub-no-resource";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import {
  flattenAdminListContent,
  type AdminLeadListEnvelope,
} from "@/lib/admin-leads-api";
import { pickPrimarySourceRows } from "@/lib/primary-source-leads";
import { parseLeadSortTimestamp, type ApiLead } from "@/lib/leads-filter";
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
    const url = `${BASE_URL}/v1/leads/admin/presales${q ? `?${q}` : ""}`;
    const res = await fetch(url, {
      cache: "no-store",
      headers: upstreamAuthHeaders(req),
    });
    const text = await res.text();
    if (isHubNoResourceResponse(res.status, text)) {
      try {
        const fallback = await fetchAdminPresalesPoolViaMergeFallback(req, params);
        return NextResponse.json({
          success: true,
          pool: "presales",
          fallback: "mergeAll",
          ...fallback,
          totalPages: 1,
          number: 0,
          size: fallback.content.length,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Admin presales fallback failed";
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
  const walked = await walkAdminHubPages(req, params, "/v1/leads/admin/presales");
  if (!walked.ok) {
    return NextResponse.json(walked.body, { status: walked.status });
  }
  const rows: unknown[] = [...walked.rows];
  const useMergeFallback = walked.useMergeFallback;

  if (useMergeFallback) {
    try {
      const fallback = await fetchAdminPresalesPoolViaMergeFallback(req, params);
      rows.push(...fallback.content);
    } catch (err) {
      const message = err instanceof Error ? err.message : "Admin presales fallback failed";
      return NextResponse.json({ success: false, error: message }, { status: 502 });
    }
  }

  const assignee = (params.get("assignee") ?? "").trim();
  const filteredRows = assignee
    ? rows.filter((row) => adminRowMatchesAssigneeQuery(row, assignee))
    : rows;

  filteredRows.sort((a, b) => rowUpdatedAtMs(b) - rowUpdatedAtMs(a));
  const flatLeads = flattenAdminListContent(filteredRows as AdminLeadListEnvelope[]);
  const uniquePrimaryTotal = pickPrimarySourceRows(flatLeads).length;
  const start = requestedPage * requestedSize;
  const content = filteredRows.slice(start, start + requestedSize);

  return NextResponse.json({
    success: true,
    pool: "presales",
    content,
    totalElements: filteredRows.length,
    uniquePrimaryTotal,
    totalPages: Math.max(1, Math.ceil(filteredRows.length / requestedSize)),
    number: requestedPage,
    size: requestedSize,
  });
}
