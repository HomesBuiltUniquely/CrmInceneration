"use client";

import { CSSProperties, ReactNode, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import type { EmploymentUser } from "@/lib/user-employment-api";

export function formatIsoDate(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!match) return iso;
  const cursor = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(cursor);
}

export function formatWhen(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return formatIsoDate(iso);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function noticeEndLabel(days: number, countSundays: boolean, today = new Date()): string {
  if (!Number.isFinite(days) || days < 1) return "";
  const cursor = new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  let left = Math.round(days);
  while (left > 0) {
    const sunday = cursor.getUTCDay() === 0;
    if (countSundays || !sunday) {
      left -= 1;
      if (left === 0) break;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(cursor);
}

export function inactiveEndLabel(days: number, startIso = ""): string {
  if (!Number.isFinite(days) || days < 1) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(startIso.trim());
  const today = new Date();
  const cursor = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date(Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()));
  cursor.setUTCDate(cursor.getUTCDate() + Math.round(days) - 1);
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(cursor);
}

export function roleLabel(role: string): string {
  if (!role) return "";
  return role
    .toLowerCase()
    .split("_")
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ");
}

export function firstName(fullName: string): string {
  return fullName.trim().split(/\s+/)[0] || fullName;
}

export function statusLabel(user: EmploymentUser): string {
  if (user.employmentStatus === "NOTICE") return "On notice";
  if (user.employmentStatus === "SUSPENDED") return "Suspended";
  if (user.employmentStatus === "EXITED") {
    return user.exitKind === "SUSPENDED" ? "Exited · Suspended" : "Exited";
  }
  if (user.employmentStatus === "INACTIVE" || !user.active) return "Inactive";
  return "Currently employed";
}

export function rowHint(user: EmploymentUser): string {
  const parts = [roleLabel(user.role)];
  if ((user.employmentStatus === "INACTIVE" || !user.active) && user.employmentStatus !== "EXITED" && user.employmentStatus !== "SUSPENDED") {
    parts.push("Inactive");
  }
  if (user.noticeEndsOn && !user.noticeCancelledOn && (user.employmentStatus === "NOTICE" || user.employmentStatus === "INACTIVE")) {
    parts.push(`Ends ${formatIsoDate(user.noticeEndsOn)}`);
  }
  if (user.loginBlocked) parts.push("Login blocked");
  if (user.exitKind === "LEFT") parts.push("Left");
  else if (user.exitKind === "SUSPENDED" || user.employmentStatus === "SUSPENDED") parts.push("Suspended");
  if (user.pendingAction === "SUSPEND") parts.push("Suspend waiting");
  if (user.pendingAction === "REOPEN") parts.push("Reopen waiting");
  return parts.filter(Boolean).join(" · ");
}

export const inputClass =
  "h-10 w-full rounded-xl border border-[var(--crm-border)] bg-[var(--crm-input-bg)] px-3 text-[13px] text-[var(--crm-text-primary)] outline-none transition duration-200 ease-out focus:border-[var(--crm-accent)] focus:shadow-[0_0_0_3px_var(--crm-accent-ring)] motion-reduce:transition-none";

export const primaryButtonClass =
  "inline-flex h-10 items-center justify-center rounded-xl bg-[var(--crm-accent)] px-4 text-[13px] font-medium text-white shadow-[0_8px_16px_rgba(37,99,235,0.22)] transition duration-200 ease-out hover:-translate-y-px hover:brightness-105 active:translate-y-0 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100";

export const quietButtonClass =
  "inline-flex h-10 items-center justify-center rounded-xl border border-[var(--crm-border)] bg-[var(--crm-surface)] px-4 text-[13px] font-medium text-[var(--crm-text-primary)] transition duration-200 ease-out hover:-translate-y-px hover:bg-[var(--crm-surface-subtle)] active:translate-y-0 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100";

export function SureStep({
  action,
  why,
  tone,
  busy,
  error,
  onBack,
  onCancel,
  onConfirm,
  plain = false,
  phrase,
}: {
  action: string;
  why: string;
  tone: string;
  busy: boolean;
  error: string;
  onBack: () => void;
  onCancel?: () => void;
  onConfirm: () => void;
  plain?: boolean;
  phrase?: string;
}) {
  const [typed, setTyped] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const typedWord = typed.trim();
  const ready = !phrase || typedWord === phrase;
  const started = typedWord.length > 0;
  const mismatch = Boolean(phrase && started && !ready);

  useEffect(() => {
    if (phrase) inputRef.current?.focus();
  }, [phrase]);

  return (
    <div className={plain ? "flex flex-col gap-4" : "people-pop-step flex flex-col gap-4"}>
      <div className="flex items-start gap-3">
        <span
          className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow-[0_10px_20px_rgba(15,23,42,0.12)]"
          style={{ background: tone }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9">
            <path d="M12 8v5" />
            <path d="M12 16.5h.01" />
            <path d="M10.2 4.8 3.6 16.4A2 2 0 0 0 5.4 19.4h13.2a2 2 0 0 0 1.8-3L13.8 4.8a2 2 0 0 0-3.6 0Z" />
          </svg>
        </span>
        <div className="min-w-0">
          <p className="text-[18px] font-semibold tracking-tight text-[var(--crm-text-primary)]">Are you sure?</p>
          <p className="mt-1 text-[13px] leading-relaxed text-[var(--crm-text-muted)]">{action}</p>
        </div>
      </div>
      <div
        className="rounded-2xl px-3.5 py-3.5"
        style={{
          background: `color-mix(in srgb, ${tone} 10%, var(--crm-surface))`,
          boxShadow: `inset 3px 0 0 ${tone}`,
        }}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em]" style={{ color: tone }}>Why</p>
        <p className="mt-1.5 whitespace-pre-line text-[14px] leading-relaxed text-[var(--crm-text-primary)]">{why}</p>
      </div>
      {phrase ? (
        <div
          className="rounded-2xl border px-3.5 py-3.5"
          style={{
            borderColor: ready ? "#86efac" : mismatch ? "#fecaca" : "var(--crm-border)",
            background: ready
              ? "color-mix(in srgb, #16a34a 8%, var(--crm-surface))"
              : "var(--crm-surface-subtle)",
          }}
        >
          <p className="text-[13px] text-[var(--crm-text-secondary)]">Type this word to confirm</p>
          <p
            className="mt-2 inline-flex rounded-xl px-3 py-1.5 font-mono text-[15px] font-semibold tracking-[0.08em]"
            style={{
              color: tone,
              background: `color-mix(in srgb, ${tone} 12%, var(--crm-surface))`,
            }}
          >
            {phrase}
          </p>
          <label className="mt-3 flex flex-col gap-1.5 text-[13px]">
            <span className="sr-only">Type {phrase} to confirm</span>
            <input
              ref={inputRef}
              className={inputClass}
              value={typed}
              autoComplete="off"
              spellCheck={false}
              placeholder={phrase}
              disabled={busy}
              aria-invalid={mismatch}
              onChange={(event) => setTyped(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && ready && !busy) {
                  event.preventDefault();
                  onConfirm();
                }
              }}
            />
          </label>
          <p className="mt-2 text-[12px] leading-relaxed text-[var(--crm-text-muted)]">
            {ready ? "Word matched. Submit to save." : "Submit appears when the word matches."}
          </p>
        </div>
      ) : null}
      {error ? <p className="rounded-xl bg-[#fef2f2] px-3 py-2 text-[13px] text-[#991b1b]">{error}</p> : null}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button type="button" className={quietButtonClass} disabled={busy} onClick={onBack}>Back</button>
        <div className="flex items-center gap-2">
          <button type="button" className={quietButtonClass} disabled={busy} onClick={onCancel ?? onBack}>Cancel</button>
          {ready ? (
            <button
              type="button"
              className="people-sure-submit inline-flex h-10 items-center justify-center rounded-xl px-4 text-[13px] font-medium text-white shadow-[0_8px_16px_rgba(15,23,42,0.12)] transition duration-200 ease-out hover:-translate-y-px hover:brightness-105 active:translate-y-0 active:scale-[0.98] disabled:opacity-60 motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:active:scale-100"
              style={{ background: tone }}
              disabled={busy}
              onClick={onConfirm}
            >
              {busy ? "Saving..." : "Submit"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  tone = "var(--crm-accent)",
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  tone?: string;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-xl bg-[var(--crm-surface-subtle)] px-3 text-[13px] text-[var(--crm-text-primary)]">
      <input
        type="checkbox"
        className="peer sr-only"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span
        aria-hidden="true"
        className="relative h-5 w-9 shrink-0 rounded-full bg-[#cbd5e1] transition-colors duration-[180ms] ease-out peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--crm-accent)] peer-checked:bg-[var(--tone)] hover:brightness-[1.08] motion-reduce:transition-none dark:bg-slate-600"
        style={{ "--tone": tone } as CSSProperties}
      >
        <span
          className={cn(
            "absolute top-0.5 left-0.5 h-4 w-4 rounded-full bg-white transition-transform duration-[180ms] ease-out motion-reduce:transition-none",
            checked && "translate-x-4",
          )}
        />
      </span>
      <span>{label}</span>
    </label>
  );
}

function iconCenter(): { x: number; y: number } | null {
  const el = document.activeElement;
  if (!(el instanceof HTMLElement) || el === document.body) return null;
  const rect = el.getBoundingClientRect();
  if (rect.width < 2 || rect.height < 2) return null;
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

export function PeopleOverlay({
  title,
  onClose,
  children,
  closeOnScrim = false,
  compact = false,
  wide = false,
  tone = "#2563eb",
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  closeOnScrim?: boolean;
  compact?: boolean;
  wide?: boolean;
  tone?: string;
}) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const originRef = useRef<{ x: number; y: number } | null>(null);
  const timerRef = useRef<number | null>(null);
  closeRef.current = onClose;
  const [mounted, setMounted] = useState(false);
  const [phase, setPhase] = useState<"measure" | "from" | "open" | "close">("measure");
  const [shift, setShift] = useState({ x: 0, y: 0 });
  const shown = phase === "open";

  useEffect(() => {
    originRef.current = iconCenter();
    setMounted(true);
    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setPhase("open");
      return;
    }
    const card = cardRef.current;
    const from = originRef.current;
    if (card && from) {
      const rect = card.getBoundingClientRect();
      setShift({
        x: from.x - (rect.left + rect.width / 2),
        y: from.y - (rect.top + rect.height / 2),
      });
    }
    setPhase("from");
  }, [mounted]);

  useEffect(() => {
    if (phase !== "from") return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => setPhase("open"));
    });
    return () => {
      cancelAnimationFrame(outer);
      if (inner) cancelAnimationFrame(inner);
    };
  }, [phase]);

  useEffect(() => {
    if (phase !== "open") return;
    headingRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") requestClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase]);

  function requestClose() {
    if (phase === "close") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      closeRef.current();
      return;
    }
    setPhase("close");
    timerRef.current = window.setTimeout(() => closeRef.current(), 420);
  }

  if (!mounted) return null;

  const parked = `translate(${shift.x}px, ${shift.y}px) scale(0.18)`;
  const moving = phase === "open" || phase === "close";
  const cardStyle: CSSProperties = {
    transform: shown ? "translate(0px, 0px) scale(1)" : parked,
    opacity: shown ? 1 : 0,
    transition: moving ? "transform 420ms cubic-bezier(0.22, 1, 0.36, 1), opacity 420ms cubic-bezier(0.22, 1, 0.36, 1)" : "none",
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center overflow-y-auto p-4 sm:p-8"
      style={{
        background: shown ? "rgba(15, 23, 42, 0.36)" : "rgba(15, 23, 42, 0)",
        backdropFilter: shown ? "blur(8px)" : "blur(0px)",
        transition: moving ? "background 420ms ease, backdrop-filter 420ms ease" : "none",
      }}
      onMouseDown={(event) => {
        if (closeOnScrim && event.currentTarget === event.target) requestClose();
      }}
    >
      <style>{`
        @keyframes peoplePopStep {
          from { opacity: 0; transform: translateY(8px); }
          to { opacity: 1; transform: none; }
        }
        .people-pop-step { animation: peoplePopStep 280ms cubic-bezier(0.22, 1, 0.36, 1); }
        @keyframes peopleSureSubmit {
          from { opacity: 0; transform: translateY(4px); }
          to { opacity: 1; transform: none; }
        }
        .people-sure-submit { animation: peopleSureSubmit 180ms ease-out; }
        @keyframes exitSlideOutLeft { from { opacity: 1; transform: translateX(0); } to { opacity: 0; transform: translateX(-40px); } }
        @keyframes exitSlideInRight { from { opacity: 0; transform: translateX(40px); } to { opacity: 1; transform: translateX(0); } }
        @keyframes exitSlideOutRight { from { opacity: 1; transform: translateX(0); } to { opacity: 0; transform: translateX(40px); } }
        @keyframes exitSlideInLeft { from { opacity: 0; transform: translateX(-40px); } to { opacity: 1; transform: translateX(0); } }
        .exit-slide-out-left { animation: exitSlideOutLeft 460ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        .exit-slide-in-right { animation: exitSlideInRight 460ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        .exit-slide-out-right { animation: exitSlideOutRight 460ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        .exit-slide-in-left { animation: exitSlideInLeft 460ms cubic-bezier(0.22, 1, 0.36, 1) both; }
        @media (prefers-reduced-motion: reduce) {
          .people-pop-step,
          .people-sure-submit,
          .exit-slide-out-left,
          .exit-slide-in-right,
          .exit-slide-out-right,
          .exit-slide-in-left { animation: none; }
        }
      `}</style>
      <div
        ref={cardRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[min(84vh,760px)] w-full flex-col overflow-hidden rounded-[22px] border border-[var(--crm-border)] bg-[var(--crm-surface)] text-[var(--crm-text-primary)] shadow-[0_28px_70px_rgba(15,23,42,0.18),0_2px_8px_rgba(15,23,42,0.06)] ${wide ? "max-w-[960px]" : compact ? "max-w-[420px]" : "max-w-[560px]"}`}
        style={cardStyle}
      >
        <div
          className="flex items-center justify-between gap-3 px-5 pt-4 pb-3"
          style={{ background: `linear-gradient(180deg, color-mix(in srgb, ${tone} 12%, transparent), transparent)` }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ background: tone, boxShadow: `0 0 0 4px color-mix(in srgb, ${tone} 18%, transparent)` }}
              aria-hidden="true"
            />
            <h3 id={titleId} ref={headingRef} tabIndex={-1} className="truncate text-[17px] font-semibold tracking-tight outline-none">
              {title}
            </h3>
          </div>
          <button
            type="button"
            aria-label="Close"
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[18px] leading-none text-[var(--crm-text-muted)] transition duration-200 ease-out hover:scale-110 hover:bg-[var(--crm-surface-subtle)] hover:text-[var(--crm-text-primary)] active:scale-95 motion-reduce:transition-none motion-reduce:hover:scale-100 motion-reduce:active:scale-100"
            onClick={requestClose}
          >
            ×
          </button>
        </div>
        <div className="min-h-0 overflow-y-auto px-5 pb-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
