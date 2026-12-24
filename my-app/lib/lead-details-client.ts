import type { CrmLeadType } from "@/lib/leads-filter";
import { isPlaceholderLeadName } from "@/lib/lead-display";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import {
  backendFloorPlanPathToProxy,
  crmFloorPlanContentProxyPath,
  crmFloorPlanOpenProxyPath,
} from "@/lib/crm-floor-plan-proxy";
import {
  fileToFloorPlanBase64,
  floorPlanContentType,
  floorPlanDisplayFileName,
  formatFloorPlanUploadError,
  isFloorPlanMultipartParseError,
  normalizeFloorPlanS3Key,
  pickFloorPlanPublicLink,
  type FloorPlanFileRef,
  type FloorPlanMetaResponse,
  type LeadFloorPlanState,
  validateFloorPlanFile,
} from "@/lib/floor-plan";
import {
  QUOTE_NOT_READY_USER_MESSAGE,
  quoteErrorMessagePriority,
  sanitizeErrorMessage,
  toFriendlyQuoteErrorMessage,
} from "@/lib/friendly-api-error";
import {
  extractCustomerQuoteLink,
  extractInternalQuoteLink,
} from "@/lib/crm-quote-links";
import { mergeClearFloorPlanInDetail } from "@/lib/lead-detail-mapper";
import { hubNumericLeadIdFromString } from "@/lib/recovery-pool-rows";
import type { Lead } from "@/lib/data";
function authHeaders(): HeadersInit {
  return getCrmAuthHeaders({ "Content-Type": "application/json" });
}

type ParsedApiError = {
  status: number;
  message: string;
  payload: Record<string, unknown> | null;
};

/** Lead PUT/PATCH/GET failures — preserves Hub status for FE retry UX (e.g. Renovation pincode). */
export class LeadApiRequestError extends Error {
  readonly status: number;
  readonly payload: Record<string, unknown> | null;

  constructor(
    message: string,
    status: number,
    payload: Record<string, unknown> | null = null,
  ) {
    super(message);
    this.name = "LeadApiRequestError";
    this.status = status;
    this.payload = payload;
  }
}

export function isLeadApiRequestError(err: unknown): err is LeadApiRequestError {
  return err instanceof LeadApiRequestError;
}

function isRateLimitMessage(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    t.includes("ratelimiter") ||
    t.includes("rate limit") ||
    t.includes("too many requests")
  );
}

/** Hub Meta (and other) detail calls often fail once, then succeed on the next request. */
function isTransientLeadLoad(status: number, message: string): boolean {
  if (status === 429 || status === 502 || status === 503 || status === 504 || status >= 500) {
    return status !== 501;
  }
  if (isRateLimitMessage(message)) return true;
  const t = message.trim().toLowerCase();
  return t.includes("please try again") || t.includes("right now") || t.includes("try again");
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function normalizePropertyDetails(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  try {
    return JSON.stringify(value).trim();
  } catch {
    return String(value).trim();
  }
}

import {
  applyScheduleDatesToHubPayload,
  buildHubScheduleDatePutBody,
  type HubScheduleDateInput,
} from "@/lib/lead-schedule-payload";

function normalizeLeadUpdatePayload(
  leadType: CrmLeadType,
  input: Record<string, unknown>,
): Record<string, unknown> {
  const normalizedBody: Record<string, unknown> = { ...input };
  if (normalizedBody.PropertyDetails !== undefined) {
    // Canonicalize to one top-level key.
    normalizedBody.propertyDetails = normalizedBody.PropertyDetails;
    delete normalizedBody.PropertyDetails;
  }
  // Only send propertyDetails when this save carries it. Hub keeps the stored value when the
  // key is omitted, but treats "" as an explicit clear — injecting "" on partial saves
  // (e.g. quote-link only) wiped saved Property Notes.
  if (normalizedBody.propertyDetails !== undefined) {
    normalizedBody.propertyDetails = normalizePropertyDetails(
      normalizedBody.propertyDetails,
    );
    // Hub treats "" as an explicit clear. Incidental saves must omit the key.
    if (!String(normalizedBody.propertyDetails ?? "").trim()) {
      delete normalizedBody.propertyDetails;
      delete normalizedBody.propertyNotes;
      delete normalizedBody.property_detail;
    }
  }
  for (const key of ["name", "customerName", "fullName"] as const) {
    if (key in normalizedBody && isPlaceholderLeadName(normalizedBody[key])) {
      delete normalizedBody[key];
    }
  }
  // Blank discovery fields on incidental saves were clearing Hub columns.
  for (const key of [
    "bookingType",
    "booking_type",
    "configuration",
    "interiorSetup",
    "interior_setup",
    "propertyType",
    "property_type",
    "possession",
    "possessionDate",
    "possession_date",
  ] as const) {
    if (!(key in normalizedBody)) continue;
    const value = normalizedBody[key];
    if (value == null || (typeof value === "string" && !value.trim())) {
      delete normalizedBody[key];
    }
  }
  const dynamicFields = normalizedBody.dynamicFields;
  if (
    dynamicFields &&
    typeof dynamicFields === "object" &&
    !Array.isArray(dynamicFields)
  ) {
    const normalizedDynamicFields = {
      ...(dynamicFields as Record<string, unknown>),
    };
    const hasDynamicPropertyDetails =
      normalizedDynamicFields.PropertyDetails !== undefined ||
      normalizedDynamicFields.propertyDetails !== undefined;
    if (hasDynamicPropertyDetails) {
      const incomingPropertyDetails =
        normalizedDynamicFields.PropertyDetails ??
        normalizedDynamicFields.propertyDetails;
      normalizedDynamicFields.PropertyDetails = normalizePropertyDetails(
        incomingPropertyDetails,
      );
    }
    delete normalizedDynamicFields.propertyDetails;
    normalizedBody.dynamicFields = normalizedDynamicFields;
  }

  // Keep GLead update payload closer to old CRM contract.
  if (leadType === "glead") {
    const rawPhone =
      typeof normalizedBody.phoneNumber === "string"
        ? normalizedBody.phoneNumber
        : typeof normalizedBody.phone === "string"
          ? normalizedBody.phone
          : typeof normalizedBody.mobile === "string"
            ? normalizedBody.mobile
            : "";
    const rawPin =
      typeof normalizedBody.propertyPin === "string"
        ? normalizedBody.propertyPin
        : typeof normalizedBody.propertyPincode === "string"
          ? normalizedBody.propertyPincode
          : typeof normalizedBody.pincode === "string"
            ? normalizedBody.pincode
            : "";

    normalizedBody.phoneNumber = rawPhone.trim();
    normalizedBody.propertyPin = rawPin.trim();

    delete normalizedBody.phone;
    delete normalizedBody.mobile;
    delete normalizedBody.propertyPincode;
    delete normalizedBody.pincode;
    delete normalizedBody.pinCode;
    delete normalizedBody.zip;
  }

  const psStage = String(
    normalizedBody.presalesMilestoneStage ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneStage ??
      "",
  ).trim();
  const psCat = String(
    normalizedBody.presalesMilestoneCategory ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneCategory ??
      "",
  ).trim();
  const psSub = String(
    normalizedBody.presalesMilestoneSubStage ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneSubStage ??
      "",
  ).trim();
  if (psStage || psCat || psSub) {
    normalizedBody.presalesMilestoneStage = psStage;
    normalizedBody.presalesMilestoneCategory = psCat;
    normalizedBody.presalesMilestoneSubStage = psSub;
    const prevStage =
      normalizedBody.stage && typeof normalizedBody.stage === "object" && !Array.isArray(normalizedBody.stage)
        ? (normalizedBody.stage as Record<string, unknown>)
        : {};
    normalizedBody.stage = {
      ...prevStage,
      presalesMilestoneStage: psStage,
      presalesMilestoneCategory: psCat,
      presalesMilestoneSubStage: psSub,
    };
  }

  return applyScheduleDatesToHubPayload(normalizedBody);
}

/** Presales milestone PUT — never normalizes `propertyDetails` (avoids wiping Hub rows). */
function normalizePresalesMilestonePayload(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const normalizedBody: Record<string, unknown> = { ...input };

  const psStage = String(
    normalizedBody.presalesMilestoneStage ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneStage ??
      "",
  ).trim();
  const psCat = String(
    normalizedBody.presalesMilestoneCategory ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneCategory ??
      "",
  ).trim();
  const psSub = String(
    normalizedBody.presalesMilestoneSubStage ??
      (normalizedBody.stage as Record<string, unknown> | undefined)?.presalesMilestoneSubStage ??
      "",
  ).trim();

  if (psStage || psCat || psSub) {
    normalizedBody.presalesMilestoneStage = psStage;
    normalizedBody.presalesMilestoneCategory = psCat;
    normalizedBody.presalesMilestoneSubStage = psSub;
    normalizedBody.presales_milestone_stage = psStage;
    normalizedBody.presales_milestone_category = psCat;
    normalizedBody.presales_milestone_sub_stage = psSub;
    normalizedBody.presalesMilestoneStageCategory = psCat;

    const prevStage =
      normalizedBody.stage && typeof normalizedBody.stage === "object" && !Array.isArray(normalizedBody.stage)
        ? (normalizedBody.stage as Record<string, unknown>)
        : {};
    normalizedBody.stage = {
      ...prevStage,
      presalesMilestoneStage: psStage,
      presalesMilestoneCategory: psCat,
      presalesMilestoneSubStage: psSub,
    };

    const df = normalizedBody.dynamicFields;
    const dfo =
      df && typeof df === "object" && !Array.isArray(df)
        ? { ...(df as Record<string, unknown>) }
        : {};
    if (psStage) dfo.presalesMilestoneStage = psStage;
    if (psCat) {
      dfo.presalesMilestoneCategory = psCat;
      dfo.presalesMilestoneStageCategory = psCat;
    }
    if (psSub) dfo.presalesMilestoneSubStage = psSub;
    normalizedBody.dynamicFields = dfo;
  }

  // Renovation handoff may send pincode on the same PUT (parity with Verify Lead).
  const pin = String(
    normalizedBody.pincode ??
      normalizedBody.propertyPincode ??
      normalizedBody.pinCode ??
      normalizedBody.propertyPin ??
      normalizedBody.zip ??
      "",
  ).trim();
  if (pin) {
    normalizedBody.pincode = pin;
    normalizedBody.propertyPincode = pin;
    normalizedBody.pinCode = pin;
    normalizedBody.propertyPin = pin;
    normalizedBody.zip = pin;
  }

  return applyScheduleDatesToHubPayload(normalizedBody);
}

async function parseApiError(response: Response): Promise<ParsedApiError> {
  let payload: Record<string, unknown> | null = null;
  let text = "";
  try {
    payload = (await response.clone().json()) as Record<string, unknown>;
  } catch {
    payload = null;
    try {
      text = await response.clone().text();
    } catch {
      text = "";
    }
  }
  const payloadMessage =
    (typeof payload?.userMessage === "string" && payload.userMessage.trim()) ||
    (typeof payload?.error === "string" && payload.error.trim()) ||
    (typeof payload?.message === "string" && payload.message.trim()) ||
    "";
  const fallbackByStatus =
    response.status === 401
      ? "Session expired. Please login again."
      : response.status === 403
        ? "You do not have permission to update this lead."
        : response.status === 404
          ? "Lead not found."
          : response.status === 500
            ? "Server error. Please try again."
            : `Request failed with status ${response.status}`;

  return {
    status: response.status,
    message: sanitizeErrorMessage(payloadMessage || text.trim(), fallbackByStatus),
    payload,
  };
}

async function buildApiError(res: Response, fallback: string): Promise<Error> {
  const parsed = await parseApiError(res);
  return new LeadApiRequestError(
    parsed.message || fallback,
    parsed.status,
    parsed.payload,
  );
}

export async function getLeadDetail(leadType: CrmLeadType, id: string): Promise<Record<string, unknown>> {
  const hubId = hubNumericLeadIdFromString(id);
  const maxAttempts = 3;
  let lastError: Error | null = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const res = await fetch(`/api/crm/lead/${leadType}/${hubId}`, {
      cache: "no-store",
      credentials: "include",
      headers: authHeaders(),
    });
    if (res.ok) return res.json() as Promise<Record<string, unknown>>;
    const parsed = await parseApiError(res);
    const transient = isTransientLeadLoad(res.status, parsed.message);
    if (transient && attempt < maxAttempts) {
      await waitMs(450 * attempt);
      continue;
    }
    const fallback = isRateLimitMessage(parsed.message) || res.status === 429
      ? "Too many requests right now. Please retry in a few seconds."
      : `Failed to load lead details (${res.status})`;
    lastError = new Error(parsed.message || fallback);
    break;
  }
  throw lastError ?? new Error("Failed to load lead details.");
}

export async function getLeadActivities(leadType: CrmLeadType, id: string): Promise<unknown> {
  const res = await fetch(`/api/crm/lead/${leadType}/${id}/activities`, {
    cache: "no-store",
    credentials: "include",
    headers: authHeaders(),
  });
  if (!res.ok) throw await buildApiError(res, `Failed to load activities (${res.status})`);
  return res.json();
}

export async function putLeadDetail(
  leadType: CrmLeadType,
  id: string,
  body: Record<string, unknown>
): Promise<Record<string, unknown>> {
  const normalizedBody = normalizeLeadUpdatePayload(leadType, body);
  const requestBody = JSON.stringify(normalizedBody);
  if (typeof window !== "undefined") {
    console.info("[lead:update] PUT endpoint:", `/api/crm/lead/${leadType}/${id}`);
    console.info("[lead:update] payload bytes:", new Blob([requestBody]).size);
    console.info(
      "[lead:update] propertyDetails length:",
      typeof normalizedBody.propertyDetails === "string"
        ? normalizedBody.propertyDetails.length
        : "(omitted — Hub keeps existing)",
    );
  }
  const res = await fetch(`/api/crm/lead/${leadType}/${id}`, {
    method: "PUT",
    credentials: "include",
    headers: authHeaders(),
    body: requestBody,
    cache: "no-store",
  });
  if (!res.ok) {
    throw await buildApiError(res, "Unable to save lead");
  }
  return res.json() as Promise<Record<string, unknown>>;
}

/** Presales Complete Task — minimal body; skips `propertyDetails` normalization. */
export async function putPresalesMilestoneDetail(
  leadType: CrmLeadType,
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const normalizedBody = normalizePresalesMilestonePayload(body);
  const requestBody = JSON.stringify(normalizedBody);
  const res = await fetch(`/api/crm/lead/${leadType}/${id}`, {
    method: "PUT",
    credentials: "include",
    headers: authHeaders(),
    body: requestBody,
    cache: "no-store",
  });
  if (!res.ok) {
    throw await buildApiError(res, "Unable to save presales milestone");
  }
  try {
    const text = await res.text();
    return text.trim() ? (JSON.parse(text) as Record<string, unknown>) : normalizedBody;
  } catch {
    return normalizedBody;
  }
}

/**
 * Backend §14 — persist only `followUpDate` / `meetingDate` (no full detail merge).
 * Skips propertyDetails normalization so Hub is not sent an empty propertyDetails by mistake.
 */
export async function putHubScheduleDates(
  leadType: CrmLeadType,
  id: string,
  opts: HubScheduleDateInput,
): Promise<Record<string, unknown>> {
  const body = buildHubScheduleDatePutBody(opts);
  if (Object.keys(body).length === 0) {
    throw new Error("No schedule dates to save");
  }
  const res = await fetch(`/api/crm/lead/${leadType}/${id}`, {
    method: "PUT",
    credentials: "include",
    headers: authHeaders(),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (!res.ok) {
    throw await buildApiError(res, "Unable to save schedule dates");
  }
  return res.json() as Promise<Record<string, unknown>>;
}

export async function postManualActivity(
  leadType: CrmLeadType,
  id: string,
  activityType: "CALL" | "WHATSAPP" | "SMS" | "NOTE" | "ASSIGNMENT",
  value: string
): Promise<import("@/lib/complete-task-attachments").PostManualActivityResult> {
  const { parseManualActivityResponse } = await import("@/lib/complete-task-attachments");
  const res = await fetch(`/api/crm/lead/${leadType}/${id}/activity`, {
    method: "POST",
    credentials: "include",
    headers: authHeaders(),
    body: JSON.stringify({ activityType, value }),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 403)
      throw new Error("You don't have permission to add activity.");
    throw new Error(
      sanitizeErrorMessage(
        text,
        `Unable to save activity right now. Please try again.`,
      ),
    );
  }
  return parseManualActivityResponse(text);
}

/** Activity text after Presales verify / sales handoff (WhatsApp, IVR, etc.). */
export function buildLeadVerifiedActivityValue(args: {
  verifiedBy: string;
  assignedTo?: string;
}): string {
  const by = args.verifiedBy.trim() || "Presales";
  const assigned = (args.assignedTo ?? "").trim();
  if (assigned) {
    return `Lead verified by ${by} (Presales). Assigned to ${assigned}.`;
  }
  return `Lead verified by ${by} (Presales). No sales executive assigned.`;
}

/**
 * Persist verify + assignment into activity history.
 * Prefers ASSIGNMENT (shows under Assignments filter); falls back to NOTE.
 */
export async function postLeadVerifiedActivity(
  leadType: CrmLeadType,
  id: string,
  args: { verifiedBy: string; assignedTo?: string },
): Promise<void> {
  const value = buildLeadVerifiedActivityValue(args);
  try {
    await postManualActivity(leadType, id, "ASSIGNMENT", value);
  } catch {
    await postManualActivity(leadType, id, "NOTE", value);
  }
}

function verifyPayloadMessage(parsed: Record<string, unknown> | null): string | null {
  if (!parsed) return null;
  const um = parsed.userMessage;
  if (typeof um === "string" && um.trim()) return um.trim();
  const m = parsed.message;
  if (typeof m === "string" && m.trim()) return m.trim();
  const e = parsed.error;
  if (typeof e === "string" && e.trim()) return e.trim();
  return null;
}

/** `POST .../verify/{id}` — body shape depends on Hub (e.g. sales executive id). */
export async function postVerifyLead(
  leadType: CrmLeadType,
  id: string,
  body: Record<string, unknown> = {}
): Promise<unknown> {
  const res = await fetch(`/api/crm/lead/${leadType}/${id}/verify`, {
    method: "POST",
    credentials: "include",
    headers: authHeaders(),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text.trim() ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const fromJson = verifyPayloadMessage(parsed);
    const msg =
      fromJson ??
      (res.status === 401 ? "Session expired. Please log in again." : null) ??
      (res.status === 403 ? "You don't have permission to verify this lead." : null) ??
      (text.trim() ? text.trim() : null) ??
      `Verify failed (${res.status})`;
    throw new Error(msg);
  }

  if (parsed && parsed.success === false) {
    throw new Error(verifyPayloadMessage(parsed) ?? "Verify failed.");
  }

  return parsed ?? {};
}

export async function postStageRollback(
  leadType: CrmLeadType,
  id: string,
  body: {
    toMilestoneStage: string;
    toMilestoneStageCategory: string;
    toMilestoneSubStage: string;
    reason: string;
  }
): Promise<unknown> {
  const res = await fetch(`/api/crm/lead/${leadType}/${id}/stage-rollback`, {
    method: "POST",
    credentials: "include",
    headers: authHeaders(),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error("Session expired. Please login again.");
    }
    if (res.status === 403) {
      throw new Error("Only Super Admin can rollback stage.");
    }
    throw new Error(
      sanitizeErrorMessage(
        text,
        `Unable to rollback stage right now. Please try again.`,
      ),
    );
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return text;
  }
}

/** `POST /v1/quote/send` — multipart fields: quoteLink, toEmail, subject, body, leadId, leadType. */
export async function postQuoteSend(formData: FormData): Promise<unknown> {
  const headers = getCrmAuthHeaders();
  const res = await fetch(`/api/crm/quote/send`, {
    method: "POST",
    credentials: "include",
    headers,
    body: formData,
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(
      sanitizeErrorMessage(text, "Unable to send quote right now. Please try again."),
    );
  }
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return text;
  }
}

type NewCrmQuoteResponse = {
  ok?: boolean;
  externalLeadId?: string;
  leadId?: string | number;
  quoteId?: string | number;
  internalQuoteUrl?: string;
  customerQuoteUrl?: string;
  message?: string;
  error?: string;
};

function isHtmlLikePayload(text: string): boolean {
  const t = text.trim().toLowerCase();
  return (
    t.startsWith("<!doctype html") ||
    t.startsWith("<html") ||
    t.includes("<head") ||
    t.includes("<body")
  );
}

/** `GET /api/new-crm/quotes/internal-link/by-lead/{leadId}` via CRM backend proxy. */
const quoteLinkInflight = new Map<string, Promise<NewCrmQuoteResponse>>();

function shareQuoteLinkRequest(
  key: string,
  load: () => Promise<NewCrmQuoteResponse>,
): Promise<NewCrmQuoteResponse> {
  const pending = quoteLinkInflight.get(key);
  if (pending) return pending;
  const request = load().finally(() => {
    if (quoteLinkInflight.get(key) === request) quoteLinkInflight.delete(key);
  });
  quoteLinkInflight.set(key, request);
  return request;
}

export async function getNewCrmQuoteInternalLinkByLead(
  leadId: string,
): Promise<NewCrmQuoteResponse> {
  const id = leadId.trim();
  if (!id) throw new Error("Lead ID is required to fetch quote.");
  return shareQuoteLinkRequest(`by-lead:${id}`, async () => {
    const res = await fetch(
      `/api/new-crm/quotes/internal-link/by-lead/${encodeURIComponent(id)}`,
      {
        method: "GET",
        credentials: "include",
        headers: authHeaders(),
        cache: "no-store",
      },
    );
    const text = await res.text();
    return parseNewCrmQuoteResponse(res, text);
  });
}

async function parseNewCrmQuoteResponse(res: Response, text: string): Promise<NewCrmQuoteResponse> {
  let parsed: NewCrmQuoteResponse | null = null;
  try {
    parsed = text ? (JSON.parse(text) as NewCrmQuoteResponse) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const rawMessage =
      (parsed?.message && parsed.message.trim()) ||
      (parsed?.error && parsed.error.trim()) ||
      text.trim();
    if (res.status === 404 || res.status === 204) {
      throw new Error(
        toFriendlyQuoteErrorMessage(rawMessage, QUOTE_NOT_READY_USER_MESSAGE),
      );
    }
    const message = isHtmlLikePayload(rawMessage)
      ? "Unable to fetch quote right now. Please try again in a moment."
      : toFriendlyQuoteErrorMessage(
          rawMessage,
          "Unable to fetch quote right now. Please try again.",
        );
    throw new Error(message);
  }
  if (parsed?.ok === false) {
    const rawMessage =
      (parsed.message && parsed.message.trim()) ||
      (parsed.error && parsed.error.trim()) ||
      "";
    throw new Error(toFriendlyQuoteErrorMessage(rawMessage, QUOTE_NOT_READY_USER_MESSAGE));
  }
  return parsed ?? {};
}

/** `GET /api/new-crm/quotes/internal-link/by-external/{externalLeadId}` via Hub proxy. */
export async function getNewCrmQuoteInternalLinkByExternal(
  externalLeadId: string,
): Promise<NewCrmQuoteResponse> {
  const id = externalLeadId.trim();
  if (!id) throw new Error("External lead ID is required to fetch quote.");
  return shareQuoteLinkRequest(`by-external:${id}`, async () => {
    const res = await fetch(
      `/api/new-crm/quotes/internal-link/by-external/${encodeURIComponent(id)}`,
      {
        method: "GET",
        credentials: "include",
        headers: authHeaders(),
        cache: "no-store",
      },
    );
    const text = await res.text();
    return parseNewCrmQuoteResponse(res, text);
  });
}

/** `GET /api/new-crm/quotes/by-lead/{leadId}` — all quote versions when upstream supports it. */
export async function listNewCrmQuotesByLead(leadId: string): Promise<unknown> {
  const id = leadId.trim();
  if (!id) throw new Error("Lead ID is required to list quotes.");
  const res = await fetch(
    `/api/new-crm/quotes/by-lead/${encodeURIComponent(id)}`,
    {
      method: "GET",
      credentials: "include",
      headers: authHeaders(),
      cache: "no-store",
    },
  );
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const row =
      parsed && typeof parsed === "object" && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    const rawMessage =
      (typeof row?.message === "string" && row.message.trim()) ||
      (typeof row?.error === "string" && row.error.trim()) ||
      text.trim();
    if (res.status === 404 || res.status === 204) {
      throw new Error(QUOTE_NOT_READY_USER_MESSAGE);
    }
    const message = isHtmlLikePayload(rawMessage)
      ? "Unable to list quote versions right now. Please try again."
      : toFriendlyQuoteErrorMessage(
          rawMessage,
          "Unable to list quote versions right now. Please try again.",
        );
    throw new Error(message);
  }
  return parsed ?? {};
}

function pickQuoteIdCandidate(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value) && value > 0) {
    return String(value);
  }
  return "";
}

function isBusinessQuoteLeadId(id: string): boolean {
  return Boolean(id.trim()) && !/^\d+$/.test(id.trim());
}

/**
 * Build unique quote lookup ids — business ids (GL-/AL-/pid) first, numeric Hub ids last.
 * Design Module quotes are usually keyed by business/external id, not route `/Leads/.../1272`.
 * Also tries Design upsert pid forms `${leadType}-${routeId}` / `${leadType}#${routeId}`.
 */
export function collectQuoteLookupCandidateIds(args: {
  routeLeadId?: string;
  leadBusinessId?: string;
  externalReferenceId?: string;
  leadType?: string;
  baseDetail?: Record<string, unknown> | null;
}): string[] {
  const detail = args.baseDetail ?? {};
  const routeId = (args.routeLeadId ?? "").trim();
  const leadType = (args.leadType ?? pickQuoteIdCandidate(detail.leadType) ?? "")
    .trim()
    .toLowerCase();

  const typedPairIds: string[] = [];
  if (leadType && routeId && /^\d+$/.test(routeId)) {
    typedPairIds.push(`${leadType}-${routeId}`, `${leadType}#${routeId}`);
  }

  const raw = [
    args.externalReferenceId,
    args.leadBusinessId,
    pickQuoteIdCandidate(detail.uniqueId),
    pickQuoteIdCandidate(detail.leadIdentifier),
    pickQuoteIdCandidate(detail.lead_identifier),
    pickQuoteIdCandidate(detail.externalLeadId),
    pickQuoteIdCandidate(detail.externalReferenceId),
    pickQuoteIdCandidate(detail.pid),
    pickQuoteIdCandidate(detail.leadId),
    pickQuoteIdCandidate(detail.leadRef),
    pickQuoteIdCandidate(detail.leadCode),
    ...typedPairIds,
    pickQuoteIdCandidate(detail.customerId),
    args.routeLeadId,
    pickQuoteIdCandidate(detail.id),
  ];

  const seen = new Set<string>();
  const ordered: string[] = [];
  const pushUnique = (id: string) => {
    const trimmed = id.trim();
    if (!trimmed || seen.has(trimmed)) return;
    seen.add(trimmed);
    ordered.push(trimmed);
  };

  for (const id of raw) {
    if (id && isBusinessQuoteLeadId(id)) pushUnique(id);
  }
  for (const id of raw) {
    if (id && !isBusinessQuoteLeadId(id)) pushUnique(id);
  }
  return ordered;
}

function quoteResponseHasLink(res: NewCrmQuoteResponse): boolean {
  return Boolean(extractCustomerQuoteLink(res) || extractInternalQuoteLink(res));
}

/**
 * Resolve quote link by trying business + numeric lead ids on both
 * `/by-lead` (Design Module) and `/by-external` (Hub).
 */
export async function resolveNewCrmQuoteInternalLink(args: {
  routeLeadId?: string;
  leadBusinessId?: string;
  externalReferenceId?: string;
  leadType?: string;
  baseDetail?: Record<string, unknown> | null;
}): Promise<NewCrmQuoteResponse> {
  const ids = collectQuoteLookupCandidateIds(args);
  if (ids.length === 0) {
    throw new Error("Lead ID is required to fetch quote.");
  }

  let bestError: Error | null = null;
  let bestErrorPriority = -1;
  const rememberError = (error: unknown) => {
    if (!(error instanceof Error)) return;
    const priority = quoteErrorMessagePriority(error.message);
    if (priority >= bestErrorPriority) {
      bestError = error;
      bestErrorPriority = priority;
    }
  };

  for (const id of ids) {
    const [byLead, byExternal] = await Promise.allSettled([
      getNewCrmQuoteInternalLinkByLead(id),
      getNewCrmQuoteInternalLinkByExternal(id),
    ]);
    if (byLead.status === "fulfilled" && quoteResponseHasLink(byLead.value)) {
      return byLead.value;
    }
    if (byLead.status === "rejected") rememberError(byLead.reason);
    if (byExternal.status === "fulfilled" && quoteResponseHasLink(byExternal.value)) {
      return byExternal.value;
    }
    if (byExternal.status === "rejected") rememberError(byExternal.reason);
  }

  if (bestError) throw bestError;
  throw new Error(QUOTE_NOT_READY_USER_MESSAGE);
}

/** Try list + internal-link routes for one business lead id (with optional external ref fallback). */
export async function fetchNewCrmQuotePayloads(
  businessLeadId: string,
  externalReferenceId = "",
): Promise<unknown[]> {
  const payloads: unknown[] = [];
  const ids = collectQuoteLookupCandidateIds({
    leadBusinessId: businessLeadId,
    externalReferenceId,
    routeLeadId: businessLeadId,
  });

  for (const id of ids) {
    // `GET /api/new-crm/quotes/by-lead/{id}` is not deployed upstream yet (404).
    // Quotes load via internal-link + Prolance revisions below.
    const [byLead, byExternal] = await Promise.allSettled([
      getNewCrmQuoteInternalLinkByLead(id),
      getNewCrmQuoteInternalLinkByExternal(id),
    ]);
    if (byLead.status === "fulfilled" && quoteResponseHasLink(byLead.value)) {
      payloads.push(byLead.value);
    }
    if (byExternal.status === "fulfilled" && quoteResponseHasLink(byExternal.value)) {
      payloads.push(byExternal.value);
    }
    if (payloads.length > 0) break;
  }

  return payloads;
}

export type FloorPlanUploadResponse = FloorPlanMetaResponse & {
  userMessage?: string;
  debugMessage?: string;
  error?: string;
  type?: string;
  fallbackPath?: string;
};

function proxyFloorPlanFilePath(
  raw: string,
  leadType: CrmLeadType,
  id: string,
  kind: "content" | "open",
  index: number,
): string {
  const mapped = backendFloorPlanPathToProxy(raw, leadType, id);
  const base =
    mapped ??
    (kind === "open"
      ? crmFloorPlanOpenProxyPath(leadType, id)
      : crmFloorPlanContentProxyPath(leadType, id));
  if (/[?&]index=/.test(base)) return base;
  const join = base.includes("?") ? "&" : "?";
  return `${base}${join}index=${index}`;
}

function floorPlanFilesFromMeta(
  data: FloorPlanMetaResponse,
  leadType: CrmLeadType,
  id: string,
): FloorPlanFileRef[] {
  if (!Array.isArray(data.floorPlans)) return [];
  const topPublic = pickFloorPlanPublicLink(data);
  return data.floorPlans.flatMap((item, position) => {
    if (!item || typeof item !== "object") return [];
    const index = Number.isFinite(item.index) ? Number(item.index) : position;
    const filename = item.filename?.trim() || `Floor plan ${index + 1}.pdf`;
    const viewRaw = item.viewUrl?.trim() ?? "";
    const openRaw = item.openUrl?.trim() || viewRaw;
    const publicUrl =
      pickFloorPlanPublicLink({
        publicUrl: item.publicUrl ?? item.public_url ?? item.publicLink,
        floorPlanPublicLink: item.floorPlanPublicLink,
        floorPlanUrl: null,
      }) || (position === 0 ? topPublic : "");
    return [
      {
        index,
        filename,
        viewPath: proxyFloorPlanFilePath(viewRaw, leadType, id, "content", index),
        openPath: proxyFloorPlanFilePath(openRaw, leadType, id, "content", index),
        ...(publicUrl ? { publicUrl } : {}),
      },
    ];
  });
}

function parseLeadFloorPlanState(
  data: FloorPlanMetaResponse,
  leadType: CrmLeadType,
  id: string,
): LeadFloorPlanState | null {
  const listed = floorPlanFilesFromMeta(data, leadType, id);
  const s3Key = normalizeFloorPlanS3Key(
    String(data.floorPlanS3Key ?? data.floorPlanUrl ?? ""),
  );
  const publicLink = pickFloorPlanPublicLink(data);

  if (listed.length > 0) {
    const first = listed[0]!;
    const files =
      publicLink && !first.publicUrl
        ? listed.map((file, i) =>
            i === 0 ? { ...file, publicUrl: file.publicUrl || publicLink } : file,
          )
        : listed;
    return {
      s3Key: s3Key || first.filename,
      publicLink: publicLink || first.publicUrl || "",
      viewPath: first.viewPath,
      openPath: first.openPath,
      files,
    };
  }

  if (data.hasFloorPlan === false) return null;
  if (data.hasFloorPlan !== true && !s3Key && !publicLink) return null;

  const viewPath =
    backendFloorPlanPathToProxy(String(data.viewUrl ?? ""), leadType, id) ??
    crmFloorPlanContentProxyPath(leadType, id);
  const openPath =
    backendFloorPlanPathToProxy(String(data.openUrl ?? ""), leadType, id) ??
    crmFloorPlanOpenProxyPath(leadType, id);
  const filename =
    floorPlanDisplayFileName(s3Key, publicLink) || "Floor plan.pdf";

  return {
    s3Key,
    viewPath,
    openPath,
    publicLink,
    files: [
      {
        index: 0,
        filename,
        viewPath,
        openPath,
        ...(publicLink ? { publicUrl: publicLink } : {}),
      },
    ],
  };
}

export function floorPlanFieldsFromState(state: LeadFloorPlanState | null): Pick<
  Lead,
  "floorPlan" | "floorPlanPublicLink" | "floorPlanViewPath" | "floorPlanOpenPath" | "floorPlans"
> {
  const first = state?.files[0];
  if (!state || !first) {
    return {
      floorPlan: "",
      floorPlanPublicLink: undefined,
      floorPlanViewPath: undefined,
      floorPlanOpenPath: undefined,
      floorPlans: [],
    };
  }
  return {
    floorPlan: state.s3Key || first.filename,
    floorPlanPublicLink: state.publicLink || undefined,
    floorPlanViewPath: first.viewPath,
    floorPlanOpenPath: first.openPath,
    floorPlans: state.files,
  };
}

/** `GET /api/crm/lead/{leadType}/{id}/floor-plan` — metadata (viewUrl/openUrl, not raw S3). */
export async function getLeadFloorPlanMeta(
  leadType: CrmLeadType,
  id: string,
): Promise<LeadFloorPlanState | null> {
  const res = await fetch(`/api/crm/lead/${leadType}/${id}/floor-plan`, {
    credentials: "include",
    headers: authHeaders(),
    cache: "no-store",
  });
  if (res.status === 404) return null;
  let data: FloorPlanMetaResponse = {};
  try {
    data = (await res.json()) as FloorPlanMetaResponse;
  } catch {
    data = {};
  }
  if (!res.ok) return null;
  return parseLeadFloorPlanState(data, leadType, id);
}

type FloorPlanCarrier = {
  floorPlan: string;
  floorPlanPublicLink?: string;
  floorPlanViewPath?: string;
  floorPlanOpenPath?: string;
};

function floorPlanCarrierHasFile(lead: FloorPlanCarrier): boolean {
  return Boolean(
    lead.floorPlan?.trim() ||
      lead.floorPlanPublicLink?.trim() ||
      lead.floorPlanViewPath?.trim(),
  );
}

/**
 * Lead-detail JSON often has no floor-plan record. A later PUT would then send those
 * fields empty and delete the file. Copy the floor-plan API onto the lead first.
 * An empty lead plus a 404 stays empty, so an intentional remove still clears.
 */
export async function leadPreservingServerFloorPlan<T extends FloorPlanCarrier>(
  leadType: CrmLeadType,
  id: string,
  lead: T,
): Promise<T> {
  if (floorPlanCarrierHasFile(lead)) return lead;
  try {
    const meta = await getLeadFloorPlanMeta(leadType, id);
    if (!meta) return lead;
    if (!meta.s3Key.trim() && !meta.publicLink.trim() && !meta.viewPath.trim()) return lead;
    return {
      ...lead,
      floorPlan: meta.s3Key || lead.floorPlan,
      floorPlanPublicLink: meta.publicLink || lead.floorPlanPublicLink,
      floorPlanViewPath: meta.viewPath || lead.floorPlanViewPath,
      floorPlanOpenPath: meta.openPath || lead.floorPlanOpenPath,
    };
  } catch {
    return lead;
  }
}

function floorPlanUploadErrorMessage(data: FloorPlanUploadResponse): string {
  return (
    data.error?.trim() ||
    data.userMessage?.trim() ||
    data.debugMessage?.trim() ||
    ""
  );
}

async function postFloorPlanJson(
  leadType: CrmLeadType,
  id: string,
  files: File[],
): Promise<{ res: Response; data: FloorPlanUploadResponse }> {
  const payloadFiles = await Promise.all(
    files.map(async (file) => ({
      fileName: file.name || "floor-plan.bin",
      contentType: floorPlanContentType(file),
      base64: await fileToFloorPlanBase64(file),
    })),
  );

  const res = await fetch(`/api/crm/lead/${leadType}/${id}/floor-plan/json`, {
    method: "POST",
    credentials: "include",
    headers: getCrmAuthHeaders({
      Accept: "application/json",
      "Content-Type": "application/json",
    }),
    body: JSON.stringify({ files: payloadFiles }),
    cache: "no-store",
  });

  let data: FloorPlanUploadResponse = {};
  try {
    data = (await res.json()) as FloorPlanUploadResponse;
  } catch {
    data = {};
  }
  return { res, data };
}

/**
 * Legacy multipart path — kept for rare fallback only.
 * Prefer JSON; on MultipartException / parse failure the caller retries JSON once.
 */
async function postFloorPlanMultipart(
  leadType: CrmLeadType,
  id: string,
  files: File[],
): Promise<{ res: Response; data: FloorPlanUploadResponse }> {
  const formData = new FormData();
  if (files.length === 1) {
    const f = files[0]!;
    formData.append("file", f, f.name || "floor-plan.bin");
  } else {
    for (const file of files) {
      formData.append("files", file, file.name || "floor-plan.bin");
    }
  }

  const headers = new Headers();
  const auth = new Headers(getCrmAuthHeaders()).get("Authorization");
  if (auth) headers.set("Authorization", auth);

  const res = await fetch(`/api/crm/lead/${leadType}/${id}/floor-plan`, {
    method: "POST",
    credentials: "include",
    headers,
    body: formData,
    cache: "no-store",
  });

  let data: FloorPlanUploadResponse = {};
  try {
    data = (await res.json()) as FloorPlanUploadResponse;
  } catch {
    data = {};
  }
  return { res, data };
}

/**
 * `POST /api/crm/lead/{leadType}/{id}/floor-plan/json` (preferred).
 * Adds files; does not replace ones already saved. Avoids Tomcat multipart parse 400s via Vercel.
 */
export async function uploadLeadFloorPlan(
  leadType: CrmLeadType,
  id: string,
  fileOrFiles: File | File[],
): Promise<LeadFloorPlanState> {
  const files = (Array.isArray(fileOrFiles) ? fileOrFiles : [fileOrFiles]).filter(
    (file) => file instanceof File && file.size > 0,
  );
  if (files.length === 0) throw new Error("Choose a floor plan to upload.");
  for (const file of files) {
    const validationError = validateFloorPlanFile(file);
    if (validationError) throw new Error(`${file.name}: ${validationError}`);
  }

  let { res, data } = await postFloorPlanJson(leadType, id, files);

  // Older CRM builds may lack /floor-plan/json — try multipart once, then JSON again on parse error.
  if (!res.ok && (res.status === 404 || res.status === 405)) {
    const multipart = await postFloorPlanMultipart(leadType, id, files);
    const multipartMessage = floorPlanUploadErrorMessage(multipart.data);
    if (
      !multipart.res.ok &&
      isFloorPlanMultipartParseError(multipartMessage, multipart.data.type)
    ) {
      ({ res, data } = await postFloorPlanJson(leadType, id, files));
    } else {
      res = multipart.res;
      data = multipart.data;
    }
  }

  if (!res.ok || data.success === false) {
    const upstream = floorPlanUploadErrorMessage(data);
    if (upstream) {
      throw new Error(formatFloorPlanUploadError(upstream));
    }
    throw await buildApiError(res, "Unable to upload floor plan. Please try again.");
  }

  const state = parseLeadFloorPlanState(data, leadType, id);
  if (!state) {
    throw new Error("Upload succeeded but floor plan metadata was not returned.");
  }
  return state;
}

/**
 * Remove one floor plan with `index`, or every floor plan when `index` is omitted.
 * A delete-all still falls back to a cleared lead PUT when the server has no DELETE.
 */
export async function removeLeadFloorPlan(
  leadType: CrmLeadType,
  id: string,
  baseDetail: Record<string, unknown>,
  lead: Lead,
  index?: number,
): Promise<void> {
  const query = Number.isInteger(index) ? `?index=${index}` : "";
  const delRes = await fetch(`/api/crm/lead/${leadType}/${id}/floor-plan${query}`, {
    method: "DELETE",
    credentials: "include",
    headers: getCrmAuthHeaders(),
    cache: "no-store",
  });

  if (delRes.ok) return;

  if (Number.isInteger(index)) {
    throw await buildApiError(delRes, "Unable to remove floor plan. Please try again.");
  }

  const methodNotAllowed =
    delRes.status === 405 ||
    delRes.status === 500 ||
    delRes.status === 404;

  if (!methodNotAllowed) {
    throw await buildApiError(delRes, "Unable to remove floor plan. Please try again.");
  }

  const body = mergeClearFloorPlanInDetail(baseDetail, lead);
  await putLeadDetail(leadType, id, body);
}
