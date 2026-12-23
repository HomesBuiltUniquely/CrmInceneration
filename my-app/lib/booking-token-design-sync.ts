import { bookingTokenDealUpstreamCandidates } from "@/lib/booking-token-edit-proxy";

type AuthHeaders = Record<string, string>;

async function postHubDesignSync(
  recordId: string,
  suffix: string,
  authHeaders: AuthHeaders,
): Promise<void> {
  let lastStatus = 502;
  let lastText = "";
  for (const url of bookingTokenDealUpstreamCandidates(recordId, suffix)) {
    const res = await fetch(url, {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: "{}",
      cache: "no-store",
    });
    const text = await res.text();
    if (res.ok) return;
    lastStatus = res.status;
    lastText = text;
    if (res.status !== 404 && res.status !== 405) break;
  }
  let message = lastText.trim();
  try {
    const parsed = JSON.parse(lastText) as { error?: string; message?: string };
    message = parsed.error?.trim() || parsed.message?.trim() || message;
  } catch {
    /* keep raw text */
  }
  throw new Error(message || `Unable to update Design Module send status (${lastStatus}).`);
}

export async function authorizeDesignSyncRetry(
  recordId: string,
  authHeaders: AuthHeaders,
): Promise<void> {
  await postHubDesignSync(recordId, "design-sync/retry", authHeaders);
}

export async function markDesignSyncComplete(
  recordId: string,
  authHeaders: AuthHeaders,
): Promise<void> {
  await postHubDesignSync(recordId, "design-sync/complete", authHeaders);
}
