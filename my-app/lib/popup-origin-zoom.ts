"use client";

import { useCallback, useLayoutEffect, useRef, type RefObject } from "react";

export type PopupOriginRect = {
  top: number;
  left: number;
  width: number;
  height: number;
};

const OPEN_MS = 520;
const CLOSE_MS = 400;
const OPEN_EASE = "cubic-bezier(0.16, 1, 0.3, 1)";
const CLOSE_EASE = "cubic-bezier(0.4, 0, 0.9, 0.6)";
/** A click older than this is not treated as the popup's source. */
const ORIGIN_MAX_AGE_MS = 1200;
const ORIGIN_SELECTOR = "[data-popup-origin], button, a, [role='button'], tr";

let lastOrigin: { rect: PopupOriginRect; at: number } | null = null;
let listening = false;

function rectOf(el: Element): PopupOriginRect | null {
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return null;
  return { top: r.top, left: r.left, width: r.width, height: r.height };
}

function ensureOriginListener() {
  if (listening || typeof window === "undefined") return;
  listening = true;
  window.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const el = target?.closest(ORIGIN_SELECTOR);
      const rect = el ? rectOf(el) : null;
      lastOrigin = rect ? { rect, at: performance.now() } : null;
    },
    { capture: true, passive: true },
  );
}

ensureOriginListener();

/** Remember an explicit source element (e.g. keyboard-opened popups). */
export function recordPopupOrigin(el: Element | null | undefined) {
  const rect = el ? rectOf(el) : null;
  lastOrigin = rect ? { rect, at: performance.now() } : null;
}

function takeRecentOrigin(): PopupOriginRect | null {
  if (!lastOrigin) return null;
  if (performance.now() - lastOrigin.at > ORIGIN_MAX_AGE_MS) return null;
  return lastOrigin.rect;
}

function prefersReducedMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Transform that shrinks the panel onto the origin; uses layout size so CSS scale classes do not skew it. */
function transformToOrigin(origin: PopupOriginRect, panel: HTMLElement) {
  const rect = panel.getBoundingClientRect();
  const width = panel.offsetWidth || rect.width;
  const height = panel.offsetHeight || rect.height;
  const panelCx = rect.left + rect.width / 2;
  const panelCy = rect.top + rect.height / 2;
  const originCx = origin.left + origin.width / 2;
  const originCy = origin.top + origin.height / 2;
  const scale = Math.max(0.02, Math.min(origin.width / width, origin.height / height));
  return `translate(${originCx - panelCx}px, ${originCy - panelCy}px) scale(${scale})`;
}

/**
 * Mac-style popup zoom: opens out of the clicked element and closes back into it.
 * Call `closeWithZoom(onClose)` from every user-driven close path.
 */
export function usePopupOriginZoom(open: boolean, panelRef: RefObject<HTMLElement | null>) {
  const originRef = useRef<PopupOriginRect | null>(null);
  const animRef = useRef<Animation | null>(null);
  const playedRef = useRef(false);
  const closingRef = useRef(false);
  const openRef = useRef(open);

  useLayoutEffect(() => {
    openRef.current = open;
    if (!open) {
      animRef.current?.cancel();
      animRef.current = null;
      originRef.current = null;
      playedRef.current = false;
      closingRef.current = false;
      return;
    }
    if (!originRef.current && !playedRef.current) {
      originRef.current = takeRecentOrigin();
    }
    if (playedRef.current || !panelRef.current) return;
    playedRef.current = true;
    const origin = originRef.current;
    if (!origin || prefersReducedMotion()) return;
    // Measure after the panel's own layout effects have placed it.
    const frame = window.requestAnimationFrame(() => {
      const panel = panelRef.current;
      if (!panel || !openRef.current || closingRef.current) return;
      animRef.current = panel.animate(
        [
          { transform: transformToOrigin(origin, panel), opacity: 0.4 },
          { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
        ],
        { duration: OPEN_MS, easing: OPEN_EASE },
      );
    });
    return () => window.cancelAnimationFrame(frame);
  });

  const closeWithZoom = useCallback(
    (done: () => void, fallbackDelayMs = 0) => {
      if (closingRef.current) return;
      const panel = panelRef.current;
      const origin = originRef.current;
      closingRef.current = true;
      if (!panel || !origin || prefersReducedMotion()) {
        if (fallbackDelayMs > 0) window.setTimeout(done, fallbackDelayMs);
        else done();
        return;
      }
      animRef.current?.cancel();
      const anim = panel.animate(
        [
          { transform: "translate(0px, 0px) scale(1)", opacity: 1 },
          { transform: transformToOrigin(origin, panel), opacity: 0 },
        ],
        { duration: CLOSE_MS, easing: CLOSE_EASE, fill: "forwards" },
      );
      animRef.current = anim;
      void anim.finished
        .catch(() => undefined)
        .then(() => {
          done();
          window.requestAnimationFrame(() => {
            if (openRef.current && closingRef.current) {
              anim.cancel();
              closingRef.current = false;
            }
          });
        });
    },
    [panelRef],
  );

  return { closeWithZoom };
}
