import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import { recordsFromMeetingsBoard } from "@/lib/meeting-management-api";

export const maxDuration = 30;

function upstreamMessage(payload: unknown, fallback: string): string {
  if (!payload || typeof payload !== "object") return fallback;
  const row = payload as Record<string, unknown>;
  const message = row.message ?? row.error ?? row.userMessage;
  return typeof message === "string" && message.trim() ? message.trim() : fallback;
}

function asList(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export async function GET(req: NextRequest) {
  try {
    const leadId = (req.nextUrl.searchParams.get("leadId") ?? "").trim();
    const leadType = (req.nextUrl.searchParams.get("leadType") ?? "").trim();
    const meetingKind = (req.nextUrl.searchParams.get("meetingKind") ?? "").trim().toUpperCase();
    if (!leadId || !leadType || !meetingKind) {
      return NextResponse.json(
        { success: false, error: "leadId, leadType, and meetingKind are required." },
        { status: 400 },
      );
    }

    const url = new URL(`${BASE_URL}/v1/meetings/lead-attempts`);
    url.searchParams.set("leadId", leadId);
    url.searchParams.set("leadType", leadType);
    url.searchParams.set("meetingKind", meetingKind);

    const res = await fetch(url, {
      headers: { ...upstreamAuthHeaders(req), Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(20000),
    });
    const text = await res.text();
    let payload: unknown = {};
    if (text.trim()) {
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        payload = {};
      }
    }
    if (!res.ok) {
      const fallback =
        res.status === 401
          ? "Unauthorized"
          : res.status === 400
            ? "leadId, leadType, and meetingKind are required."
            : "Could not load meeting attempts.";
      return NextResponse.json(
        { success: false, error: upstreamMessage(payload, fallback) },
        { status: res.status },
      );
    }

    const body = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : {};
    const nested =
      body.data && typeof body.data === "object" && !Array.isArray(body.data)
        ? (body.data as Record<string, unknown>)
        : body;

    const latestList = nested.latest != null ? [nested.latest] : [];
    const historyList = asList(nested.history);
    const attemptsList = asList(nested.attempts);
    const mappedLatest = recordsFromMeetingsBoard(latestList, []).meetings[0] ?? null;
    const mappedHistory = recordsFromMeetingsBoard(historyList, []).meetings;
    const mappedAttempts =
      attemptsList.length > 0
        ? recordsFromMeetingsBoard(attemptsList, []).meetings
        : mappedLatest
          ? [mappedLatest, ...mappedHistory]
          : mappedHistory;

    return NextResponse.json({
      leadId: nested.leadId ?? Number(leadId),
      leadType: typeof nested.leadType === "string" ? nested.leadType : leadType,
      meetingKind: typeof nested.meetingKind === "string" ? nested.meetingKind : meetingKind,
      groupKey:
        typeof nested.groupKey === "string" && nested.groupKey.trim()
          ? nested.groupKey.trim()
          : `${leadType}|${leadId}|${meetingKind}`,
      latest: mappedLatest,
      history: mappedHistory,
      attempts: mappedAttempts,
    });
  } catch {
    return NextResponse.json({ success: false, error: "Could not load meeting attempts." }, { status: 500 });
  }
}
