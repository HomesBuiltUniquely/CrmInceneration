type AnyLead = Record<string, unknown>;
import { normalizeLeadTypeLabel } from "@/lib/lead-source-utils";

function pick(...vals: unknown[]): string {
  for (const v of vals) {
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

function obj(v: unknown): Record<string, unknown> {
  if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  if (typeof v === "string" && v.trim().startsWith("{")) {
    try {
      const parsed = JSON.parse(v) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

function firstAdditionalSource(raw: unknown): string {
  if (Array.isArray(raw)) {
    for (const x of raw) {
      if (typeof x === "string" && x.trim()) return x.trim();
    }
    return "";
  }
  if (typeof raw !== "string") return "";
  const s = raw.trim();
  if (!s) return "";
  if (s.startsWith("[")) {
    try {
      const parsed = JSON.parse(s) as unknown;
      if (Array.isArray(parsed)) {
        for (const x of parsed) {
          if (typeof x === "string" && x.trim()) return x.trim();
        }
      }
    } catch {
      return "";
    }
  }
  return s;
}

function firstMatchingValueByKeyPart(
  record: Record<string, unknown>,
  includesAll: string[],
): string {
  for (const [key, value] of Object.entries(record)) {
    const nk = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!includesAll.every((p) => nk.includes(p))) continue;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function normalizeSourceToken(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, "");
}

function isPlaceholderSource(value: string): boolean {
  const token = normalizeSourceToken(value);
  return (
    !token ||
    token === "-" ||
    token === "na" ||
    token === "none" ||
    token === "null" ||
    token === "undefined" ||
    token === "unknown" ||
    token === "selectsource" ||
    token === "source"
  );
}

/** UI placeholders ("—", "-", "N/A") that were saved back as a customer name. */
export function isPlaceholderLeadName(value: unknown): boolean {
  if (typeof value !== "string") return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^[\s\-–—_.]+$/.test(trimmed)) return true;
  const lower = trimmed.toLowerCase();
  return ["n/a", "na", "none", "null", "undefined", "unknown", "no name"].includes(lower);
}

function pickName(...vals: unknown[]): string {
  for (const v of vals) {
    if (typeof v === "string" && !isPlaceholderLeadName(v)) return v.trim();
  }
  return "";
}

function joinFirstLast(record: Record<string, unknown>): string {
  const first = pickName(record.firstName, record.first_name);
  const last = pickName(record.lastName, record.last_name);
  return [first, last].filter(Boolean).join(" ");
}

function nameFromRecord(record: Record<string, unknown>): string {
  return (
    pickName(
      record.name,
      record.fullName,
      record.full_name,
      record.customerName,
      record.customer_name,
      record.displayName,
      record.contactName,
      record.clientName,
      record.leadName,
      record.custom_Contact_s_Public_Display_Name,
    ) || joinFirstLast(record)
  );
}

const CUSTOMER_NAME_KEY = /(customer|contact|client|full|lead).*name|name.*(customer|contact|client)/;

function customerNameByKeyScan(record: Record<string, unknown>): string {
  for (const [key, value] of Object.entries(record)) {
    const nk = key.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!CUSTOMER_NAME_KEY.test(nk)) continue;
    const name = pickName(value);
    if (name) return name;
  }
  return "";
}

function nestedLeadRecord(lead: AnyLead): Record<string, unknown> {
  for (const key of ["data", "lead", "leadDetails", "details"]) {
    const nested = obj(lead[key]);
    if (nested.name || nested.customerName || nested.fullName || nested.phoneNumber || nested.leadId) {
      return nested;
    }
  }
  return {};
}

/** Real customer name, or "" when the lead only carries placeholders. */
export function getLeadCustomerName(lead: AnyLead): string {
  const dynamic = obj(lead.dynamicFields);
  const nested = nestedLeadRecord(lead);
  const nestedDynamic = obj(nested.dynamicFields);
  return (
    nameFromRecord(lead) ||
    nameFromRecord(dynamic) ||
    nameFromRecord(obj(lead.customer)) ||
    nameFromRecord(obj(lead.contact)) ||
    nameFromRecord(obj(lead.client)) ||
    customerNameByKeyScan(dynamic) ||
    nameFromRecord(nested) ||
    nameFromRecord(nestedDynamic) ||
    pickName(lead.userName, nested.userName)
  );
}

function activityRows(activitiesJson: unknown): Record<string, unknown>[] {
  if (Array.isArray(activitiesJson)) {
    return activitiesJson.filter((row): row is Record<string, unknown> => Boolean(row) && typeof row === "object");
  }
  if (!activitiesJson || typeof activitiesJson !== "object") return [];
  const bag = activitiesJson as Record<string, unknown>;
  for (const key of ["content", "data", "items"]) {
    if (Array.isArray(bag[key])) return activityRows(bag[key]);
  }
  return [];
}

/**
 * When the lead name column was saved as "—", the earlier real name is often still
 * in the name-change activity (`Name changed from Keerthi to —`).
 */
export function recoverLeadCustomerNameFromActivities(activitiesJson: unknown): string {
  const rows = [...activityRows(activitiesJson)].sort((a, b) => {
    const at = Date.parse(String(a.createdAt ?? a.timestamp ?? "")) || 0;
    const bt = Date.parse(String(b.createdAt ?? b.timestamp ?? "")) || 0;
    return at - bt;
  });
  let recovered = "";
  for (const row of rows) {
    const field = String(row.fieldName ?? row.field ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    const oldValue = typeof row.oldValue === "string" ? row.oldValue.trim() : "";
    const newValue = typeof row.newValue === "string" ? row.newValue.trim() : "";
    const description = typeof row.description === "string" ? row.description.trim() : "";
    const nameField = field === "name" || field === "customername" || field === "fullname";
    if (nameField) {
      if (!isPlaceholderLeadName(newValue)) recovered = newValue;
      else if (!isPlaceholderLeadName(oldValue)) recovered = oldValue;
    }
    // Only the customer-name activity. "Designer Name changed from …" must not win.
    const match = description.match(/^Name changed from (.+?) to (.+)$/i);
    if (match) {
      const from = match[1].trim();
      const to = match[2].trim();
      if (!isPlaceholderLeadName(to)) recovered = to;
      else if (!isPlaceholderLeadName(from)) recovered = from;
      continue;
    }
    if (recovered) continue;
    const meetingMatch = description.match(
      /\b(?:Meeting scheduled|Meeting marked successful) for (.+?) with designer\b/i,
    );
    if (meetingMatch?.[1] && !isPlaceholderLeadName(meetingMatch[1])) {
      recovered = meetingMatch[1].trim();
    }
  }
  return recovered;
}

/**
 * Last real Property Notes from activity (`Property Details set to: …` /
 * `Property Details cleared (was: …)`). Used when a later save wiped the column.
 */
export function recoverLeadPropertyNotesFromActivities(activitiesJson: unknown): string {
  const rows = [...activityRows(activitiesJson)].sort((a, b) => {
    const at = Date.parse(String(a.createdAt ?? a.timestamp ?? "")) || 0;
    const bt = Date.parse(String(b.createdAt ?? b.timestamp ?? "")) || 0;
    return at - bt;
  });
  let recovered = "";
  for (const row of rows) {
    const field = String(row.fieldName ?? row.field ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    const oldValue = typeof row.oldValue === "string" ? row.oldValue.trim() : "";
    const newValue = typeof row.newValue === "string" ? row.newValue.trim() : "";
    const description = typeof row.description === "string" ? row.description.trim() : "";
    const notesField =
      field === "propertydetails" ||
      field === "propertynotes" ||
      field === "propertydetail";
    if (notesField) {
      if (newValue && !isPlaceholderLeadName(newValue)) recovered = newValue;
      else if (oldValue && !isPlaceholderLeadName(oldValue)) recovered = oldValue;
    }
    const setMatch = description.match(/\bProperty Details set to:\s*(.+)$/i);
    if (setMatch?.[1]?.trim() && !isPlaceholderLeadName(setMatch[1])) {
      recovered = setMatch[1].trim();
      continue;
    }
    const clearedMatch = description.match(/\bProperty Details cleared \(was:\s*(.+)\)\s*$/i);
    if (clearedMatch?.[1]?.trim() && !isPlaceholderLeadName(clearedMatch[1])) {
      recovered = clearedMatch[1].trim();
    }
  }
  return recovered;
}

function recoverClearedActivityValue(
  activitiesJson: unknown,
  fieldNames: string[],
  setPattern: RegExp,
  clearedPattern: RegExp,
  changedPattern?: RegExp,
): string {
  const wanted = new Set(fieldNames.map((name) => name.toLowerCase().replace(/[^a-z]/g, "")));
  const rows = [...activityRows(activitiesJson)].sort((a, b) => {
    const at = Date.parse(String(a.createdAt ?? a.timestamp ?? "")) || 0;
    const bt = Date.parse(String(b.createdAt ?? b.timestamp ?? "")) || 0;
    return at - bt;
  });
  let recovered = "";
  for (const row of rows) {
    const field = String(row.fieldName ?? row.field ?? "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z]/g, "");
    const oldValue = typeof row.oldValue === "string" ? row.oldValue.trim() : "";
    const newValue = typeof row.newValue === "string" ? row.newValue.trim() : "";
    const description = typeof row.description === "string" ? row.description.trim() : "";
    if (wanted.has(field)) {
      if (newValue && !isPlaceholderLeadName(newValue)) recovered = newValue;
      else if (oldValue && !isPlaceholderLeadName(oldValue)) recovered = oldValue;
    }
    const setMatch = description.match(setPattern);
    if (setMatch?.[1]?.trim() && !isPlaceholderLeadName(setMatch[1])) {
      recovered = setMatch[1].trim();
      continue;
    }
    if (changedPattern) {
      const changedMatch = description.match(changedPattern);
      if (changedMatch?.[2]?.trim() && !isPlaceholderLeadName(changedMatch[2])) {
        recovered = changedMatch[2].trim();
        continue;
      }
    }
    const clearedMatch = description.match(clearedPattern);
    if (clearedMatch?.[1]?.trim() && !isPlaceholderLeadName(clearedMatch[1])) {
      recovered = clearedMatch[1].trim();
    }
  }
  return recovered;
}

export function recoverLeadBookingTypeFromActivities(activitiesJson: unknown): string {
  return recoverClearedActivityValue(
    activitiesJson,
    ["bookingtype", "booking_type"],
    /\bBooking Type set to:\s*(.+)$/i,
    /\bBooking Type cleared \(was:\s*(.+)\)\s*$/i,
    /\bBooking Type changed from (.+?) to (.+)$/i,
  );
}

export function recoverLeadPossessionFromActivities(activitiesJson: unknown): string {
  return recoverClearedActivityValue(
    activitiesJson,
    ["possession", "possessiondate"],
    /\bPossession set to:\s*(.+)$/i,
    /\bPossession cleared \(was:\s*(.+)\)\s*$/i,
    /\bPossession changed from (.+?) to (.+)$/i,
  );
}

export function getLeadDisplayName(lead: AnyLead): string {
  const name = getLeadCustomerName(lead);
  if (name) return name;
  const rawId = lead.leadId ?? lead.id;
  const id =
    typeof rawId === "number" ? String(rawId) : typeof rawId === "string" ? rawId.trim() : "";
  return id ? `Lead ${id}` : "—";
}

export function getLeadDisplayEmail(lead: AnyLead): string {
  const dynamic = obj(lead.dynamicFields);
  return pick(
    lead.email,
    lead.emailId,
    lead.emailAddress,
    lead.mail,
    lead.primaryEmail,
    dynamic.customerEmail,
    dynamic.email,
  );
}

export function getLeadDisplayPhone(lead: AnyLead): string {
  const dynamic = obj(lead.dynamicFields);
  return pick(
    lead.phone,
    lead.phoneNumber,
    lead.mobile,
    lead.mobileNumber,
    lead.contactNumber,
    lead.primaryPhone,
    lead.altPhoneNumber,
    dynamic.customerPhone,
    dynamic.phone,
  );
}

/** Show only the first four digits; remaining digits are replaced with X (no reveal). */
export function maskLeadPhoneForDisplay(phone: string): string {
  const trimmed = phone.trim();
  if (!trimmed) return "—";
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) return "—";
  if (digits.length <= 4) return digits;
  return `${digits.slice(0, 4)}${"X".repeat(digits.length - 4)}`;
}

export function resolveLeadPhoneDisplayForRole(phone: string, shouldMask: boolean): string {
  const trimmed = phone.trim();
  if (!trimmed) return "—";
  return shouldMask ? maskLeadPhoneForDisplay(trimmed) : trimmed;
}

export function getLeadDisplayPincode(lead: AnyLead): string {
  const dynamic = obj(lead.dynamicFields);
  return pick(
    lead.propertyPincode,
    lead.propertyPin,
    lead.pincode,
    lead.pinCode,
    lead.zip,
    lead.postalCode,
    lead.zipCode,
    dynamic.propertyPincode,
  );
}

export function getLeadDisplaySource(lead: AnyLead): string {
  const dynamic = obj(lead.dynamicFields);
  const resolvedRaw = pick(
    lead.leadSource,
    lead.LeadSource,
    lead.leadsource,
    lead.source,
    lead.primaryLeadSource,
    lead.leadTypeLabel,
    lead.typeLabel,
    lead.sourceType,
    dynamic.leadSource,
    dynamic.LeadSource,
    dynamic.leadsource,
    dynamic.source,
    dynamic.sourceType,
    dynamic.leadTypeLabel,
    dynamic.custom_Lead_Source,
    dynamic.custom_LeadSource,
    dynamic.customSource,
    firstAdditionalSource(lead.additionalLeadSources),
    firstAdditionalSource(dynamic.additionalLeadSources),
    firstMatchingValueByKeyPart(lead, ["lead", "source"]),
    firstMatchingValueByKeyPart(dynamic, ["lead", "source"]),
    firstMatchingValueByKeyPart(dynamic, ["source"]),
    lead.leadType,
  );
  const fallback = pick(
    lead.leadType,
    lead.lead_type,
    lead.type,
    dynamic.leadType,
    dynamic.lead_type,
    dynamic.type,
    "formlead",
  );
  const effective = isPlaceholderSource(resolvedRaw) ? fallback : resolvedRaw;
  return normalizeLeadTypeLabel(effective || fallback || "formlead");
}
