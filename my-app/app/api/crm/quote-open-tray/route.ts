import type { NextRequest } from "next/server";
import { proxyQuoteOpenTrayGet } from "@/lib/quote-open-tray-hub-proxy";

export async function GET(req: NextRequest) {
  return proxyQuoteOpenTrayGet(req, "/v1/crm/quote-open-tray");
}
