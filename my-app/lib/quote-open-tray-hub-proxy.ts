import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import { proxyJsonError, readUpstreamPayload } from "@/lib/crm-proxy-error";
import { resolveCrmAuthViewer } from "@/lib/crm-auth-viewer-server";

const LOG = "[QuoteOpenTrayProxy]";

function hubUrl(path: string, req: NextRequest): string {
  const incoming = req.nextUrl.searchParams.toString();
  const suffix = incoming ? `?${incoming}` : "";
  return `${BASE_URL}${path}${suffix}`;
}

export async function proxyQuoteOpenTrayGet(
  req: NextRequest,
  path: string,
): Promise<NextResponse> {
  const viewer = await resolveCrmAuthViewer(req);
  if (!viewer) {
    return NextResponse.json(
      { success: false, userMessage: "Unauthorized", error: "unauthorized" },
      { status: 401 },
    );
  }

  const url = hubUrl(path, req);
  console.log(`${LOG} → GET ${url}`);

  let res: Response;
  try {
    res = await fetch(url, {
      method: "GET",
      headers: upstreamAuthHeaders(req),
      cache: "no-store",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Hub unreachable";
    return NextResponse.json(
      { success: false, userMessage: message, error: message },
      { status: 502 },
    );
  }

  if (!res.ok) {
    const payload = await readUpstreamPayload(res);
    return proxyJsonError(res.status, payload, "Quote open tray request failed.");
  }

  const data: unknown = await res.json().catch(() => ({}));
  return NextResponse.json(data, { status: res.status });
}

export async function proxyQuoteOpenTrayPost(
  req: NextRequest,
  path: string,
): Promise<NextResponse> {
  const viewer = await resolveCrmAuthViewer(req);
  if (!viewer) {
    return NextResponse.json({ success: false, error: "unauthorized" }, { status: 401 });
  }

  const url = hubUrl(path, req);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        ...Object.fromEntries(
          Object.entries(upstreamAuthHeaders(req)).filter(([, v]) => v != null),
        ),
        "Content-Type": "application/json",
      },
      body: undefined,
      cache: "no-store",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Hub unreachable";
    return NextResponse.json({ success: false, error: message }, { status: 502 });
  }

  const text = await res.text().catch(() => "{}");
  let json: unknown = {};
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return NextResponse.json(json, { status: res.status });
}
