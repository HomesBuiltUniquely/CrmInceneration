import { NextRequest } from "next/server";
import {
  bookingTokenDealUpstreamCandidates,
  proxyBookingTokenDealEdit,
} from "@/lib/booking-token-edit-proxy";

/** PATCH → Hub `.../deals/{recordId}/payment-history/{paymentHistoryId}` (correct manual amount). */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ recordId: string; paymentHistoryId: string }> },
) {
  const { recordId, paymentHistoryId } = await ctx.params;
  const body = await req.text();
  return proxyBookingTokenDealEdit(req, {
    method: "PATCH",
    candidates: bookingTokenDealUpstreamCandidates(
      recordId,
      `payment-history/${encodeURIComponent(paymentHistoryId)}`,
    ),
    body: body.length ? body : "{}",
    contentType: req.headers.get("Content-Type") ?? "application/json",
    fallbackMessage: "Unable to correct payment amount.",
  });
}
