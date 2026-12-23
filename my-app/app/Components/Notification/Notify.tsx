"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { categorizeNotifications } from "@/lib/crm-notification-categories";
import {
  canNavigateFromNotification,
  navigationTitleForItem,
} from "@/lib/crm-notification-navigation";

function BellIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

function CalendarIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("h-5 w-5", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <rect x="3" y="4" width="18" height="18" rx="2" ry="2" />
      <line x1="16" y1="2" x2="16" y2="6" />
      <line x1="8" y1="2" x2="8" y2="6" />
      <line x1="3" y1="10" x2="21" y2="10" />
    </svg>
  );
}

function ReceiptIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={cn("h-5 w-5", className)}
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="9" y1="13" x2="15" y2="13" />
      <line x1="9" y1="17" x2="15" y2="17" />
    </svg>
  );
}

export type CrmInboxNotificationMeta = {
  notificationType?: string;
  notificationAction?: string;
  payload?: Record<string, unknown>;
};

export type NotificationItem = {
  id: string;
  title: string;
  description?: string;
  timestamp: string;
  read: boolean;
  tag?: string;
  /** Lead identifier (e.g. "AL-A77LRS30RU") used for click-to-navigate. Present on all notification types that belong to a lead. */
  leadIdentifier?: string;
  /** Inbox V2 metadata for routing and categorization. */
  inbox?: CrmInboxNotificationMeta;
};

type Props = {
  notifications?: NotificationItem[];
  onMarkAllRead?: () => void;
  onNotificationClick?: (id: string) => void;
  /**
   * Called when user clicks a notification that has a leadIdentifier.
   * Receives the full item so the caller can navigate to the correct lead page.
   * The panel closes automatically when this fires.
   */
  onNotificationNavigate?: (item: NotificationItem) => void;
  onClearAll?: (tabType: TabType) => void;
  /** Parent-controlled ring (e.g. TopNav when a new notification arrives). */
  bellRinging?: boolean;
};

type TabType = "all" | "leads" | "meetings" | "bookings";

type DateGroup = {
  key: string;
  label: string;
  items: NotificationItem[];
};

function playNotificationSound() {
  try {
    const audioContext = new (
      window.AudioContext || (window as any).webkitAudioContext
    )();
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.frequency.setValueAtTime(523.25, audioContext.currentTime);
    oscillator.frequency.setValueAtTime(659.25, audioContext.currentTime + 0.1);

    gainNode.gain.setValueAtTime(0.3, audioContext.currentTime);
    gainNode.gain.exponentialRampToValueAtTime(
      0.01,
      audioContext.currentTime + 0.3,
    );

    oscillator.start(audioContext.currentTime);
    oscillator.stop(audioContext.currentTime + 0.3);
  } catch (err) {
    console.warn("Could not play notification sound:", err);
  }
}

/** Local calendar day key YYYY-MM-DD for grouping. */
function localDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Match app date style (leads ENQUIRY DATE): en-IN short month. */
function formatGroupDateLabel(d: Date): string {
  return d.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function relativeTime(iso: string): string {
  const date = new Date(iso);
  if (isNaN(date.getTime())) return "—";

  const diff = Date.now() - date.getTime();

  if (diff < 5_000) {
    return formatGroupDateLabel(date);
  }

  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 30) return `${days}d ago`;
  return formatGroupDateLabel(date);
}

function sortNotifications(items: NotificationItem[]): NotificationItem[] {
  return items.slice().sort((a, b) => {
    // First, separate read and unread
    if (a.read !== b.read) return a.read ? 1 : -1;

    // Then sort by timestamp (newest first)
    const timeA = new Date(a.timestamp).getTime();
    const timeB = new Date(b.timestamp).getTime();

    // Handle invalid timestamps - place them at the end
    if (Number.isNaN(timeA) && Number.isNaN(timeB)) return 0;
    if (Number.isNaN(timeA)) return 1;
    if (Number.isNaN(timeB)) return -1;

    return timeB - timeA;
  });
}

/**
 * Group by calendar day from real timestamp.
 * Order: Today → Yesterday → older (newest day first). Empty groups omitted.
 */
function groupNotificationsByDate(items: NotificationItem[]): DateGroup[] {
  const sorted = sortNotifications(items);
  const now = new Date();
  const todayKey = localDayKey(now);
  const yest = new Date(now);
  yest.setDate(yest.getDate() - 1);
  const yesterdayKey = localDayKey(yest);

  const map = new Map<string, NotificationItem[]>();
  for (const item of sorted) {
    const d = new Date(item.timestamp);
    const key = Number.isNaN(d.getTime()) ? "unknown" : localDayKey(d);
    const bucket = map.get(key);
    if (bucket) bucket.push(item);
    else map.set(key, [item]);
  }

  const keys = [...map.keys()].sort((a, b) => {
    if (a === "unknown") return 1;
    if (b === "unknown") return -1;
    return b.localeCompare(a);
  });

  return keys.map((key) => {
    let label: string;
    if (key === todayKey) label = "Today";
    else if (key === yesterdayKey) label = "Yesterday";
    else if (key === "unknown") label = "Earlier";
    else {
      const [y, m, day] = key.split("-").map(Number);
      label = formatGroupDateLabel(new Date(y, m - 1, day));
    }
    return { key, label, items: map.get(key) ?? [] };
  });
}

function getBadgeStyle(tag?: string): {
  bg: string;
  text: string;
  border: string;
} {
  const normalized = (tag || "").toLowerCase();

  if (normalized.includes("cancel")) {
    return { bg: "bg-red-50", text: "text-red-600", border: "border-red-200" };
  }
  if (normalized.includes("success")) {
    return {
      bg: "bg-green-50",
      text: "text-green-600",
      border: "border-green-200",
    };
  }
  if (normalized.includes("booking")) {
    return {
      bg: "bg-emerald-50",
      text: "text-emerald-600",
      border: "border-emerald-200",
    };
  }
  if (normalized.includes("token")) {
    return {
      bg: "bg-blue-50",
      text: "text-blue-600",
      border: "border-blue-200",
    };
  }
  if (normalized.includes("reschedule")) {
    return {
      bg: "bg-amber-50",
      text: "text-amber-600",
      border: "border-amber-200",
    };
  }
  if (normalized.includes("schedule")) {
    return {
      bg: "bg-indigo-50",
      text: "text-indigo-600",
      border: "border-indigo-200",
    };
  }

  return {
    bg: "bg-slate-50",
    text: "text-slate-600",
    border: "border-slate-200",
  };
}

/** Restart CSS animation class (even mid-flight). */
function retriggerAnimation(el: HTMLElement | null, className: string) {
  if (!el) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
}

export default function Notify({
  notifications = [],
  onMarkAllRead,
  onNotificationClick,
  onNotificationNavigate,
  onClearAll,
  bellRinging = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<TabType>("all");
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const bellIconWrapRef = useRef<HTMLSpanElement>(null);
  const badgeRef = useRef<HTMLSpanElement>(null);
  const rippleHostRef = useRef<HTMLSpanElement>(null);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const { leads, meetings, bookings } = categorizeNotifications(notifications);
  const leadsUnread = leads.filter((n) => !n.read).length;
  const meetingsUnread = meetings.filter((n) => !n.read).length;
  const bookingsUnread = bookings.filter((n) => !n.read).length;

  const tabItems: Record<TabType, NotificationItem[]> = {
    all: notifications,
    leads,
    meetings,
    bookings,
  };

  const currentItems = tabItems[activeTab];
  const dateGroups = useMemo(
    () => groupNotificationsByDate(currentItems),
    [currentItems],
  );

  const prevUnreadRef = useRef(unreadCount);

  // New incoming: sound + ring (keep existing notify behavior).
  useEffect(() => {
    if (unreadCount > prevUnreadRef.current) {
      retriggerAnimation(bellIconWrapRef.current, "bell-ring");
      playNotificationSound();
      if (badgeRef.current) {
        retriggerAnimation(badgeRef.current, "badge-pop");
      }
    }
    prevUnreadRef.current = unreadCount;
  }, [unreadCount]);

  // Parent-driven ring (TopNav bellRinging prop).
  useEffect(() => {
    if (bellRinging) {
      retriggerAnimation(bellIconWrapRef.current, "bell-ring");
    }
  }, [bellRinging]);

  // Badge pop when count changes (incl. after mark-read).
  useEffect(() => {
    if (unreadCount > 0 && badgeRef.current) {
      retriggerAnimation(badgeRef.current, "badge-pop");
    }
  }, [unreadCount]);

  useEffect(() => {
    if (!open) return;
    const handler = (e: MouseEvent) => {
      if (
        panelRef.current?.contains(e.target as Node) === false &&
        buttonRef.current?.contains(e.target as Node) === false
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [open]);

  const spawnRipple = () => {
    const host = rippleHostRef.current;
    if (!host) return;
    const ripple = document.createElement("span");
    ripple.className = "notify-ripple";
    ripple.setAttribute("aria-hidden", "true");
    host.appendChild(ripple);
    const onEnd = () => {
      ripple.removeEventListener("animationend", onEnd);
      ripple.remove();
    };
    ripple.addEventListener("animationend", onEnd);
  };

  const handleBellClick = () => {
    retriggerAnimation(bellIconWrapRef.current, "bell-ring");
    spawnRipple();
    if (unreadCount > 0) {
      retriggerAnimation(badgeRef.current, "badge-pop");
    }
    setOpen((v) => !v);
  };

  const handleClick = (id: string) => {
    onNotificationClick?.(id);
    const item = notifications.find((n) => n.id === id);
    if (item && canNavigateFromNotification(item)) {
      setOpen(false);
      onNotificationNavigate?.(item);
    }
  };

  const handleClearCurrentTab = () => {
    const tabName =
      activeTab === "all"
        ? "all"
        : activeTab === "leads"
          ? "lead"
          : activeTab === "meetings"
            ? "meeting"
            : "booking";
    if (
      confirm(
        `Are you sure you want to clear all ${tabName} notifications? This cannot be undone.`,
      )
    ) {
      onClearAll?.(activeTab);
    }
  };

  const label = unreadCount > 99 ? "99+" : String(unreadCount);

  let visibleRowIndex = 0;

  return (
    <>
      <style>{`
        @keyframes bell-ring {
          0%   { transform: rotate(0deg); }
          18%  { transform: rotate(18deg); }
          36%  { transform: rotate(-16deg); }
          52%  { transform: rotate(12deg); }
          68%  { transform: rotate(-8deg); }
          84%  { transform: rotate(4deg); }
          100% { transform: rotate(0deg); }
        }
        .bell-ring {
          animation: bell-ring 0.5s cubic-bezier(.22, 1, .36, 1);
          transform-origin: top center;
        }
        @keyframes notify-ripple {
          0%   { transform: scale(0); opacity: 0.55; }
          100% { transform: scale(6); opacity: 0; }
        }
        .notify-ripple {
          position: absolute;
          left: 50%;
          top: 50%;
          width: 10px;
          height: 10px;
          margin-left: -5px;
          margin-top: -5px;
          border-radius: 9999px;
          background: rgba(37, 99, 235, 0.35);
          pointer-events: none;
          z-index: 0;
          animation: notify-ripple 0.5s cubic-bezier(.22, 1, .36, 1) forwards;
        }
        @keyframes badge-pop {
          0%   { transform: scale(1); }
          45%  { transform: scale(1.35); }
          100% { transform: scale(1); }
        }
        .badge-pop {
          animation: badge-pop 0.35s cubic-bezier(.22, 1, .36, 1);
        }
        @keyframes notify-panel-in {
          0%   { opacity: 0; transform: translateY(-8px) scale(0.97); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .notify-panel-in {
          animation: notify-panel-in 0.2s cubic-bezier(.22, 1, .36, 1) both;
          transform-origin: top right;
        }
        @keyframes notify-row-in {
          0%   { opacity: 0; transform: translateY(6px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        .notify-row-in {
          animation: notify-row-in 0.28s cubic-bezier(.22, 1, .36, 1) both;
        }
      `}</style>

      <div className="relative">
        <button
          ref={buttonRef}
          type="button"
          aria-label="Notifications"
          aria-haspopup="true"
          aria-expanded={open}
          onClick={handleBellClick}
          className={cn(
            "relative flex h-10 w-10 items-center justify-center rounded-[10px] border-0 bg-transparent transition-all duration-150",
            open
              ? "bg-blue-50 text-blue-600 shadow-[0_0_0_4px_rgba(37,99,235,0.1)]"
              : "text-slate-600 hover:bg-blue-50 hover:text-blue-600",
          )}
        >
          {/* Clips ripple only — badge stays outside so it is not cut off */}
          <span
            ref={rippleHostRef}
            className="pointer-events-none absolute inset-0 overflow-hidden rounded-[10px]"
            aria-hidden="true"
          />
          <span
            ref={bellIconWrapRef}
            className="relative z-[1] inline-flex items-center justify-center"
            onAnimationEnd={(e) => {
              if (e.animationName === "bell-ring") {
                e.currentTarget.classList.remove("bell-ring");
              }
            }}
          >
            <BellIcon className="h-6 w-6" />
          </span>

          {unreadCount > 0 && (
            <span
              ref={badgeRef}
              aria-label={`${unreadCount} unread notification${unreadCount !== 1 ? "s" : ""}`}
              onAnimationEnd={(e) => {
                if (e.animationName === "badge-pop") {
                  e.currentTarget.classList.remove("badge-pop");
                }
              }}
              className="pointer-events-none absolute -right-1.5 -top-1.5 z-[2] flex min-h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white shadow-md"
            >
              {label}
            </span>
          )}
        </button>
        {open && (
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Notifications"
            className="notify-panel-in fixed right-6 top-[64px] z-[99999] w-[440px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[0_16px_48px_rgba(15,23,42,0.18)]"
          >
            <div className="flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3.5">
              <span className="text-[15px] font-bold text-slate-900">
                Notifications
              </span>
              <div className="flex items-center gap-2">
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={onMarkAllRead}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:border-blue-200 hover:bg-blue-50 hover:text-blue-600"
                    title="Mark all as read"
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                    >
                      <path d="M20 6L9 17l-5-5" />
                    </svg>
                  </button>
                )}
                {notifications.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearCurrentTab}
                    className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
                    title={`Clear ${activeTab === "all" ? "all" : activeTab} notifications`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-4 w-4"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                    >
                      <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                      <line x1="10" y1="11" x2="10" y2="17" />
                      <line x1="14" y1="11" x2="14" y2="17" />
                    </svg>
                  </button>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto border-b border-slate-100 bg-white px-4 py-2.5">
              {(
                [
                  {
                    key: "all",
                    label: "All",
                    count: unreadCount,
                    total: notifications.length,
                  },
                  {
                    key: "leads",
                    label: "Leads",
                    count: leadsUnread,
                    total: leads.length,
                  },
                  {
                    key: "meetings",
                    label: "Meetings",
                    count: meetingsUnread,
                    total: meetings.length,
                  },
                  {
                    key: "bookings",
                    label: "Bookings",
                    count: bookingsUnread,
                    total: bookings.length,
                  },
                ] as {
                  key: TabType;
                  label: string;
                  count: number;
                  total: number;
                }[]
              ).map(({ key, label: tabLabel, count, total }) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-semibold transition-all duration-150",
                    activeTab === key
                      ? "border-blue-600 bg-blue-50 text-blue-700"
                      : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 hover:text-slate-700",
                  )}
                >
                  <span>{tabLabel}</span>
                  <span
                    className={cn(
                      "flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold",
                      activeTab === key
                        ? count > 0
                          ? "bg-blue-600 text-white"
                          : "bg-blue-100 text-blue-600"
                        : "bg-slate-100 text-slate-500",
                    )}
                  >
                    {count > 0 ? count : total}
                  </span>
                </button>
              ))}
            </div>

            <div className="max-h-[320px] overflow-y-auto bg-white">
              {currentItems.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-12">
                  {activeTab === "bookings" ? (
                    <ReceiptIcon className="h-10 w-10 text-slate-200" />
                  ) : (
                    <CalendarIcon className="h-10 w-10 text-slate-200" />
                  )}
                  <p className="text-[13px] text-slate-400">
                    No{" "}
                    {activeTab === "bookings"
                      ? "booking"
                      : activeTab === "leads"
                        ? "lead"
                        : activeTab === "meetings"
                          ? "meeting"
                          : ""}{" "}
                    notifications
                  </p>
                </div>
              ) : (
                <div>
                  {dateGroups.map((group) => {
                    if (group.items.length === 0) return null;
                    return (
                      <section key={group.key}>
                        <div className="sticky top-0 z-10 border-b border-slate-100 bg-slate-50/95 px-4 py-1.5 backdrop-blur-[2px]">
                          <h3 className="text-[11px] font-bold uppercase tracking-[0.05em] text-slate-400">
                            {group.label}
                          </h3>
                        </div>
                        <ul>
                          {group.items.map((item) => {
                            const rowIndex = visibleRowIndex;
                            visibleRowIndex += 1;
                            const badgeStyle = getBadgeStyle(item.tag);
                            const navigable = canNavigateFromNotification(item);
                            const navTitle = navigationTitleForItem(item);
                            return (
                              <li
                                key={item.id}
                                className="notify-row-in"
                                style={{
                                  animationDelay: `${Math.min(rowIndex, 24) * 28}ms`,
                                }}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleClick(item.id)}
                                  title={navTitle ?? item.title}
                                  className={cn(
                                    "group flex w-full gap-3 border-b border-slate-100 px-4 py-2.5 text-left transition-all duration-150 last:border-b-0",
                                    navigable && "cursor-pointer",
                                    !item.read
                                      ? "bg-blue-50/40 hover:bg-blue-50/60"
                                      : "hover:bg-slate-50",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "relative mt-1.5 h-2 w-2 shrink-0 rounded-full transition-all duration-200",
                                      item.read
                                        ? "bg-transparent"
                                        : "bg-blue-600",
                                    )}
                                    aria-hidden="true"
                                  >
                                    {!item.read && (
                                      <span className="absolute inset-0 animate-ping rounded-full bg-blue-600 opacity-75" />
                                    )}
                                  </span>

                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-start justify-between gap-3">
                                      <span
                                        className={cn(
                                          "block min-w-0 truncate text-[13px] leading-snug transition-colors",
                                          item.read
                                            ? "font-medium text-slate-600 group-hover:text-slate-900"
                                            : "font-semibold text-slate-900",
                                        )}
                                        title={item.title}
                                      >
                                        {item.title}
                                      </span>
                                      <span className="flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] text-slate-400">
                                        <svg
                                          viewBox="0 0 16 16"
                                          className="h-3 w-3"
                                          fill="none"
                                          stroke="currentColor"
                                          strokeWidth="1.5"
                                        >
                                          <circle cx="8" cy="8" r="6" />
                                          <path d="M8 4v4l2 2" />
                                        </svg>
                                        {relativeTime(item.timestamp)}
                                      </span>
                                    </div>

                                    {item.description && (
                                      <p className="mt-1 text-[12px] leading-relaxed text-slate-500">
                                        {item.description}
                                      </p>
                                    )}

                                    {item.tag && (
                                      <span
                                        className={cn(
                                          "mt-2 inline-flex rounded-md border px-2 py-0.5 text-[10px] font-semibold",
                                          badgeStyle.bg,
                                          badgeStyle.text,
                                          badgeStyle.border,
                                        )}
                                      >
                                        {item.tag}
                                      </span>
                                    )}
                                  </div>

                                  <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                                    <svg
                                      viewBox="0 0 16 16"
                                      className="h-4 w-4 text-slate-400"
                                      fill="none"
                                      stroke="currentColor"
                                      strokeWidth="2"
                                    >
                                      <path d="M6 4l4 4-4 4" />
                                    </svg>
                                  </div>
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="border-t border-slate-100 bg-white px-5 py-3 text-center">
              <span className="text-[11px] text-slate-400">
                {currentItems.length} notification
                {currentItems.length !== 1 ? "s" : ""}
              </span>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
