"use client";

import type { ReactNode } from "react";

type Props = {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** Always show at full opacity (outside table rows). */
  visible?: boolean;
  variant?: "edit" | "danger";
  icon?: "pencil" | "replace" | "trash";
};

function Icon({ name }: { name: NonNullable<Props["icon"]> }) {
  const common = {
    width: 12,
    height: 12,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.2,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "bt-edit-pencil-icon",
  };
  if (name === "trash") {
    return (
      <svg {...common}>
        <path d="M4 7h16" />
        <path d="M9 7V5h6v2" />
        <path d="M7 7l1 12h8l1-12" />
      </svg>
    );
  }
  if (name === "replace") {
    return (
      <svg {...common}>
        <path d="M4 12a8 8 0 0 1 13.7-5.6L20 8.7" />
        <path d="M20 4v4.7h-4.7" />
        <path d="M20 12a8 8 0 0 1-13.7 5.6L4 15.3" />
        <path d="M4 20v-4.7h4.7" />
      </svg>
    );
  }
  return (
    <svg {...common}>
      <path d="M16.9 3.6a2 2 0 0 1 2.8 0l.7.7a2 2 0 0 1 0 2.8L9 18.5 4 20l1.5-5z" />
      <path d="M14.5 6l3.5 3.5" />
    </svg>
  );
}

export default function EditPencilButton({
  label,
  onClick,
  disabled,
  visible,
  variant = "edit",
  icon = variant === "danger" ? "trash" : "pencil",
}: Props) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      onKeyDown={(event) => event.stopPropagation()}
      className={`bt-edit-pencil${visible ? " bt-edit-pencil-visible" : ""}${
        variant === "danger" ? " bt-edit-pencil-danger" : ""
      }`}
    >
      <Icon name={icon} />
    </button>
  );
}

/** Value + optional pencil inside a table cell. */
export function EditableCell({
  children,
  align = "start",
  editLabel,
  onEdit,
  locked,
}: {
  children: ReactNode;
  align?: "start" | "end";
  editLabel?: string;
  onEdit?: () => void;
  /** Short hint shown when the value is frozen (e.g. Easebuzz). */
  locked?: string | null;
}) {
  return (
    <span className={`bt-edit-cell${align === "end" ? " bt-edit-cell-justify-end" : ""}`}>
      <span className="min-w-0 truncate">{children}</span>
      {onEdit && editLabel ? <EditPencilButton label={editLabel} onClick={onEdit} /> : null}
      {!onEdit && locked ? (
        <span className="bt-lock-chip" title={locked}>
          <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden>
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          Locked
        </span>
      ) : null}
    </span>
  );
}
