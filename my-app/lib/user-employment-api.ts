import { getCrmAuthHeaders } from "@/lib/crm-client-auth";

type AnyJson = Record<string, unknown>;

export class UserEmploymentApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "UserEmploymentApiError";
    this.status = status;
  }
}

export function employmentErrorMessage(error: unknown): string {
  if (error instanceof UserEmploymentApiError) {
    if (error.status === 401) return "Log in again to continue.";
    if (error.status === 403) return "Only Super Admin can do this.";
    if (error.message.trim()) return error.message.trim();
  }
  return "Something went wrong. Try again.";
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/user-employment/${path}`, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as T & AnyJson;
  if (!res.ok || data.success === false) {
    const message = data.error ?? data.message ?? data.userMessage;
    const msg = typeof message === "string" && message.trim() ? message.trim() : `HTTP ${res.status}`;
    throw new UserEmploymentApiError(msg, res.status || 400);
  }
  return data;
}

function asRecord(value: unknown): AnyJson | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as AnyJson) : null;
}

function readString(source: AnyJson, ...keys: string[]): string {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
  }
  return "";
}

function readNumber(source: AnyJson, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function readBool(source: AnyJson, ...keys: string[]): boolean {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "boolean") return value;
    if (value === "true" || value === 1) return true;
    if (value === "false" || value === 0) return false;
  }
  return false;
}

function readStringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item)).filter((item) => item.trim().length > 0);
}

export type EmploymentStatus = "CURRENT" | "NOTICE" | "INACTIVE" | "SUSPENDED" | "EXITED" | "";
export type PendingAction = "NONE" | "EXIT" | "SUSPEND" | "REOPEN" | "";
export type ExitKind = "LEFT" | "SUSPENDED" | "";

export type EmploymentUser = {
  id: number;
  fullName: string;
  username: string;
  role: string;
  managerId: number | null;
  employmentStatus: EmploymentStatus;
  pendingAction: PendingAction;
  pendingNote: string;
  noticeStartedOn: string;
  noticeEndsOn: string;
  noticeCancelledOn: string;
  noticeAllowNewLeads: boolean;
  noticeLoginAllowed: boolean;
  exitLoginAllowed: boolean;
  loginBlocked: boolean;
  active: boolean;
  onLeave: boolean;
  inactiveReason: string;
  inactiveStartedOn: string;
  inactiveEndsOn: string;
  inactiveDayCount: number | null;
  inactiveAuto: boolean | null;
  exitKind: ExitKind;
  noticeDayCount: number | null;
  noticeCountSundays: boolean | null;
};

export type EmploymentAccess = {
  canOpenPanel: boolean;
  canMake: boolean;
  canApprove: boolean;
  makerRoles: string[];
  approverRoles: string[];
  noticeDefaultDays: number;
  noticeCountSundaysDefault: boolean;
};

export type BoardColumn = {
  title: string;
  count: number;
  users: EmploymentUser[];
};

export type EmploymentBoard = {
  current: BoardColumn;
  notice: BoardColumn;
  inactive: BoardColumn;
  exited: BoardColumn;
  pending: BoardColumn;
};

export type LeadBucket = {
  count: number;
  leadKeys: string[];
};

export type MilestoneRow = {
  milestone: string;
  won: LeadBucket;
  lost: LeadBucket;
  hold: LeadBucket;
};

export type EmploymentLeads = {
  active: LeadBucket;
  hold: LeadBucket;
  lost: LeadBucket;
  closed: LeadBucket;
  noMilestone: LeadBucket;
  milestones: MilestoneRow[];
  bookingOrTokenCount: number;
  mandatoryCount: number;
};

export type PersonDetail = {
  user: EmploymentUser;
  team: EmploymentUser[];
  teamCount: number;
  leads: EmploymentLeads;
};

export type HistoryFilter = {
  id: string;
  label: string;
  count: number;
};

export type HistoryItem = {
  id: number;
  category: string;
  title: string;
  why: string;
  actorName: string;
  subjectName: string;
  subjectUserId: number | null;
  at: string;
};

export type HistoryPage = {
  filters: HistoryFilter[];
  items: HistoryItem[];
};

export type NoticeAlert = {
  id: number;
  fullName: string;
  noticeEndsOn: string;
  inactiveEndsOn: string;
  inactiveDayCount: number | null;
  inactiveAuto: boolean;
  alertKind: string;
  daysAfterEnd: number;
  message: string;
};

export type EmploymentAlerts = {
  showPopup: boolean;
  noticeEndedToday: NoticeAlert[];
  noticeOverdueNotExited: NoticeAlert[];
  inactiveEndedToday: NoticeAlert[];
  inactiveOverdueStillInactive: NoticeAlert[];
};

export type TransferRecipient = {
  userId: number;
  percent?: number;
  count?: number;
};

export type LeadTransfer = {
  leadKeys: string[];
  mode: "AUTO" | "MANUAL";
  recipients: TransferRecipient[];
};

const STATUS_VALUES = new Set(["CURRENT", "NOTICE", "INACTIVE", "SUSPENDED", "EXITED"]);
const PENDING_VALUES = new Set(["NONE", "EXIT", "SUSPEND", "REOPEN"]);

function parseUser(value: unknown): EmploymentUser | null {
  const source = asRecord(value);
  if (!source) return null;
  const id = readNumber(source, "id", "userId", "user_id");
  if (id == null) return null;
  const statusRaw = readString(source, "employmentStatus", "employment_status").toUpperCase();
  const pendingRaw = readString(source, "pendingAction", "pending_action", "pendingEmploymentAction").toUpperCase();
  const exitRaw = readString(source, "exitKind", "exit_kind").toUpperCase();
  const noticeCount = readNumber(source, "noticeCountSundays", "notice_count_sundays");
  return {
    id,
    fullName: readString(source, "fullName", "full_name", "name") || "Unnamed",
    username: readString(source, "username", "userName"),
    role: readString(source, "role"),
    managerId: readNumber(source, "managerId", "manager_id"),
    employmentStatus: STATUS_VALUES.has(statusRaw) ? (statusRaw as EmploymentStatus) : "",
    pendingAction: PENDING_VALUES.has(pendingRaw) ? (pendingRaw as PendingAction) : pendingRaw ? "NONE" : "NONE",
    pendingNote: readString(source, "pendingNote", "pending_note"),
    noticeStartedOn: readString(source, "noticeStartedOn", "notice_started_on"),
    noticeEndsOn: readString(source, "noticeEndsOn", "notice_ends_on"),
    noticeCancelledOn: readString(source, "noticeCancelledOn", "notice_cancelled_on"),
    noticeAllowNewLeads: readBool(source, "noticeAllowNewLeads", "notice_allow_new_leads"),
    noticeLoginAllowed: readBool(source, "noticeLoginAllowed", "notice_login_allowed"),
    exitLoginAllowed: readBool(source, "exitLoginAllowed", "exit_login_allowed"),
    loginBlocked: readBool(source, "loginBlocked", "login_blocked"),
    active: !(
      statusRaw === "INACTIVE"
      || source.active === false
      || source.isActive === false
    ),
    onLeave: false,
    inactiveReason: readString(source, "inactiveReason", "inactive_reason"),
    inactiveStartedOn: readString(source, "inactiveStartedOn", "inactive_started_on"),
    inactiveEndsOn: readString(source, "inactiveEndsOn", "inactive_ends_on"),
    inactiveDayCount: readNumber(source, "inactiveDayCount", "inactive_day_count"),
    inactiveAuto: source.inactiveAuto == null && source.inactive_auto == null
      ? null
      : readBool(source, "inactiveAuto", "inactive_auto"),
    exitKind: exitRaw === "LEFT" || exitRaw === "SUSPENDED" ? exitRaw : "",
    noticeDayCount: readNumber(source, "noticeDayCount", "notice_day_count"),
    noticeCountSundays: source.noticeCountSundays == null && source.notice_count_sundays == null
      ? null
      : noticeCount != null
        ? noticeCount !== 0
        : readBool(source, "noticeCountSundays", "notice_count_sundays"),
  };
}

function parseUsers(value: unknown): EmploymentUser[] {
  if (!Array.isArray(value)) return [];
  return value.map(parseUser).filter((user): user is EmploymentUser => user != null);
}

function emptyColumn(title: string): BoardColumn {
  return { title, count: 0, users: [] };
}

function parseColumn(value: unknown, title: string): BoardColumn {
  const source = asRecord(value);
  if (!source) return emptyColumn(title);
  const users = parseUsers(source.users ?? source.items);
  const count = readNumber(source, "count") ?? users.length;
  return {
    title: readString(source, "title") || title,
    count,
    users,
  };
}

function parseBucket(value: unknown): LeadBucket {
  if (Array.isArray(value)) {
    const leadKeys = value.map((item) => {
      if (typeof item === "string") return item.trim();
      const record = asRecord(item);
      if (!record) return "";
      return readString(record, "leadKey", "lead_key", "key");
    }).filter(Boolean);
    return { count: leadKeys.length, leadKeys };
  }
  const source = asRecord(value);
  if (!source) return { count: 0, leadKeys: [] };
  const leadKeys = parseBucket(source.leadKeys ?? source.lead_keys ?? source.keys).leadKeys;
  return {
    count: readNumber(source, "count") ?? leadKeys.length,
    leadKeys,
  };
}

function parseLeads(value: unknown): EmploymentLeads {
  const source = asRecord(value) ?? {};
  const active = parseBucket(source.active);
  const hold = parseBucket(source.hold);
  const lost = parseBucket(source.lost);
  const closed = parseBucket(source.closed);
  const noMilestone = parseBucket(source.noMilestone ?? source.no_milestone);
  const milestones = Array.isArray(source.milestones)
    ? source.milestones.map((item) => {
        const row = asRecord(item);
        if (!row) return null;
        return {
          milestone: readString(row, "milestone", "name") || "Milestone",
          won: parseBucket(row.won),
          lost: parseBucket(row.lost),
          hold: parseBucket(row.hold),
        };
      }).filter((row): row is MilestoneRow => row != null)
    : [];
  const mandatoryFromKeys = new Set([...active.leadKeys, ...hold.leadKeys]).size;
  return {
    active,
    hold,
    lost,
    closed,
    noMilestone,
    milestones,
    bookingOrTokenCount: readNumber(source, "bookingOrTokenCount", "booking_or_token_count") ?? 0,
    mandatoryCount: readNumber(source, "mandatoryCount", "mandatory_count") ?? mandatoryFromKeys,
  };
}

function parseAlert(value: unknown): NoticeAlert | null {
  const source = asRecord(value);
  if (!source) return null;
  const id = readNumber(source, "id", "userId");
  if (id == null) return null;
  return {
    id,
    fullName: readString(source, "fullName", "full_name", "name") || "Someone",
    noticeEndsOn: readString(source, "noticeEndsOn", "notice_ends_on"),
    inactiveEndsOn: readString(source, "inactiveEndsOn", "inactive_ends_on"),
    inactiveDayCount: readNumber(source, "inactiveDayCount", "inactive_day_count"),
    inactiveAuto: readBool(source, "inactiveAuto", "inactive_auto"),
    alertKind: readString(source, "alertKind", "alert_kind"),
    daysAfterEnd: readNumber(source, "daysAfterEnd", "days_after_end") ?? 0,
    message: readString(source, "message"),
  };
}

function alertList(value: unknown): NoticeAlert[] {
  return Array.isArray(value)
    ? value.map(parseAlert).filter((item): item is NoticeAlert => item != null)
    : [];
}

const HISTORY_FILTERS: HistoryFilter[] = [
  { id: "ALL", label: "All", count: 0 },
  { id: "NOTICE", label: "Notice", count: 0 },
  { id: "LEAVE", label: "Leave", count: 0 },
  { id: "EXIT", label: "Exit", count: 0 },
  { id: "SUSPEND", label: "Suspend", count: 0 },
  { id: "HANDOVER", label: "Lead handover", count: 0 },
  { id: "TEAM", label: "Team", count: 0 },
  { id: "REOPEN", label: "Reopen", count: 0 },
];

function parseHistory(value: unknown): HistoryPage {
  const source = asRecord(value) ?? {};
  const items = Array.isArray(source.items)
    ? source.items.map((item) => {
        const row = asRecord(item);
        if (!row) return null;
        const note = readString(row, "note");
        const detail = readString(row, "detail");
        const why = readString(row, "why") || [note, detail].filter(Boolean).join(". ");
        return {
          id: readNumber(row, "id") ?? 0,
          category: readString(row, "category"),
          title: readString(row, "title") || "Update",
          why,
          actorName: readString(row, "actorName", "actor_name"),
          subjectName: readString(row, "subjectName", "subject_name"),
          subjectUserId: readNumber(row, "subjectUserId", "subject_user_id"),
          at: readString(row, "at", "createdAt", "created_at"),
        };
      }).filter((item): item is HistoryItem => item != null)
    : [];
  const filters = Array.isArray(source.filters)
    ? source.filters.map((item) => {
        const row = asRecord(item);
        if (!row) return null;
        const id = readString(row, "id");
        if (!id) return null;
        return {
          id,
          label: readString(row, "label") || id,
          count: readNumber(row, "count") ?? 0,
        };
      }).filter((item): item is HistoryFilter => item != null)
    : HISTORY_FILTERS.map((filter) => ({
        ...filter,
        count: filter.id === "ALL" ? items.length : items.filter((item) => item.category === filter.id).length,
      }));
  return { filters: filters.length > 0 ? filters : HISTORY_FILTERS, items };
}

export function employmentTrack(role: string): "sales" | "presales" | "design" | "other" {
  const normalized = role.toUpperCase();
  if (normalized.includes("PRESALES") || normalized.includes("PRE_SALES")) return "presales";
  if (normalized.includes("DESIGN")) return "design";
  if (normalized === "ADMIN" || normalized.includes("SALES")) return "sales";
  return "other";
}

export function isInactive(user: EmploymentUser): boolean {
  return user.employmentStatus === "INACTIVE" || !user.active;
}

export function canTakeLeads(user: EmploymentUser): boolean {
  if (user.loginBlocked || isInactive(user)) return false;
  if (user.employmentStatus === "EXITED" || user.employmentStatus === "SUSPENDED") return false;
  if (user.pendingAction === "SUSPEND") return false;
  if (user.employmentStatus === "CURRENT") return true;
  return user.employmentStatus === "NOTICE" && user.noticeAllowNewLeads;
}

export function isManagerRole(role: string): boolean {
  return role.toUpperCase().includes("MANAGER");
}

export function boardPeople(board: EmploymentBoard): EmploymentUser[] {
  const map = new Map<number, EmploymentUser>();
  for (const column of [board.current, board.notice, board.inactive, board.exited, board.pending]) {
    for (const user of column.users) map.set(user.id, user);
  }
  return [...map.values()];
}

export const userEmploymentApi = {
  access(): Promise<EmploymentAccess> {
    return call<AnyJson>("access").then((raw) => {
      const days = readNumber(raw, "noticeDefaultDays", "notice_default_days");
      return {
        canOpenPanel: readBool(raw, "canOpenPanel", "can_open_panel"),
        canMake: readBool(raw, "canMake", "can_make"),
        canApprove: readBool(raw, "canApprove", "can_approve"),
        makerRoles: readStringList(raw.makerRoles ?? raw.maker_roles),
        approverRoles: readStringList(raw.approverRoles ?? raw.approver_roles),
        noticeDefaultDays: days != null && days > 0 ? days : 45,
        noticeCountSundaysDefault: raw.noticeCountSundaysDefault == null && raw.notice_count_sundays_default == null
          ? true
          : readBool(raw, "noticeCountSundaysDefault", "notice_count_sundays_default"),
      };
    });
  },

  board(): Promise<EmploymentBoard> {
    return call<AnyJson>("board").then((raw) => ({
      current: parseColumn(raw.current, "Currently employed"),
      notice: parseColumn(raw.notice, "On notice"),
      inactive: parseColumn(raw.inactive, "Inactive"),
      exited: parseColumn(raw.exited, "Exited"),
      pending: parseColumn(raw.pendingApproval ?? raw.pending, "Waiting for approval"),
    }));
  },

  alerts(): Promise<EmploymentAlerts> {
    return call<AnyJson>("alerts").then((raw) => ({
      showPopup: readBool(raw, "showPopup", "show_popup"),
      noticeEndedToday: alertList(raw.noticeEndedToday ?? raw.notice_ended_today),
      noticeOverdueNotExited: alertList(raw.noticeOverdueNotExited ?? raw.notice_overdue_not_exited),
      inactiveEndedToday: alertList(raw.inactiveEndedToday ?? raw.inactive_ended_today),
      inactiveOverdueStillInactive: alertList(raw.inactiveOverdueStillInactive ?? raw.inactive_overdue_still_inactive),
    }));
  },

  user(id: number): Promise<PersonDetail> {
    return call<AnyJson>(`users/${id}`).then((raw) => {
      const card = parseUser(raw.user ?? raw.card ?? raw);
      if (!card) throw new UserEmploymentApiError("This person could not be loaded.", 400);
      const team = parseUsers(raw.team);
      return {
        user: card,
        team,
        teamCount: readNumber(raw, "teamCount", "team_count") ?? team.length,
        leads: parseLeads(raw.leads),
      };
    });
  },

  history(category?: string, userId?: number): Promise<HistoryPage> {
    const params = new URLSearchParams();
    if (category && category !== "ALL") params.set("category", category);
    const query = params.toString();
    const path = userId != null
      ? `users/${userId}/history${query ? `?${query}` : ""}`
      : `history${query ? `?${query}` : ""}`;
    return call<unknown>(path).then(parseHistory);
  },

  setNotice(id: number, body: { days: number; allowNewLeads: boolean; countSundays: boolean }) {
    return call(`users/${id}/notice`, { method: "POST", body: JSON.stringify(body) });
  },

  cancelNotice(id: number, note: string) {
    return call(`users/${id}/notice/cancel`, { method: "POST", body: JSON.stringify({ note }) });
  },

  noticeLogin(id: number, allow: boolean) {
    return call(`users/${id}/notice/login`, { method: "POST", body: JSON.stringify({ allow }) });
  },

  markInactive(id: number, body: { note?: string; days: number; auto: boolean }) {
    const payload: { note?: string; days: number; auto: boolean } = { days: body.days, auto: body.auto };
    if (body.note) payload.note = body.note;
    return call(`users/${id}/inactive`, { method: "POST", body: JSON.stringify(payload) });
  },

  returnFromInactive(id: number, note: string) {
    return call(`users/${id}/inactive/return`, { method: "POST", body: JSON.stringify({ note }) });
  },

  exitRequest(id: number, body: { note: string; teamToManagerId?: number; transfers: LeadTransfer[] }) {
    return call(`users/${id}/exit-request`, { method: "POST", body: JSON.stringify(body) });
  },

  suspendRequest(id: number, note: string) {
    return call(`users/${id}/suspend-request`, { method: "POST", body: JSON.stringify({ note }) });
  },

  approve(id: number, body: { note: string; teamToManagerId?: number; transfers: LeadTransfer[] }) {
    return call(`users/${id}/approve`, { method: "POST", body: JSON.stringify(body) });
  },

  reject(id: number, note: string) {
    return call(`users/${id}/reject`, { method: "POST", body: JSON.stringify({ note }) });
  },

  reopen(id: number, note: string) {
    return call(`users/${id}/reopen`, { method: "POST", body: JSON.stringify({ note }) });
  },

  exitLogin(id: number, allow: boolean) {
    return call(`users/${id}/exit/login`, { method: "POST", body: JSON.stringify({ allow }) });
  },
};
