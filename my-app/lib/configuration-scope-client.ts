import type { CrmLeadType } from "@/lib/leads-filter";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";
import { readConfigurationScopeFrontendPrefs } from "@/lib/configuration-scope-frontend-prefs";

export type ScopeRoomUnit = {
  label: string;
  selected: boolean;
};

export type ScopeSelectedRoom = {
  id: string;
  roomName: string;
  iconLabel?: string;
  sortOrder?: number;
  units: ScopeRoomUnit[];
  /** Per-room false ceiling requirement — persisted with requirements PUT. */
  falseCeilingRequired: boolean;
  notes?: string;
};

export type ConfigurationScopeRequirements = {
  success?: boolean;
  leadId?: string;
  leadIdentifier?: string;
  leadType?: string;
  availableRoomCatalog: string[];
  selectedRooms: ScopeSelectedRoom[];
  miscAddOns: string[];
  kitchenLayout: string | null;
  materialFinish: string | null;
  familyContactName: string | null;
  familyContactRelationship: string | null;
  familyContactPhone: string | null;
  propertyName: string | null;
  bookingType: string | null;
  projectUnderstanding: string | null;
  designStylePreference: string | null;
  expectedTimeline: string | null;
  internalExecutiveNotes: string | null;
  salesRiskNotes: string | null;
  designHandoffNotes: string | null;
  version: number;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

export const TIMELINE_EXPECTATION_OPTIONS = [
  { value: "45 Days (Express)", label: "45 Days (Express)" },
  { value: "90 Days (Standard)", label: "90 Days (Standard)" },
] as const;

const PROJECT_UNDERSTANDING_SEP = "\n---\n";

/**
 * Split Hub `projectUnderstanding` for §1 UI.
 * Property name lives in `propertyName`; without a separator the whole string is family details.
 * Legacy rows may still use `property\\n---\\nfamily`.
 */
export function splitProjectUnderstanding(value: string | null | undefined): {
  propertyNameSite: string;
  familySizeDetails: string;
} {
  const raw = (value ?? "").trim();
  if (!raw) return { propertyNameSite: "", familySizeDetails: "" };
  const idx = raw.indexOf(PROJECT_UNDERSTANDING_SEP);
  if (idx === -1) return { propertyNameSite: "", familySizeDetails: raw };
  return {
    propertyNameSite: raw.slice(0, idx).trim(),
    familySizeDetails: raw.slice(idx + PROJECT_UNDERSTANDING_SEP.length).trim(),
  };
}

/** Join §1 property + family inputs for Hub `projectUnderstanding`. */
export function joinProjectUnderstanding(
  propertyNameSite: string,
  familySizeDetails: string,
): string | null {
  const property = propertyNameSite.trim();
  const family = familySizeDetails.trim();
  if (!property && !family) return null;
  if (!family) return property || null;
  if (!property) return family;
  return `${property}${PROJECT_UNDERSTANDING_SEP}${family}`;
}

/** Prefer dedicated `propertyName`, fall back to legacy projectUnderstanding head. */
export function resolvePropertyNameSite(
  propertyName: string | null | undefined,
  projectUnderstanding: string | null | undefined,
): string {
  const fromField = (propertyName ?? "").trim();
  if (fromField) return fromField;
  return splitProjectUnderstanding(projectUnderstanding).propertyNameSite;
}

export function resolveFamilySizeDetails(
  projectUnderstanding: string | null | undefined,
): string {
  return splitProjectUnderstanding(projectUnderstanding).familySizeDetails;
}

/**
 * Keep `propertyName` and legacy `projectUnderstanding` in sync so Meeting Scheduled
 * validation and reloads do not see empty property after save.
 */
export function withCoherentPropertyNameFields(
  req: ConfigurationScopeRequirements,
): ConfigurationScopeRequirements {
  const property = resolvePropertyNameSite(req.propertyName, req.projectUnderstanding);
  const family = resolveFamilySizeDetails(req.projectUnderstanding);
  return {
    ...req,
    propertyName: property || null,
    projectUnderstanding: joinProjectUnderstanding(property, family),
  };
}

function preferSentNullable(
  sent: string | null | undefined,
  fromHub: string | null | undefined,
): string | null {
  const s = (sent ?? "").trim();
  if (s) return s;
  const h = (fromHub ?? "").trim();
  return h || null;
}

export type ConfigurationScopeReference = {
  id: string;
  fileName?: string;
  originalFileName?: string;
  mimeType?: string;
  sizeBytes?: number;
  s3Key?: string;
  viewUrl?: string;
  thumbnailUrl?: string;
  uploadedAt?: string;
  uploadedBy?: string;
};

export type ConfigurationScopeReferences = {
  success?: boolean;
  leadId?: string;
  leadType?: string;
  aestheticNotes?: string;
  references: ConfigurationScopeReference[];
  updatedAt?: string | null;
};

export const REFERENCE_ACCEPT =
  "image/jpeg,image/png,application/pdf,.jpg,.jpeg,.png,.pdf";
export const REFERENCE_MAX_BYTES = 10 * 1024 * 1024;
export const REFERENCE_MAX_FILES = 20;

const DEFAULT_MISC_ADD_ONS = [
  "Painting",
  "Granite",
  "Kitchen Tile",
  "Wallpaper",
  "Appliance",
  "Wooden Flooring",
];

export const DEFAULT_ROOM_CATALOG = ["Living Room", "Modular Kitchen"] as const;

/** Legacy catalog entries — hidden from Available Rooms (custom add still allowed). */
const HIDDEN_CATALOG_ROOMS = new Set(
  ["Foyer", "Master Bedroom", "Guest Bedroom"].map((name) => name.toLowerCase()),
);

function filterHiddenCatalogRooms(catalog: string[]): string[] {
  return catalog.filter(
    (name) => !HIDDEN_CATALOG_ROOMS.has(name.trim().toLowerCase()),
  );
}

/** Pre-selected on first open when nothing is saved yet. */
export const DEFAULT_SELECTED_ROOM_NAMES = ["Modular Kitchen"] as const;

const DEFAULT_UNIT_BY_ROOM: Record<string, string> = {
  "living room": "TV Unit",
  "modular kitchen": "Base Units",
};

function defaultUnitsForRoom(roomName: string): ScopeRoomUnit[] {
  const key = roomName.trim().toLowerCase();
  const label = DEFAULT_UNIT_BY_ROOM[key] ?? "Unit";
  return [{ label, selected: true }];
}

export function createDefaultSelectedRoom(
  roomName: string,
  sortOrder: number,
): ScopeSelectedRoom {
  return {
    id: `room-${roomName.toLowerCase().replace(/\s+/g, "-")}-${sortOrder}`,
    roomName,
    iconLabel: defaultRoomIcon(roomName),
    sortOrder,
    units: defaultUnitsForRoom(roomName),
    falseCeilingRequired: false,
    notes: "",
  };
}

export function buildDefaultSelectedRooms(): ScopeSelectedRoom[] {
  return DEFAULT_SELECTED_ROOM_NAMES.map((name, index) =>
    createDefaultSelectedRoom(name, index),
  );
}

/** Client fallback when Hub has no row yet or GET fails. */
export function createDefaultRequirements(): ConfigurationScopeRequirements {
  return {
    availableRoomCatalog: [...DEFAULT_ROOM_CATALOG],
    selectedRooms: buildDefaultSelectedRooms(),
    miscAddOns: [],
    kitchenLayout: null,
    materialFinish: null,
    familyContactName: null,
    familyContactRelationship: null,
    familyContactPhone: null,
    propertyName: null,
    bookingType: null,
    projectUnderstanding: null,
    designStylePreference: null,
    expectedTimeline: null,
    internalExecutiveNotes: null,
    salesRiskNotes: null,
    designHandoffNotes: null,
    version: 0,
    updatedAt: null,
    updatedBy: null,
  };
}

function readRequirementsVersion(value: unknown): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function readNullableString(
  data: Record<string, unknown>,
  camel: string,
  snake: string,
): string | null {
  const camelVal = data[camel];
  if (typeof camelVal === "string") return camelVal;
  const snakeVal = data[snake];
  if (typeof snakeVal === "string") return snakeVal;
  return null;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => {
      if (typeof v === "string") return v.trim();
      if (v && typeof v === "object") {
        const row = v as Record<string, unknown>;
        const label = row.label ?? row.name ?? row.value;
        return typeof label === "string" ? label.trim() : "";
      }
      return "";
    })
    .filter(Boolean);
}

export function normalizeStringList(value: unknown): string[] {
  return readStringArray(value);
}

export function normalizeMiscAddOns(value: unknown): string[] {
  return normalizeStringList(value);
}

function asSelectedRooms(value: unknown): ScopeSelectedRoom[] {
  return Array.isArray(value) ? (value as ScopeSelectedRoom[]) : [];
}

function readFalseCeilingRequired(item: Record<string, unknown>): boolean {
  if ("falseCeilingRequired" in item) return Boolean(item.falseCeilingRequired);
  if ("false_ceiling_required" in item) return Boolean(item.false_ceiling_required);
  if ("falseCeiling" in item) return Boolean(item.falseCeiling);
  if ("false_ceiling" in item) return Boolean(item.false_ceiling);
  return false;
}

function normalizeRoomForPut(room: ScopeSelectedRoom): ScopeSelectedRoom {
  return {
    id: room.id,
    roomName: room.roomName,
    iconLabel: room.iconLabel,
    sortOrder: typeof room.sortOrder === "number" ? room.sortOrder : 0,
    units: (room.units ?? [])
      .map((unit) => ({
        label: String(unit.label ?? "").trim(),
        selected: unit.selected !== false,
      }))
      .filter((unit) => unit.label),
    // Always send an explicit boolean so Hub persists it with room data.
    falseCeilingRequired: Boolean(room.falseCeilingRequired),
    notes: typeof room.notes === "string" ? room.notes : "",
  };
}

function mergeSentRoomFlags(
  saved: ConfigurationScopeRequirements,
  sentRooms: ScopeSelectedRoom[],
): ConfigurationScopeRequirements {
  const rooms = asSelectedRooms(saved.selectedRooms);
  const byId = new Map(sentRooms.map((room) => [room.id, room]));
  const byName = new Map(
    sentRooms.map((room) => [room.roomName.trim().toLowerCase(), room]),
  );
  return {
    ...saved,
    selectedRooms: rooms.map((room) => {
      const sent =
        byId.get(room.id) ?? byName.get(room.roomName.trim().toLowerCase());
      if (!sent) {
        return {
          ...room,
          units: Array.isArray(room.units) ? room.units : [],
          falseCeilingRequired: Boolean(room.falseCeilingRequired),
        };
      }
      return {
        ...room,
        units: Array.isArray(room.units) ? room.units : [],
        falseCeilingRequired: Boolean(sent.falseCeilingRequired),
        notes: typeof sent.notes === "string" ? sent.notes : room.notes,
      };
    }),
  };
}

function normalizeSelectedRooms(value: unknown): ScopeSelectedRoom[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === "object")
    .map((item, index) => {
      const roomName = String(item.roomName ?? item.room_name ?? "").trim();
      const rawUnits = item.units;
      const units = Array.isArray(rawUnits)
        ? rawUnits
            .filter((u): u is Record<string, unknown> => Boolean(u) && typeof u === "object")
            .map((u) => ({
              label: String(u.label ?? "").trim(),
              selected: u.selected !== false,
            }))
            .filter((u) => u.label)
        : [];
      return {
        id: String(item.id ?? `room-${index}`),
        roomName,
        iconLabel:
          typeof item.iconLabel === "string"
            ? item.iconLabel
            : typeof item.icon_label === "string"
              ? item.icon_label
              : defaultRoomIcon(roomName),
        sortOrder: typeof item.sortOrder === "number" ? item.sortOrder : index,
        units,
        falseCeilingRequired: readFalseCeilingRequired(item),
        notes: typeof item.notes === "string" ? item.notes : "",
      };
    })
    .filter((room) => room.roomName);
}

function missingDefaultRooms(data: ConfigurationScopeRequirements): boolean {
  const selected = new Set(
    asSelectedRooms(data.selectedRooms).map((room) =>
      room.roomName.trim().toLowerCase(),
    ),
  );
  return DEFAULT_SELECTED_ROOM_NAMES.some(
    (name) => !selected.has(name.toLowerCase()),
  );
}

/** Add Modular Kitchen when absent (e.g. partial version-0 row). */
export function ensureDefaultSelectedRooms(
  selectedRooms: ScopeSelectedRoom[],
): { rooms: ScopeSelectedRoom[]; changed: boolean } {
  const byKey = new Map(
    selectedRooms.map((room) => [room.roomName.trim().toLowerCase(), room]),
  );
  let changed = false;

  DEFAULT_SELECTED_ROOM_NAMES.forEach((name, index) => {
    const key = name.toLowerCase();
    if (!byKey.has(key)) {
      byKey.set(key, createDefaultSelectedRoom(name, index));
      changed = true;
    }
  });

  if (!changed) {
    return { rooms: selectedRooms, changed: false };
  }

  const rooms: ScopeSelectedRoom[] = DEFAULT_SELECTED_ROOM_NAMES.map((name, index) => {
    const key = name.toLowerCase();
    return { ...byKey.get(key)!, sortOrder: index };
  });

  for (const room of selectedRooms) {
    const key = room.roomName.trim().toLowerCase();
    if (!DEFAULT_SELECTED_ROOM_NAMES.some((name) => name.toLowerCase() === key)) {
      rooms.push(room);
    }
  }

  return { rooms, changed: true };
}

export function isFreshRequirementScope(
  data: ConfigurationScopeRequirements,
): boolean {
  return (
    (data.version ?? 0) === 0 &&
    asSelectedRooms(data.selectedRooms).length === 0 &&
    !data.updatedAt
  );
}

/** Ensure catalog on first open; never re-add rooms the user removed. */
export function mergeRequirementDefaults(
  data: ConfigurationScopeRequirements,
): { requirements: ConfigurationScopeRequirements; needsPersist: boolean } {
  const catalogSource = normalizeStringList(data.availableRoomCatalog);
  const catalog = filterHiddenCatalogRooms(
    catalogSource.length > 0
      ? catalogSource
      : isFreshRequirementScope(data)
        ? [...DEFAULT_ROOM_CATALOG]
        : [],
  );

  let selectedRooms = asSelectedRooms(data.selectedRooms);
  let needsPersist = false;

  if (isFreshRequirementScope(data)) {
    selectedRooms = buildDefaultSelectedRooms();
    needsPersist = true;
  }

  // Normalize default rooms to exactly one starter unit when they had none.
  selectedRooms = selectedRooms.map((room) => {
    const key = room.roomName.trim().toLowerCase();
    const isDefault = DEFAULT_SELECTED_ROOM_NAMES.some((name) => name.toLowerCase() === key);
    const units = Array.isArray(room.units) ? room.units : [];
    const withFlag = {
      ...room,
      units,
      falseCeilingRequired: Boolean(room.falseCeilingRequired),
    };
    if (!isDefault || withFlag.units.length > 0) return withFlag;
    return { ...withFlag, units: defaultUnitsForRoom(room.roomName) };
  });

  return {
    requirements: {
      ...data,
      availableRoomCatalog: catalog,
      selectedRooms,
      miscAddOns: normalizeMiscAddOns(data.miscAddOns),
    },
    needsPersist,
  };
}

export function toPutRequirementsBody(
  req: ConfigurationScopeRequirements,
  extra?: { configuration?: string | null },
): PutConfigurationScopeRequirementsBody {
  const coherent = withCoherentPropertyNameFields(req);
  const configuration = (extra?.configuration ?? "").trim();
  return {
    version: coherent.version,
    availableRoomCatalog: Array.isArray(coherent.availableRoomCatalog)
      ? coherent.availableRoomCatalog.map((x) => String(x).trim()).filter(Boolean)
      : [],
    selectedRooms: (Array.isArray(coherent.selectedRooms) ? coherent.selectedRooms : []).map(
      normalizeRoomForPut,
    ),
    // Always send a clean string[] so Hub stores add-ons with the same requirements API.
    miscAddOns: normalizeMiscAddOns(coherent.miscAddOns),
    kitchenLayout: coherent.kitchenLayout,
    materialFinish: coherent.materialFinish,
    familyContactName: coherent.familyContactName,
    familyContactRelationship: coherent.familyContactRelationship,
    familyContactPhone: coherent.familyContactPhone,
    propertyName: coherent.propertyName,
    bookingType: coherent.bookingType,
    ...(configuration ? { configuration } : {}),
    projectUnderstanding: coherent.projectUnderstanding,
    designStylePreference: coherent.designStylePreference,
    expectedTimeline: coherent.expectedTimeline,
    internalExecutiveNotes: coherent.internalExecutiveNotes,
    salesRiskNotes: coherent.salesRiskNotes,
    designHandoffNotes: coherent.designHandoffNotes,
  };
}

export type PutConfigurationScopeRequirementsBody = {
  version: number;
  availableRoomCatalog: string[];
  selectedRooms: ScopeSelectedRoom[];
  miscAddOns: string[];
  kitchenLayout: string | null;
  materialFinish: string | null;
  familyContactName: string | null;
  familyContactRelationship: string | null;
  familyContactPhone: string | null;
  propertyName: string | null;
  bookingType: string | null;
  /** BHK on the lead row. Sent only when set so Hub can copy it like bookingType. */
  configuration?: string | null;
  projectUnderstanding: string | null;
  designStylePreference: string | null;
  expectedTimeline: string | null;
  internalExecutiveNotes: string | null;
  salesRiskNotes: string | null;
  designHandoffNotes: string | null;
};

function requirementsPath(leadType: CrmLeadType, id: string): string {
  return `/api/crm/lead/${leadType}/${id}/configuration-scope/requirements`;
}

function referencesPath(leadType: CrmLeadType, id: string): string {
  return `/api/crm/lead/${leadType}/${id}/configuration-scope/references`;
}

export function configurationScopeReferenceContentProxyPath(
  leadType: CrmLeadType,
  id: string,
  referenceId: string,
): string {
  return `/api/crm/lead/${leadType}/${id}/configuration-scope/references/${encodeURIComponent(referenceId)}/content`;
}

/** Map Hub `viewUrl` → authenticated BFF proxy path for browser fetch. */
export function referenceViewUrlToProxy(
  viewUrl: string | undefined,
  leadType: CrmLeadType,
  id: string,
  referenceId: string,
): string {
  const trimmed = (viewUrl ?? "").trim();
  if (trimmed.startsWith("/api/crm/")) return trimmed;
  const match = trimmed.match(
    /\/configuration-scope\/references\/([^/]+)\/content\/?$/i,
  );
  if (match?.[1]) {
    return configurationScopeReferenceContentProxyPath(leadType, id, match[1]);
  }
  return configurationScopeReferenceContentProxyPath(leadType, id, referenceId);
}

export function referenceDisplayName(ref: ConfigurationScopeReference): string {
  return (
    ref.originalFileName?.trim() ||
    ref.fileName?.trim() ||
    ref.id
  );
}

export function validateReferenceFile(file: File): string | null {
  const name = file.name.toLowerCase();
  const allowed =
    name.endsWith(".jpg") ||
    name.endsWith(".jpeg") ||
    name.endsWith(".png") ||
    name.endsWith(".pdf") ||
    file.type === "image/jpeg" ||
    file.type === "image/png" ||
    file.type === "application/pdf";
  if (!allowed) {
    return "Only JPG, PNG, and PDF files are allowed.";
  }
  if (file.size > REFERENCE_MAX_BYTES) {
    return "File must be 10 MB or smaller.";
  }
  return null;
}

function parseApiError(data: Record<string, unknown>, fallback: string): string {
  const msg =
    (typeof data.userMessage === "string" && data.userMessage.trim()) ||
    (typeof data.error === "string" && data.error.trim()) ||
    (typeof data.message === "string" && data.message.trim()) ||
    "";
  return msg || fallback;
}

async function readJson<T extends Record<string, unknown>>(
  res: Response,
  fallback: string,
): Promise<T> {
  let data: T = {} as T;
  try {
    data = (await res.json()) as T;
  } catch {
    data = {} as T;
  }
  if (!res.ok) {
    throw new Error(parseApiError(data, fallback));
  }
  if (data.success === false) {
    throw new Error(parseApiError(data, fallback));
  }
  return data;
}

function normalizeRequirements(
  data: Record<string, unknown>,
): ConfigurationScopeRequirements {
  const catalogFromCamel = readStringArray(data.availableRoomCatalog);
  const catalog =
    catalogFromCamel.length > 0
      ? catalogFromCamel
      : readStringArray(data.available_room_catalog);
  const selectedRaw = data.selectedRooms ?? data.selected_rooms;

  return {
    success: data.success === true,
    leadId: typeof data.leadId === "string" ? data.leadId : undefined,
    leadIdentifier:
      typeof data.leadIdentifier === "string" ? data.leadIdentifier : undefined,
    leadType: typeof data.leadType === "string" ? data.leadType : undefined,
    availableRoomCatalog: catalog,
    selectedRooms: normalizeSelectedRooms(selectedRaw),
    miscAddOns: normalizeMiscAddOns(
      (data.miscAddOns ?? data.misc_addons ?? data.miscAddons) as unknown,
    ),
    kitchenLayout:
      typeof data.kitchenLayout === "string"
        ? data.kitchenLayout
        : typeof data.kitchen_layout === "string"
          ? data.kitchen_layout
          : null,
    materialFinish:
      typeof data.materialFinish === "string"
        ? data.materialFinish
        : typeof data.material_finish === "string"
          ? data.material_finish
          : null,
    familyContactName: readNullableString(data, "familyContactName", "family_contact_name"),
    familyContactRelationship:
      readNullableString(data, "familyContactRelationship", "family_contact_relationship") ??
      readNullableString(data, "familyContactRole", "family_contact_role") ??
      readNullableString(data, "relationship", "relation"),
    familyContactPhone: readNullableString(data, "familyContactPhone", "family_contact_phone"),
    propertyName: readNullableString(data, "propertyName", "property_name"),
    bookingType: readNullableString(data, "bookingType", "booking_type"),
    projectUnderstanding: readNullableString(
      data,
      "projectUnderstanding",
      "project_understanding",
    ),
    designStylePreference: readNullableString(
      data,
      "designStylePreference",
      "design_style_preference",
    ),
    expectedTimeline: readNullableString(data, "expectedTimeline", "expected_timeline"),
    internalExecutiveNotes: readNullableString(
      data,
      "internalExecutiveNotes",
      "internal_executive_notes",
    ),
    salesRiskNotes: readNullableString(data, "salesRiskNotes", "sales_risk_notes"),
    designHandoffNotes: readNullableString(data, "designHandoffNotes", "design_handoff_notes"),
    version: readRequirementsVersion(data.version),
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
    updatedBy: typeof data.updatedBy === "string" ? data.updatedBy : null,
  };
}

function normalizeReferences(
  data: Record<string, unknown>,
): ConfigurationScopeReferences {
  return {
    success: data.success === true,
    leadId: typeof data.leadId === "string" ? data.leadId : undefined,
    leadType: typeof data.leadType === "string" ? data.leadType : undefined,
    aestheticNotes:
      typeof data.aestheticNotes === "string" ? data.aestheticNotes : "",
    references: Array.isArray(data.references)
      ? (data.references as ConfigurationScopeReference[])
      : [],
    updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : null,
  };
}

export function miscAddOnOptions(
  catalog: string[] | null | undefined,
  selected: string[] | null | undefined,
): string[] {
  const safeCatalog = normalizeMiscAddOns(catalog);
  const safeSelected = normalizeMiscAddOns(selected);
  const merged = new Set([...DEFAULT_MISC_ADD_ONS, ...safeCatalog, ...safeSelected]);
  return Array.from(merged);
}

export function defaultRoomIcon(roomName: string): string {
  const lower = roomName.toLowerCase();
  if (lower.includes("kitchen")) return "B";
  if (lower.includes("living")) return "🛋";
  if (lower.includes("bedroom") || lower.includes("master")) return "🛏";
  if (lower.includes("foyer")) return "🚪";
  return roomName.trim().charAt(0).toUpperCase() || "R";
}

/** Hub may not return relationship until column is deployed — fall back to local prefs. */
export function hydrateFamilyContactRelationship(
  requirements: ConfigurationScopeRequirements,
  leadType: string,
  leadId: string,
): ConfigurationScopeRequirements {
  const fromApi = requirements.familyContactRelationship?.trim();
  if (fromApi) return requirements;
  const fromPrefs = readConfigurationScopeFrontendPrefs(
    leadType,
    leadId,
  ).familyContactRelationship?.trim();
  if (!fromPrefs) return requirements;
  return { ...requirements, familyContactRelationship: fromPrefs };
}

const REQUIREMENTS_CACHE_MS = 5000;
const requirementsCache = new Map<string, { at: number; value: ConfigurationScopeRequirements }>();
const requirementsInflight = new Map<string, Promise<ConfigurationScopeRequirements>>();
const requirementsGeneration = new Map<string, number>();

function requirementsCacheKey(leadType: CrmLeadType, id: string): string {
  return `${leadType}:${id.trim()}`;
}

function rememberRequirements(
  leadType: CrmLeadType,
  id: string,
  value: ConfigurationScopeRequirements,
): void {
  requirementsCache.set(requirementsCacheKey(leadType, id), { at: Date.now(), value });
}

export function invalidateConfigurationScopeRequirementsCache(
  leadType: CrmLeadType,
  id: string,
): void {
  const key = requirementsCacheKey(leadType, id);
  requirementsCache.delete(key);
  requirementsInflight.delete(key);
  requirementsGeneration.set(key, (requirementsGeneration.get(key) ?? 0) + 1);
}

async function fetchConfigurationScopeRequirements(
  leadType: CrmLeadType,
  id: string,
): Promise<ConfigurationScopeRequirements> {
  const res = await fetch(requirementsPath(leadType, id), {
    credentials: "include",
    headers: getCrmAuthHeaders(),
    cache: "no-store",
  });

  if (res.status === 404) {
    return createDefaultRequirements();
  }

  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }

  if (!res.ok) {
    if (res.status >= 500) {
      throw new Error(parseApiError(data, "Unable to load requirement scope."));
    }
    return mergeRequirementDefaults(createDefaultRequirements()).requirements;
  }

  if (data.success === false) {
    return mergeRequirementDefaults(createDefaultRequirements()).requirements;
  }

  return withCoherentPropertyNameFields(
    hydrateFamilyContactRelationship(normalizeRequirements(data), leadType, id),
  );
}

export async function getConfigurationScopeRequirements(
  leadType: CrmLeadType,
  id: string,
  options?: { fresh?: boolean },
): Promise<ConfigurationScopeRequirements> {
  const key = requirementsCacheKey(leadType, id);
  if (!options?.fresh) {
    const cached = requirementsCache.get(key);
    if (cached && Date.now() - cached.at < REQUIREMENTS_CACHE_MS) {
      return cached.value;
    }
    const pending = requirementsInflight.get(key);
    if (pending) return pending;
  }

  const generation = requirementsGeneration.get(key) ?? 0;
  const request = fetchConfigurationScopeRequirements(leadType, id)
    .then((value) => {
      if ((requirementsGeneration.get(key) ?? 0) === generation) {
        rememberRequirements(leadType, id, value);
      }
      return value;
    })
    .finally(() => {
      if (requirementsInflight.get(key) === request) {
        requirementsInflight.delete(key);
      }
    });
  if (!options?.fresh) requirementsInflight.set(key, request);
  return request;
}

export async function putConfigurationScopeRequirements(
  leadType: CrmLeadType,
  id: string,
  body: PutConfigurationScopeRequirementsBody,
): Promise<ConfigurationScopeRequirements> {
  invalidateConfigurationScopeRequirementsCache(leadType, id);
  const res = await fetch(requirementsPath(leadType, id), {
    method: "PUT",
    credentials: "include",
    headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify(body),
    cache: "no-store",
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    data = {};
  }
  if (!res.ok) {
    const fallback =
      res.status === 409
        ? "Requirement scope was updated elsewhere. Refresh and retry."
        : "Unable to save requirement scope.";
    const err = new Error(parseApiError(data, fallback)) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  if (data.success === false) {
    const err = new Error(
      parseApiError(data, "Unable to save requirement scope."),
    ) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  const normalized = hydrateFamilyContactRelationship(
    mergeRequirementDefaults(normalizeRequirements(data)).requirements,
    leadType,
    id,
  );
  // Prefer values we just sent — Hub sometimes omits miscAddOns / falseCeilingRequired /
  // propertyName (and related §1 fields).
  let saved = withCoherentPropertyNameFields({
    ...mergeSentRoomFlags(normalized, body.selectedRooms),
    miscAddOns: normalizeMiscAddOns(body.miscAddOns),
    propertyName: preferSentNullable(body.propertyName, normalized.propertyName),
    bookingType: preferSentNullable(body.bookingType, normalized.bookingType),
    projectUnderstanding: preferSentNullable(
      body.projectUnderstanding,
      normalized.projectUnderstanding,
    ),
    expectedTimeline: preferSentNullable(
      body.expectedTimeline,
      normalized.expectedTimeline,
    ),
  });
  // Hub PUT currently echoes the version that was sent. The next save then 409s
  // unless we reload the incremented version from GET.
  if (saved.version <= body.version) {
    try {
      const fresh = await fetchConfigurationScopeRequirements(leadType, id);
      saved = {
        ...saved,
        version: Math.max(fresh.version, body.version + 1),
        updatedAt: fresh.updatedAt ?? saved.updatedAt,
        updatedBy: fresh.updatedBy ?? saved.updatedBy,
      };
    } catch {
      saved = { ...saved, version: body.version + 1 };
    }
  }
  rememberRequirements(leadType, id, saved);
  return saved;
}

export async function getConfigurationScopeReferences(
  leadType: CrmLeadType,
  id: string,
): Promise<ConfigurationScopeReferences> {
  const res = await fetch(referencesPath(leadType, id), {
    credentials: "include",
    headers: getCrmAuthHeaders(),
    cache: "no-store",
  });
  const data = await readJson<Record<string, unknown>>(
    res,
    "Unable to load references.",
  );
  return normalizeReferences(data);
}

export async function uploadConfigurationScopeReference(
  leadType: CrmLeadType,
  id: string,
  file: File,
): Promise<ConfigurationScopeReferences> {
  const validationError = validateReferenceFile(file);
  if (validationError) throw new Error(validationError);

  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(referencesPath(leadType, id), {
    method: "POST",
    credentials: "include",
    headers: getCrmAuthHeaders(),
    body: formData,
    cache: "no-store",
  });
  const data = await readJson<Record<string, unknown>>(
    res,
    "Unable to upload reference file.",
  );
  return normalizeReferences(data);
}

export async function deleteConfigurationScopeReference(
  leadType: CrmLeadType,
  id: string,
  referenceId: string,
): Promise<ConfigurationScopeReferences> {
  const res = await fetch(
    `${referencesPath(leadType, id)}/${encodeURIComponent(referenceId)}`,
    {
      method: "DELETE",
      credentials: "include",
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    },
  );
  const data = await readJson<Record<string, unknown>>(
    res,
    "Unable to delete reference file.",
  );
  return normalizeReferences(data);
}

export async function putConfigurationScopeAestheticNotes(
  leadType: CrmLeadType,
  id: string,
  aestheticNotes: string,
): Promise<ConfigurationScopeReferences> {
  const res = await fetch(referencesPath(leadType, id), {
    method: "PUT",
    credentials: "include",
    headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
    body: JSON.stringify({ aestheticNotes }),
    cache: "no-store",
  });
  const data = await readJson<Record<string, unknown>>(
    res,
    "Unable to save aesthetic notes.",
  );
  return normalizeReferences(data);
}

export async function fetchReferenceContentBlob(
  contentPath: string,
): Promise<{ blob: Blob; contentType: string }> {
  const res = await fetch(contentPath, {
    credentials: "include",
    headers: getCrmAuthHeaders(),
    cache: "no-store",
  });
  if (!res.ok) {
    let message = "Unable to load reference preview.";
    try {
      const data = (await res.json()) as Record<string, unknown>;
      message = parseApiError(data, message);
    } catch {
      // ignore
    }
    throw new Error(message);
  }
  const contentType =
    res.headers.get("Content-Type")?.split(";")[0]?.trim() ||
    "application/octet-stream";
  const blob = await res.blob();
  return { blob, contentType };
}
