"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import {
  UserEmploymentApiError,
  boardPeople,
  canTakeLeads,
  employmentErrorMessage,
  employmentTrack,
  isInactive,
  isManagerRole,
  userEmploymentApi,
  type EmploymentAccess,
  type EmploymentBoard,
  type EmploymentUser,
  type LeadBucket,
  type LeadTransfer,
  type PersonDetail,
} from "@/lib/user-employment-api";
import {
  formatIsoDate,
  inactiveEndLabel,
  inputClass,
  noticeEndLabel,
  PeopleOverlay,
  primaryButtonClass,
  quietButtonClass,
  roleLabel,
  rowHint,
  statusLabel,
  SureStep,
  Switch,
} from "./people-ui";

type Viewer = { role: string; id: number };
type FocusRequest = { target: "days" | "exit"; nonce: number } | null;

function uniqueKeys(groups: LeadBucket[]): string[] {
  return [...new Set(groups.flatMap((group) => group.leadKeys))];
}

function autoParts(total: number, people: number): number[] {
  if (people <= 0 || total <= 0) return [];
  const base = Math.floor(total / people);
  const extra = total % people;
  return Array.from({ length: people }, (_, index) => base + (index < extra ? 1 : 0));
}

function Message({ error, saved }: { error: string; saved: string }) {
  if (error) return <p className="people-pop-step rounded-xl bg-[#fef2f2] px-3 py-2 text-[13px] text-[#991b1b]">{error}</p>;
  if (saved) return <p className="people-pop-step rounded-xl bg-[#f0fdf4] px-3 py-2 text-[13px] text-[#166534]" role="status">{saved}</p>;
  return null;
}

export default function PeoplePerson({
  detail,
  access,
  board,
  viewer,
  focus,
  banner,
  backLabel,
  onBack,
  onSaved,
  onBlocked,
}: {
  detail: PersonDetail;
  access: EmploymentAccess;
  board: EmploymentBoard;
  viewer: Viewer;
  focus: FocusRequest;
  banner: string;
  backLabel: string;
  onBack: () => void;
  onSaved: () => Promise<void>;
  onBlocked: (message: string) => void;
}) {
  const user = detail.user;
  const exited = user.employmentStatus === "EXITED" || user.employmentStatus === "SUSPENDED";
  const pendingSuspend = user.pendingAction === "SUSPEND";
  const pendingReopen = user.pendingAction === "REOPEN";
  const inactive = isInactive(user) && !exited;
  const canReturn = viewer.role === "SUPER_ADMIN"
    || viewer.role === "SALES_ADMIN"
    || (user.managerId != null && user.managerId === viewer.id);

  const pool = useMemo(() => boardPeople(board).filter((person) => person.id !== user.id), [board, user.id]);
  const track = employmentTrack(user.role);
  const recipients = pool.filter((person) => employmentTrack(person.role) === track && canTakeLeads(person));
  const managers = pool.filter((person) => (
    isManagerRole(person.role)
    && employmentTrack(person.role) === track
    && person.employmentStatus === "CURRENT"
    && person.active
  ));

  const showSuspendHandover = pendingSuspend && access.canApprove && !exited && !banner;
  const showReopenPending = pendingReopen && access.canApprove && !exited;

  return (
    <div className="flex flex-col gap-4">
      <button type="button" className="self-start text-[13px] font-medium text-[var(--crm-accent)]" onClick={onBack}>
        {backLabel}
      </button>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-bold">{user.fullName}</h3>
          <p className="text-[13px] text-[var(--crm-text-muted)]">{rowHint(user)}</p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <PersonActionIcons
            user={user}
            access={access}
            board={board}
            canReturn={canReturn}
            onSaved={onSaved}
            openSignal={focus}
          />
          <span className="rounded-full border border-[var(--crm-border)] px-3 py-1 text-[12px] font-medium">
            {statusLabel(user)}
          </span>
        </div>
      </div>
      {banner ? <p className="text-[13px] text-[var(--crm-danger-text,#991b1b)]">{banner}</p> : null}
      {inactive ? (
        <p className="rounded-lg bg-[var(--crm-surface-subtle)] px-3 py-2 text-[13px]">
          Inactive{user.inactiveReason ? `. ${user.inactiveReason}` : ""}
          {user.inactiveEndsOn ? ` Ends ${formatIsoDate(user.inactiveEndsOn)}` : ""}
          {user.inactiveDayCount ? ` · ${user.inactiveDayCount} days` : ""}
          {user.inactiveAuto == null ? "" : user.inactiveAuto ? " · Auto" : " · Manual"}
        </p>
      ) : null}
      {user.pendingNote && pendingSuspend ? (
        <p className="text-[13px] text-[var(--crm-text-muted)]">{user.pendingNote}</p>
      ) : null}

      {showSuspendHandover ? (
        <HandoverForm
          mode="suspend"
          detail={detail}
          recipients={recipients}
          managers={managers}
          onSaved={onSaved}
          onBlocked={onBlocked}
        />
      ) : null}

      {pendingSuspend && !access.canApprove ? (
        <p className="text-[13px]">Suspend is waiting for approval. {user.pendingNote}</p>
      ) : null}

      {showReopenPending || (exited && access.canApprove) ? (
        <ReopenForm user={user} pending={pendingReopen} onSaved={onSaved} />
      ) : null}

      {(user.employmentStatus === "NOTICE" || exited) && access.canApprove ? (
        <LoginForm user={user} />
      ) : null}
    </div>
  );
}

type ActionPop = "notice" | "inactive" | "suspend" | "exit";

export function PersonActionIcons({
  user,
  access,
  board,
  canReturn,
  onSaved,
  openSignal = null,
}: {
  user: EmploymentUser;
  access: EmploymentAccess;
  board: EmploymentBoard;
  canReturn: boolean;
  onSaved: () => Promise<void>;
  openSignal?: FocusRequest;
}) {
  const exited = user.employmentStatus === "EXITED" || user.employmentStatus === "SUSPENDED";
  const pendingSuspend = user.pendingAction === "SUSPEND";
  const inactive = isInactive(user) && !exited;
  const waiting = pendingSuspend || user.pendingAction === "REOPEN";
  const canNotice = access.canMake && !exited && !waiting;
  const canInactive = !exited && !waiting && (inactive ? canReturn : access.canMake);
  const canSuspend = access.canMake && !exited && (user.pendingAction === "NONE" || user.pendingAction === "");
  const canExit = access.canMake && !exited && !waiting;
  const [pop, setPop] = useState<ActionPop | null>(null);
  const daysRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (openSignal?.target === "days") setPop("notice");
    if (openSignal?.target === "exit") setPop("exit");
  }, [openSignal]);

  useEffect(() => {
    if (pop === "notice") {
      daysRef.current?.focus();
      daysRef.current?.select();
    }
  }, [pop]);

  if (!canNotice && !canInactive && !canSuspend && !canExit) return null;

  return (
    <>
      <div className="flex items-center gap-1">
        {canNotice ? (
          <ActionIcon label="Notice period" tone="#b45309" onClick={() => setPop("notice")}>
            <path d="M7 3v3M17 3v3M4 9h16" />
            <rect x="4" y="5" width="16" height="15" rx="2" />
          </ActionIcon>
        ) : null}
        {canInactive ? (
          <ActionIcon label="Inactive" tone="#475569" onClick={() => setPop("inactive")}>
            <path d="M9 6v12M15 6v12" />
          </ActionIcon>
        ) : null}
        {canSuspend ? (
          <ActionIcon label="Suspend" tone="#b45309" onClick={() => setPop("suspend")}>
            <path d="M8 5h3v14H8zM13 5h3v14h-3z" />
          </ActionIcon>
        ) : null}
        {canExit ? (
          <ActionIcon label="Exit" tone="#b91c1c" onClick={() => setPop("exit")}>
            <path d="M10 7V5h9v14h-9v-2" />
            <path d="M4 12h9M10 9l3 3-3 3" />
          </ActionIcon>
        ) : null}
      </div>
      {pop === "notice" ? (
        <PeopleOverlay title="Notice period" tone="#b45309" compact closeOnScrim onClose={() => setPop(null)}>
          <NoticePop user={user} access={access} daysRef={daysRef} onSaved={onSaved} onClose={() => setPop(null)} />
        </PeopleOverlay>
      ) : null}
      {pop === "inactive" ? (
        <PeopleOverlay title="Inactive" tone="#475569" compact={!inactive} closeOnScrim onClose={() => setPop(null)}>
          <InactivePop user={user} onSaved={onSaved} onClose={() => setPop(null)} />
          {inactive ? <ReturnForm userId={user.id} onSaved={onSaved} /> : null}
        </PeopleOverlay>
      ) : null}
      {pop === "suspend" ? (
        <PeopleOverlay title="Suspend" tone="#b45309" compact closeOnScrim onClose={() => setPop(null)}>
          <SuspendPop userId={user.id} onSaved={onSaved} onClose={() => setPop(null)} />
        </PeopleOverlay>
      ) : null}
      {pop === "exit" ? (
        <PeopleOverlay title={`Exit ${user.fullName}`} tone="#b91c1c" closeOnScrim onClose={() => setPop(null)}>
          <ExitPop user={user} board={board} onSaved={onSaved} onClose={() => setPop(null)} />
        </PeopleOverlay>
      ) : null}
    </>
  );
}

function ActionIcon({
  label,
  tone,
  onClick,
  children,
}: {
  label: string;
  tone: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="inline-flex h-8 w-8 items-center justify-center rounded-full border-0 bg-transparent text-[var(--icon)] transition-transform duration-200 ease-[cubic-bezier(0.2,0.8,0.2,1)] hover:-translate-y-px hover:scale-[1.12] active:translate-y-0 active:scale-[0.94] active:duration-[80ms] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--crm-accent)] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
      style={{ color: tone, "--icon": tone } as CSSProperties}
    >
      <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
        {children}
      </svg>
    </button>
  );
}

function NoticePop({
  user,
  access,
  daysRef,
  onSaved,
  onClose,
}: {
  user: EmploymentUser;
  access: EmploymentAccess;
  daysRef: RefObject<HTMLInputElement | null>;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [days, setDays] = useState(String(access.noticeDefaultDays));
  const [countSundays, setCountSundays] = useState(access.noticeCountSundaysDefault);
  const [allowNewLeads, setAllowNewLeads] = useState(false);
  const [cancelNote, setCancelNote] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState<null | "set" | "cancel">(null);
  const onNotice = user.employmentStatus === "NOTICE";
  const dayCount = Math.round(Number(days));
  const end = noticeEndLabel(dayCount, countSundays);
  const preview = end
    ? `${dayCount} day${dayCount === 1 ? "" : "s"} · Sundays ${countSundays ? "counted" : "skipped"} · ends ${end}`
    : "Enter at least 1 day.";

  async function run(action: () => Promise<unknown>, message: string) {
    setBusy(true);
    setError("");
    setSaved("");
    try {
      await action();
      await onSaved();
      setAsk(null);
      setSaved(message);
    } catch (err) {
      setError(employmentErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (ask === "set") {
    return (
      <SureStep
        action={`${onNotice ? "Extend notice" : "Set notice"} for ${user.fullName}.`}
        why={preview}
        phrase="notice"
        tone="#b45309"
        busy={busy}
        error={error}
        onBack={() => { setAsk(null); setError(""); }}
        onCancel={onClose}
        onConfirm={() => {
          void run(
            () => userEmploymentApi.setNotice(user.id, { days: dayCount, allowNewLeads, countSundays }),
            `Saved. Notice ends ${end}.`,
          );
        }}
      />
    );
  }

  if (ask === "cancel") {
    return (
      <SureStep
        action={`Cancel notice for ${user.fullName}. They return to currently employed.`}
        why={cancelNote.trim()}
        phrase="notice"
        tone="#b45309"
        busy={busy}
        error={error}
        onBack={() => { setAsk(null); setError(""); }}
        onCancel={onClose}
        onConfirm={() => {
          void run(
            () => userEmploymentApi.cancelNotice(user.id, cancelNote.trim()),
            "Saved. Notice is cancelled and they are currently employed.",
          );
        }}
      />
    );
  }

  return (
    <form
      className="people-pop-step flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!end) {
          setError("Enter at least 1 day.");
          setSaved("");
          return;
        }
        setError("");
        setSaved("");
        setAsk("set");
      }}
    >
      {onNotice && user.noticeEndsOn ? (
        <p className="text-[13px] text-[var(--crm-text-muted)]">Current end date {formatIsoDate(user.noticeEndsOn)}.</p>
      ) : null}
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="font-medium">Days</span>
        <span className="flex h-11 items-center overflow-hidden rounded-xl border border-[var(--crm-border)] bg-[var(--crm-input-bg)]">
          <button type="button" className="h-11 w-11 text-[16px] text-[var(--crm-text-muted)] transition duration-200 ease-out hover:bg-[color-mix(in_srgb,#b45309_10%,transparent)] hover:text-[#b45309] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100" aria-label="Fewer days" onClick={() => setDays(String(Math.max(1, (dayCount || 1) - 1)))}>−</button>
          <input
            ref={daysRef}
            className="h-11 min-w-0 flex-1 bg-transparent text-center text-[16px] font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={days}
            onFocus={(event) => event.target.select()}
            onChange={(event) => { setDays(event.target.value); setError(""); setSaved(""); }}
          />
          <button type="button" className="h-11 w-11 text-[16px] text-[var(--crm-text-muted)] transition duration-200 ease-out hover:bg-[color-mix(in_srgb,#b45309_10%,transparent)] hover:text-[#b45309] active:scale-95 motion-reduce:transition-none motion-reduce:active:scale-100" aria-label="More days" onClick={() => setDays(String((dayCount || 0) + 1))}>+</button>
        </span>
      </label>
      <Switch checked={countSundays} onChange={setCountSundays} label="Count Sundays" tone="#b45309" />
      <Switch checked={allowNewLeads} onChange={setAllowNewLeads} label="Allow new leads" tone="#b45309" />
      <p
        key={preview}
        className="people-pop-step rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed"
        style={{ background: "color-mix(in srgb, #b45309 10%, var(--crm-surface))", boxShadow: "inset 3px 0 0 #b45309" }}
      >
        {preview}
      </p>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButtonClass} disabled={busy}>{onNotice ? "Extend notice" : "Set notice"}</button>
        {onNotice ? (
          <button
            type="button"
            className={quietButtonClass}
            disabled={busy}
            onClick={() => {
              if (!cancelNote.trim()) {
                setError("Add a reason to cancel notice.");
                setSaved("");
                return;
              }
              setError("");
              setSaved("");
              setAsk("cancel");
            }}
          >
            Cancel notice
          </button>
        ) : null}
      </div>
      {onNotice ? (
        <label className="flex flex-col gap-1.5 text-[13px]">
          <span>Reason for cancelling</span>
          <input className={inputClass} value={cancelNote} placeholder="Resignation withdrawn" onChange={(event) => { setCancelNote(event.target.value); setError(""); setSaved(""); }} />
        </label>
      ) : null}
      <Message error={error} saved={saved} />
    </form>
  );
}

function InactivePop({ user, onSaved, onClose }: { user: EmploymentUser; onSaved: () => Promise<void>; onClose: () => void }) {
  const editing = isInactive(user);
  const [note, setNote] = useState("");
  const [days, setDays] = useState(String(user.inactiveDayCount && user.inactiveDayCount > 0 ? user.inactiveDayCount : 5));
  const [auto, setAuto] = useState(user.inactiveAuto === true);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const why = note.trim();
  const dayCount = Math.round(Number(days));
  const end = inactiveEndLabel(dayCount, editing ? user.inactiveStartedOn : "");
  const preview = end
    ? `${dayCount} day${dayCount === 1 ? "" : "s"} · every day counts · ends ${end} · ${auto ? "Auto" : "Manual"}`
    : "Enter at least 1 day.";

  function save() {
    setBusy(true);
    setError("");
    setSaved("");
    void userEmploymentApi.markInactive(user.id, { ...(why ? { note: why } : {}), days: dayCount, auto })
      .then(() => onSaved())
      .then(() => {
        setAsk(false);
        setSaved(auto
          ? "Saved. They are inactive, and become active on the end date."
          : "Saved. They are inactive. Make them active when the days end.");
      })
      .catch((err) => setError(employmentErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  if (ask) {
    return (
      <SureStep
        action={editing ? `Update inactive days for ${user.fullName}.` : `Mark ${user.fullName} inactive. Login and new leads stop.`}
        why={[preview, why || user.inactiveReason].filter(Boolean).join("\n")}
        phrase="inactive"
        tone="#475569"
        busy={busy}
        error={error}
        onBack={() => { setAsk(false); setError(""); }}
        onCancel={onClose}
        onConfirm={save}
      />
    );
  }

  return (
    <form
      className="people-pop-step flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!editing && !why) {
          setError("Add a reason.");
          setSaved("");
          return;
        }
        if (!end) {
          setError("Enter at least 1 day.");
          setSaved("");
          return;
        }
        setError("");
        setSaved("");
        setAsk(true);
      }}
    >
      {editing && user.inactiveStartedOn ? (
        <p className="text-[13px] text-[var(--crm-text-muted)]">Started {formatIsoDate(user.inactiveStartedOn)}. A new day count keeps that start date.</p>
      ) : null}
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="font-medium">{editing ? "Reason, if it changed" : "Reason"}</span>
        <input className={inputClass} value={note} placeholder={user.inactiveReason || "On holiday"} onChange={(event) => { setNote(event.target.value); setError(""); setSaved(""); }} />
      </label>
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span className="font-medium">Days</span>
        <span className="flex h-11 items-center overflow-hidden rounded-xl border border-[var(--crm-border)] bg-[var(--crm-input-bg)]">
          <button type="button" className="h-11 w-11 text-[16px] text-[var(--crm-text-muted)] transition duration-200 ease-out hover:bg-[color-mix(in_srgb,#475569_10%,transparent)] hover:text-[#475569] active:scale-95 motion-reduce:transition-none" aria-label="Fewer days" onClick={() => setDays(String(Math.max(1, (dayCount || 1) - 1)))}>−</button>
          <input
            className="h-11 min-w-0 flex-1 bg-transparent text-center text-[16px] font-semibold outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            type="number"
            min={1}
            step={1}
            inputMode="numeric"
            value={days}
            onFocus={(event) => event.target.select()}
            onChange={(event) => { setDays(event.target.value); setError(""); setSaved(""); }}
          />
          <button type="button" className="h-11 w-11 text-[16px] text-[var(--crm-text-muted)] transition duration-200 ease-out hover:bg-[color-mix(in_srgb,#475569_10%,transparent)] hover:text-[#475569] active:scale-95 motion-reduce:transition-none" aria-label="More days" onClick={() => setDays(String((dayCount || 0) + 1))}>+</button>
        </span>
      </label>
      <div className="grid grid-cols-2 gap-2">
        {([false, true] as const).map((value) => (
          <button
            key={value ? "auto" : "manual"}
            type="button"
            onClick={() => { setAuto(value); setError(""); }}
            className={`rounded-2xl border px-3 py-3 text-left transition duration-200 ease-out motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(auto === value)}`}
          >
            <span className="block text-[13px] font-semibold">{value ? "Auto" : "Manual"}</span>
            <span className="mt-0.5 block text-[12px] text-[var(--crm-text-muted)]">
              {value ? "Active again on the end date" : "Ask to make them active"}
            </span>
          </button>
        ))}
      </div>
      <p key={preview} className="people-pop-step rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed" style={{ background: "color-mix(in srgb, #475569 10%, var(--crm-surface))", boxShadow: "inset 3px 0 0 #475569" }}>
        {preview}
      </p>
      <button type="submit" className={primaryButtonClass} disabled={busy}>{editing ? "Update inactive" : "Mark inactive"}</button>
      <Message error={error} saved={saved} />
    </form>
  );
}

function SuspendPop({ userId, onSaved, onClose }: { userId: number; onSaved: () => Promise<void>; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);
  const why = note.trim();

  function save() {
    setBusy(true);
    setError("");
    setSaved("");
    void userEmploymentApi.suspendRequest(userId, why)
      .then(() => onSaved())
      .then(() => {
        setAsk(false);
        setSaved("Saved. Suspend is waiting for approval.");
      })
      .catch((err) => setError(employmentErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  if (ask) {
    return (
      <SureStep
        action="Request a suspend. It waits for approval, and leads move when it is approved."
        why={why}
        phrase="suspend"
        tone="#b45309"
        busy={busy}
        error={error}
        onBack={() => { setAsk(false); setError(""); }}
        onCancel={onClose}
        onConfirm={save}
      />
    );
  }

  return (
    <form
      className="people-pop-step flex flex-col gap-3.5"
      onSubmit={(event) => {
        event.preventDefault();
        if (!why) {
          setError("Add a reason to suspend.");
          setSaved("");
          return;
        }
        setError("");
        setSaved("");
        setAsk(true);
      }}
    >
      <p className="text-[13px] text-[var(--crm-text-muted)]">This waits for approval. Leads move when it is approved. The account stays.</p>
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span>Reason</span>
        <input className={inputClass} value={note} placeholder="Access removed pending review" onChange={(event) => { setNote(event.target.value); setError(""); setSaved(""); }} />
      </label>
      <button type="submit" className={primaryButtonClass} disabled={busy}>Request suspend</button>
      <Message error={error} saved={saved} />
    </form>
  );
}

function ReturnForm({ userId, onSaved }: { userId: number; onSaved: () => Promise<void> }) {
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="people-pop-step mt-2 flex flex-col gap-3.5 border-t border-[var(--crm-border)] pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!note.trim()) {
          setError("Add a reason.");
          setSaved("");
          return;
        }
        setBusy(true);
        setError("");
        setSaved("");
        void userEmploymentApi.returnFromInactive(userId, note.trim())
          .then(() => onSaved())
          .then(() => setSaved("Saved. They are active again. A running notice returns them to On notice."))
          .catch((err) => setError(employmentErrorMessage(err)))
          .finally(() => setBusy(false));
      }}
    >
      <p className="text-[13px] font-medium">Make active now</p>
      <p className="text-[12px] text-[var(--crm-text-muted)]">This brings them back before the end date. A running notice returns them to On notice.</p>
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span>Return note</span>
        <input className={inputClass} value={note} placeholder="Back from holiday" onChange={(event) => { setNote(event.target.value); setError(""); setSaved(""); }} />
      </label>
      <button type="submit" className={primaryButtonClass} disabled={busy}>Make active</button>
      <Message error={error} saved={saved} />
    </form>
  );
}

function LoginForm({ user }: { user: EmploymentUser }) {
  const exited = user.employmentStatus === "EXITED" || user.employmentStatus === "SUSPENDED";
  const [allow, setAllow] = useState(exited ? user.exitLoginAllowed : user.noticeLoginAllowed);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const today = new Date().toISOString().slice(0, 10);
  const hint = exited
    ? "Login while exited. New leads stay off."
    : user.noticeEndsOn && user.noticeEndsOn >= today
      ? `Login still works through ${formatIsoDate(user.noticeEndsOn)}. This switch applies from the next day.`
      : "Login is blocked. Turn this on to let them sign in while they stay on notice.";

  return (
    <div className="flex flex-col gap-2 border-t border-[var(--crm-border)] pt-4">
      <h3 className="text-[15px] font-medium">Login</h3>
      <Switch
        checked={allow}
        tone={exited ? "#334155" : "#b45309"}
        label="Allow login"
        onChange={(next) => {
          setAllow(next);
          setError("");
          setSaved("");
          const request = exited
            ? userEmploymentApi.exitLogin(user.id, next)
            : userEmploymentApi.noticeLogin(user.id, next);
          void request
            .then(() => setSaved(next ? "Saved. Login is allowed." : "Saved. Login is blocked."))
            .catch((err) => {
              setAllow(!next);
              setError(employmentErrorMessage(err));
            });
        }}
      />
      <p className="text-[13px] text-[var(--crm-text-muted)]">{hint}</p>
      <Message error={error} saved={saved} />
    </div>
  );
}

function ReopenForm({
  user,
  pending,
  onSaved,
}: {
  user: EmploymentUser;
  pending: boolean;
  onSaved: () => Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [rejectNote, setRejectNote] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="flex flex-col gap-3 border-t border-[var(--crm-border)] pt-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!note.trim()) {
          setError("Add a reason to reopen.");
          setSaved("");
          return;
        }
        setBusy(true);
        setError("");
        setSaved("");
        void userEmploymentApi.reopen(user.id, note.trim())
          .then(() => onSaved())
          .then(() => setSaved("Saved. They are currently employed. Leads stay where they are."))
          .catch((err) => setError(employmentErrorMessage(err)))
          .finally(() => setBusy(false));
      }}
    >
      <h3 className="text-[15px] font-medium">Reopen</h3>
      <p className="text-[13px] text-[var(--crm-text-muted)]">
        {pending ? `Reopen is waiting. ${user.pendingNote}` : "They return to currently employed. Leads stay where they are."}
      </p>
      <label className="flex flex-col gap-1.5 text-[13px]">
        <span>Reason</span>
        <input className={inputClass} value={note} placeholder="Rejoined the team" onChange={(event) => { setNote(event.target.value); setError(""); setSaved(""); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButtonClass} disabled={busy}>Reopen account</button>
        {pending ? (
          <button
            type="button"
            className={quietButtonClass}
            disabled={busy}
            onClick={() => {
              if (!rejectNote.trim() && !note.trim()) {
                setError("Add a reason to reject.");
                setSaved("");
                return;
              }
              const reason = rejectNote.trim() || note.trim();
              setBusy(true);
              setError("");
              setSaved("");
              void userEmploymentApi.reject(user.id, reason)
                .then(() => onSaved())
                .then(() => setSaved("Saved. The request is closed."))
                .catch((err) => setError(employmentErrorMessage(err)))
                .finally(() => setBusy(false));
            }}
          >
            Reject
          </button>
        ) : null}
      </div>
      {pending ? (
        <label className="flex flex-col gap-1.5 text-[13px]">
          <span>Reject note</span>
          <input className={inputClass} value={rejectNote} placeholder="Not rejoining" onChange={(event) => setRejectNote(event.target.value)} />
        </label>
      ) : null}
      <Message error={error} saved={saved} />
    </form>
  );
}

const exitButtonClass =
  "inline-flex h-10 items-center justify-center rounded-xl bg-[#b91c1c] px-4 text-[13px] font-medium text-white shadow-[0_8px_16px_rgba(185,28,28,0.22)] transition duration-200 ease-out hover:-translate-y-px hover:brightness-105 active:translate-y-0 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100";

function exitPickClass(selected: boolean): string {
  return selected
    ? "border-[#b91c1c] bg-[color-mix(in_srgb,#b91c1c_10%,var(--crm-surface))]"
    : "border-[var(--crm-border)] bg-[var(--crm-surface)] hover:-translate-y-px hover:border-[#b91c1c] hover:bg-[color-mix(in_srgb,#b91c1c_6%,var(--crm-surface))]";
}

function bucketCount(bucket: LeadBucket): number {
  return bucket.count || bucket.leadKeys.length;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

type ExitFlowStep = "leads" | "recipients" | "distribution" | "reason";
type ExitNav = ExitFlowStep | "confirm";
type ExitStep = ExitFlowStep | "sure" | "done";

function ExitStepper({
  steps,
  current,
  onSelect,
}: {
  steps: ExitNav[];
  current: ExitNav;
  onSelect: (step: ExitFlowStep) => void;
}) {
  const labels: Record<ExitNav, string> = {
    leads: "Leads",
    recipients: "Recipients",
    distribution: "Distribution",
    reason: "Reason",
    confirm: "Confirm",
  };
  const index = Math.max(0, steps.indexOf(current));
  return (
    <nav aria-label="Exit steps" className="flex items-center">
      {steps.map((id, i) => {
        const done = i < index;
        const active = i === index;
        return (
          <div key={id} className="flex min-w-0 flex-1 items-center">
            <button
              type="button"
              disabled={i > index}
              onClick={() => { if (i <= index && id !== "confirm") onSelect(id); }}
              className="flex min-w-0 flex-col items-center gap-1 rounded-xl px-1 transition duration-200 enabled:hover:-translate-y-px disabled:cursor-default motion-reduce:transition-none motion-reduce:enabled:hover:translate-y-0"
            >
              <span className={`flex h-7 w-7 items-center justify-center rounded-full text-[12px] font-semibold transition duration-200 ${active || done ? "bg-[#b91c1c] text-white" : "border border-[var(--crm-border)] bg-[var(--crm-surface)] text-[var(--crm-text-muted)]"}`}>
                {done ? "✓" : i + 1}
              </span>
              <span className={`max-w-full truncate text-center text-[10px] leading-tight ${active ? "font-semibold text-[var(--crm-text-primary)]" : "font-medium text-[var(--crm-text-muted)]"}`}>
                {labels[id]}
              </span>
            </button>
            {i < steps.length - 1 ? (
              <span className={`mx-1 mb-4 h-px flex-1 ${done ? "bg-[#b91c1c]" : "bg-[var(--crm-border)]"}`} aria-hidden="true" />
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}

function ExitPop({
  user,
  board,
  onSaved,
  onClose,
}: {
  user: EmploymentUser;
  board: EmploymentBoard;
  onSaved: () => Promise<void>;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [loadError, setLoadError] = useState("");
  const [lost, setLost] = useState(false);
  const [closed, setClosed] = useState(false);
  const [noMilestone, setNoMilestone] = useState(false);
  const [split, setSplit] = useState<"AUTO" | "MANUAL">("AUTO");
  const [manualStyle, setManualStyle] = useState<"percent" | "count">("percent");
  const [picked, setPicked] = useState<number[]>([]);
  const [percents, setPercents] = useState<Record<number, string>>({});
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [managerId, setManagerId] = useState("");
  const [note, setNote] = useState("");
  const [whoQuery, setWhoQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState<ExitStep>("leads");
  const [outgoing, setOutgoing] = useState<ExitStep | null>(null);
  const [dir, setDir] = useState<"forward" | "back">("forward");
  const [leadBasis, setLeadBasis] = useState<null | "status" | "milestone">(null);
  const [milestoneOn, setMilestoneOn] = useState<Record<string, boolean>>({});
  const [milestoneLost, setMilestoneLost] = useState<Record<string, boolean>>({});
  const [includeNoMilestone, setIncludeNoMilestone] = useState(false);
  const [justChose, setJustChose] = useState(false);
  const slideTimer = useRef<number | null>(null);

  useEffect(() => () => {
    if (slideTimer.current != null) window.clearTimeout(slideTimer.current);
  }, []);

  useEffect(() => {
    if (!justChose) return;
    const timer = window.setTimeout(() => setJustChose(false), 460);
    return () => window.clearTimeout(timer);
  }, [justChose]);

  useEffect(() => {
    let live = true;
    setDetail(null);
    setLoadError("");
    void userEmploymentApi.user(user.id)
      .then((next) => { if (live) setDetail(next); })
      .catch((err) => { if (live) setLoadError(employmentErrorMessage(err)); });
    return () => { live = false; };
  }, [user.id]);

  const pool = useMemo(() => boardPeople(board).filter((person) => person.id !== user.id), [board, user.id]);
  const track = employmentTrack(user.role);
  const recipients = pool.filter((person) => employmentTrack(person.role) === track && canTakeLeads(person));
  const managers = pool.filter((person) => (
    isManagerRole(person.role)
    && employmentTrack(person.role) === track
    && person.employmentStatus === "CURRENT"
    && person.active
  ));

  if (loadError && !detail) return <Message error={loadError} saved="" />;
  if (!detail) return <p className="text-[13px] text-[var(--crm-text-muted)]">Loading their leads…</p>;
  const loaded = detail;

  const leads = loaded.leads;
  const hasLeads = leads.mandatoryCount > 0
    || bucketCount(leads.lost) > 0
    || bucketCount(leads.closed) > 0
    || bucketCount(leads.noMilestone) > 0
    || leads.milestones.some((row) => bucketCount(row.won) + bucketCount(row.lost) + bucketCount(row.hold) > 0);

  if (hasLeads && !leadBasis) {
    const required = new Set([...leads.active.leadKeys, ...leads.hold.leadKeys]);
    function chooseStatus() {
      setError("");
      setJustChose(true);
      setLeadBasis("status");
    }
    function chooseMilestone() {
      const on: Record<string, boolean> = {};
      for (const row of leads.milestones) {
        const rowKeys = [...row.won.leadKeys, ...row.hold.leadKeys, ...row.lost.leadKeys];
        on[row.milestone] = rowKeys.some((key) => required.has(key));
      }
      setMilestoneOn(on);
      setMilestoneLost({});
      setIncludeNoMilestone(leads.noMilestone.leadKeys.some((key) => required.has(key)));
      setError("");
      setJustChose(true);
      setLeadBasis("milestone");
    }
    return (
      <div className="flex flex-col gap-3">
        <div>
          <p className="text-[15px] font-semibold">How should the leads be selected?</p>
          <p className="mt-1 text-[13px] text-[var(--crm-text-muted)]">This choice is not a step. The handover starts after you pick one.</p>
        </div>
        <button
          type="button"
          onClick={chooseStatus}
          className={`rounded-2xl border px-3.5 py-3 text-left transition duration-200 ease-out motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(false)}`}
        >
          <span className="block text-[14px] font-semibold">By status</span>
          <span className="mt-0.5 block text-[12px] text-[var(--crm-text-muted)]">Active, hold, lost, and closed.</span>
        </button>
        <button
          type="button"
          onClick={chooseMilestone}
          disabled={leads.milestones.length === 0}
          className={`rounded-2xl border px-3.5 py-3 text-left transition duration-200 ease-out disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(false)}`}
        >
          <span className="block text-[14px] font-semibold">By milestone</span>
          <span className="mt-0.5 block text-[12px] text-[var(--crm-text-muted)]">
            {leads.milestones.length === 0
              ? "No milestones on these leads."
              : leads.milestones.map((row) => row.milestone).slice(0, 3).join(", ")}
          </span>
        </button>
      </div>
    );
  }

  const flow: ExitFlowStep[] = [];
  if (hasLeads) flow.push("leads");
  if (hasLeads || loaded.teamCount > 0) flow.push("recipients");
  if (hasLeads) flow.push("distribution");
  flow.push("reason");
  const shown: ExitStep = step === "sure" || step === "done" || flow.includes(step as ExitFlowStep) ? step : flow[0];
  const nav: ExitNav[] = [...flow, "confirm"];
  const currentNav: ExitNav = shown === "sure" ? "confirm" : (flow.includes(shown as ExitFlowStep) ? shown as ExitFlowStep : flow[0]);

  const requiredKeys = new Set([...leads.active.leadKeys, ...leads.hold.leadKeys]);
  const statusKeys = uniqueKeys([
    leads.active,
    leads.hold,
    ...(lost ? [leads.lost] : []),
    ...(closed ? [leads.closed] : []),
    ...(noMilestone ? [leads.noMilestone] : []),
  ]);
  const milestonePool = new Set([
    ...leads.milestones.flatMap((row) => [...row.won.leadKeys, ...row.hold.leadKeys, ...row.lost.leadKeys]),
    ...leads.noMilestone.leadKeys,
  ]);
  const outsideRequired = [...requiredKeys].filter((key) => key && !milestonePool.has(key));
  const milestoneKeys = uniqueKeys([
    ...leads.milestones.flatMap((row) => (
      milestoneOn[row.milestone]
        ? [row.won, row.hold, ...(milestoneLost[row.milestone] ? [row.lost] : [])]
        : []
    )),
    ...(includeNoMilestone ? [leads.noMilestone] : []),
    { count: outsideRequired.length, leadKeys: outsideRequired },
  ]);
  const keys = leadBasis === "milestone" ? milestoneKeys : statusKeys;
  const uncoveredRequired = leadBasis === "milestone"
    ? [...requiredKeys].filter((key) => milestonePool.has(key) && !keys.includes(key)).length
    : 0;
  const missingKeys = leadBasis !== "milestone" && leads.mandatoryCount > 0 && uniqueKeys([leads.active, leads.hold]).length === 0;
  const parts = autoParts(keys.length, picked.length);
  const pickedPeople = recipients.filter((person) => picked.includes(person.id));
  const percentSum = pickedPeople.reduce((sum, person) => sum + (Number(percents[person.id]) || 0), 0);
  const countSum = pickedPeople.reduce((sum, person) => sum + (Number(counts[person.id]) || 0), 0);
  const query = whoQuery.trim().toLowerCase();
  const shownPeople = recipients.filter((person) => picked.includes(person.id) || person.fullName.toLowerCase().includes(query));
  const manager = managers.find((person) => String(person.id) === managerId);

  function fail(message: string) {
    setError(message);
  }

  function togglePerson(id: number) {
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    setError("");
  }

  function validate(current: ExitFlowStep): boolean {
    if (current === "leads") {
      if (missingKeys) {
        fail("Lead keys did not load. Close this and open Exit again.");
        return false;
      }
      if (leadBasis === "milestone" && keys.length === 0) {
        fail("Select at least one milestone.");
        return false;
      }
      if (uncoveredRequired > 0) {
        fail("Active and hold leads must be included. Keep the milestones that contain them.");
        return false;
      }
    }
    if (current === "recipients") {
      if (loaded.teamCount > 0 && !managerId) {
        fail("Choose the manager for this team.");
        return false;
      }
      if (keys.length > 0 && picked.length === 0) {
        fail("Select at least one recipient.");
        return false;
      }
    }
    if (current === "distribution" && split === "MANUAL" && keys.length > 0) {
      if (manualStyle === "percent" && percentSum !== 100) {
        fail("Percents must add up to 100.");
        return false;
      }
      if (manualStyle === "count" && countSum !== keys.length) {
        fail(`Lead counts must add up to ${keys.length}.`);
        return false;
      }
    }
    if (current === "reason" && !note.trim()) {
      fail("Add a reason for this exit.");
      return false;
    }
    setError("");
    return true;
  }

  function goTo(next: ExitStep) {
    const order: ExitStep[] = [...flow, "sure"];
    const from = order.indexOf(shown);
    const to = order.indexOf(next);
    if (to < 0 || next === shown) return;
    setDir(to > from ? "forward" : "back");
    setOutgoing(shown);
    setStep(next);
    if (slideTimer.current != null) window.clearTimeout(slideTimer.current);
    slideTimer.current = window.setTimeout(() => setOutgoing(null), 460);
  }

  function goNext() {
    const current = flow.includes(shown as ExitFlowStep) ? shown as ExitFlowStep : flow[0];
    if (!validate(current)) return;
    const index = flow.indexOf(current);
    goTo(index < flow.length - 1 ? flow[index + 1] : "sure");
  }

  function goBack() {
    setError("");
    if (shown === "sure") {
      goTo("reason");
      return;
    }
    const index = flow.indexOf(shown as ExitFlowStep);
    if (index > 0) goTo(flow[index - 1]);
  }

  function commit() {
    const transfers: LeadTransfer[] = keys.length === 0 ? [] : [{
      leadKeys: keys,
      mode: split,
      recipients: pickedPeople.map((person) => {
        if (split === "AUTO") return { userId: person.id };
        if (manualStyle === "count") return { userId: person.id, count: Math.round(Number(counts[person.id]) || 0) };
        return { userId: person.id, percent: Math.round(Number(percents[person.id]) || 0) };
      }),
    }];
    setBusy(true);
    setError("");
    void userEmploymentApi.exitRequest(loaded.user.id, {
      note: note.trim(),
      ...(loaded.teamCount > 0 ? { teamToManagerId: Number(managerId) } : {}),
      transfers,
    })
      .then(() => onSaved())
      .then(() => setStep("done"))
      .catch((err) => setError(employmentErrorMessage(err)))
      .finally(() => setBusy(false));
  }

  const why = [
    note.trim(),
    keys.length > 0
      ? `${pickedPeople.map((person) => person.fullName).join(", ")} receive ${keys.length} ${keys.length === 1 ? "lead" : "leads"}${split === "AUTO" ? ", split automatically" : ""}.`
      : "No leads move.",
    loaded.teamCount > 0 ? `Team moves to ${manager?.fullName ?? "the chosen manager"}.` : "",
  ].filter(Boolean).join("\n");

  if (shown === "done") {
    return <Message error="" saved="Saved. They are exited." />;
  }

  const leadChoices: Array<{ label: string; count: number; checked: boolean; locked?: boolean; onChange?: (next: boolean) => void }> = [
    { label: "Active", count: bucketCount(leads.active), checked: true, locked: true },
    { label: "Hold", count: bucketCount(leads.hold), checked: true, locked: true },
  ];
  if (bucketCount(leads.lost) > 0) leadChoices.push({ label: "Lost", count: bucketCount(leads.lost), checked: lost, onChange: setLost });
  if (bucketCount(leads.closed) > 0) leadChoices.push({ label: "Closed", count: bucketCount(leads.closed), checked: closed, onChange: setClosed });
  if (bucketCount(leads.noMilestone) > 0) leadChoices.push({ label: "No milestone", count: bucketCount(leads.noMilestone), checked: noMilestone, onChange: setNoMilestone });

  function panel(which: ExitStep) {
    if (which === "sure") {
      return (
        <SureStep
          plain
          action={`Exit ${loaded.user.fullName} now. The account stays, and the selected leads move.`}
          why={why}
          phrase="exited"
          tone="#b91c1c"
          busy={busy}
          error={error}
          onBack={goBack}
          onCancel={onClose}
          onConfirm={commit}
        />
      );
    }
    if (which === "done") return null;
    return (
      <div className="flex flex-col gap-3.5">
        {which === "leads" ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-start justify-between gap-3">
              <p className="text-[13px] text-[var(--crm-text-muted)]">
                {leadBasis === "milestone"
                  ? "Select a milestone. Won and hold on it are already included. Select Lost only when those leads should move too."
                  : "Active and hold are already included. Select Lost or Closed only when those leads should move too."}
              </p>
              <button type="button" className="shrink-0 text-[12px] font-medium text-[var(--crm-accent)]" onClick={() => { setLeadBasis(null); setError(""); }}>
                Change
              </button>
            </div>
            {leadBasis === "milestone" ? (
              <div className="flex max-h-64 flex-col gap-2 overflow-y-auto pr-1">
                {leads.milestones.map((row) => {
                  const rowKeys = [...row.won.leadKeys, ...row.hold.leadKeys, ...row.lost.leadKeys];
                  const locked = rowKeys.some((key) => requiredKeys.has(key));
                  const on = Boolean(milestoneOn[row.milestone]);
                  const total = bucketCount(row.won) + bucketCount(row.lost) + bucketCount(row.hold);
                  return (
                    <div key={row.milestone} className={`rounded-2xl border px-3 py-2.5 transition duration-200 ease-out motion-reduce:transition-none ${on ? exitPickClass(true) : `${exitPickClass(false)} hover:shadow-[0_8px_16px_rgba(185,28,28,0.08)]`}`}>
                      <button
                        type="button"
                        disabled={locked}
                        onClick={() => setMilestoneOn((current) => ({ ...current, [row.milestone]: !on }))}
                        className="flex w-full items-center gap-3 text-left disabled:cursor-default"
                      >
                        <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${on ? "bg-[#b91c1c] text-white" : "border border-[var(--crm-border)] text-transparent"}`} aria-hidden="true">✓</span>
                        <span className="min-w-0 flex-1 text-[13px] font-semibold">{row.milestone}</span>
                        <span className="text-[12px] text-[var(--crm-text-muted)]">{total}</span>
                      </button>
                      {on ? (
                        <div className="mt-2 flex flex-wrap gap-1.5 pl-8">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#b91c1c] px-2.5 py-1 text-[11px] font-medium text-white">✓ Won · {bucketCount(row.won)}</span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#b91c1c] px-2.5 py-1 text-[11px] font-medium text-white">✓ Hold · {bucketCount(row.hold)}</span>
                          {bucketCount(row.lost) > 0 ? (
                            <button
                              type="button"
                              onClick={() => setMilestoneLost((current) => ({ ...current, [row.milestone]: !current[row.milestone] }))}
                              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-medium transition duration-200 ease-out motion-reduce:transition-none ${milestoneLost[row.milestone] ? "bg-[#b91c1c] text-white" : "bg-[var(--crm-surface)] text-[var(--crm-text-primary)] ring-1 ring-[var(--crm-border)] hover:-translate-y-px hover:ring-[#b91c1c]"}`}
                            >
                              {milestoneLost[row.milestone] ? "✓ " : ""}Lost · {bucketCount(row.lost)}
                            </button>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
                {bucketCount(leads.noMilestone) > 0 ? (
                  <button
                    type="button"
                    disabled={leads.noMilestone.leadKeys.some((key) => requiredKeys.has(key))}
                    onClick={() => setIncludeNoMilestone((current) => !current)}
                    className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left text-[13px] font-semibold transition duration-200 ease-out disabled:cursor-default motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(includeNoMilestone)}`}
                  >
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${includeNoMilestone ? "bg-[#b91c1c] text-white" : "border border-[var(--crm-border)] text-transparent"}`} aria-hidden="true">✓</span>
                    No milestone · {bucketCount(leads.noMilestone)}
                  </button>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {leadChoices.map((choice) => (
                  <button
                    key={choice.label}
                    type="button"
                    disabled={choice.locked}
                    onClick={() => choice.onChange?.(!choice.checked)}
                    className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[13px] font-medium transition duration-200 ease-out disabled:cursor-default motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${choice.checked ? "bg-[#b91c1c] text-white" : "bg-[var(--crm-surface)] text-[var(--crm-text-primary)] ring-1 ring-[var(--crm-border)] hover:-translate-y-px hover:ring-[#b91c1c]"}`}
                  >
                    {choice.checked ? "✓ " : ""}{choice.label} · {choice.count}
                  </button>
                ))}
              </div>
            )}
            <p className="rounded-2xl px-3.5 py-2.5 text-[13px]" style={{ background: "color-mix(in srgb, #b91c1c 10%, var(--crm-surface))", boxShadow: "inset 3px 0 0 #b91c1c" }}>
              {keys.length === 0 ? "No leads selected to transfer." : `${keys.length} ${keys.length === 1 ? "lead" : "leads"} selected to transfer.`}
            </p>
            {leads.bookingOrTokenCount > 0 ? (
              <p className="text-[12px] text-[var(--crm-text-muted)]">
                {leads.bookingOrTokenCount} of these leads have a booking or token. The booking moves only when that lead is included.
              </p>
            ) : null}
          </div>
        ) : null}
        {which === "recipients" ? (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-[var(--crm-text-muted)]">
              {hasLeads ? "Select the people who will receive these leads." : "Select the manager for this team."}
            </p>
            {hasLeads ? (
              recipients.length === 0 ? (
                <p className="rounded-xl bg-[var(--crm-surface-subtle)] px-3 py-2 text-[13px]">No one on this track can take leads right now.</p>
              ) : (
                <>
                  {recipients.length > 5 ? (
                    <input
                      className={inputClass}
                      value={whoQuery}
                      placeholder="Search a person"
                      onChange={(event) => setWhoQuery(event.target.value)}
                    />
                  ) : null}
                  <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
                    {shownPeople.map((person) => {
                      const selected = picked.includes(person.id);
                      return (
                        <button
                          key={person.id}
                          type="button"
                          onClick={() => togglePerson(person.id)}
                          className={`flex items-center gap-3 rounded-2xl border px-3 py-2.5 text-left transition duration-200 ease-out motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(selected)}`}
                        >
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold"
                            style={{ background: selected ? "#b91c1c" : "var(--crm-surface-subtle)", color: selected ? "#fff" : "var(--crm-text-primary)" }}
                          >
                            {initials(person.fullName)}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[13px] font-semibold">{person.fullName}</span>
                            <span className="block truncate text-[12px] text-[var(--crm-text-muted)]">{roleLabel(person.role)}</span>
                          </span>
                          <span className={`ml-auto flex h-5 w-5 items-center justify-center rounded-full text-[11px] font-semibold ${selected ? "bg-[#b91c1c] text-white" : "border border-[var(--crm-border)] text-transparent"}`} aria-hidden="true">✓</span>
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[12px] text-[var(--crm-text-muted)]">{picked.length === 0 ? "None selected" : `${picked.length} selected`}</p>
                </>
              )
            ) : null}
            {loaded.teamCount > 0 ? (
              <label className="flex flex-col gap-1.5 text-[13px]">
                <span className="font-medium">Team reports to</span>
                <p className="text-[12px] text-[var(--crm-text-muted)]">
                  {loaded.teamCount} {loaded.teamCount === 1 ? "person reports" : "people report"} to {loaded.user.fullName}.
                  {loaded.team.length > 0 ? ` ${loaded.team.map((person) => person.fullName).join(", ")}.` : ""}
                </p>
                <select className={inputClass} value={managerId} onChange={(event) => { setManagerId(event.target.value); setError(""); }}>
                  <option value="">Choose a manager</option>
                  {managers.map((person) => (
                    <option key={person.id} value={person.id}>{person.fullName}</option>
                  ))}
                </select>
              </label>
            ) : null}
          </div>
        ) : null}
        {which === "distribution" ? (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-[var(--crm-text-muted)]">
              Choose how the selected leads are transferred. Automatic shares are shown for the people you selected.
            </p>
            {keys.length === 0 ? (
              <p className="text-[13px] text-[var(--crm-text-muted)]">No leads selected to transfer.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  {(["AUTO", "MANUAL"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => { setSplit(mode); setError(""); }}
                      className={`rounded-2xl border px-3 py-3 text-left transition duration-200 ease-out motion-reduce:transition-none motion-reduce:hover:translate-y-0 ${exitPickClass(split === mode)}`}
                    >
                      <span className="flex items-center gap-2 text-[13px] font-semibold"><span className={`flex h-5 w-5 items-center justify-center rounded-full text-[11px] ${split === mode ? "bg-[#b91c1c] text-white" : "border border-[var(--crm-border)] text-transparent"}`} aria-hidden="true">✓</span>{mode === "AUTO" ? "Automatic" : "Manual"}</span>
                      <span className="mt-0.5 block text-[12px] text-[var(--crm-text-muted)]">
                        {mode === "AUTO" ? "Share the leads evenly" : "Set a percent or a count"}
                      </span>
                    </button>
                  ))}
                </div>
                {split === "AUTO" ? (
                  <div className="flex flex-col gap-2">
                    {pickedPeople.length === 0 ? (
                      <p className="rounded-2xl px-3.5 py-2.5 text-[13px]" style={{ background: "color-mix(in srgb, #b91c1c 10%, var(--crm-surface))", boxShadow: "inset 3px 0 0 #b91c1c" }}>
                        Select recipients before the shares can be shown.
                      </p>
                    ) : pickedPeople.map((person, index) => (
                      <div key={person.id} className="flex items-center gap-3 rounded-2xl border border-[var(--crm-border)] px-3 py-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#b91c1c] text-[11px] font-semibold text-white">
                          {initials(person.fullName)}
                        </span>
                        <span className="min-w-0 truncate text-[13px] font-semibold">{person.fullName}</span>
                        <span className="ml-auto text-[13px] font-semibold text-[#b91c1c]">{parts[index] ?? 0} {parts[index] === 1 ? "lead" : "leads"}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    <div className="flex gap-2">
                      {(["percent", "count"] as const).map((style) => (
                        <button
                          key={style}
                          type="button"
                          onClick={() => setManualStyle(style)}
                          className={`rounded-full px-3 py-1 text-[12px] font-medium transition duration-200 ease-out motion-reduce:transition-none ${manualStyle === style ? "bg-[#b91c1c] text-white" : "bg-[var(--crm-surface)] text-[var(--crm-text-primary)] ring-1 ring-[var(--crm-border)] hover:-translate-y-px hover:ring-[#b91c1c]"}`}
                        >
                          {manualStyle === style ? "✓ " : ""}{style === "percent" ? "Percent" : "Count"}
                        </button>
                      ))}
                    </div>
                    {pickedPeople.map((person) => (
                      <label key={person.id} className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-2 text-[13px]">
                        <span className="truncate">{person.fullName}</span>
                        <input
                          className={inputClass}
                          type="number"
                          min={0}
                          value={manualStyle === "percent" ? percents[person.id] ?? "" : counts[person.id] ?? ""}
                          onChange={(event) => {
                            const value = event.target.value;
                            if (manualStyle === "percent") setPercents((current) => ({ ...current, [person.id]: value }));
                            else setCounts((current) => ({ ...current, [person.id]: value }));
                            setError("");
                          }}
                        />
                      </label>
                    ))}
                    <p className="text-[12px] text-[var(--crm-text-muted)]">
                      {manualStyle === "percent" ? `${percentSum} of 100 percent.` : `${countSum} of ${keys.length} leads.`}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
        {which === "reason" ? (
          <label className="flex flex-col gap-1.5 text-[13px]">
            <span className="font-medium">Reason for this exit</span>
            <input className={inputClass} value={note} placeholder="Last working day" onChange={(event) => { setNote(event.target.value); setError(""); }} />
          </label>
        ) : null}
        <Message error={error} saved="" />
        <div className="flex items-center justify-between gap-2">
          {flow.indexOf(which) > 0 ? (
            <button type="button" className={quietButtonClass} onClick={goBack}>Back</button>
          ) : <span />}
          <button type="button" className={exitButtonClass} onClick={goNext}>Continue</button>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-3.5 ${justChose ? "exit-slide-in-right" : ""}`}>
      <ExitStepper steps={nav} current={currentNav} onSelect={(next) => { setError(""); goTo(next); }} />
      <div className="relative overflow-hidden">
        {outgoing ? (
          <div className={`pointer-events-none absolute inset-x-0 top-0 ${dir === "forward" ? "exit-slide-out-left" : "exit-slide-out-right"}`}>
            {panel(outgoing)}
          </div>
        ) : null}
        <div className={outgoing ? (dir === "forward" ? "exit-slide-in-right" : "exit-slide-in-left") : undefined}>
          {panel(shown)}
        </div>
      </div>
    </div>
  );
}

function HandoverForm({
  mode,
  detail,
  recipients,
  managers,
  onSaved,
  onBlocked,
}: {
  mode: "exit" | "suspend";
  detail: PersonDetail;
  recipients: EmploymentUser[];
  managers: EmploymentUser[];
  onSaved: () => Promise<void>;
  onBlocked: (message: string) => void;
}) {
  const leads = detail.leads;
  const [lost, setLost] = useState(false);
  const [closed, setClosed] = useState(false);
  const [noMilestone, setNoMilestone] = useState(false);
  const [split, setSplit] = useState<"AUTO" | "MANUAL">("AUTO");
  const [manualStyle, setManualStyle] = useState<"percent" | "count">("percent");
  const [picked, setPicked] = useState<number[]>([]);
  const [percents, setPercents] = useState<Record<number, string>>({});
  const [counts, setCounts] = useState<Record<number, string>>({});
  const [managerId, setManagerId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState("");
  const [busy, setBusy] = useState(false);
  const [ask, setAsk] = useState(false);

  const keys = uniqueKeys([
    leads.active,
    leads.hold,
    ...(lost ? [leads.lost] : []),
    ...(closed ? [leads.closed] : []),
    ...(noMilestone ? [leads.noMilestone] : []),
  ]);
  const mandatoryKeys = uniqueKeys([leads.active, leads.hold]);
  const missingKeys = leads.mandatoryCount > 0 && mandatoryKeys.length === 0;
  const parts = autoParts(keys.length, picked.length);
  const pickedPeople = recipients.filter((person) => picked.includes(person.id));
  const percentSum = pickedPeople.reduce((sum, person) => sum + (Number(percents[person.id]) || 0), 0);
  const countSum = pickedPeople.reduce((sum, person) => sum + (Number(counts[person.id]) || 0), 0);

  function togglePerson(id: number) {
    setPicked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    setError("");
    setSaved("");
  }

  function fail(message: string) {
    setError(message);
    setSaved("");
  }

  function catchError(err: unknown) {
    const message = employmentErrorMessage(err);
    if (err instanceof UserEmploymentApiError && err.status === 409 && /already exited/i.test(message)) {
      onBlocked(message);
      return;
    }
    setError(message);
  }

  function commit() {
    const transfers: LeadTransfer[] = keys.length === 0 ? [] : [{
      leadKeys: keys,
      mode: split,
      recipients: pickedPeople.map((person) => {
        if (split === "AUTO") return { userId: person.id };
        if (manualStyle === "count") return { userId: person.id, count: Math.round(Number(counts[person.id]) || 0) };
        return { userId: person.id, percent: Math.round(Number(percents[person.id]) || 0) };
      }),
    }];
    const body = {
      note: note.trim(),
      ...(detail.teamCount > 0 ? { teamToManagerId: Number(managerId) } : {}),
      transfers,
    };
    setBusy(true);
    setError("");
    setSaved("");
    const request = mode === "exit"
      ? userEmploymentApi.exitRequest(detail.user.id, body)
      : userEmploymentApi.approve(detail.user.id, body);
    void request
      .then(() => onSaved())
      .then(() => {
        setAsk(false);
        setSaved(mode === "exit"
          ? "Saved. They are exited."
          : "Saved. They are suspended and the selected leads were handed over.");
      })
      .catch(catchError)
      .finally(() => setBusy(false));
  }

  if (ask) {
    return (
      <SureStep
        action={mode === "exit"
          ? `Exit ${detail.user.fullName} now. The account stays, and the selected leads move.`
          : `Approve the suspend for ${detail.user.fullName}. The selected leads move and they are exited.`}
        why={note.trim()}
        phrase={mode === "exit" ? "exited" : "suspend"}
        tone={mode === "exit" ? "#b91c1c" : "#b45309"}
        busy={busy}
        error={error}
        onBack={() => { setAsk(false); setError(""); }}
        onCancel={() => { setAsk(false); setError(""); }}
        onConfirm={commit}
      />
    );
  }

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!note.trim()) {
          fail("Add a reason.");
          return;
        }
        if (missingKeys) {
          fail(mode === "exit"
            ? "Lead keys did not load. Open this person again before exiting."
            : "Lead keys did not load. Open this person again before approving.");
          return;
        }
        if (detail.teamCount > 0 && !managerId) {
          fail("Choose the manager for this team.");
          return;
        }
        if (keys.length > 0 && picked.length === 0) {
          fail("Choose at least one receiver.");
          return;
        }
        if (split === "MANUAL" && keys.length > 0) {
          if (manualStyle === "percent" && percentSum !== 100) {
            fail("Percents must add up to 100.");
            return;
          }
          if (manualStyle === "count" && countSum !== keys.length) {
            fail(`Lead counts must add up to ${keys.length}.`);
            return;
          }
        }
        setError("");
        setSaved("");
        setAsk(true);
      }}
    >
      <section className="flex flex-col gap-3 border-t border-[var(--crm-border)] pt-4">
        <h3 className="text-[15px] font-medium">Leads</h3>
        <p className="text-[13px] text-[var(--crm-text-muted)]">
          {mode === "exit"
            ? "Exit finishes now. The account stays, and the selected leads move with this request."
            : "Approving this suspend moves the selected leads and marks them exited."}
        </p>
        <p className="text-[13px] text-[var(--crm-text-muted)]">
          {leads.mandatoryCount} leads must move before {mode === "exit" ? "exit" : "approve"}. Active and hold are required. Lost and closed can stay.
        </p>
        <div className="flex flex-wrap gap-2">
          <GroupChip label="Active" count={leads.active.count || leads.active.leadKeys.length} checked disabled />
          <GroupChip label="Hold" count={leads.hold.count || leads.hold.leadKeys.length} checked disabled />
          {(leads.lost.count || leads.lost.leadKeys.length) > 0 ? (
            <GroupChip label="Lost" count={leads.lost.count || leads.lost.leadKeys.length} checked={lost} onChange={setLost} />
          ) : null}
          {(leads.closed.count || leads.closed.leadKeys.length) > 0 ? (
            <GroupChip label="Closed" count={leads.closed.count || leads.closed.leadKeys.length} checked={closed} onChange={setClosed} />
          ) : null}
          {(leads.noMilestone.count || leads.noMilestone.leadKeys.length) > 0 ? (
            <GroupChip label="No milestone" count={leads.noMilestone.count || leads.noMilestone.leadKeys.length} checked={noMilestone} onChange={setNoMilestone} />
          ) : null}
        </div>
        {leads.milestones.length > 0 ? (
          <table className="w-full border-collapse text-[13px]">
            <caption className="sr-only">Milestones, all visible at once</caption>
            <thead>
              <tr className="text-left text-[12px] text-[var(--crm-text-muted)]">
                <th className="py-1 pr-3 font-medium">Milestone</th>
                <th className="py-1 pr-3 font-medium">Won</th>
                <th className="py-1 pr-3 font-medium">Lost</th>
                <th className="py-1 font-medium">Hold</th>
              </tr>
            </thead>
            <tbody>
              {leads.milestones.map((row) => (
                <tr key={row.milestone} className="border-t border-[var(--crm-border)]">
                  <td className="py-1.5 pr-3">{row.milestone}</td>
                  <td className="py-1.5 pr-3">{row.won.count}</td>
                  <td className="py-1.5 pr-3">{row.lost.count}</td>
                  <td className="py-1.5">{row.hold.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <p className="text-[13px] text-[var(--crm-text-muted)]">
          Leads with no milestone also sit inside Active.
          {leads.bookingOrTokenCount > 0
            ? ` ${leads.bookingOrTokenCount} of these leads have a booking or token. The booking moves only when that lead is included.`
            : ""}
          {" "}A renovation executive on a selected lead moves with the new owner.
        </p>
      </section>

      {keys.length > 0 ? (
        <section className="flex flex-col gap-3">
          <h3 className="text-[15px] font-medium">Receivers</h3>
          <p className="text-[13px] text-[var(--crm-text-muted)]">Receivers are people on the same track who can take leads.</p>
          {recipients.length === 0 ? (
            <p className="text-[13px]">No one on this track can take leads right now.</p>
          ) : (
            <div className="flex flex-col gap-1">
              {recipients.map((person) => (
                <label key={person.id} className="flex items-center gap-2 text-[13px]">
                  <input type="checkbox" checked={picked.includes(person.id)} onChange={() => togglePerson(person.id)} />
                  {person.fullName}
                </label>
              ))}
            </div>
          )}
          <div className="flex gap-4 text-[13px]">
            <label className="flex items-center gap-2"><input type="radio" name="split-mode" checked={split === "AUTO"} onChange={() => setSplit("AUTO")} /> Auto</label>
            <label className="flex items-center gap-2"><input type="radio" name="split-mode" checked={split === "MANUAL"} onChange={() => setSplit("MANUAL")} /> Manual</label>
          </div>
          {split === "AUTO" ? (
            <p className="text-[13px]">
              {picked.length === 0 || keys.length === 0
                ? "Choose leads and at least one receiver."
                : `${keys.length} leads · ${parts.join(" / ")}`}
            </p>
          ) : (
            <div className="flex flex-col gap-2">
              <div className="flex gap-4 text-[13px]">
                <label className="flex items-center gap-2"><input type="radio" name="split-style" checked={manualStyle === "percent"} onChange={() => setManualStyle("percent")} /> Percent</label>
                <label className="flex items-center gap-2"><input type="radio" name="split-style" checked={manualStyle === "count"} onChange={() => setManualStyle("count")} /> Count</label>
              </div>
              {pickedPeople.map((person) => (
                <label key={person.id} className="grid grid-cols-[minmax(0,1fr)_88px] items-center gap-2 text-[13px]">
                  <span>{person.fullName}</span>
                  <input
                    className={inputClass}
                    type="number"
                    min={0}
                    value={manualStyle === "percent" ? percents[person.id] ?? "" : counts[person.id] ?? ""}
                    onChange={(event) => {
                      const value = event.target.value;
                      if (manualStyle === "percent") setPercents((current) => ({ ...current, [person.id]: value }));
                      else setCounts((current) => ({ ...current, [person.id]: value }));
                      setError("");
                    }}
                  />
                </label>
              ))}
              <p className="text-[13px]">
                {manualStyle === "percent" ? `${percentSum} of 100 percent.` : `${countSum} of ${keys.length} leads assigned.`}
              </p>
            </div>
          )}
        </section>
      ) : null}

      {detail.teamCount > 0 ? (
        <section className="flex flex-col gap-2">
          <h3 className="text-[15px] font-medium">Team</h3>
          <p className="text-[13px] text-[var(--crm-text-muted)]">
            {detail.teamCount} {detail.teamCount === 1 ? "person reports" : "people report"} to {detail.user.fullName}.
            {detail.team.length > 0 ? ` ${detail.team.map((person) => person.fullName).join(", ")}.` : ""}
          </p>
          <label className="flex flex-col gap-1.5 text-[13px]">
            <span>Manager</span>
            <select className={inputClass} value={managerId} onChange={(event) => { setManagerId(event.target.value); setError(""); }}>
              <option value="">Choose a manager</option>
              {managers.map((person) => (
                <option key={person.id} value={person.id}>{person.fullName}</option>
              ))}
            </select>
          </label>
        </section>
      ) : null}

      <label className="flex flex-col gap-1.5 text-[13px]">
        <span>{mode === "exit" ? "Note" : "Approval note"}</span>
        <input className={inputClass} value={note} placeholder={mode === "exit" ? "Last working day" : "Handover complete"} onChange={(event) => { setNote(event.target.value); setError(""); setSaved(""); }} />
      </label>
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primaryButtonClass} disabled={busy || missingKeys}>
          {mode === "exit" ? "Exit now" : "Approve"}
        </button>
        {mode === "suspend" ? (
          <button
            type="button"
            className={quietButtonClass}
            disabled={busy}
            onClick={() => {
              if (!note.trim()) {
                fail("Add a reason to reject.");
                return;
              }
              setBusy(true);
              setError("");
              setSaved("");
              void userEmploymentApi.reject(detail.user.id, note.trim())
                .then(() => onSaved())
                .then(() => setSaved("Saved. The request is closed and their status stays as it was."))
                .catch(catchError)
                .finally(() => setBusy(false));
            }}
          >
            Reject
          </button>
        ) : null}
      </div>
      <Message error={error} saved={saved} />
    </form>
  );
}

function GroupChip({
  label,
  count,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  count: number;
  checked: boolean;
  disabled?: boolean;
  onChange?: (next: boolean) => void;
}) {
  return (
    <label className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-[13px] ${checked ? "border-[var(--crm-accent)] bg-[var(--crm-accent-soft)]" : "border-[var(--crm-border)]"}`}>
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange?.(event.target.checked)}
      />
      {label} <b className="font-medium">{count}</b>
    </label>
  );
}
