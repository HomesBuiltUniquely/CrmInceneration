import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { formatCrmDateTime } from "@/lib/date-time-format";
import { DesignerEmailMissingError } from "@/lib/designer-meeting-email";

function authJson(): HeadersInit {
  return getCrmAuthHeaders({ "Content-Type": "application/json", Accept: "application/json" });
}

export type AppointmentSlotDef = {
  slotId?: string;
  displayName?: string;
  startTime?: string;
  durationMinutes?: number;
};

export type AvailableSlotRow = {
  slotId: string;
  displayName?: string;
  startTime?: string;
  durationMinutes?: number;
  available?: boolean;
};

export type AvailableSlotsResponse = {
  date?: string;
  designerName?: string;
  availableSlots?: AvailableSlotRow[];
};

export type CreateAppointmentBody = {
  designerName: string;
  /** From Design Module /api/designers — used to invite the designer on the Google event */
  designerEmail?: string;
  date?: string;
  slotId?: string;
  startTime?: string;
  endTime?: string;
  meetingType?: "SHOWROOM_VISIT" | "VIRTUAL_MEETING" | "SITE_VISIT";
  virtualMeetingLink?: string;
  meetingLink?: string;
  salesName?: string;
  assignee?: string;
  meetingLabel?: string;
  source?: "CRM" | "DESIGN_MODULE";
  description: string;
  leadType: string;
  leadId: number;
  /** New bookings are not done. The appointment column is required and has no database default. */
  meetingSuccessful?: boolean;
  meetingProgress?: "SCHEDULED" | "IN_PROGRESS" | "MEETING_ABANDONED" | "MEETING_SUCCESSFUL";
};

export type AppointmentScheduleMode = "CREATED" | "RESCHEDULED_EXISTING";

export type CreateAppointmentResponse = {
  id?: number;
  designerName?: string;
  date?: string;
  slotId?: string;
  meetingType?: "SHOWROOM_VISIT" | "VIRTUAL_MEETING" | "SITE_VISIT";
  slotDisplayName?: string;
  startTime?: string;
  endTime?: string;
  description?: string;
  googleSyncStatus?: string;
  googleHtmlLink?: string;
  rescheduleCount?: number;
  /** Hub: same open appointment updated vs new attempt after frozen outcome. */
  scheduleMode?: AppointmentScheduleMode | string;
  meetingKind?: "PRE10" | "DRR" | "DESIGN_ONLY" | "OTHER" | string;
  /** Timed-out open attempts Hub just locked as Never Happen. */
  persistedAbandonedIds?: number[];
  /** Extra open duplicates Hub auto-cancelled. */
  cancelledDuplicateIds?: number[];
  error?: string;
  details?: string;
};

export async function fetchAppointmentSlotCatalog(): Promise<AppointmentSlotDef[]> {
  const res = await fetch("/api/crm/appointment/slots", {
    cache: "no-store",
    credentials: "include",
    headers: authJson(),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  const data = JSON.parse(text) as unknown;
  return Array.isArray(data) ? data : [];
}

export async function fetchAvailableSlots(date: string, designerName: string): Promise<AvailableSlotsResponse> {
  const qs = new URLSearchParams();
  qs.set("date", date);
  qs.set("designerName", designerName);
  const res = await fetch(`/api/crm/appointment/available-slots?${qs.toString()}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  return JSON.parse(text) as AvailableSlotsResponse;
}

export type DesignModuleDesigner = {
  id: number;
  name: string;
  email: string;
};

/** Designer availability for a fixed 90-min slot (Design Module P0). */
export type AvailableDesignerRow = {
  id: number;
  name: string;
  email: string;
  available: boolean;
  conflictCount: number;
  conflictReason?: string;
};

export type AvailableDesignersResponse = {
  date?: string;
  startTime?: string;
  endTime?: string;
  durationMinutes?: number;
  hubWindow?: { start: string; end: string };
  onlyAvailable?: boolean;
  designers?: AvailableDesignerRow[];
  error?: string;
};

export type AvailabilityByDateDesigner = {
  id?: number;
  name?: string;
  email?: string;
  freeStarts?: string[];
  busyBlocks?: unknown[];
};

export type AvailabilityByDateResponse = {
  date?: string;
  durationMinutes?: number;
  designers?: AvailabilityByDateDesigner[];
  error?: string;
};

/**
 * Sales: who is free for this date + 90-min slot.
 * Proxies Design Module GET /api/appointment/available-designers
 */
export async function fetchAvailableDesignersForSlot(params: {
  date: string;
  startTime: string;
  endTime?: string;
  durationMinutes?: number;
  meetingType?: string;
  includeUnavailable?: boolean;
}): Promise<AvailableDesignersResponse> {
  const qs = new URLSearchParams();
  qs.set("date", params.date);
  qs.set("startTime", params.startTime);
  if (params.endTime) qs.set("endTime", params.endTime);
  if (params.durationMinutes != null) {
    qs.set("durationMinutes", String(params.durationMinutes));
  }
  if (params.meetingType) qs.set("meetingType", params.meetingType);
  if (params.includeUnavailable) qs.set("includeUnavailable", "true");

  const res = await fetch(`/api/crm/appointment/available-designers?${qs}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  let data: AvailableDesignersResponse = {};
  try {
    data = text ? (JSON.parse(text) as AvailableDesignersResponse) : {};
  } catch {
    throw new Error(text?.slice(0, 180) || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(data.error || text?.slice(0, 180) || `HTTP ${res.status}`);
  }
  if (data.designers != null && !Array.isArray(data.designers)) {
    data.designers = [];
  }
  return data;
}

/**
 * Sales: day overview — each designer + freeStarts / busyBlocks.
 * Proxies Design Module GET /api/appointment/availability-by-date
 */
export async function fetchAvailabilityByDate(params: {
  date: string;
  durationMinutes?: number;
}): Promise<AvailabilityByDateResponse> {
  const qs = new URLSearchParams();
  qs.set("date", params.date);
  if (params.durationMinutes != null) {
    qs.set("durationMinutes", String(params.durationMinutes));
  }
  const res = await fetch(`/api/crm/appointment/availability-by-date?${qs}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  let data: AvailabilityByDateResponse = {};
  try {
    data = text ? (JSON.parse(text) as AvailabilityByDateResponse) : {};
  } catch {
    throw new Error(text?.slice(0, 180) || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    throw new Error(data.error || text?.slice(0, 180) || `HTTP ${res.status}`);
  }
  if (data.designers != null && !Array.isArray(data.designers)) {
    data.designers = [];
  }
  return data;
}

/**
 * Fetch designers from Design Module (single source of truth).
 * Returns { id, name, email } — name for slot matching, email for Google Calendar.
 * Route returns empty list (not an error) when Design Module is unreachable.
 */
export async function fetchDesignersFromDesignModule(): Promise<DesignModuleDesigner[]> {
  console.log("[fetchDesignersFromDesignModule] calling /api/crm/designers");
  const res = await fetch("/api/crm/designers", {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  console.log(`[fetchDesignersFromDesignModule] status=${res.status} body=${text.slice(0, 300)}`);
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    console.error("[fetchDesignersFromDesignModule] JSON parse failed:", text.slice(0, 200));
    return [];
  }
  if (
    data &&
    typeof data === "object" &&
    "designers" in data &&
    Array.isArray((data as { designers: unknown }).designers)
  ) {
    const list = (data as { designers: DesignModuleDesigner[] }).designers;
    console.log(`[fetchDesignersFromDesignModule] got ${list.length} designers`);
    return list;
  }
  console.warn("[fetchDesignersFromDesignModule] unexpected response shape:", JSON.stringify(data).slice(0, 200));
  return [];
}

function isPlaceholderDesignerName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  return (
    trimmed === "—" ||
    trimmed === "-" ||
    trimmed === "–" ||
    lower === "n/a" ||
    lower === "na" ||
    lower === "none" ||
    lower === "not assigned" ||
    lower === "unassigned"
  );
}

/** Design Module first; Hub active designer list if that is empty. */
export async function fetchDesignersForHubMeeting(): Promise<DesignModuleDesigner[]> {
  const fromModule = (await fetchDesignersFromDesignModule().catch(() => [])).filter(
    (row) => row.name.trim() && !isPlaceholderDesignerName(row.name),
  );
  if (fromModule.length > 0) return fromModule;

  const fromHub = (await fetchActiveDesigners().catch(() => [])).filter(
    (name) => name.trim() && !isPlaceholderDesignerName(name),
  );
  return fromHub.map((name, index) => ({
    id: index + 1,
    name,
    email: "",
  }));
}

/** Match designer email from Design Module list (never CRM/ERP designer master). */
export function lookupDesignerEmailInList(
  designerName: string,
  designers: DesignModuleDesigner[],
): string | undefined {
  const normalized = designerName.trim();
  if (!normalized) return undefined;
  const exact = designers.find((d) => d.name.trim() === normalized);
  if (exact?.email?.trim()) return exact.email.trim();
  const lower = normalized.toLowerCase();
  const ci = designers.find((d) => d.name.trim().toLowerCase() === lower);
  return ci?.email?.trim() || undefined;
}

/** Email only from Design Module `/api/designers` — never CRM/ERP designer master. */
export async function resolveDesignModuleDesignerEmail(designerName: string): Promise<string> {
  const list = (await fetchDesignersFromDesignModule().catch(() => [])).filter(
    (row) => row.name.trim() && !isPlaceholderDesignerName(row.name),
  );
  const email = lookupDesignerEmailInList(designerName, list);
  if (!email) {
    throw new DesignerEmailMissingError(designerName);
  }
  return email;
}

export async function fetchActiveDesigners(): Promise<string[]> {
  const res = await fetch("/api/crm/appointment/designer-list/active", {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  const data = JSON.parse(text) as unknown;
  if (Array.isArray(data)) {
    return data
      .map((x) => {
        if (typeof x === "string") return x.trim();
        if (x && typeof x === "object") {
          const o = x as Record<string, unknown>;
          const n = o.fullName ?? o.name ?? o.designerName ?? o.username;
          if (typeof n === "string" && n.trim()) return n.trim();
        }
        return "";
      })
      .filter(Boolean);
  }
  if (data && typeof data === "object" && "designers" in data && Array.isArray((data as { designers: unknown }).designers)) {
    return ((data as { designers: unknown[] }).designers).map((x) => String(x)).filter(Boolean);
  }
  return [];
}

/** Raw list from GET /v1/Appointment (designer’s appointments). */
let myAppointmentsInflight: Promise<unknown[]> | null = null;

export async function fetchMyAppointments(): Promise<unknown[]> {
  if (myAppointmentsInflight) return myAppointmentsInflight;
  const request = loadMyAppointments().finally(() => {
    if (myAppointmentsInflight === request) myAppointmentsInflight = null;
  });
  myAppointmentsInflight = request;
  return request;
}

async function loadMyAppointments(): Promise<unknown[]> {
  const res = await fetch("/api/crm/appointment", {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : [];
  } catch {
    throw new Error(text || "Invalid JSON");
  }
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    const o = data as Record<string, unknown>;
    if (Array.isArray(o.content)) return o.content;
    if (Array.isArray(o.appointments)) return o.appointments;
    if (Array.isArray(o.data)) return o.data;
  }
  return [];
}

export async function deleteAppointment(id: number | string): Promise<void> {
  const res = await fetch(`/api/crm/appointment/${encodeURIComponent(String(id))}`, {
    method: "DELETE",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
    cache: "no-store",
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
}

export async function fetchDesignerAppointments(designerName: string): Promise<unknown[]> {
  const res = await fetch(`/api/crm/appointment/designer/${encodeURIComponent(designerName)}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  let data: unknown;
  try {
    data = text ? JSON.parse(text) : [];
  } catch {
    throw new Error(text || "Invalid JSON");
  }
  return Array.isArray(data) ? data : [];
}

function buildAppointmentPayload(body: CreateAppointmentBody): Record<string, unknown> {
  const designerEmail = body.designerEmail?.trim();
  if (!designerEmail && body.source !== "DESIGN_MODULE") {
    throw new Error("designerEmail is required (from Design Module /api/designers).");
  }
  const payload: Record<string, unknown> = {
    designerName: body.designerName,
    description: body.description,
    leadType: body.leadType,
    leadId: body.leadId,
  };
  if (designerEmail) payload.designerEmail = designerEmail;
  if (body.virtualMeetingLink?.trim()) {
    payload.virtualMeetingLink = body.virtualMeetingLink.trim();
    payload.meetingLink = body.virtualMeetingLink.trim();
  }
  if (body.meetingLink?.trim()) {
    payload.meetingLink = body.meetingLink.trim();
  }
  if (body.salesName?.trim()) {
    payload.salesName = body.salesName.trim();
  }
  if (body.assignee?.trim()) {
    payload.assignee = body.assignee.trim();
  }
  if (body.meetingType) payload.meetingType = body.meetingType;
  if (body.meetingLabel?.trim()) payload.meetingLabel = body.meetingLabel.trim();
  if (body.source) payload.source = body.source;
  if (body.startTime && body.endTime) {
    payload.startTime = body.startTime;
    payload.endTime = body.endTime;
  } else if (body.date && body.slotId) {
    payload.date = body.date;
    payload.slotId = body.slotId;
  }
  if (body.meetingSuccessful != null) payload.meetingSuccessful = body.meetingSuccessful;
  if (body.meetingProgress) payload.meetingProgress = body.meetingProgress;
  return payload;
}

async function parseAppointmentWriteResponse(
  res: Response,
  text: string,
  designerNameForErrors?: string,
): Promise<CreateAppointmentResponse> {
  let parsed: CreateAppointmentResponse = {};
  try {
    const raw = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    const nested =
      raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
        ? (raw.data as Record<string, unknown>)
        : raw;
    parsed = { ...raw, ...nested } as CreateAppointmentResponse;
  } catch {
    throw new Error(text || `HTTP ${res.status}`);
  }
  if (!res.ok) {
    const message = parsed.error ?? text ?? `HTTP ${res.status}`;
    if (designerNameForErrors && /designerEmail/i.test(String(message))) {
      throw new DesignerEmailMissingError(designerNameForErrors);
    }
    throw new Error(message);
  }
  if (parsed.error) {
    throw new Error(parsed.error);
  }
  return parsed;
}

export async function createAppointment(body: CreateAppointmentBody): Promise<CreateAppointmentResponse> {
  const designerEmail = await resolveDesignModuleDesignerEmail(body.designerName);
  const res = await fetch("/api/crm/appointment", {
    method: "POST",
    credentials: "include",
    headers: authJson(),
    body: JSON.stringify(
      buildAppointmentPayload({
        ...body,
        designerEmail,
        meetingSuccessful: body.meetingSuccessful ?? false,
        meetingProgress: body.meetingProgress ?? "SCHEDULED",
      }),
    ),
    cache: "no-store",
  });
  const text = await res.text();
  return parseAppointmentWriteResponse(res, text, body.designerName);
}

/** Mark the Hub appointment done. PUT /v1/Appointment/{id} with meetingProgress. */
export async function markAppointmentMeetingSuccessful(
  id: number | string,
  existing: Partial<CreateAppointmentBody> = {},
): Promise<void> {
  const payload: Record<string, unknown> = {
    meetingProgress: "MEETING_SUCCESSFUL",
    meetingSuccessful: true,
  };
  if (existing.designerName?.trim()) payload.designerName = existing.designerName.trim();
  if (existing.designerEmail?.trim()) payload.designerEmail = existing.designerEmail.trim();
  if (existing.description?.trim()) payload.description = existing.description.trim();
  if (existing.leadType?.trim()) payload.leadType = existing.leadType.trim();
  if (existing.leadId != null && Number.isFinite(existing.leadId)) payload.leadId = existing.leadId;
  if (existing.meetingType) payload.meetingType = existing.meetingType;
  if (existing.startTime && existing.endTime) {
    payload.startTime = existing.startTime;
    payload.endTime = existing.endTime;
  }
  const res = await fetch(`/api/crm/appointment/${encodeURIComponent(String(id))}`, {
    method: "PUT",
    credentials: "include",
    headers: authJson(),
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const text = await res.text();
  await parseAppointmentWriteResponse(res, text);
}

/** Update existing appointment — PUT /v1/Appointment/{id} (true reschedule). */
export async function updateAppointment(
  id: number | string,
  body: CreateAppointmentBody,
  options: { rescheduleReason?: string } = {},
): Promise<CreateAppointmentResponse> {
  const designerEmail =
    body.designerEmail?.trim() || (await resolveDesignModuleDesignerEmail(body.designerName));
  const payload = buildAppointmentPayload({ ...body, designerEmail });
  if (options.rescheduleReason?.trim()) {
    payload.rescheduleReason = options.rescheduleReason.trim();
  }
  const res = await fetch(`/api/crm/appointment/${encodeURIComponent(String(id))}`, {
    method: "PUT",
    credentials: "include",
    headers: authJson(),
    body: JSON.stringify(payload),
    cache: "no-store",
  });
  const text = await res.text();
  return parseAppointmentWriteResponse(res, text, body.designerName);
}

export const DESIGNER_FEEDBACK_MAX_CHARS = 4000;

export type DesignerFeedbackSaveResult = {
  appointmentId: number;
  feedbackDesigner: string;
  feedbackDesignerAt: string;
  feedbackDesignerBy: string;
  progressUnchanged?: boolean;
};

/** Pre-10% CRM note for Design. Does not change meeting progress/status. */
export async function saveAppointmentDesignerFeedback(
  appointmentId: number | string,
  feedbackDesigner: string,
  feedbackBy?: string,
): Promise<DesignerFeedbackSaveResult> {
  const text = feedbackDesigner.trim();
  if (!text) throw new Error("Feedback is required.");
  if (text.length > DESIGNER_FEEDBACK_MAX_CHARS) {
    throw new Error(`Feedback must be ${DESIGNER_FEEDBACK_MAX_CHARS} characters or less.`);
  }
  const payload: Record<string, string> = { feedbackDesigner: text };
  if (feedbackBy?.trim()) payload.feedbackBy = feedbackBy.trim();

  const res = await fetch(
    `/api/crm/appointment/${encodeURIComponent(String(appointmentId))}/feedback-designer`,
    {
      method: "PUT",
      credentials: "include",
      headers: authJson(),
      body: JSON.stringify(payload),
      cache: "no-store",
    },
  );
  const raw = await res.text();
  let json: Record<string, unknown> = {};
  try {
    json = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    json = {};
  }
  if (!res.ok) {
    const message =
      (typeof json.error === "string" && json.error.trim()) ||
      (typeof json.message === "string" && json.message.trim()) ||
      (typeof json.userMessage === "string" && json.userMessage.trim()) ||
      raw.trim() ||
      `Could not save designer feedback (${res.status}).`;
    throw new Error(message);
  }
  return {
    appointmentId: Number(json.appointmentId) || Number(appointmentId) || 0,
    feedbackDesigner:
      (typeof json.feedbackDesigner === "string" && json.feedbackDesigner.trim()) || text,
    feedbackDesignerAt:
      (typeof json.feedbackDesignerAt === "string" && json.feedbackDesignerAt.trim()) || "",
    feedbackDesignerBy:
      (typeof json.feedbackDesignerBy === "string" && json.feedbackDesignerBy.trim()) ||
      feedbackBy?.trim() ||
      "",
    progressUnchanged: json.progressUnchanged !== false,
  };
}

export type AppointmentRow = {
  id?: number;
  leadId?: number;
  leadType?: string;
  meetingType?: string;
  startTime?: string;
  endTime?: string;
  createdAt?: string;
  designerName?: string;
};

function readAppointmentField(row: Record<string, unknown>, ...keys: string[]): unknown {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== null) return row[key];
  }
  return undefined;
}

function extractLeadIdFromDescription(description: string): number | undefined {
  const match = description.match(/Lead ID:\s*([^\s,;]+)/i);
  if (!match?.[1]) return undefined;
  const parsed = Number(match[1].trim());
  return Number.isFinite(parsed) ? parsed : undefined;
}

function normalizeAppointmentRow(row: unknown): AppointmentRow | null {
  if (!row || typeof row !== "object") return null;
  const o = row as Record<string, unknown>;

  let leadIdRaw = readAppointmentField(o, "leadId", "LeadId", "lead_id");
  if (leadIdRaw == null) {
    const description = readAppointmentField(o, "description", "Description");
    if (typeof description === "string") {
      leadIdRaw = extractLeadIdFromDescription(description);
    }
  }
  const leadId =
    leadIdRaw == null
      ? undefined
      : typeof leadIdRaw === "number"
        ? leadIdRaw
        : Number(String(leadIdRaw).trim());

  const meetingTypeRaw = readAppointmentField(
    o,
    "meetingType",
    "MeetingType",
    "meeting_type",
  );
  const createdAtRaw = readAppointmentField(o, "createdAt", "CreatedAt", "created_at");
  const startTimeRaw = readAppointmentField(o, "startTime", "StartTime", "start_time");
  const designerNameRaw = readAppointmentField(o, "designerName", "DesignerName", "designer_name");
  const leadTypeRaw = readAppointmentField(o, "leadType", "LeadType", "lead_type");

  return {
    id:
      typeof o.id === "number"
        ? o.id
        : typeof readAppointmentField(o, "Id", "ID") === "number"
          ? (readAppointmentField(o, "Id", "ID") as number)
          : undefined,
    leadId: Number.isFinite(leadId) ? leadId : undefined,
    leadType:
      typeof leadTypeRaw === "string" && leadTypeRaw.trim()
        ? leadTypeRaw.trim()
        : undefined,
    meetingType:
      typeof meetingTypeRaw === "string" && meetingTypeRaw.trim()
        ? meetingTypeRaw.trim()
        : undefined,
    startTime: typeof startTimeRaw === "string" ? startTimeRaw : undefined,
    endTime:
      typeof readAppointmentField(o, "endTime", "EndTime", "end_time") === "string"
        ? (readAppointmentField(o, "endTime", "EndTime", "end_time") as string)
        : undefined,
    createdAt: typeof createdAtRaw === "string" ? createdAtRaw : undefined,
    designerName:
      typeof designerNameRaw === "string" && designerNameRaw.trim()
        ? designerNameRaw.trim()
        : undefined,
  };
}

function parseAppointmentRows(data: unknown): AppointmentRow[] {
  if (!Array.isArray(data)) return [];
  return data
    .map((row) => normalizeAppointmentRow(row))
    .filter((row): row is AppointmentRow => row !== null);
}

function normalizeLeadTypeToken(raw?: string): string {
  return (raw ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function appointmentMatchesLead(
  row: AppointmentRow,
  leadId: number | string,
  leadType?: string,
): boolean {
  const target = String(leadId).trim();
  if (!target || row.leadId == null) return false;
  if (String(row.leadId) !== target) return false;
  const expectedType = normalizeLeadTypeToken(leadType);
  const rowType = normalizeLeadTypeToken(row.leadType);
  if (expectedType && rowType && expectedType !== rowType) return false;
  return true;
}

function sortAppointmentsNewestFirst(rows: AppointmentRow[]): AppointmentRow[] {
  return [...rows].sort((a, b) => {
    const aKey = String(a.startTime ?? a.createdAt ?? "");
    const bKey = String(b.startTime ?? b.createdAt ?? "");
    return bKey.localeCompare(aKey);
  });
}

function pickLatestAppointmentForLead(
  rows: AppointmentRow[],
  leadId: number | string,
  leadType?: string,
): AppointmentRow | null {
  const matches = rows.filter((row) => appointmentMatchesLead(row, leadId, leadType));
  if (matches.length === 0) return null;
  return sortAppointmentsNewestFirst(matches)[0] ?? null;
}

/** All Hub appointments linked to a lead (deduped by id, newest first). */
export async function findAllAppointmentsForLead(
  leadId: number | string,
  options: { designerName?: string; leadType?: string } = {},
): Promise<AppointmentRow[]> {
  const designerName = normalizeDesignerNameForAppointmentLookup(options.designerName);
  const byId = new Map<number, AppointmentRow>();

  const addRows = (rows: AppointmentRow[]) => {
    for (const row of rows) {
      if (!appointmentMatchesLead(row, leadId, options.leadType) || row.id == null) continue;
      byId.set(row.id, row);
    }
  };

  if (designerName) {
    addRows(await fetchAppointmentsByDesigner(designerName));
  }
  addRows(parseAppointmentRows(await fetchMyAppointments()));

  return sortAppointmentsNewestFirst(Array.from(byId.values()));
}

/** Short label for cancel-meeting picker UI. */
export function formatAppointmentCancelLabel(row: AppointmentRow): string {
  const parts: string[] = [];
  if (row.designerName?.trim()) parts.push(row.designerName.trim());
  if (row.startTime?.trim()) parts.push(formatCrmDateTime(row.startTime));
  if (row.meetingType?.trim()) {
    parts.push(row.meetingType.trim().replace(/_/g, " "));
  }
  if (row.id != null) parts.push(`#${row.id}`);
  return parts.length > 0 ? parts.join(" · ") : `Appointment #${row.id ?? "?"}`;
}

/** Existing API: GET /v1/Appointment/designer/{designerName} */
const designerAppointmentsInflight = new Map<string, Promise<AppointmentRow[]>>();

export async function fetchAppointmentsByDesigner(designerName: string): Promise<AppointmentRow[]> {
  const name = designerName.trim();
  if (!name) return [];
  const pending = designerAppointmentsInflight.get(name);
  if (pending) return pending;
  const request = loadAppointmentsByDesigner(name).finally(() => {
    if (designerAppointmentsInflight.get(name) === request) {
      designerAppointmentsInflight.delete(name);
    }
  });
  designerAppointmentsInflight.set(name, request);
  return request;
}

async function loadAppointmentsByDesigner(name: string): Promise<AppointmentRow[]> {
  const res = await fetch(`/api/crm/appointment/designer/${encodeURIComponent(name)}`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });
  const text = await res.text();
  if (!res.ok) return [];

  try {
    return parseAppointmentRows(JSON.parse(text));
  } catch {
    return [];
  }
}

/** UI placeholders like "—" are not real designer names for appointment lookup. */
export function normalizeDesignerNameForAppointmentLookup(name?: string): string {
  const trimmed = name?.trim() ?? "";
  if (!trimmed) return "";
  const lower = trimmed.toLowerCase();
  if (
    trimmed === "—" ||
    trimmed === "-" ||
    trimmed === "–" ||
    lower === "n/a" ||
    lower === "na" ||
    lower === "none" ||
    lower === "not assigned" ||
    lower === "unassigned"
  ) {
    return "";
  }
  return trimmed;
}

/**
 * Resolve meeting type from existing appointment GET APIs (no dedicated lead endpoint).
 * Prefers designer-scoped list when designerName is known; otherwise GET /v1/Appointment.
 */
export async function resolveMeetingTypeForLead(
  leadId: number | string,
  options: { designerName?: string; leadType?: string } = {},
): Promise<string | null> {
  const ctx = await resolveAppointmentContextForLead(leadId, options);
  return ctx.meetingType;
}

export type AppointmentContextForLead = {
  meetingType: string | null;
  designerName: string | null;
  appointmentId: number | null;
};

/**
 * Latest Hub appointment for a lead (by leadId field or description "Lead ID: …").
 * Prefers designer-scoped list when designerName is known; otherwise GET /v1/Appointment.
 */
export async function findLatestAppointmentForLead(
  leadId: number | string,
  options: { designerName?: string; leadType?: string } = {},
): Promise<AppointmentRow | null> {
  const designerName = normalizeDesignerNameForAppointmentLookup(options.designerName);
  let rows: AppointmentRow[] = [];
  if (designerName) {
    rows = await fetchAppointmentsByDesigner(designerName);
  }
  let latest = pickLatestAppointmentForLead(rows, leadId, options.leadType);
  if (!latest) {
    rows = parseAppointmentRows(await fetchMyAppointments());
    latest = pickLatestAppointmentForLead(rows, leadId, options.leadType);
  }
  return latest;
}

/**
 * Resolve meeting type + designer from appointment GET APIs (no dedicated lead endpoint).
 * Prefers designer-scoped list when designerName is known; otherwise GET /v1/Appointment.
 */
export async function resolveAppointmentContextForLead(
  leadId: number | string,
  options: { designerName?: string; leadType?: string } = {},
): Promise<AppointmentContextForLead> {
  const latest = await findLatestAppointmentForLead(leadId, options);
  return {
    meetingType: latest?.meetingType?.trim() || null,
    designerName: latest?.designerName?.trim() || null,
    appointmentId: latest?.id ?? null,
  };
}

/**
 * Fetch upcoming appointments for a specific lead (today onwards).
 * Uses the dedicated backend endpoint GET /v1/Appointment/lead/{leadId}/upcoming
 * which filters startTime >= today midnight — no past meetings are returned.
 *
 * This is the primary source-of-truth for duplicate-meeting detection before scheduling.
 */
export async function fetchUpcomingAppointmentsForLead(
  leadId: number | string,
): Promise<AppointmentRow[]> {
  const id = String(leadId).trim();
  if (!id) return [];

  const res = await fetch(`/api/crm/appointment/lead/${encodeURIComponent(id)}/upcoming`, {
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({ Accept: "application/json" }),
  });

  // Gracefully return empty list on auth/not-found rather than throwing
  if (!res.ok) return [];

  let data: unknown;
  try {
    const text = await res.text();
    data = text ? JSON.parse(text) : [];
  } catch {
    return [];
  }
  return parseAppointmentRows(Array.isArray(data) ? data : []);
}
