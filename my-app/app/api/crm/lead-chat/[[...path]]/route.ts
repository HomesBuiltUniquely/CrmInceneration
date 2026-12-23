import { NextRequest } from "next/server";
import { proxyLeadChat } from "@/lib/lead-chat/proxy";

export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ path?: string[] }> };

async function forward(req: NextRequest, context: RouteContext) {
  const { path } = await context.params;
  const upstream = (path ?? []).map((part) => `/${encodeURIComponent(part)}`).join("");
  return proxyLeadChat(req, upstream);
}

export const GET = forward;
export const POST = forward;
export const PATCH = forward;
export const DELETE = forward;
