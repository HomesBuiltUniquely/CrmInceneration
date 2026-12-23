import { getCrmAuthHeaders } from "@/lib/crm-client-auth";

/** Fired after booking date / quote / amount / proof edits so open lead pages refresh activities. */
export const BOOKING_TOKEN_DEAL_EDITED_EVENT = "crm:booking-token-deal-edited";

export type BookingTokenDealEditedDetail = {
  recordId: string;
  leadType: string;
  leadId: string;
};

export function notifyBookingTokenDealEdited(detail: BookingTokenDealEditedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<BookingTokenDealEditedDetail>(BOOKING_TOKEN_DEAL_EDITED_EVENT, { detail }),
  );
}

function dealBffPath(recordId: string, suffix: string): string {
  return `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/${suffix}`;
}

function parseApiError(text: string, fallback: string): string {
  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    const msg =
      (typeof parsed.userMessage === "string" && parsed.userMessage.trim()) ||
      (typeof parsed.error === "string" && parsed.error.trim()) ||
      (typeof parsed.message === "string" && parsed.message.trim());
    if (msg) return msg;
  } catch {
    /* ignore */
  }
  return fallback;
}

async function sendJson<T>(
  path: string,
  method: "PATCH" | "DELETE",
  body: unknown,
  fallback: string,
): Promise<T> {
  const res = await fetch(path, {
    method,
    credentials: "include",
    headers: getCrmAuthHeaders(
      body === undefined ? {} : { "Content-Type": "application/json" },
    ),
    body: body === undefined ? undefined : JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(parseApiError(text, fallback));
  if (!text.trim()) return {} as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    return {} as T;
  }
}

/** Super Admin only — `PATCH .../deals/{recordId}/booking-date`. */
export function updateDealBookingDate(
  recordId: string,
  bookingDate: string,
): Promise<Record<string, unknown>> {
  return sendJson(
    dealBffPath(recordId, "booking-date"),
    "PATCH",
    { bookingDate },
    "Unable to update booking date.",
  );
}

/** Super Admin / Sales Admin until Convert — `PATCH .../payment-history/{paymentHistoryId}`. */
export function correctDealPaymentAmount(
  recordId: string,
  paymentHistoryId: string,
  input: { amount: number; notes?: string },
): Promise<Record<string, unknown>> {
  const body: Record<string, unknown> = { amount: input.amount };
  if (input.notes?.trim()) body.notes = input.notes.trim();
  return sendJson(
    dealBffPath(recordId, `payment-history/${encodeURIComponent(paymentHistoryId)}`),
    "PATCH",
    body,
    "Unable to correct payment amount.",
  );
}

/** Super Admin / Sales Admin until Convert — multipart `file` replace. */
export async function replaceDealPaymentProof(
  recordId: string,
  proofId: string,
  file: File,
): Promise<Record<string, unknown>> {
  const form = new FormData();
  form.append("file", file, file.name);
  const res = await fetch(dealBffPath(recordId, `payment-proofs/${encodeURIComponent(proofId)}`), {
    method: "POST",
    credentials: "include",
    headers: getCrmAuthHeaders(),
    body: form,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(parseApiError(text, "Unable to replace payment proof."));
  try {
    return text.trim() ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export function deleteDealPaymentProof(
  recordId: string,
  proofId: string,
): Promise<Record<string, unknown>> {
  return sendJson(
    dealBffPath(recordId, `payment-proofs/${encodeURIComponent(proofId)}`),
    "DELETE",
    undefined,
    "Unable to delete payment proof.",
  );
}
