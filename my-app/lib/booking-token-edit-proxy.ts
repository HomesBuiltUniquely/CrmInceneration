import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { upstreamAuthHeaderRecord } from "@/lib/crm-proxy-auth";
import { proxyJsonError, readUpstreamPayload } from "@/lib/crm-proxy-error";

/** Hub serves both prefixes; try `/v1` first, fall back on 404/405. */
export function bookingTokenDealUpstreamCandidates(recordId: string, suffix: string): string[] {
  const id = encodeURIComponent(recordId);
  return [
    `${BASE_URL}/v1/booking-token/deals/${id}/${suffix}`,
    `${BASE_URL}/api/crm/booking-token/deals/${id}/${suffix}`,
  ];
}

/**
 * Forward method + query + body + auth unchanged to Hub.
 * `body` is re-sent for each candidate, so pass a string or a FormData built once.
 */
export async function proxyBookingTokenDealEdit(
  req: NextRequest,
  opts: {
    method: "PATCH" | "POST" | "DELETE";
    candidates: string[];
    body?: string | FormData;
    contentType?: string;
    fallbackMessage: string;
  },
): Promise<NextResponse> {
  try {
    const query = req.nextUrl.search;
    const headers = upstreamAuthHeaderRecord(req);
    if (opts.contentType) headers["Content-Type"] = opts.contentType;

    let lastPayload: Awaited<ReturnType<typeof readUpstreamPayload>> = {
      text: "",
      json: null,
      contentType: "application/json",
    };
    let lastStatus = 502;

    for (const url of opts.candidates) {
      const res = await fetch(`${url}${query}`, {
        method: opts.method,
        headers,
        body: opts.body,
        cache: "no-store",
      });
      const payload = await readUpstreamPayload(res);
      lastPayload = payload;
      lastStatus = res.status;
      if (res.ok) {
        return new NextResponse(payload.text || "{}", {
          status: res.status,
          headers: { "Content-Type": payload.contentType },
        });
      }
      if (res.status !== 404 && res.status !== 405) break;
    }
    return proxyJsonError(lastStatus, lastPayload, opts.fallbackMessage);
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error: opts.fallbackMessage,
        debugMessage: error instanceof Error ? error.message : String(error),
      },
      { status: 500 },
    );
  }
}
