import { NextRequest, NextResponse } from "next/server";
import {
  bookingTokenDealUpstreamCandidates,
  proxyBookingTokenDealEdit,
} from "@/lib/booking-token-edit-proxy";

type Ctx = { params: Promise<{ recordId: string; proofId: string }> };

function proofSuffix(proofId: string): string {
  return `payment-proofs/${encodeURIComponent(proofId)}`;
}

/** POST multipart `file` → Hub replace proof. */
export async function POST(req: NextRequest, ctx: Ctx) {
  const { recordId, proofId } = await ctx.params;
  const incoming = await req.formData();
  const file = incoming.get("file");
  if (!(file instanceof Blob) || file.size === 0) {
    return NextResponse.json(
      { success: false, error: "Attach a proof file to replace." },
      { status: 400 },
    );
  }
  const upstreamForm = new FormData();
  upstreamForm.append("file", file, file instanceof File ? file.name : "payment-proof");

  return proxyBookingTokenDealEdit(req, {
    method: "POST",
    candidates: bookingTokenDealUpstreamCandidates(recordId, proofSuffix(proofId)),
    body: upstreamForm,
    fallbackMessage: "Unable to replace payment proof.",
  });
}

export async function DELETE(req: NextRequest, ctx: Ctx) {
  const { recordId, proofId } = await ctx.params;
  return proxyBookingTokenDealEdit(req, {
    method: "DELETE",
    candidates: bookingTokenDealUpstreamCandidates(recordId, proofSuffix(proofId)),
    fallbackMessage: "Unable to delete payment proof.",
  });
}
