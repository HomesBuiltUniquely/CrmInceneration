import { NextRequest } from "next/server";
import {
  bookingTokenDealUpstreamCandidates,
  proxyBookingTokenDealEdit,
} from "@/lib/booking-token-edit-proxy";

/** PATCH → Hub `.../deals/{recordId}/booking-date` (Super Admin only). */
export async function PATCH(
  req: NextRequest,
  ctx: { params: Promise<{ recordId: string }> },
) {
  const { recordId } = await ctx.params;
  const body = await req.text();
  return proxyBookingTokenDealEdit(req, {
    method: "PATCH",
    candidates: bookingTokenDealUpstreamCandidates(recordId, "booking-date"),
    body: body.length ? body : "{}",
    contentType: req.headers.get("Content-Type") ?? "application/json",
    fallbackMessage: "Unable to update booking date.",
  });
}
