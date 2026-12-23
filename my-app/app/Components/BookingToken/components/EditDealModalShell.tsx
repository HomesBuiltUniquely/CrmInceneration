"use client";

import { useEffect, type ReactNode } from "react";

type Props = {
  open: boolean;
  title: string;
  subtitle?: string;
  submitting?: boolean;
  error?: string;
  confirmLabel: string;
  submittingLabel?: string;
  confirmDisabled?: boolean;
  wide?: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
};

export default function EditDealModalShell({
  open,
  title,
  subtitle,
  submitting = false,
  error,
  confirmLabel,
  submittingLabel = "Saving…",
  confirmDisabled = false,
  wide = false,
  onClose,
  onConfirm,
  children,
}: Props) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !submitting) onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, submitting, onClose]);

  if (!open) return null;

  return (
    <>
      <div
        className="bt-edit-backdrop fixed inset-0 z-[120] bg-slate-900/30 backdrop-blur-[3px]"
        onClick={() => {
          if (!submitting) onClose();
        }}
        aria-hidden="true"
      />
      <div
        className={`bt-edit-modal fixed left-1/2 top-1/2 z-[125] flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--bt-border)] bg-white shadow-2xl ${
          wide ? "w-[min(680px,calc(100vw-2rem))]" : "w-[min(460px,calc(100vw-2rem))]"
        }`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3 border-b border-[#eef1f5] px-5 py-4">
          <span className="bt-edit-modal-icon inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M16.9 3.6a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L9 18.5 4 20l1.5-5z" />
              <path d="M14.5 6l3.5 3.5" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-[15px] font-bold tracking-tight text-[var(--bt-text)]">{title}</h2>
            {subtitle ? (
              <p className="mt-0.5 truncate text-[12px] text-[var(--bt-muted)]">{subtitle}</p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[20px] leading-none text-[#64748b] transition hover:rotate-90 hover:bg-slate-100 disabled:opacity-50"
            aria-label="Close"
          >
            ×
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {children}
          {error ? (
            <p
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-red-700"
              role="alert"
            >
              {error}
            </p>
          ) : null}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#eef1f5] bg-slate-50/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="bt-btn bt-btn-modal bt-btn-modal-secondary disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting || confirmDisabled}
            className="bt-btn bt-btn-modal bt-btn-modal-primary disabled:opacity-60"
          >
            {submitting ? submittingLabel : confirmLabel}
          </button>
        </div>
      </div>
    </>
  );
}
