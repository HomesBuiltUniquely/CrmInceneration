import type { CrmLeadType } from "@/lib/leads-filter";
import { BOOKING_TYPE_OPTIONS, CONFIGURATION_OPTIONS } from "@/lib/data";

export type ConfigurationDbColumn = "interior_setup" | "booking_type" | "property_type" | "configuration";

const BOOKING_TYPE_VALUE_SET = new Set(
  BOOKING_TYPE_OPTIONS.map((value) => value.trim().toLowerCase()),
);

const BHK_OPTION_SET = new Set(
  CONFIGURATION_OPTIONS.map((value) => value.trim().toLowerCase()),
);

/** True when the value is a Scope "Type" (APARTMENT / RENOVATION / KITCHEN), not BHK. */
export function isLeadBookingTypeValue(raw: string): boolean {
  return BOOKING_TYPE_VALUE_SET.has(raw.trim().toLowerCase());
}

/** True when the value looks like BHK (2 BHK, 5 BHK /Villa, …). */
export function isBhkLikeConfigurationValue(raw: string): boolean {
  const v = raw.trim().toLowerCase();
  if (!v || isLeadBookingTypeValue(v)) return false;
  if (BHK_OPTION_SET.has(v)) return true;
  return /\bbhk\b/.test(v) || /^\d+bhk\b/.test(v.replace(/\s+/g, "")) || v.includes("villa");
}

/**
 * Hub sometimes stores `3BHK` or `3 bhk` while the form options are `3 BHK`.
 * Map those back to the dropdown value so a successful save still matches.
 */
export function canonicalBhkConfiguration(raw: string): string {
  const trimmed = raw.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  const compact = trimmed.toLowerCase().replace(/\s+/g, "");
  for (const option of CONFIGURATION_OPTIONS) {
    if (option.toLowerCase().replace(/\s+/g, "") === compact) return option;
  }
  const digits = compact.match(/^(\d+)bhk$/);
  if (digits) return `${digits[1]} BHK`;
  return trimmed;
}

/** Which lead-table column stores CRM UI `configuration` (BHK). */
export function configurationDbColumnForLeadType(leadType: CrmLeadType): ConfigurationDbColumn {
  switch (leadType) {
    case "glead":
    case "mlead":
    case "websitelead":
      return "interior_setup";
    case "addlead":
    case "quikrlead":
    case "ivrlead":
    case "walkinlead":
      return "property_type";
    case "whatsapplead":
    case "formlead":
      // BHK is lead `configuration`. `booking_type` is Scope "Type" (APARTMENT / …).
      return "configuration";
    default:
      return "configuration";
  }
}

function clearConfigurationAliases(body: Record<string, unknown>): void {
  delete body.interiorSetup;
  delete body.interior_setup;
  delete body.propertyType;
  delete body.property_type;
  delete body.propertyConfiguration;
  delete body.property_configuration;
}

/** Write UI configuration to the single correct DB column for this lead type. */
export function applyConfigurationToDetailPayload(
  leadType: CrmLeadType,
  body: Record<string, unknown>,
  configuration: string,
): void {
  const cfg = canonicalBhkConfiguration(configuration);
  clearConfigurationAliases(body);
  // Blank means "not loaded / not set". Hub keeps the stored column when the key is omitted.
  if (!cfg) {
    delete body.configuration;
    return;
  }
  body.configuration = cfg;

  switch (configurationDbColumnForLeadType(leadType)) {
    case "interior_setup":
      body.interiorSetup = cfg;
      body.interior_setup = cfg;
      break;
    case "booking_type":
      body.bookingType = cfg;
      body.booking_type = cfg;
      break;
    case "property_type":
      body.propertyType = cfg;
      body.property_type = cfg;
      break;
    case "configuration":
      break;
  }
}

/** Property notes → lead `property_details` (plain text only). */
export function applyPropertyNotesToDetailPayload(
  body: Record<string, unknown>,
  notes: string,
): void {
  const value = notes.trim();
  // Blank notes: omit the key so a save that did not touch notes cannot wipe Hub.
  if (!value) {
    delete body.propertyDetails;
    delete body.propertyNotes;
    delete body.property_detail;
    return;
  }
  body.propertyDetails = value;
  body.propertyNotes = value;
  body.property_detail = value;
}

const PROPERTY_NOTE_JSON_KEYS = [
  "propertyNotes",
  "property_notes",
  "property_detail",
  "propertyDetails",
  "property_details",
  "notes",
  "note",
  "message",
  "comments",
  "comment",
  "remarks",
];

function notesFromPropertyDetailsRecord(record: Record<string, unknown>): string {
  for (const key of PROPERTY_NOTE_JSON_KEYS) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  for (const [key, value] of Object.entries(record)) {
    if (!/note/i.test(key)) continue;
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

/**
 * Read notes from `property_details`: plain text, a JSON object, a JSON string,
 * or a double-encoded JSON string. Empty when a JSON blob has no notes field.
 */
export function readPropertyNotesFromRawPropertyDetails(raw: unknown): string {
  if (raw && typeof raw === "object" && !Array.isArray(raw)) {
    return notesFromPropertyDetailsRecord(raw as Record<string, unknown>);
  }
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (!trimmed.startsWith("{") && !trimmed.startsWith("\"")) return trimmed;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (typeof parsed === "string") return readPropertyNotesFromRawPropertyDetails(parsed);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return notesFromPropertyDetailsRecord(parsed as Record<string, unknown>);
    }
    return "";
  } catch {
    return trimmed.startsWith("{") ? trimmed : "";
  }
}

/** Apply walk-in lead fields on PUT body. */
export function applyWalkinLeadFieldsToDetailPayload(
  body: Record<string, unknown>,
  opts: {
    configuration?: string;
    propertyNotes?: string;
    propertyName?: string;
  },
): void {
  if (opts.configuration !== undefined) {
    const cfg = canonicalBhkConfiguration(opts.configuration);
    body.propertyType = cfg;
    body.property_type = cfg;
    body.configuration = cfg;
  }
  if (opts.propertyNotes !== undefined) {
    const notes = opts.propertyNotes.trim();
    if (!notes) {
      delete body.propertyDetails;
      delete body.propertyNotes;
      delete body.property_detail;
    } else {
      body.propertyDetails = notes;
      body.propertyNotes = notes;
    }
  }
  if (opts.propertyName !== undefined) {
    const name = opts.propertyName.trim();
    body.propertyName = name;
    body.property_name = name;
    body.propertyLocation = name;
  }
}
