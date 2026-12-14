"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useReducedMotion } from "framer-motion";

const numberFormat = new Intl.NumberFormat("en-IN");

export function KpiCard({
  label,
  value,
  hint,
  chip,
  chipClass,
  icon,
  iconClass,
  ready,
  active = false,
  onClick,
}: {
  label: string;
  value: number;
  hint: string;
  chip: string;
  chipClass: string;
  icon: ReactNode;
  iconClass: string;
  ready: boolean;
  active?: boolean;
  onClick?: () => void;
}) {
  const reduce = useReducedMotion();
  const shown = useCountUp(value, ready, Boolean(reduce));
  const interactive = Boolean(onClick);

  const className = [
    "group relative flex h-full w-full items-center gap-2.5 overflow-hidden rounded-xl border bg-white px-2.5 py-2 text-left",
    "shadow-[0_1px_2px_rgba(15,23,42,0.04)]",
    "transition-[transform,box-shadow,border-color] duration-150 ease-out",
    active
      ? "border-[#0B6B45] ring-1 ring-[#0B6B45]/30 shadow-[0_4px_12px_rgba(11,107,69,0.1)]"
      : "border-[#E6EAF0]",
    interactive
      ? "cursor-pointer hover:-translate-y-px hover:border-[#CBD5E1] hover:shadow-[0_6px_14px_rgba(15,23,42,0.07)] active:translate-y-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0B6B45]/30"
      : "",
  ]
    .filter(Boolean)
    .join(" ");

  const body = (
    <>
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-transform duration-150 ${iconClass} ${
          interactive ? "group-hover:scale-105" : ""
        }`}
      >
        {icon}
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1.5">
          <p className="truncate text-[11px] font-semibold leading-none text-[#5F6675]" title={label}>
            {label}
          </p>
          {chip ? (
            <span
              className={`inline-flex h-[18px] max-w-[46%] shrink-0 items-center truncate rounded-full px-1.5 text-[9px] font-bold ${chipClass}`}
              title={chip}
            >
              {chip}
            </span>
          ) : null}
        </div>

        <div className="mt-1 flex items-baseline gap-1.5">
          <p className="text-[18px] font-extrabold leading-none tracking-[-0.03em] text-[#14171F] tabular-nums">
            {numberFormat.format(shown)}
          </p>
          <p className="truncate text-[10px] font-medium text-[#8A93A3]" title={hint}>
            {hint}
          </p>
        </div>
      </div>

      <span
        aria-hidden
        className={`pointer-events-none absolute inset-x-0 bottom-0 h-[2px] origin-left scale-x-0 bg-[#0B6B45] transition-transform duration-200 ${
          interactive ? "group-hover:scale-x-100" : ""
        } ${active ? "scale-x-100" : ""}`}
      />
    </>
  );

  if (!onClick) {
    return <article className={className}>{body}</article>;
  }

  return (
    <button type="button" onClick={onClick} aria-pressed={active} className={className}>
      {body}
    </button>
  );
}

function useCountUp(value: number, ready: boolean, reduce: boolean) {
  const [shown, setShown] = useState(reduce ? value : 0);
  const started = useRef(false);
  useEffect(() => {
    if (!ready) return;
    if (reduce || started.current) {
      setShown(value);
      started.current = true;
      return;
    }
    started.current = true;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      const eased = 1 - (1 - t) ** 3;
      setShown(Math.round(value * eased));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [ready, reduce, value]);
  return shown;
}
