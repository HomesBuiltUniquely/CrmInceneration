import { NextRequest, NextResponse } from "next/server";
import { upstreamAuthHeaderRecord } from "@/lib/crm-proxy-auth";
import { syncConvertBookingToDesignModule } from "@/lib/design-module-hub-sync";
import {
  authorizeDesignSyncRetry,
  markDesignSyncComplete,
} from "@/lib/booking-token-design-sync";

const DESIGN_DOWN_MESSAGE = "Design Module is down. Try again later.";

export async function POST(
  req: NextRequest,
  ctx: { params: Promise<{ recordId: string }> },
) {
  try {
    const { recordId } = await ctx.params;
    const authHeaders = upstreamAuthHeaderRecord(req);
    await authorizeDesignSyncRetry(recordId, authHeaders);
    try {
      const designSync = await syncConvertBookingToDesignModule(
        recordId,
        authHeaders,
        req.nextUrl.origin,
      );
      await markDesignSyncComplete(recordId, authHeaders);
      return NextResponse.json({ ok: true, ...designSync, designSyncStatus: "SYNCED" });
    } catch (syncErr) {
      console.warn("[booking-token/design-sync] retry failed", {
        recordId,
        error: syncErr instanceof Error ? syncErr.message : String(syncErr),
      });
      return NextResponse.json(
        { success: false, error: DESIGN_DOWN_MESSAGE },
        { status: 502 },
      );
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : DESIGN_DOWN_MESSAGE;
    const forbidden = /super admin/i.test(message);
    return NextResponse.json(
      { success: false, error: message },
      { status: forbidden ? 403 : 400 },
    );
  }
}
