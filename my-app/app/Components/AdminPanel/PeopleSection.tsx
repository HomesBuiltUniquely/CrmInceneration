"use client";

import { CSSProperties, useEffect, useRef, useState } from "react";
import { adminPanelApi } from "@/lib/admin-panel-api";
import { CRM_ROLE_STORAGE_KEY, CRM_USER_ID_STORAGE_KEY, normalizeRole } from "@/lib/auth/api";
import { isUserActive } from "@/lib/user-active";
import {
  employmentErrorMessage,
  userEmploymentApi,
  type BoardColumn,
  type EmploymentAccess,
  type EmploymentAlerts,
  type EmploymentBoard,
  type EmploymentUser,
  type HistoryPage,
  type PersonDetail,
} from "@/lib/user-employment-api";
import PeoplePerson, { PersonActionIcons } from "./PeoplePerson";
import { firstName, formatIsoDate, formatWhen, PeopleOverlay, quietButtonClass, rowHint, SureStep } from "./people-ui";

type BoxId = "current" | "notice" | "inactive" | "exited" | "pending";
type Viewer = { role: string; id: number };

const BOXES: { id: BoxId; tone: string; outline?: boolean }[] = [
  { id: "current", tone: "#15803d" },
  { id: "notice", tone: "#b45309" },
  { id: "inactive", tone: "#475569" },
  { id: "exited", tone: "#334155" },
  { id: "pending", tone: "#2563eb", outline: true },
];

function columnOf(board: EmploymentBoard, id: BoxId): BoardColumn {
  if (id === "current") return board.current;
  if (id === "notice") return board.notice;
  if (id === "inactive") return board.inactive;
  if (id === "exited") return board.exited;
  return board.pending;
}

type DirectoryPerson = {
  id: number;
  username: string;
  email: string;
  name: string;
  phone: string;
  role: string;
  branch: string;
  managerId: string;
  active: boolean;
};

function employmentRank(role: string): number {
  const normalized = role.toUpperCase();
  if (normalized.includes("ADMIN")) return 0;
  if (normalized.includes("MANAGER")) return 1;
  if (normalized.includes("EXECUTIVE")) return 2;
  return 3;
}

const STAFF_FILTERS: { id: "admin" | "manager" | "executive"; label: string; rank: number; tone: string }[] = [
  { id: "admin", label: "Admin", rank: 0, tone: "#6d28d9" },
  { id: "manager", label: "Managers", rank: 1, tone: "#1d4ed8" },
  { id: "executive", label: "Executives", rank: 2, tone: "#0f766e" },
];

function roleTone(role: string): { bg: string; text: string } {
  const rank = employmentRank(role);
  if (rank === 0) return { bg: "#f5f3ff", text: "#6d28d9" };
  if (rank === 1) return { bg: "#eff6ff", text: "#1d4ed8" };
  if (rank === 2) return { bg: "#f0fdfa", text: "#0f766e" };
  return { bg: "#f8fafc", text: "#475569" };
}

function isDesignRole(role: string): boolean {
  return role === "DESIGNER" || role === "DESIGN_MANAGER" || role === "TERRITORY_DESIGN_MANAGER";
}

function directoryRole(row: Record<string, unknown>): string {
  const candidate = row.role ?? row.userRole ?? row.authority ?? row.type ?? "";
  return normalizeRole(String(candidate));
}

function toDirectoryPerson(row: Record<string, unknown>, branchById: Map<number, string>): DirectoryPerson | null {
  const id = Number(row.id ?? 0);
  if (!Number.isFinite(id) || id <= 0) return null;
  const direct = typeof row.branch === "string" ? row.branch.trim() : "";
  const manager = row.managerId;
  return {
    id,
    username: String(row.username ?? ""),
    email: String(row.email ?? ""),
    name: String(row.fullName ?? row.name ?? ""),
    phone: String(row.phone ?? ""),
    role: directoryRole(row),
    branch: direct || branchById.get(id) || "—",
    managerId: manager == null || manager === "" ? "N/A" : String(manager),
    active: isUserActive(row as { active?: boolean; isActive?: boolean }),
  };
}

async function loadPeopleDirectory(): Promise<{ byId: Map<number, DirectoryPerson>; designers: DirectoryPerson[] }> {
  const empty: Record<string, unknown>[] = [];
  const [rows, transferList, presalesExecRows, preSalesRows, territoryRows] = await Promise.all([
    adminPanelApi.listAllUsers().catch(() => empty),
    adminPanelApi.branchTransferUsers().catch(() => empty),
    adminPanelApi.listUsersByRole("PRESALES_EXECUTIVE").catch(() => empty),
    adminPanelApi.listUsersByRole("PRE_SALES").catch(() => empty),
    adminPanelApi.listUsersByRole("TERRITORY_DESIGN_MANAGER").catch(() => empty),
  ]);
  const branchById = new Map<number, string>();
  for (const row of transferList) {
    const id = Number(row.id);
    const branch = row.branch;
    if (Number.isFinite(id) && typeof branch === "string" && branch.trim()) branchById.set(id, branch.trim());
  }
  const byId = new Map<number, DirectoryPerson>();
  for (const row of [...rows, ...presalesExecRows, ...preSalesRows]) {
    const person = toDirectoryPerson(row, branchById);
    if (person) byId.set(person.id, person);
  }
  for (const row of territoryRows) {
    const person = toDirectoryPerson(row, branchById);
    if (person && !byId.has(person.id)) byId.set(person.id, person);
  }
  const designers = [...byId.values()]
    .filter((person) => isDesignRole(person.role))
    .sort((a, b) => a.name.localeCompare(b.name) || a.username.localeCompare(b.username));
  return { byId, designers };
}

export default function PeopleSection({ access }: { access: EmploymentAccess }) {
  const [board, setBoard] = useState<EmploymentBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [view, setView] = useState<"board" | "list" | "person">("board");
  const [box, setBox] = useState<BoxId>("current");
  const [query, setQuery] = useState("");
  const [personId, setPersonId] = useState<number | null>(null);
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [detailError, setDetailError] = useState("");
  const [detailLoading, setDetailLoading] = useState(false);
  const [alerts, setAlerts] = useState<EmploymentAlerts | null>(null);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [banner, setBanner] = useState("");
  const [focus, setFocus] = useState<{ target: "days" | "exit"; nonce: number } | null>(null);
  const [viewer, setViewer] = useState<Viewer>({ role: "", id: 0 });
  const [directory, setDirectory] = useState<Map<number, DirectoryPerson>>(new Map());
  const [designers, setDesigners] = useState<DirectoryPerson[]>([]);
  const [designersOpen, setDesignersOpen] = useState(false);
  const personRequest = useRef(0);

  useEffect(() => {
    setViewer({
      role: normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? ""),
      id: Number(window.localStorage.getItem(CRM_USER_ID_STORAGE_KEY) ?? 0) || 0,
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([userEmploymentApi.board(), userEmploymentApi.alerts(), loadPeopleDirectory()])
      .then(([nextBoard, nextAlerts, nextDirectory]) => {
        if (cancelled) return;
        setBoard(nextBoard);
        setDirectory(nextDirectory.byId);
        setDesigners(nextDirectory.designers);
        setAlerts(nextAlerts);
        const hasAlerts = nextAlerts.noticeEndedToday.length > 0
          || nextAlerts.noticeOverdueNotExited.length > 0
          || nextAlerts.inactiveEndedToday.length > 0
          || nextAlerts.inactiveOverdueStillInactive.length > 0;
        if (nextAlerts.showPopup && hasAlerts) setAlertsOpen(true);
      })
      .catch((error) => {
        if (!cancelled) setLoadError(employmentErrorMessage(error));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onStatus = () => {
      void userEmploymentApi.board().then(setBoard).catch(() => undefined);
      void loadPeopleDirectory().then((next) => {
        setDirectory(next.byId);
        setDesigners(next.designers);
      }).catch(() => undefined);
      if (personId != null) {
        void userEmploymentApi.user(personId).then(setDetail).catch(() => undefined);
      }
    };
    window.addEventListener("crm:sales-executive-status-changed", onStatus);
    return () => window.removeEventListener("crm:sales-executive-status-changed", onStatus);
  }, [personId]);

  async function openPerson(id: number, from: BoxId, target?: "days" | "exit") {
    const token = personRequest.current + 1;
    personRequest.current = token;
    setBox(from);
    setPersonId(id);
    setView("person");
    setDetail(null);
    setDetailError("");
    setBanner("");
    setDetailLoading(true);
    if (target) setFocus({ target, nonce: Date.now() });
    try {
      const next = await userEmploymentApi.user(id);
      if (personRequest.current !== token) return;
      setDetail(next);
    } catch (error) {
      if (personRequest.current !== token) return;
      setDetailError(employmentErrorMessage(error));
    } finally {
      if (personRequest.current === token) setDetailLoading(false);
    }
  }

  async function refreshAfterAction() {
    try {
      const [nextBoard, nextDirectory] = await Promise.all([
        userEmploymentApi.board(),
        loadPeopleDirectory(),
      ]);
      setBoard(nextBoard);
      setDirectory(nextDirectory.byId);
      setDesigners(nextDirectory.designers);
      if (personId != null) setDetail(await userEmploymentApi.user(personId));
    } catch {
      // The action already saved. Keep the open screen.
    }
  }

  const historyUserId = view === "person" && personId != null ? personId : undefined;

  return (
    <section id="people" className="rounded-[14px] border border-[var(--crm-border)] bg-[var(--crm-surface)] px-4 py-3 shadow-[var(--crm-shadow-sm)] md:px-5">
      <style>{`
        @keyframes peopleFade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes peopleRise { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: translateY(0) } }
        @keyframes peoplePopStep { from { opacity: 0; transform: translateY(8px) } to { opacity: 1; transform: none } }
        .people-pop-step { animation: peoplePopStep 280ms cubic-bezier(0.22, 1, 0.36, 1); }
        @keyframes peopleSureSubmit { from { opacity: 0; transform: translateY(4px); } to { opacity: 1; transform: none; } }
        .people-sure-submit { animation: peopleSureSubmit 180ms ease-out; }
        .employment-user-row td {
          background: var(--crm-surface);
          transition: transform 200ms cubic-bezier(0.2, 0.8, 0.2, 1), background 200ms ease;
        }
        .employment-user-row:hover td {
          background: #f4f8ff;
        }
        @media (hover: hover) and (pointer: fine) {
          .employment-user-row:hover td {
            transform: translateY(-3px);
          }
        }
        .employment-user-row:hover {
          filter: drop-shadow(0 8px 14px rgba(15, 23, 42, 0.1));
        }
        .employment-user-row:hover td:first-child {
          border-radius: 12px 0 0 12px;
        }
        .employment-user-row:hover td:last-child {
          border-radius: 0 12px 12px 0;
        }
        @media (prefers-reduced-motion: reduce) {
          .people-motion, .people-pop-step, .people-sure-submit { animation: none !important; transition: none !important; }
          .employment-user-row td { transform: none !important; transition: background 200ms ease; }
        }
      `}</style>
      <div className="group/head mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[15px] font-semibold text-[var(--crm-text-primary)]">
          <span className="inline-flex origin-center text-lg transition-transform duration-[180ms] ease-out group-hover/head:scale-125 motion-reduce:transition-none motion-reduce:group-hover/head:scale-100" aria-hidden="true">👤</span>
          User employment
        </h2>
        <button
          type="button"
          className="group/hist inline-flex items-center gap-1.5 rounded-full border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--crm-text-primary)] transition-[transform,border-color,background-color] duration-[180ms] ease-out hover:-translate-y-0.5 hover:border-[var(--crm-accent)] active:translate-y-0 active:scale-[0.97] active:duration-[80ms] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
          aria-haspopup="dialog"
          onClick={() => setHistoryOpen(true)}
        >
          <span className="inline-flex origin-center transition-transform duration-[180ms] ease-out group-hover/hist:scale-125 group-active/hist:scale-90 motion-reduce:transition-none motion-reduce:group-hover/hist:scale-100" aria-hidden="true">↺</span>
          History
        </button>
      </div>

      {loading ? <p className="text-[13px] text-[var(--crm-text-muted)]">Loading people…</p> : null}
      {loadError ? <p className="text-[13px] text-[var(--crm-danger-text,#991b1b)]">{loadError}</p> : null}

      {board && view === "board" ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {BOXES.map((item) => {
            const column = columnOf(board, item.id);
            const names = column.users.map((user) => firstName(user.fullName)).join(", ");
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setBox(item.id);
                  setQuery("");
                  setView("list");
                }}
                className="flex min-h-[112px] flex-col items-start gap-1.5 rounded-xl border bg-[var(--crm-surface)] px-3 py-3 text-left shadow-none transition-[transform,box-shadow,border-color] duration-[180ms] ease-out hover:-translate-y-0.5 hover:shadow-[0_12px_24px_rgba(15,23,42,0.08)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--crm-accent)] active:scale-[0.98] active:duration-[80ms] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:hover:shadow-none motion-reduce:active:scale-100"
                style={{
                  "--box": item.tone,
                  borderColor: item.outline ? item.tone : "var(--crm-border)",
                } as CSSProperties}
                onMouseEnter={(event) => {
                  if (!item.outline) event.currentTarget.style.borderColor = `color-mix(in srgb, ${item.tone} 40%, transparent)`;
                }}
                onMouseLeave={(event) => {
                  event.currentTarget.style.borderColor = item.outline ? item.tone : "var(--crm-border)";
                }}
              >
                <span className="min-h-[2.6em] text-[12px] leading-snug text-[var(--crm-text-primary)]">{column.title}</span>
                <span key={column.count} className="people-motion text-[22px] font-medium tabular-nums" style={{ color: item.tone, animation: "peopleFade 120ms ease-out" }}>
                  {column.count}
                </span>
                <span className="line-clamp-2 text-[12px] text-[var(--crm-text-muted)]">{names}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {board && view === "list" ? (
        <PeopleList
          column={columnOf(board, box)}
          tone={BOXES.find((item) => item.id === box)?.tone ?? "#2563eb"}
          query={query}
          access={access}
          viewer={viewer}
          board={board}
          directory={box === "current" ? directory : null}
          onOpenDesigners={box === "current" ? () => setDesignersOpen(true) : undefined}
          onQuery={setQuery}
          onBack={() => setView("board")}
          onOpen={(id) => void openPerson(id, box)}
          onSaved={refreshAfterAction}
        />
      ) : null}

      {view === "person" ? (
        <div className="flex flex-col gap-3">
          {detailLoading ? <p className="text-[13px] text-[var(--crm-text-muted)]">Loading this person…</p> : null}
          {detailError ? (
            <div className="flex flex-col gap-2">
              <button type="button" className="self-start text-[13px] font-medium text-[var(--crm-accent)]" onClick={() => setView(board ? "list" : "board")}>
                {board ? columnOf(board, box).title : "People"}
              </button>
              <p className="text-[13px] text-[var(--crm-danger-text,#991b1b)]">{detailError}</p>
            </div>
          ) : null}
          {detail && board ? (
            <PeoplePerson
              detail={detail}
              access={access}
              board={board}
              viewer={viewer}
              focus={focus}
              banner={banner}
              backLabel={columnOf(board, box).title}
              onBack={() => setView("list")}
              onSaved={refreshAfterAction}
              onBlocked={(message) => {
                setBanner(message);
                void refreshAfterAction();
              }}
            />
          ) : null}
        </div>
      ) : null}

      {historyOpen ? (
        <HistoryDialog
          userId={historyUserId}
          onClose={() => setHistoryOpen(false)}
        />
      ) : null}

      {alertsOpen && alerts ? (
        <AlertDialog
          alerts={alerts}
          onClose={() => setAlertsOpen(false)}
          onExit={(id) => {
            setAlertsOpen(false);
            void openPerson(id, "notice", "exit");
          }}
          onExtend={(id) => {
            setAlertsOpen(false);
            void openPerson(id, "notice", "days");
          }}
          onActivate={async (id) => {
            await userEmploymentApi.returnFromInactive(id, "Made active");
            const [nextBoard, nextAlerts, nextDirectory] = await Promise.all([
              userEmploymentApi.board(),
              userEmploymentApi.alerts(),
              loadPeopleDirectory(),
            ]);
            setBoard(nextBoard);
            setDirectory(nextDirectory.byId);
            setDesigners(nextDirectory.designers);
            setAlerts(nextAlerts);
            const still = nextAlerts.noticeEndedToday.length
              + nextAlerts.noticeOverdueNotExited.length
              + nextAlerts.inactiveEndedToday.length
              + nextAlerts.inactiveOverdueStillInactive.length;
            if (!nextAlerts.showPopup || still === 0) setAlertsOpen(false);
          }}
        />
      ) : null}

      {designersOpen ? (
        <PeopleOverlay title="Designers" tone="#6d28d9" wide closeOnScrim onClose={() => setDesignersOpen(false)}>
          <p className="mb-3 text-[13px] text-[var(--crm-text-muted)]">
            Designers, the design manager, and the territory design manager.
          </p>
          <DirectoryTable people={designers} empty="No designers loaded." />
        </PeopleOverlay>
      ) : null}
    </section>
  );
}

function PeopleList({
  column,
  tone,
  query,
  access,
  viewer,
  board,
  directory,
  onOpenDesigners,
  onQuery,
  onBack,
  onOpen,
  onSaved,
}: {
  column: BoardColumn;
  tone: string;
  query: string;
  access: EmploymentAccess;
  viewer: Viewer;
  board: EmploymentBoard;
  directory: Map<number, DirectoryPerson> | null;
  onOpenDesigners?: () => void;
  onQuery: (value: string) => void;
  onBack: () => void;
  onOpen: (id: number) => void;
  onSaved: () => Promise<void>;
}) {
  const needle = query.trim().toLowerCase();
  const people = column.users.filter((user) => {
    if (!needle) return true;
    const info = directory?.get(user.id);
    return `${user.fullName} ${user.username} ${info?.email ?? ""} ${info?.phone ?? ""} ${info?.name ?? ""}`.toLowerCase().includes(needle);
  });
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-7 items-center gap-1 rounded-full px-2 text-[13px] font-medium text-[var(--crm-accent)] transition-[transform,background-color] duration-200 ease-out hover:-translate-y-px hover:bg-[color-mix(in_srgb,var(--crm-accent)_8%,transparent)] active:translate-y-0 active:scale-[0.97] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
          >
            <span aria-hidden="true">←</span>
            Back
          </button>
          <h3 className="truncate text-[15px] font-semibold">{column.title}</h3>
        </div>
        {onOpenDesigners ? (
          <button
            type="button"
            className="group/design inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-1.5 text-[12px] font-medium text-[var(--crm-text-primary)] transition-[transform,border-color,background-color] duration-[180ms] ease-out hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,#0f766e_40%,var(--crm-border))] hover:bg-[color-mix(in_srgb,#0f766e_8%,transparent)] active:translate-y-0 active:scale-[0.97] active:duration-[80ms] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
            onClick={onOpenDesigners}
          >
            <span className="inline-flex origin-center transition-transform duration-[180ms] ease-out group-hover/design:scale-125 group-active/design:scale-90 motion-reduce:transition-none motion-reduce:group-hover/design:scale-100" aria-hidden="true">✎</span>
            Designer
          </button>
        ) : null}
      </div>
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="sr-only">Search</span>
        <input
          className="h-9 rounded-full border border-[var(--crm-border)] bg-[var(--crm-input-bg)] px-4 text-[13px] outline-none transition-[border-color,box-shadow] duration-[180ms] ease-out hover:border-[color-mix(in_srgb,var(--crm-accent)_40%,var(--crm-border))] focus:border-[var(--crm-accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--crm-accent)_16%,transparent)] motion-reduce:transition-none"
          value={query}
          placeholder="Search name, email, or phone"
          onChange={(event) => onQuery(event.target.value)}
        />
      </label>
      {directory ? (
        <CurrentEmployedTable
          people={people}
          directory={directory}
          tone={tone}
          access={access}
          viewer={viewer}
          board={board}
          onOpen={onOpen}
          onSaved={onSaved}
          empty={needle ? "No one matches that name." : "No one is in this list."}
        />
      ) : (
        <div className="flex flex-col" style={{ "--row": tone } as CSSProperties}>
          {people.map((user) => (
            <PersonRow key={user.id} user={user} access={access} viewer={viewer} board={board} onOpen={onOpen} onSaved={onSaved} />
          ))}
          {people.length === 0 ? (
            <p className="text-[13px] text-[var(--crm-text-muted)]">
              {needle ? "No one matches that name." : "No one is in this list."}
            </p>
          ) : null}
        </div>
      )}
    </div>
  );
}

function CurrentEmployedTable({
  people,
  directory,
  tone,
  access,
  viewer,
  board,
  onOpen,
  onSaved,
  empty,
}: {
  people: EmploymentUser[];
  directory: Map<number, DirectoryPerson>;
  tone: string;
  access: EmploymentAccess;
  viewer: Viewer;
  board: EmploymentBoard;
  onOpen: (id: number) => void;
  onSaved: () => Promise<void>;
  empty: string;
}) {
  const [filter, setFilter] = useState<(typeof STAFF_FILTERS)[number]["id"] | null>(null);
  const ordered = [...people].sort((a, b) => {
    const roleA = directory.get(a.id)?.role || a.role;
    const roleB = directory.get(b.id)?.role || b.role;
    const rank = employmentRank(roleA) - employmentRank(roleB);
    if (rank !== 0) return rank;
    const nameA = (directory.get(a.id)?.name || a.fullName).toLowerCase();
    const nameB = (directory.get(b.id)?.name || b.fullName).toLowerCase();
    return nameA.localeCompare(nameB);
  });
  const counts = STAFF_FILTERS.map((item) => ({
    ...item,
    count: ordered.filter((user) => employmentRank(directory.get(user.id)?.role || user.role) === item.rank).length,
  }));
  const activeFilter = counts.find((item) => item.id === filter) ?? null;
  const visible = activeFilter
    ? ordered.filter((user) => employmentRank(directory.get(user.id)?.role || user.role) === activeFilter.rank)
    : ordered;

  return (
    <div className="overflow-hidden bg-[var(--crm-surface)]" style={{ "--row": tone } as CSSProperties}>
      <div className="flex flex-wrap gap-1.5 px-1 pb-2">
        {counts.map((item) => {
          const selected = filter === item.id;
          return (
            <button
              key={item.id}
              type="button"
              aria-pressed={selected}
              onClick={() => setFilter(selected ? null : item.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium transition-[background-color,color,transform] duration-[180ms] ease-out active:scale-[0.98] active:duration-[80ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--chip)] motion-reduce:transition-none motion-reduce:active:scale-100 ${selected ? "text-white hover:brightness-110" : "bg-[var(--crm-surface-subtle)] text-[var(--crm-text-primary)] hover:bg-[color-mix(in_srgb,var(--chip)_12%,transparent)]"}`}
              style={{
                "--chip": item.tone,
                background: selected ? item.tone : undefined,
              } as CSSProperties}
            >
              {item.label}
              <span className={`min-w-4 rounded-full px-1 text-center text-[11px] tabular-nums ${selected ? "bg-white/20" : "text-[var(--crm-text-muted)]"}`}>
                {item.count}
              </span>
            </button>
          );
        })}
      </div>
      {visible.length === 0 ? (
        <p className="px-4 py-8 text-center text-[13px] text-[var(--crm-text-muted)]">
          {people.length === 0 ? empty : `No one in ${activeFilter?.label ?? "this list"}.`}
        </p>
      ) : (
        <div className="overflow-x-auto px-1 py-2">
          <table className="w-full min-w-[980px] border-collapse text-left text-[13px]">
            <caption className="sr-only">Currently employed</caption>
            <thead>
              <tr className="border-b border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] text-[11px] font-semibold tracking-wide text-[var(--crm-text-muted)]">
                {["No", "Username", "Email", "Name", "Phone", "Role", "Branch", "ID", "Manager ID", "Status", ""].map((label) => (
                  <th key={label || "actions"} className="px-3 py-2.5 font-semibold">{label}</th>
                ))}
              </tr>
            </thead>
            <tbody key={filter ?? "all"} className="people-motion" style={{ animation: "peopleFade 120ms ease-out" }}>
              {visible.map((user, index) => {
                const info = directory.get(user.id);
                const role = info?.role || user.role || "—";
                const badge = roleTone(role);
                const canReturn = viewer.role === "SUPER_ADMIN"
                  || viewer.role === "SALES_ADMIN"
                  || (user.managerId != null && user.managerId === viewer.id);
                const active = user.active;
                return (
                  <tr key={user.id} className="employment-user-row group relative z-0 border-b border-[var(--crm-border)] hover:z-10">
                    <td className="px-3 py-3 tabular-nums text-[var(--crm-text-muted)]">{index + 1}</td>
                    <td className="px-3 py-3 font-medium">{info?.username || user.username || "—"}</td>
                    <td className="px-3 py-3 text-[var(--crm-text-muted)]">{info?.email || "—"}</td>
                    <td className="px-3 py-3">
                      <button
                        type="button"
                        onClick={() => onOpen(user.id)}
                        className="rounded-md text-left font-medium transition-colors duration-[180ms] ease-out hover:text-[var(--row)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--crm-accent)] motion-reduce:transition-none"
                      >
                        {info?.name || user.fullName}
                      </button>
                    </td>
                    <td className="px-3 py-3">{info?.phone || "—"}</td>
                    <td className="px-3 py-3">
                      <span
                        className="inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                        style={{ background: badge.bg, color: badge.text }}
                      >
                        {role.replace(/_/g, " ")}
                      </span>
                    </td>
                    <td className="px-3 py-3">{info?.branch || "—"}</td>
                    <td className="px-3 py-3 tabular-nums">{user.id}</td>
                    <td className="px-3 py-3 text-[var(--crm-text-muted)]">{info?.managerId || (user.managerId ?? "N/A")}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200"}`}>
                        {active ? "ACTIVE" : "INACTIVE"}
                      </span>
                    </td>
<td className="px-3 py-3">
                    <div className="flex items-center justify-end gap-1">
                      <PersonActionIcons user={user} access={access} board={board} canReturn={canReturn} onSaved={onSaved} />
                      {access.canMake ? (
                        <DeleteAccountButton
                          userId={user.id}
                          name={info?.name || user.fullName}
                          role={role}
                          onSaved={onSaved}
                        />
                      ) : null}
                    </div>
                  </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function accountDelete(role: string, id: number): (() => Promise<unknown>) | null {
  const normalized = normalizeRole(role);
  if (normalized === "PRESALES_EXECUTIVE" || normalized === "PRE_SALES") {
    return () => adminPanelApi.deletePreSales(id);
  }
  if (normalized === "SALES_EXECUTIVE") {
    return () => adminPanelApi.deleteSalesExecutive(id);
  }
  if (normalized === "SALES_MANAGER" || normalized === "PRESALES_MANAGER" || normalized === "MANAGER") {
    return () => adminPanelApi.deleteManager(id);
  }
  if (normalized === "ADMIN" || normalized === "SALES_ADMIN") {
    return () => adminPanelApi.deleteAdmin(id);
  }
  return null;
}

function DeleteAccountButton({
  userId,
  name,
  role,
  onSaved,
}: {
  userId: number;
  name: string;
  role: string;
  onSaved: () => Promise<void>;
}) {
  const remove = accountDelete(role, userId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!remove) return null;
  return (
    <>
      <button
        type="button"
        aria-label="Delete"
        title="Delete"
        onClick={() => {
          setError("");
          setOpen(true);
        }}
        className="inline-flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent text-[#b91c1c] transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-px hover:scale-[1.12] active:translate-y-0 active:scale-[0.94] active:duration-[80ms] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 7h16" />
          <path d="M9 7V5h6v2" />
          <path d="M8 7l1 13h6l1-13" />
        </svg>
      </button>
      {open ? (
        <PeopleOverlay title="Delete account" tone="#b91c1c" compact closeOnScrim onClose={() => { if (!busy) setOpen(false); }}>
          <SureStep
            action={`Delete ${name} (ID: ${userId}).`}
            why="This removes the account. It cannot be undone."
            tone="#b91c1c"
            busy={busy}
            error={error}
            onBack={() => { if (!busy) setOpen(false); }}
            onCancel={() => { if (!busy) setOpen(false); }}
            onConfirm={() => {
              setBusy(true);
              setError("");
              void remove()
                .then(() => onSaved())
                .then(() => setOpen(false))
                .catch((err: unknown) => setError(err instanceof Error ? err.message : "Delete failed."))
                .finally(() => setBusy(false));
            }}
          />
        </PeopleOverlay>
      ) : null}
    </>
  );
}

function DirectoryTable({ people, empty }: { people: DirectoryPerson[]; empty: string }) {
  if (people.length === 0) {
    return <p className="text-[13px] text-[var(--crm-text-muted)]">{empty}</p>;
  }
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] border-collapse text-left text-[13px]">
        <caption className="sr-only">Designers</caption>
        <thead>
          <tr className="border-b border-[var(--crm-border)] text-[11px] font-semibold tracking-wide text-[var(--crm-text-muted)]">
            {["ID", "Username", "Email", "Name", "Phone", "Role", "Branch", "Manager ID", "Status"].map((label) => (
              <th key={label} className="px-3 py-2 font-semibold">{label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {people.map((person) => (
            <tr key={person.id} className="border-b border-[var(--crm-border)]">
              <td className="px-3 py-3 tabular-nums">{person.id}</td>
              <td className="px-3 py-3 font-medium">{person.username || "—"}</td>
              <td className="px-3 py-3 text-[var(--crm-text-muted)]">{person.email || "—"}</td>
              <td className="px-3 py-3">{person.name || "—"}</td>
              <td className="px-3 py-3">{person.phone || "—"}</td>
              <td className="px-3 py-3">
                <span className="inline-flex rounded-full bg-sky-50 px-2.5 py-0.5 text-[11px] font-semibold text-sky-700 dark:bg-sky-950 dark:text-sky-200">
                  {person.role.replace(/_/g, " ")}
                </span>
              </td>
              <td className="px-3 py-3">{person.branch || "—"}</td>
              <td className="px-3 py-3 text-[var(--crm-text-muted)]">{person.managerId}</td>
              <td className="px-3 py-3">
                <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${person.active ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200" : "bg-red-50 text-red-700 dark:bg-red-950 dark:text-red-200"}`}>
                  {person.active ? "ACTIVE" : "INACTIVE"}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PersonRow({
  user,
  access,
  viewer,
  board,
  onOpen,
  onSaved,
}: {
  user: EmploymentUser;
  access: EmploymentAccess;
  viewer: Viewer;
  board: EmploymentBoard;
  onOpen: (id: number) => void;
  onSaved: () => Promise<void>;
}) {
  const canReturn = viewer.role === "SUPER_ADMIN"
    || viewer.role === "SALES_ADMIN"
    || (user.managerId != null && user.managerId === viewer.id);
  return (
    <div className="group flex items-center gap-2 border-b border-[var(--crm-border)] px-2 transition-colors duration-[180ms] ease-out hover:bg-[color-mix(in_srgb,var(--row)_6%,transparent)] motion-reduce:transition-none">
      <button
        type="button"
        onClick={() => onOpen(user.id)}
        className="flex min-w-0 flex-1 items-center justify-between gap-3 py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--crm-accent)]"
      >
        <span className="min-w-0">
          <span className="block text-[14px] font-medium">{user.fullName}</span>
          <span className="block text-[12px] text-[var(--crm-text-muted)]">{rowHint(user)}</span>
        </span>
        <span
          aria-hidden="true"
          className="inline-flex shrink-0 -translate-x-1 opacity-0 transition-[transform,opacity] duration-[120ms] ease-out group-hover:translate-x-0 group-hover:opacity-100 group-focus-visible:translate-x-0 group-focus-visible:opacity-100 motion-reduce:translate-x-0 motion-reduce:opacity-100 motion-reduce:transition-none"
        >
          <span className="inline-block h-2 w-2 rotate-45 border-b-[1.5px] border-r-[1.5px] border-[var(--crm-text-muted)]" />
        </span>
      </button>
      <PersonActionIcons user={user} access={access} board={board} canReturn={canReturn} onSaved={onSaved} />
    </div>
  );
}

function HistoryDialog({ userId, onClose }: { userId?: number; onClose: () => void }) {
  const [category, setCategory] = useState("ALL");
  const [page, setPage] = useState<HistoryPage | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    userEmploymentApi.history(category, userId)
      .then((next) => {
        if (!cancelled) {
          setPage(next);
          setError("");
        }
      })
      .catch((err) => {
        if (!cancelled) setError(employmentErrorMessage(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, userId]);

  const emptyCopy = category === "SUSPEND"
    ? "Suspend requests and decisions show up here."
    : "Lines for this filter show up here after that action is saved.";

  return (
    <PeopleOverlay title={userId != null ? "History" : "People history"} tone="#2563eb" onClose={onClose} closeOnScrim>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1.5" role="toolbar" aria-label="History filter">
          {(page?.filters ?? []).map((filter) => (
            <button
              key={filter.id}
              type="button"
              aria-pressed={category === filter.id}
              onClick={() => setCategory(filter.id)}
              className={`rounded-full border px-3 py-1 text-[12px] ${
                category === filter.id
                  ? "border-[var(--crm-accent)] bg-[var(--crm-accent)] text-white"
                  : "border-[var(--crm-border)] bg-transparent"
              }`}
            >
              {filter.label} {filter.count}
            </button>
          ))}
        </div>
        {loading ? <p className="text-[13px] text-[var(--crm-text-muted)]">Loading history…</p> : null}
        {error ? <p className="text-[13px] text-[var(--crm-danger-text,#991b1b)]">{error}</p> : null}
        <ol className="flex flex-col">
          {(page?.items ?? []).map((item, index) => (
            <li key={`${item.id}-${index}`} className="flex flex-col gap-1 border-b border-[var(--crm-border)] py-2.5 text-[13px]">
              <span className="font-medium">{item.title}</span>
              <span>{item.why}</span>
              <span className="text-[var(--crm-text-muted)]">
                By {item.actorName || "Someone"} · {formatWhen(item.at)}
                {userId == null && item.subjectName ? ` · ${item.subjectName}` : ""}
              </span>
            </li>
          ))}
        </ol>
        {!loading && !error && (page?.items.length ?? 0) === 0 ? (
          <p className="text-[13px] text-[var(--crm-text-muted)]">{emptyCopy}</p>
        ) : null}
      </div>
    </PeopleOverlay>
  );
}

function AlertDialog({
  alerts,
  onClose,
  onExit,
  onExtend,
  onActivate,
}: {
  alerts: EmploymentAlerts;
  onClose: () => void;
  onExit: (id: number) => void;
  onExtend: (id: number) => void;
  onActivate: (id: number) => Promise<void>;
}) {
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  function makeActive(id: number) {
    setBusyId(id);
    setError("");
    void onActivate(id)
      .catch((err: unknown) => setError(employmentErrorMessage(err)))
      .finally(() => setBusyId(null));
  }

  return (
    <PeopleOverlay title="Needs attention" tone="#b45309" onClose={onClose}>
      <div className="flex flex-col gap-3">
        {alerts.noticeEndedToday.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-lg bg-[#fffbeb] p-3 text-[#0f172a]">
            <h4 className="text-[15px] font-medium">Notice period is over today</h4>
            {alerts.noticeEndedToday.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <p className="text-[13px]">{item.message}</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={`${quietButtonClass} hover:border-[#b45309] hover:bg-[#b45309] hover:text-white`} onClick={() => onExit(item.id)}>
                    Exit now
                  </button>
                  <button type="button" className={quietButtonClass} onClick={() => onExtend(item.id)}>
                    Extend notice
                  </button>
                </div>
              </div>
            ))}
          </section>
        ) : null}
        {alerts.noticeOverdueNotExited.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-lg bg-[#fef2f2] p-3 text-[#0f172a]">
            <h4 className="text-[15px] font-medium">Still not exited</h4>
            {alerts.noticeOverdueNotExited.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <p className="text-[13px]">
                  {item.message || `${item.fullName}'s notice ended on ${formatIsoDate(item.noticeEndsOn)} and they are still not exited.`}
                </p>
                <button type="button" className={`${quietButtonClass} hover:border-[#b91c1c] hover:bg-[#b91c1c] hover:text-white`} onClick={() => onExit(item.id)}>
                  Exit now
                </button>
              </div>
            ))}
          </section>
        ) : null}
        {alerts.inactiveEndedToday.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-lg bg-[#f8fafc] p-3 text-[#0f172a]">
            <h4 className="text-[15px] font-medium">Inactive ends today</h4>
            {alerts.inactiveEndedToday.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <p className="text-[13px]">{item.message}</p>
                <button type="button" className={quietButtonClass} disabled={busyId === item.id} onClick={() => makeActive(item.id)}>
                  {busyId === item.id ? "Saving..." : "Make active"}
                </button>
              </div>
            ))}
          </section>
        ) : null}
        {alerts.inactiveOverdueStillInactive.length > 0 ? (
          <section className="flex flex-col gap-2 rounded-lg bg-[#f1f5f9] p-3 text-[#0f172a]">
            <h4 className="text-[15px] font-medium">Still inactive</h4>
            {alerts.inactiveOverdueStillInactive.map((item) => (
              <div key={item.id} className="flex flex-col gap-2">
                <p className="text-[13px]">
                  {item.message || `${item.fullName} is still inactive after ${formatIsoDate(item.inactiveEndsOn)}.`}
                </p>
                <button type="button" className={quietButtonClass} disabled={busyId === item.id} onClick={() => makeActive(item.id)}>
                  {busyId === item.id ? "Saving..." : "Make active"}
                </button>
              </div>
            ))}
          </section>
        ) : null}
        {error ? <p className="text-[13px] text-[#991b1b]">{error}</p> : null}
      </div>
    </PeopleOverlay>
  );
}
