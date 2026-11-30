import { NextRequest, NextResponse } from "next/server";
import { BASE_URL } from "@/lib/base-url";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import { upstreamAuthHeaders } from "@/lib/crm-proxy-auth";
import { crmLeadTypeToFloorPlanLeadType } from "@/lib/floor-plan";

function upstreamUrl(leadType: string, id: string, attachmentId: string): string {
  const segment = crmLeadTypeToFloorPlanLeadType(
    leadType as Parameters<typeof crmLeadTypeToFloorPlanLeadType>[0],
  );
  return `${BASE_URL}/v1/leads/${segment}/${id}/complete-task-attachments/${attachmentId}/content`;
}

export async function GET(
  req: NextRequest,
  ctx: {
    params: Promise<{ leadType: string; id: string; attachmentId: string }>;
  },
) {
  const { leadType, id, attachmentId } = await ctx.params;
  if (!isCrmLeadType(leadType)) {
    return NextResponse.json({ error: "Invalid leadType" }, { status: 400 });
  }

  const res = await fetch(upstreamUrl(leadType, id, attachmentId), {
    headers: upstreamAuthHeaders(req),
    cache: "no-store",
  });

  if (!res.ok) {
    const text = await res.text();
    return new NextResponse(text, { status: res.status });
  }

  const contentType = res.headers.get("content-type") ?? "application/octet-stream";
  const contentDisposition = res.headers.get("content-disposition");
  const buffer = await res.arrayBuffer();

  const headers = new Headers();
  headers.set("Content-Type", contentType);
  if (contentDisposition) headers.set("Content-Disposition", contentDisposition);

  return new NextResponse(buffer, { status: 200, headers });
}