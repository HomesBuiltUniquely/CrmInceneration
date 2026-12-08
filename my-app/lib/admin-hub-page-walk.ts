import type { NextRequest } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import { isHubNoResourceResponse } from "@/lib/hub-no-resource";

const HUB_PAGE_SIZE = 500;
const MAX_PAGES = 80;

type WalkOk = { ok: true; rows: unknown[]; useMergeFallback: boolean };
type WalkErr = { ok: false; status: number; body: unknown };

/**
 * Pull every Hub admin-pool page once, in parallel after page 0.
 * Same rows as the old sequential walk — one round of requests instead of N.
 */
export async function walkAdminHubPages(
  req: NextRequest,
  params: URLSearchParams,
  hubPath: string,
): Promise<WalkOk | WalkErr> {
  const headers = upstreamAuthHeaders(req);

  const loadPage = async (page: number) => {
    const q = new URLSearchParams(params);
    q.set("page", String(page));
    q.set("size", String(HUB_PAGE_SIZE));
    const res = await fetch(`${BASE_URL}${hubPath}?${q.toString()}`, {
      cache: "no-store",
      headers,
    });
    const text = await res.text();
    return { res, text };
  };

  const parse = (text: string): Record<string, unknown> => {
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  const first = await loadPage(0);
  if (isHubNoResourceResponse(first.res.status, first.text)) {
    return { ok: true, rows: [], useMergeFallback: true };
  }
  const firstJson = parse(first.text);
  if (!first.res.ok) {
    return { ok: false, status: first.res.status, body: firstJson };
  }

  const firstChunk = Array.isArray(firstJson.content) ? firstJson.content : [];
  if (firstChunk.length === 0) {
    return { ok: true, rows: [], useMergeFallback: false };
  }

  const totalPages = Math.min(
    MAX_PAGES,
    Math.max(1, Number(firstJson.totalPages ?? 1)),
  );
  if (totalPages <= 1 || firstChunk.length < HUB_PAGE_SIZE) {
    return { ok: true, rows: firstChunk, useMergeFallback: false };
  }

  const rest = await Promise.all(
    Array.from({ length: totalPages - 1 }, (_, index) => loadPage(index + 1)),
  );

  const rows = [...firstChunk];
  for (const page of rest) {
    if (isHubNoResourceResponse(page.res.status, page.text)) {
      return { ok: true, rows, useMergeFallback: true };
    }
    const json = parse(page.text);
    if (!page.res.ok) {
      return { ok: false, status: page.res.status, body: json };
    }
    const chunk = Array.isArray(json.content) ? json.content : [];
    if (chunk.length === 0) break;
    rows.push(...chunk);
    if (chunk.length < HUB_PAGE_SIZE) break;
  }

  return { ok: true, rows, useMergeFallback: false };
}
