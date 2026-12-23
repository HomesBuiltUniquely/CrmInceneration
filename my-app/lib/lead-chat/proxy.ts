import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { upstreamAuthHeaderRecord } from "@/lib/crm-proxy-auth";

/** Forward lead chat HTTP to Project-ERP `/v1/lead-chat`. New messages are sent and received on `/v1/ws/lead-chat`. */
export async function proxyLeadChat(req: NextRequest, upstreamPath: string): Promise<NextResponse> {
  const url = `${BASE_URL}/v1/lead-chat${upstreamPath}${req.nextUrl.search}`;
  const headers: Record<string, string> = { ...upstreamAuthHeaderRecord(req) };
  const method = req.method.toUpperCase();
  let body: string | undefined;
  if (method !== "GET" && method !== "HEAD") {
    body = await req.text();
    if (body && !headers["Content-Type"]) {
      headers["Content-Type"] = req.headers.get("content-type") ?? "application/json";
    }
  }
  try {
    const res = await fetch(url, { method, headers, body, cache: "no-store" });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "Content-Type": res.headers.get("content-type") ?? "application/json" },
    });
  } catch {
    return NextResponse.json(
      { error: "Lead chat is unavailable. The Project-ERP chat API did not respond." },
      { status: 502 },
    );
  }
}
