import type { NextRequest } from "next/server";
import { proxyQuoteOpenTrayPost } from "@/lib/quote-open-tray-hub-proxy";

type Ctx = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: Ctx) {
  const { id } = await ctx.params;
  const safeId = encodeURIComponent(String(id ?? "").trim());
  return proxyQuoteOpenTrayPost(req, `/v1/crm/quote-open-tray/${safeId}/dismiss`);
}
