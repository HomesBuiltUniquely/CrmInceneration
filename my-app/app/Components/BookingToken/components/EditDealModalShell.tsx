"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { usePopupOriginZoom } from "@/lib/popup-origin-zoom";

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
  const panelRef = useRef<HTMLDivElement>(null);
  const [leaving, setLeaving] = useState(false);
  const { closeWithZoom } = usePopupOriginZoom(open, panelRef);

  const handleClose = useCallback(() => {
    if (submitting) return;
    setLeaving(true);
    closeWithZoom(() => {
      setLeaving(false);
      onClose();
    });
  }, [submitting, closeWithZoom, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handleClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, handleClose]);

  if (!open) return null;

  return (
    <>
      <div
        className={`bt-edit-backdrop fixed inset-0 z-[120] bg-slate-900/30 backdrop-blur-[3px] ${
          leaving ? "bt-edit-backdrop-leaving" : ""
        }`}
        onClick={handleClose}
        aria-hidden="true"
      />
      <div className="pointer-events-none fixed inset-0 z-[125] flex items-center justify-center p-4">
        <div
          ref={panelRef}
          className={`bt-edit-modal pointer-events-auto flex max-h-[calc(100vh-2rem)] flex-col overflow-hidden rounded-2xl border border-[var(--bt-border)] bg-white shadow-2xl ${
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
              onClick={handleClose}
              disabled={submitting}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[20px] leading-none text-[#64748b] transition duration-300 ease-[cubic-bezier(0.32,0.72,0,1)] hover:rotate-90 hover:bg-slate-100 disabled:opacity-50"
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
              onClick={handleClose}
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
      </div>
    </>
  );
}
