import type { DealRow } from "@/app/Components/BookingToken/types";
import type {
  BookingTokenEditFlags,
  FinanceReviewStatus,
} from "@/app/Components/BookingToken/types";
import {
  filesToPaymentProofJson,
  isPaymentMultipartParseError,
  paymentProofUploadErrorMessage,
  resolvePaymentFallbackFetchPath,
  type PaymentProofUploadErrorBody,
} from "@/lib/booking-payment-proof-upload";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { formatQuoteAmount } from "@/lib/crm-quote-links";

export type PaymentHistoryProof = {
  id: string;
  originalFileName: string;
  mimeType: string;
  sizeBytes?: number;
  uploadedAt?: string;
  uploadedBy?: string;
  viewUrl?: string;
};

export type PaymentHistoryEntry = {
  id: string;
  sequence: number;
  amount: number;
  /** Portion above 10% target — routed to Finance (Hub). */
  extraAmount?: number;
  cumulativeReceived: number;
  remainingAfter: number;
  /** CRM milestone kind: TOKEN | FULL_10% */
  paymentKind?: string;
  source?: string;
  paymentChannel?: string;
  paymentMethod?: string;
  gatewayPaymentId?: string | null;
  paymentAttemptId?: string | null;
  /** Hub / Easebuzz verify — required by Design Module for AUTO_APPROVED. */
  gatewayVerified?: boolean | null;
  easebuzzTxnId?: string | null;
  txnId?: string | null;
  recordedBy?: string;
  notes?: string;
  createdAt: string;
  proofs: PaymentHistoryProof[];
  financeReviewStatus?: FinanceReviewStatus | string;
  financeReviewAt?: string | null;
  financeReviewBy?: string | null;
  financeRejectReason?: string | null;
};

export type PaymentHistoryResponse = {
  recordId: string;
  leadType?: string;
  leadId?: number;
  leadIdentifier?: string;
  customerName?: string;
  assign?: string | null;
  assignee?: string | null;
  designerName?: string | null;
  bookingDate?: string | null;
  tokenTakenDate?: string | null;
  tokenPaidDate?: string | null;
  tokenRecognitionDate?: string | null;
  bookingDoneDate?: string | null;
  tenPercentPaidDate?: string | null;
  bookingRecognitionDate?: string | null;
  createdAt?: string | null;
  submittedAt?: string | null;
  submittedByName?: string | null;
  cancelledByName?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  cancellationRequestedByName?: string | null;
  cancellationRequestedAt?: string | null;
  cancellationApprovedByName?: string | null;
  cancellationApprovedAt?: string | null;
  quoteId?: string | null;
  quoteVersionLabel?: string | null;
  quoteAmount: number;
  tenPercentAmount: number;
  amountReceived: number;
  remainingAmount: number;
  extraAmountReceived?: number;
  totalAmountReceived?: number;
  financeReviewStatus?: FinanceReviewStatus | string;
  financeReviewAt?: string | null;
  financeReviewBy?: string | null;
  financeRejectReason?: string | null;
  financePaymentHistoryId?: string | null;
  history: PaymentHistoryEntry[];
  summary?: {
    paymentCount: number;
    proofCount: number;
    lastPaymentAt?: string | null;
    financeReviewStatus?: FinanceReviewStatus | string;
    financeReviewAt?: string | null;
    financeReviewBy?: string | null;
    financeRejectReason?: string | null;
    financePaymentHistoryId?: string | null;
  };
} & BookingTokenEditFlags;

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

export function buildFallbackPaymentHistory(deal: DealRow): PaymentHistoryResponse {
  const paid = deal.paidAmount;
  const remaining = deal.remainingAmount;
  const history: PaymentHistoryEntry[] =
    paid > 0
      ? [
          {
            id: `${deal.id}-initial`,
            sequence: 1,
            amount: paid,
            cumulativeReceived: paid,
            remainingAfter: remaining,
            paymentKind: remaining <= 0 ? "FULL_10%" : "TOKEN",
            source: "booking_done",
            notes: "Initial payment from Booking Done handoff",
            createdAt: new Date().toISOString(),
            proofs: [],
            financeReviewStatus: deal.financeReviewStatus,
            financeReviewAt: deal.financeReviewAt ?? null,
            financeReviewBy: deal.financeReviewBy ?? null,
            financeRejectReason: deal.financeRejectReason ?? null,
          },
        ]
      : [];

  return {
    recordId: deal.id,
    leadType: deal.leadType,
    leadId: deal.leadId,
    leadIdentifier: deal.leadIdentifier,
    customerName: deal.customer,
    assign: deal.assign === "—" ? null : deal.assign,
    designerName: deal.designerName === "—" ? null : deal.designerName,
    bookingDate: deal.bookingDate ?? null,
    tokenTakenDate: deal.tokenTakenDate ?? null,
    tokenPaidDate: deal.tokenPaidDate ?? null,
    tokenRecognitionDate: deal.tokenRecognitionDate ?? null,
    bookingDoneDate: deal.bookingDoneDate ?? null,
    tenPercentPaidDate: deal.tenPercentPaidDate ?? null,
    bookingRecognitionDate: deal.bookingRecognitionDate ?? null,
    createdAt: deal.createdAt ?? null,
    submittedAt: deal.submittedAt,
    quoteId: deal.quoteId ?? null,
    quoteVersionLabel: deal.quoteVersionLabel ?? null,
    quoteAmount: deal.dealValueAmount,
    tenPercentAmount: deal.tenPercentAmount,
    amountReceived: paid,
    remainingAmount: remaining,
    extraAmountReceived: deal.extraAmountReceived,
    totalAmountReceived: deal.totalAmountReceived,
    history,
  };
}

export async function fetchPaymentHistory(deal: DealRow): Promise<PaymentHistoryResponse> {
  const res = await fetch(
    `/api/crm/booking-token/deals/${encodeURIComponent(deal.id)}/payment-history`,
    {
      credentials: "include",
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const text = await res.text();
  if (res.status === 503) {
    return buildFallbackPaymentHistory(deal);
  }
  if (!res.ok) {
    throw new Error(parseApiError(text, "Unable to load payment history."));
  }
  const parsed = JSON.parse(text) as PaymentHistoryResponse;
  return {
    ...parsed,
    history: Array.isArray(parsed.history) ? parsed.history : [],
    // Prefer Hub payment-history dates; fall back to deal list/detail fields.
    tokenTakenDate: parsed.tokenTakenDate ?? deal.tokenTakenDate ?? null,
    tokenPaidDate: parsed.tokenPaidDate ?? deal.tokenPaidDate ?? null,
    tokenRecognitionDate: parsed.tokenRecognitionDate ?? deal.tokenRecognitionDate ?? null,
    bookingDoneDate: parsed.bookingDoneDate ?? deal.bookingDoneDate ?? null,
    tenPercentPaidDate: parsed.tenPercentPaidDate ?? deal.tenPercentPaidDate ?? null,
    bookingRecognitionDate:
      parsed.bookingRecognitionDate ?? deal.bookingRecognitionDate ?? null,
  };
}

export async function fetchPaymentHistoryEntry(
  recordId: string,
  paymentHistoryId: string,
): Promise<PaymentHistoryEntry> {
  const params = new URLSearchParams({ paymentHistoryId });
  const res = await fetch(
    `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/payment-history/entry?${params.toString()}`,
    {
      credentials: "include",
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(parseApiError(text, "Unable to load payment entry."));
  }
  return JSON.parse(text) as PaymentHistoryEntry;
}

export type RemoveBookingPaymentResponse = PaymentHistoryResponse & {
  listingType?: string;
  bookingStatus?: string;
  tokenStatus?: string;
  paymentKind?: string;
};

export async function removeBookingPayment(
  recordId: string,
  paymentHistoryId: string,
): Promise<RemoveBookingPaymentResponse> {
  const params = new URLSearchParams({ paymentHistoryId });
  const res = await fetch(
    `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/payment-history/entry?${params.toString()}`,
    {
      method: "DELETE",
      credentials: "include",
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const text = await res.text();
  if (!res.ok) {
    throw new Error(parseApiError(text, "Unable to remove payment."));
  }
  const parsed = JSON.parse(text) as RemoveBookingPaymentResponse;
  return {
    ...parsed,
    history: Array.isArray(parsed.history) ? parsed.history : [],
  };
}

export type BookingPaymentQuoteFields = {
  quoteId?: string;
  quoteVersionLabel?: string;
  quoteAmount?: number;
  tenPercentAmount?: number | null;
  quoteVerifyUrl?: string;
};

export type BookingPaymentSubmitResponse = PaymentHistoryEntry & {
  listingType?: string;
  paymentKind?: string;
  amountReceived?: number;
  remainingAmount?: number;
  quoteId?: string;
  quoteVersionLabel?: string;
  quoteAmount?: number;
  tenPercentAmount?: number;
  extraAmountReceived?: number;
  totalAmountReceived?: number;
  canConvertToBooking?: boolean;
};

function paymentsJsonBffPath(recordId: string): string {
  return `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/payments/json`;
}

function paymentsMultipartBffPath(recordId: string): string {
  return `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/payments`;
}

function buildPaymentJsonBody(
  input: {
    amount: number;
    notes?: string;
    paymentMethod?: string;
    paymentChannel?: string;
    files: Awaited<ReturnType<typeof filesToPaymentProofJson>>;
  } & BookingPaymentQuoteFields,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    amount: input.amount,
    files: input.files,
  };
  if (input.notes?.trim()) body.notes = input.notes.trim();
  if (input.paymentMethod?.trim()) body.paymentMethod = input.paymentMethod.trim();
  if (input.paymentChannel?.trim()) body.paymentChannel = input.paymentChannel.trim();
  if (input.quoteId?.trim()) body.quoteId = input.quoteId.trim();
  if (input.quoteVersionLabel?.trim()) body.quoteVersionLabel = input.quoteVersionLabel.trim();
  if (input.quoteAmount != null && Number.isFinite(input.quoteAmount)) {
    body.quoteAmount = input.quoteAmount;
  }
  if (input.tenPercentAmount != null && Number.isFinite(input.tenPercentAmount)) {
    body.tenPercentAmount = input.tenPercentAmount;
  }
  if (input.quoteVerifyUrl?.trim()) body.quoteVerifyUrl = input.quoteVerifyUrl.trim();
  return body;
}

async function postBookingPaymentJson(
  path: string,
  body: Record<string, unknown>,
): Promise<{ res: Response; text: string; data: PaymentProofUploadErrorBody }> {
  const res = await fetch(path, {
    method: "POST",
    credentials: "include",
    headers: getCrmAuthHeaders({
      Accept: "application/json",
      "Content-Type": "application/json",
    }),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let data: PaymentProofUploadErrorBody = {};
  try {
    data = JSON.parse(text) as PaymentProofUploadErrorBody;
  } catch {
    data = {};
  }
  return { res, text, data };
}

async function postBookingPaymentMultipart(
  recordId: string,
  input: {
    amount: number;
    notes?: string;
    files: File[];
    paymentMethod?: string;
    paymentChannel?: string;
  } & BookingPaymentQuoteFields,
): Promise<{ res: Response; text: string; data: PaymentProofUploadErrorBody }> {
  const form = new FormData();
  form.append("amount", String(input.amount));
  if (input.notes?.trim()) form.append("notes", input.notes.trim());
  if (input.paymentMethod?.trim()) form.append("paymentMethod", input.paymentMethod.trim());
  if (input.paymentChannel?.trim()) form.append("paymentChannel", input.paymentChannel.trim());
  if (input.quoteId?.trim()) form.append("quoteId", input.quoteId.trim());
  if (input.quoteVersionLabel?.trim()) {
    form.append("quoteVersionLabel", input.quoteVersionLabel.trim());
  }
  if (input.quoteAmount != null && Number.isFinite(input.quoteAmount)) {
    form.append("quoteAmount", String(input.quoteAmount));
  }
  if (input.tenPercentAmount != null && Number.isFinite(input.tenPercentAmount)) {
    form.append("tenPercentAmount", String(input.tenPercentAmount));
  }
  if (input.quoteVerifyUrl?.trim()) form.append("quoteVerifyUrl", input.quoteVerifyUrl.trim());
  for (const file of input.files) {
    form.append("files", file, file.name);
  }

  const res = await fetch(paymentsMultipartBffPath(recordId), {
    method: "POST",
    credentials: "include",
    headers: getCrmAuthHeaders(),
    body: form,
    cache: "no-store",
  });
  const text = await res.text();
  let data: PaymentProofUploadErrorBody = {};
  try {
    data = JSON.parse(text) as PaymentProofUploadErrorBody;
  } catch {
    data = {};
  }
  return { res, text, data };
}

/**
 * `POST .../payments/json` (preferred). Avoids Tomcat multipart parse 400s via Vercel.
 * Falls back to legacy multipart once if JSON route is missing; on MultipartException retries JSON via `fallbackPath`.
 */
export async function submitBookingPayment(
  recordId: string,
  input: {
    amount: number;
    notes?: string;
    files: File[];
    paymentMethod?: string;
    paymentChannel?: string;
  } & BookingPaymentQuoteFields,
): Promise<BookingPaymentSubmitResponse> {
  const defaultJsonPath = paymentsJsonBffPath(recordId);
  const proofFiles = await filesToPaymentProofJson(input.files);
  const jsonBody = buildPaymentJsonBody({ ...input, files: proofFiles });

  let { res, text, data } = await postBookingPaymentJson(defaultJsonPath, jsonBody);

  if (!res.ok && (res.status === 404 || res.status === 405)) {
    const multipart = await postBookingPaymentMultipart(recordId, input);
    const multipartMessage = paymentProofUploadErrorMessage(multipart.data, multipart.text);
    if (
      !multipart.res.ok &&
      isPaymentMultipartParseError(multipartMessage, multipart.data.type)
    ) {
      const retryPath = resolvePaymentFallbackFetchPath(
        multipart.data.fallbackPath,
        defaultJsonPath,
      );
      ({ res, text, data } = await postBookingPaymentJson(retryPath, jsonBody));
    } else {
      res = multipart.res;
      text = multipart.text;
      data = multipart.data;
    }
  }

  if (!res.ok) {
    throw new Error(
      paymentProofUploadErrorMessage(data, text) ||
        parseApiError(text, "Unable to record payment."),
    );
  }
  return JSON.parse(text) as BookingPaymentSubmitResponse;
}

/** Optional standalone quote rebind before paying (Hub PATCH …/quote). */
export async function rebindDealQuote(
  recordId: string,
  input: {
    quoteId: string;
    quoteVersionLabel?: string;
    quoteAmount: number;
    tenPercentAmount?: number | null;
    quoteVerifyUrl?: string;
  },
): Promise<Record<string, unknown>> {
  const res = await fetch(`/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/quote`, {
    method: "PATCH",
    credentials: "include",
    headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({
      quoteId: input.quoteId,
      quoteVersionLabel: input.quoteVersionLabel,
      quoteAmount: input.quoteAmount,
      tenPercentAmount: input.tenPercentAmount ?? undefined,
      quoteVerifyUrl: input.quoteVerifyUrl,
    }),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(parseApiError(text, "Unable to update quote on this deal."));
  }
  return JSON.parse(text) as Record<string, unknown>;
}

/** Always route proof bytes through the Next.js BFF (img tags cannot send Bearer auth to Hub). */
export function paymentProofViewUrl(recordId: string, proofId: string): string {
  const params = new URLSearchParams({ proofId });
  return `/api/crm/booking-token/deals/${encodeURIComponent(recordId)}/payment-proof/content?${params.toString()}`;
}

export function formatPaymentSummaryLine(label: string, amount: number): string {
  return `${label}: ${formatQuoteAmount(amount)}`;
}
