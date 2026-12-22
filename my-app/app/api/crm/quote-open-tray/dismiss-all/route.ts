import type { NextRequest } from "next/server";
import { proxyQuoteOpenTrayPost } from "@/lib/quote-open-tray-hub-proxy";

export async function POST(req: NextRequest) {
  return proxyQuoteOpenTrayPost(req, "/v1/crm/quote-open-tray/dismiss-all");
}
