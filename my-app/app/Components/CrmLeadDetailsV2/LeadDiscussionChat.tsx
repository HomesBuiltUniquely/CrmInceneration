"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { getCrmAuthHeaders, readStoredCrmToken } from "@/lib/crm-client-auth";
import { leadChatWebSocketUrl } from "@/lib/lead-chat/socket";
import { LEAD_CHAT_EDIT_WINDOW_MS } from "@/lib/lead-chat/types";
import type {
  ChatActor,
  LeadChatMessageDto,
  LeadChatPinDto,
  LeadChatThread,
  MentionUser,
} from "@/lib/lead-chat/types";
import { CRM_ROLE_STORAGE_KEY, normalizeRole } from "@/lib/auth/api";
import { filterMentionUsersForViewer } from "@/lib/lead-chat/mention-scope";
import { useLeadDetailV2 } from "./LeadDetailV2Context";

type TypingUser = {
  userId: string;
  userName: string;
  username: string;
};

type Props = {
  leadId: string;
  leadIdentifier?: string;
  viewing?: boolean;
  onUnreadChange?: (unread: boolean) => void;
};

function personLabel(name: string, username: string): string {
  const displayName = name.trim();
  const handle = username.trim().replace(/^@/, "");
  if (displayName && handle && displayName.toLowerCase() !== handle.toLowerCase()) return displayName;
  return displayName || handle;
}

function ChevronDownIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
      <path d="M4 6l4 4 4-4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function dayLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const start = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(date)) / 86_400_000);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function timeLabel(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
}

function dayKey(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function HighlightedText({
  text,
  query,
  onBlue,
}: {
  text: string;
  query: string;
  onBlue?: boolean;
}) {
  const mentionParts = text.split(/(@[A-Za-z0-9._-]+)/g);
  return (
    <>
      {mentionParts.map((part, index) => {
        const mention = part.startsWith("@") && part.length > 1;
        const chunks = query.trim()
          ? part.split(new RegExp(`(${escapeRegExp(query.trim())})`, "ig"))
          : [part];
        return (
          <span
            key={`${part}-${index}`}
            className={mention ? (onBlue ? "font-semibold underline" : "font-semibold text-[#1d4ed8]") : undefined}
          >
            {chunks.map((chunk, chunkIndex) =>
              query.trim() && chunk.toLowerCase() === query.trim().toLowerCase() ? (
                <mark key={chunkIndex} className="rounded bg-[#fde68a] px-0.5 text-inherit">
                  {chunk}
                </mark>
              ) : (
                <span key={chunkIndex}>{chunk}</span>
              ),
            )}
          </span>
        );
      })}
    </>
  );
}

function isMine(message: LeadChatMessageDto, viewerId: string, viewerUsername: string): boolean {
  if (viewerId && message.senderId === viewerId) return true;
  const left = message.senderUsername.trim().toLowerCase();
  const right = viewerUsername.trim().toLowerCase();
  return Boolean(left && right && left === right);
}

function stillEditable(message: LeadChatMessageDto, now: number): boolean {
  return message.canEdit && now - Date.parse(message.createdAt) <= LEAD_CHAT_EDIT_WINDOW_MS;
}

function chatLastReadStorageKey(leadId: string, viewerId: string): string {
  return `crm_lead_chat_last_read_${leadId.trim()}_${viewerId}`;
}

function readChatLastMessageId(leadId: string, viewerId: string): number {
  if (typeof window === "undefined" || !leadId.trim() || !viewerId) return 0;
  const value = Number(window.localStorage.getItem(chatLastReadStorageKey(leadId, viewerId)));
  return Number.isFinite(value) ? value : 0;
}

function writeChatLastMessageId(leadId: string, viewerId: string, messageId: number) {
  if (typeof window === "undefined" || !leadId.trim() || !viewerId || !Number.isFinite(messageId)) return;
  const key = chatLastReadStorageKey(leadId, viewerId);
  const previous = readChatLastMessageId(leadId, viewerId);
  if (messageId > previous) window.localStorage.setItem(key, String(messageId));
}

function isUnreadForViewer(
  message: LeadChatMessageDto,
  viewer: ChatActor,
  leadId: string,
  serverSeenEnabled: boolean,
): boolean {
  if (message.isDeleted || isMine(message, viewer.id, viewer.username)) return false;
  if (serverSeenEnabled && (message.seenByUserIds ?? []).includes(viewer.id)) return false;
  return Number(message.id) > readChatLastMessageId(leadId, viewer.id);
}

/** Server seen list — not local read cursor (local can skip Hub sync incorrectly). */
function needsServerSeenMark(message: LeadChatMessageDto, viewer: ChatActor): boolean {
  if (message.isDeleted || isMine(message, viewer.id, viewer.username)) return false;
  return !(message.seenByUserIds ?? []).includes(viewer.id);
}

type MessageReceiptStatus = "sent" | "delivered" | "read";

function mergeChatMessage(
  left: LeadChatMessageDto,
  right: LeadChatMessageDto,
): LeadChatMessageDto {
  const preferLeft = (left.updatedAt || "") > (right.updatedAt || "");
  const primary = preferLeft ? left : right;
  const secondary = preferLeft ? right : left;
  const seenByUserIds = [
    ...new Set([...(primary.seenByUserIds ?? []), ...(secondary.seenByUserIds ?? [])]),
  ];
  const seenByMap = new Map<string, { id: string; name: string; username: string }>();
  for (const reader of [...(primary.seenBy ?? []), ...(secondary.seenBy ?? [])]) {
    if (reader?.id) seenByMap.set(reader.id, reader);
  }
  return { ...primary, seenByUserIds, seenBy: [...seenByMap.values()] };
}

function participantNameMap(
  messages: LeadChatMessageDto[],
  online: ChatActor[],
  mentionUsers: MentionUser[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const message of messages) {
    if (message.senderId) {
      map.set(String(message.senderId), personLabel(message.senderName, message.senderUsername));
    }
  }
  for (const user of online) {
    if (user.id) map.set(String(user.id), personLabel(user.name, user.username));
  }
  for (const user of mentionUsers) {
    if (user.id) map.set(String(user.id), personLabel(user.name, user.username));
  }
  return map;
}

function seenByOtherIds(message: LeadChatMessageDto, viewerId: string): string[] {
  const self = viewerId.trim();
  return (message.seenByUserIds ?? []).filter((id) => id && id !== self);
}

function seenByLabels(
  message: LeadChatMessageDto,
  viewerId: string,
  names: Map<string, string>,
): string[] {
  const self = viewerId.trim();
  if (message.seenBy?.length) {
    return message.seenBy
      .filter((reader) => reader.id && reader.id !== self)
      .map((reader) => personLabel(reader.name, reader.username) || names.get(reader.id) || "Someone");
  }
  return seenByOtherIds(message, viewerId).map((id) => names.get(id) || "Someone");
}

function messageReceiptStatus(
  message: LeadChatMessageDto,
  viewer: ChatActor | undefined,
  otherParticipantsOnline: number,
): MessageReceiptStatus {
  const viewerId = viewer?.id ?? "";
  if (seenByOtherIds(message, viewerId).length > 0) return "read";
  if (otherParticipantsOnline > 0) return "delivered";
  return "sent";
}

function PinBannerIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M16 12V4h1V2H7v2h1v8l-2 2v2h5.2v6h1.6v-6H18v-2l-2-2z" />
    </svg>
  );
}

function readReceiptSplit(message: LeadChatMessageDto, audience: MentionUser[]) {
  const seenIds = new Set((message.seenByUserIds ?? []).map((id) => String(id)));
  const recipients = audience.filter((user) => user.id && user.id !== message.senderId);
  const seen = recipients.filter((user) => seenIds.has(String(user.id)));
  const notSeen = recipients.filter((user) => !seenIds.has(String(user.id)));
  return { seen, notSeen, recipients };
}

function ReceiptTicks({
  status,
  onBlueBubble,
  title,
}: {
  status: MessageReceiptStatus;
  onBlueBubble?: boolean;
  title?: string;
}) {
  const double = status === "delivered" || status === "read";
  const read = status === "read";
  const color = onBlueBubble
    ? read
      ? "text-[#b8e6ff]"
      : "text-white/80"
    : read
      ? "text-[var(--crm-accent)]"
      : "text-[var(--crm-text-muted)]";
  const label = title?.trim() || (read ? "Read" : double ? "Delivered" : "Sent");
  return (
    <span className={`inline-flex shrink-0 items-center ${color}`} title={label} aria-label={label}>
      <svg viewBox="0 0 16 15" className="h-[14px] w-[14px]" fill="none" aria-hidden>
        <path
          d="M1 8.5 4.5 12 9.5 4"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {double ? (
          <path
            d="M5.5 8.5 9 12 14.5 4"
            stroke="currentColor"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}
      </svg>
    </span>
  );
}

export default function LeadDiscussionChat({
  leadId,
  leadIdentifier,
  viewing = true,
  onUnreadChange,
}: Props) {
  const { viewerRoleKey, lead } = useLeadDetailV2();
  const [thread, setThread] = useState<LeadChatThread | null>(null);
  const [users, setUsers] = useState<MentionUser[]>([]);
  const [mentionLoading, setMentionLoading] = useState(false);
  const [mentionLoadError, setMentionLoadError] = useState("");
  const [draft, setDraft] = useState("");
  const [replyTo, setReplyTo] = useState<LeadChatMessageDto | null>(null);
  const [editing, setEditing] = useState<LeadChatMessageDto | null>(null);
  const [mentionOpen, setMentionOpen] = useState(false);
  const [mentionQuery, setMentionQuery] = useState("");
  const [mentionIndex, setMentionIndex] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchHits, setSearchHits] = useState<LeadChatMessageDto[]>([]);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState("");
  const [live, setLive] = useState(false);
  const [sending, setSending] = useState(false);
  const [menu, setMenu] = useState<{ id: string; top: number; left: number } | null>(null);
  const [menuReadReceipt, setMenuReadReceipt] = useState(false);
  const [pinBannerIndex, setPinBannerIndex] = useState(0);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [onlineUsers, setOnlineUsers] = useState<ChatActor[]>([]);
  const [typingUsers, setTypingUsers] = useState<TypingUser[]>([]);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nearBottomRef = useRef(true);
  const caretRef = useRef(0);
  const revisionRef = useRef("");
  const knownMentionsRef = useRef<MentionUser[]>([]);
  const viewingRef = useRef(viewing);
  const onUnreadChangeRef = useRef(onUnreadChange);
  const loadedRef = useRef(false);
  const viewerRef = useRef<ChatActor | null>(null);
  viewingRef.current = viewing;
  onUnreadChangeRef.current = onUnreadChange;
  const socketRef = useRef<WebSocket | null>(null);
  const pendingRef = useRef(new Map<string, { resolve: () => void; reject: (error: Error) => void; timer: number }>());
  const typingIdleTimerRef = useRef(0);
  const typingActiveRef = useRef(false);
  const historyFallbackTimerRef = useRef(0);
  const wsCapsRef = useRef({ history: false, seen: false });
  /** True after this socket has completed join (history). Prevents typing before the room is joined. */
  const wsJoinedRef = useRef(false);

  /** Hub uses lead_identifier as the chat thread key when present (numeric route id can collide). */
  const threadKey = useMemo(
    () => (leadIdentifier?.trim() || leadId.trim()),
    [leadId, leadIdentifier],
  );

  const contextQuery = useMemo(() => {
    if (!leadIdentifier?.trim()) return "";
    const params = new URLSearchParams();
    params.set("leadIdentifier", leadIdentifier);
    return `?${params.toString()}`;
  }, [leadIdentifier]);

  const scrollToLatest = useCallback(() => {
    nearBottomRef.current = true;
    const snap = () => {
      const body = bodyRef.current;
      if (!body) return;
      body.scrollTop = body.scrollHeight;
    };
    // Chat is often mounted while `hidden`; wait for layout after the tab becomes visible.
    requestAnimationFrame(() => {
      snap();
      requestAnimationFrame(snap);
      window.setTimeout(snap, 50);
      window.setTimeout(snap, 150);
    });
  }, []);

  const applyThread = useCallback((next: LeadChatThread, scroll: boolean) => {
    if (next.revision && revisionRef.current && next.revision < revisionRef.current) return;
    viewerRef.current = next.viewer;
    revisionRef.current = next.revision ?? revisionRef.current;
    setThread((current) => {
      if (!current) return next;
      const byId = new Map(next.messages.map((message) => [message.id, message]));
      for (const message of current.messages) {
        const incoming = byId.get(message.id);
        if (!incoming) {
          byId.set(message.id, message);
          continue;
        }
        byId.set(message.id, mergeChatMessage(message, incoming));
      }
      const messages = [...byId.values()].sort(
        (left, right) => left.createdAt.localeCompare(right.createdAt) || left.id.localeCompare(right.id),
      );
      return { ...next, messages };
    });
    if (scroll && viewingRef.current) {
      scrollToLatest();
    }
  }, [scrollToLatest]);

  const emitSeenForThread = useCallback(
    (snapshot: LeadChatThread | null, threadKeyValue: string) => {
      if (!snapshot || !viewingRef.current) return;
      wsCapsRef.current.seen = true;
      const viewer = snapshot.viewer;
      const unseen = snapshot.messages
        .filter((message) => needsServerSeenMark(message, viewer))
        .map((message) => Number(message.id))
        .filter((id) => Number.isFinite(id));
      if (unseen.length === 0) return;
      const socket = socketRef.current;
      if (socket?.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ action: "seen", messageIds: unseen }));
        return;
      }
      if (!leadId.trim()) return;
      void fetch(`/api/crm/lead-chat/${encodeURIComponent(leadId)}/seen`, {
        method: "POST",
        headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({
          messageIds: unseen,
          leadIdentifier: leadIdentifier ?? "",
        }),
      }).catch(() => undefined);
    },
    [leadId, leadIdentifier],
  );

  const loadThread = useCallback(
    async (scroll: boolean) => {
      if (!leadId.trim()) return;
      const res = await fetch(`/api/crm/lead-chat/${encodeURIComponent(leadId)}${contextQuery}`, {
        headers: getCrmAuthHeaders(),
        cache: "no-store",
      });
      const data = (await res.json().catch(() => ({}))) as LeadChatThread & { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || data.message || "Could not load the chat.");
      loadedRef.current = true;
      setError("");
      applyThread(
        {
          ...data,
          messages: Array.isArray(data.messages) ? data.messages : [],
          pins: Array.isArray(data.pins) ? data.pins : [],
          searchResults: Array.isArray(data.searchResults) ? data.searchResults : [],
        },
        scroll,
      );
      if (socketRef.current?.readyState === WebSocket.OPEN) {
        wsCapsRef.current.seen = true;
        if (viewingRef.current) emitSeenForThread(data, threadKey);
      }
    },
    [applyThread, contextQuery, emitSeenForThread, leadId, threadKey],
  );

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!leadId.trim()) return;
    let cancelled = false;
    revisionRef.current = "";
    loadedRef.current = false;
    wsCapsRef.current = { history: false, seen: false };
    knownMentionsRef.current = [];
    setThread(null);
    setUsers([]);
    setReplyTo(null);
    setEditing(null);
    setDraft("");
    setSearch("");
    setSearchHits([]);
    setError("");
    setOnlineUsers([]);
    setTypingUsers([]);
    typingActiveRef.current = false;
    window.clearTimeout(typingIdleTimerRef.current);
    window.clearTimeout(historyFallbackTimerRef.current);
    return () => {
      cancelled = true;
    };
  }, [leadId]);

  // Opening the Chat tab (panel was often `hidden`, so earlier scroll attempts did nothing).
  useEffect(() => {
    if (!viewing) return;
    scrollToLatest();
  }, [viewing, scrollToLatest]);

  /** If the socket never delivers history, still load the thread over HTTP so send can use REST. */
  useEffect(() => {
    if (!viewing || !leadId.trim()) return;
    const timer = window.setTimeout(() => {
      if (loadedRef.current) return;
      void loadThread(true).catch((err) => {
        setError(err instanceof Error ? err.message : "Could not load the chat.");
      });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, [viewing, leadId, leadIdentifier, loadThread]);

  useEffect(() => {
    if (!thread) return;
    const viewer = thread.viewer;
    const serverSeen = wsCapsRef.current.seen;
    if (viewing) {
      onUnreadChange?.(false);
      const maxId = thread.messages.reduce((max, message) => Math.max(max, Number(message.id) || 0), 0);
      if (maxId > 0) writeChatLastMessageId(threadKey, viewer.id, maxId);
      if (serverSeen) {
        emitSeenForThread(thread, threadKey);
      }
      return;
    }
    // Activity/Chat badges: unread until this user opens the Chat tab (local cursor),
    // even if server "seen" already flipped from another client.
    const lastRead = readChatLastMessageId(threadKey, viewer.id);
    const hasUnread = thread.messages.some((message) => {
      if (message.isDeleted || isMine(message, viewer.id, viewer.username)) return false;
      return Number(message.id) > lastRead;
    });
    onUnreadChange?.(hasUnread);
  }, [emitSeenForThread, leadId, onUnreadChange, thread, threadKey, viewing]);

  useEffect(() => {
    if (!menu) {
      setMenuReadReceipt(false);
      return;
    }
    const close = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && (target.closest("[data-lead-chat-menu]") || target.closest("[data-lead-chat-menu-trigger]"))) {
        return;
      }
      setMenu(null);
      setMenuReadReceipt(false);
    };
    const timer = window.setTimeout(() => {
      document.addEventListener("pointerdown", close, true);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerdown", close, true);
    };
  }, [menu]);

  const emitTyping = useCallback((typing: boolean) => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN || !wsJoinedRef.current) return;
    if (typingActiveRef.current === typing) return;
    typingActiveRef.current = typing;
    socket.send(JSON.stringify({ action: "typing", typing }));
  }, []);

  const receiveMessage = useCallback((message: LeadChatMessageDto) => {
    if (message.updatedAt && (!revisionRef.current || message.updatedAt > revisionRef.current)) {
      revisionRef.current = message.updatedAt;
    }
    setThread((current) => {
      if (!current) return current;
      const mine = current.viewer ? isMine(message, current.viewer.id, current.viewer.username) : false;
      const next = {
        ...message,
        canEdit: mine && !message.isDeleted,
        canDelete: mine && !message.isDeleted,
      };
      const exists = current.messages.some((row) => row.id === next.id);
      return {
        ...current,
        messages: exists
          ? current.messages.map((row) => (row.id === next.id ? mergeChatMessage(row, next) : row))
          : [...current.messages, next],
      };
    });
    if (nearBottomRef.current && viewingRef.current) {
      scrollToLatest();
    }
  }, [scrollToLatest]);

  useEffect(() => {
    if (!leadId.trim()) return;
    let cancelled = false;
    let reconnectTimer = 0;
    let backoff = 1000;
    const pending = pendingRef.current;

    const markThreadLoaded = () => {
      loadedRef.current = true;
      window.clearTimeout(historyFallbackTimerRef.current);
      setError("");
    };

    const settle = (requestId: string | undefined, errorMessage?: string) => {
      if (!requestId) return;
      const waiting = pending.get(requestId);
      if (!waiting) return;
      pending.delete(requestId);
      window.clearTimeout(waiting.timer);
      if (errorMessage) waiting.reject(new Error(errorMessage));
      else waiting.resolve();
    };

    const connect = () => {
      if (cancelled) return;
      wsJoinedRef.current = false;
      loadedRef.current = false;
      wsCapsRef.current = { history: false, seen: false };
      typingActiveRef.current = false;
      const token = readStoredCrmToken();
      if (!token) {
        setError("Sign in to use lead chat.");
        return;
      }
      const socket = new WebSocket(leadChatWebSocketUrl());
      socketRef.current = socket;
      socket.onopen = () => {
        if (socketRef.current !== socket) return;
        wsJoinedRef.current = false;
        socket.send(JSON.stringify({ action: "auth", token: token.replace(/^Bearer\s+/i, "") }));
      };
      socket.onmessage = (event) => {
        if (socketRef.current !== socket) return;
        let data: {
          type?: string;
          requestId?: string;
          error?: string;
          thread?: LeadChatThread;
          messageIds?: Array<string | number>;
          message?: LeadChatMessageDto;
          users?: ChatActor[];
          userId?: string;
          userName?: string;
          username?: string;
          typing?: boolean;
        };
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (data.type === "ready") {
          const identifier = (leadIdentifier ?? "").trim() || leadId.trim();
          socket.send(JSON.stringify({
            action: "join",
            leadId,
            leadIdentifier: identifier,
          }));
          return;
        }
        if (data.type === "history" && data.thread) {
          wsJoinedRef.current = true;
          wsCapsRef.current.history = true;
          wsCapsRef.current.seen = true;
          backoff = 1000;
          setLive(true);
          typingActiveRef.current = false;
          markThreadLoaded();
          applyThread(
            {
              ...data.thread,
              messages: Array.isArray(data.thread.messages) ? data.thread.messages : [],
              pins: Array.isArray(data.thread.pins) ? data.thread.pins : [],
              searchResults: Array.isArray(data.thread.searchResults) ? data.thread.searchResults : [],
            },
            viewingRef.current,
          );
          return;
        }
        if (data.type === "seen" && data.userId && Array.isArray(data.messageIds)) {
          wsCapsRef.current.seen = true;
          const seenIds = new Set(data.messageIds.map(String));
          const seenUserId = String(data.userId);
          const readerName =
            typeof data.userName === "string" && data.userName.trim() ? data.userName.trim() : "User";
          const reader = {
            id: seenUserId,
            name: readerName,
            username: typeof data.username === "string" ? data.username : "",
          };
          setThread((current) => {
            if (!current) return current;
            return {
              ...current,
              messages: current.messages.map((message) => {
                if (!seenIds.has(message.id)) return message;
                const seenByUserIds = [...new Set([...(message.seenByUserIds ?? []), seenUserId])];
                const seenByMap = new Map((message.seenBy ?? []).map((row) => [row.id, row]));
                seenByMap.set(seenUserId, reader);
                return { ...message, seenByUserIds, seenBy: [...seenByMap.values()] };
              }),
            };
          });
          return;
        }
        if (data.type === "joined") {
          wsJoinedRef.current = true;
          backoff = 1000;
          setLive(true);
          setError("");
          typingActiveRef.current = false;
          window.clearTimeout(historyFallbackTimerRef.current);
          const joinedSocket = socket;
          historyFallbackTimerRef.current = window.setTimeout(() => {
            if (cancelled || socketRef.current !== joinedSocket || loadedRef.current) return;
            void loadThread(true)
              .then(() => {
                if (cancelled || loadedRef.current) return;
                markThreadLoaded();
              })
              .catch((err) => {
                if (!cancelled && !loadedRef.current) {
                  setError(err instanceof Error ? err.message : "Could not load the conversation.");
                }
              });
          }, 600);
          return;
        }
        if (data.type === "presence" && Array.isArray(data.users)) {
          const nextOnline = data.users
            .filter((user): user is ChatActor => Boolean(user && user.id))
            .map((user) => ({
              id: String(user.id),
              name: user.name || "User",
              username: user.username || "",
            }));
          const onlineIds = new Set(nextOnline.map((user) => user.id));
          setOnlineUsers(nextOnline);
          setTypingUsers((current) => current.filter((user) => onlineIds.has(user.userId)));
          return;
        }
        if (data.type === "typing" && data.userId) {
          const userId = String(data.userId);
          setTypingUsers((current) => {
            const without = current.filter((user) => user.userId !== userId);
            if (!data.typing) return without;
            return [
              ...without,
              {
                userId,
                userName: data.userName || "User",
                username: data.username || "",
              },
            ];
          });
          return;
        }
        if (data.type === "message" && data.message) {
          if (data.message.senderId) {
            const senderId = String(data.message.senderId);
            setTypingUsers((current) => current.filter((user) => user.userId !== senderId));
          }
          receiveMessage(data.message);
          const viewer = viewerRef.current;
          const mine = viewer ? isMine(data.message, viewer.id, viewer.username) : false;
          if (mine) return;
          if (viewingRef.current && wsCapsRef.current.seen && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ action: "seen", messageIds: [Number(data.message.id)] }));
          }
          return;
        }
        if (data.type === "refresh") {
          if (wsCapsRef.current.history && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({ action: "history" }));
          } else {
            void loadThread(false).catch(() => undefined);
          }
          return;
        }
        if (data.type === "ack") {
          settle(data.requestId);
          return;
        }
        if (data.type === "error") {
          const errorText = data.error || "Could not send the message.";
          settle(data.requestId, errorText);
          if (
            !data.requestId &&
            errorText !== "Unknown chat action." &&
            !errorText.startsWith("Join the lead before typing") &&
            !errorText.startsWith("Join the lead before sending")
          ) {
            setError(errorText);
          }
        }
      };
      socket.onclose = () => {
        if (socketRef.current === socket) socketRef.current = null;
        wsJoinedRef.current = false;
        setLive(false);
        if (!loadedRef.current) {
          setError("Could not load the conversation. Reconnecting.");
        }
        setOnlineUsers([]);
        setTypingUsers([]);
        typingActiveRef.current = false;
        window.clearTimeout(typingIdleTimerRef.current);
        if (cancelled) return;
        reconnectTimer = window.setTimeout(() => {
          backoff = Math.min(backoff * 2, 15000);
          connect();
        }, backoff);
      };
      socket.onerror = () => {
        setLive(false);
      };
    };

    connect();
    return () => {
      cancelled = true;
      window.clearTimeout(reconnectTimer);
      window.clearTimeout(historyFallbackTimerRef.current);
      window.clearTimeout(typingIdleTimerRef.current);
      typingActiveRef.current = false;
      pending.forEach((waiting) => {
        window.clearTimeout(waiting.timer);
        waiting.reject(new Error("Discussion closed."));
      });
      pending.clear();
      const socket = socketRef.current;
      socketRef.current = null;
      socket?.close();
      setOnlineUsers([]);
      setTypingUsers([]);
    };
  }, [leadId, leadIdentifier, loadThread, receiveMessage]);

  const effectiveViewerRole = useMemo(() => {
    const fromContext = normalizeRole(viewerRoleKey);
    if (fromContext) return fromContext;
    if (typeof window === "undefined") return "";
    return normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "");
  }, [viewerRoleKey]);

  const mentionScopeOptions = useMemo(
    () => ({
      salesManagerName: lead.salesManagerName?.trim() || undefined,
      assigneeName: lead.assignee?.trim() || undefined,
      viewerId: thread?.viewer?.id,
      viewerUsername: thread?.viewer?.username,
      viewerName: thread?.viewer?.name,
    }),
    [
      lead.assignee,
      lead.salesManagerName,
      thread?.viewer?.id,
      thread?.viewer?.name,
      thread?.viewer?.username,
    ],
  );

  const scopeMentionUsers = useCallback(
    (list: MentionUser[]) =>
      filterMentionUsersForViewer(list, effectiveViewerRole, mentionScopeOptions),
    [effectiveViewerRole, mentionScopeOptions],
  );

  const loadMentionUsers = useCallback((query: string) => {
    setMentionLoading(true);
    setMentionLoadError("");
    const params = new URLSearchParams();
    params.set("q", query);
    if (leadIdentifier?.trim()) params.set("leadIdentifier", leadIdentifier.trim());
    return fetch(`/api/crm/lead-chat/mention-users?${params.toString()}`, {
      headers: getCrmAuthHeaders(),
      cache: "no-store",
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          users?: MentionUser[];
          message?: string;
          error?: string;
          errorCode?: string;
        };
        if (!res.ok) {
          const message =
            data.message || data.error || (data.errorCode === "SESSION_EXPIRED" ? "Session expired. Sign in again." : "Could not load teammates.");
          throw new Error(message);
        }
        const raw = Array.isArray(data.users) ? data.users : [];
        const next = scopeMentionUsers(raw);
        const known = new Map(knownMentionsRef.current.map((user) => [user.id, user]));
        next.forEach((user) => known.set(user.id, user));
        knownMentionsRef.current = [...known.values()];
        setUsers(next);
        if (next.length === 0) {
          setMentionLoadError("No teammates match your mention list.");
        }
        return next;
      })
      .catch((err) => {
        setUsers([]);
        setMentionLoadError(err instanceof Error ? err.message : "Could not load teammates.");
        return [];
      })
      .finally(() => setMentionLoading(false));
  }, [leadIdentifier, scopeMentionUsers]);

  useEffect(() => {
    if (!leadId.trim()) return;
    void loadMentionUsers("");
  }, [leadId, loadMentionUsers]);

  useEffect(() => {
    setUsers((current) => scopeMentionUsers(current));
  }, [scopeMentionUsers]);

  useEffect(() => {
    if (!mentionOpen) return;
    const query = mentionQuery.trim();
    const handle = window.setTimeout(() => {
      void loadMentionUsers(query);
    }, 200);
    return () => window.clearTimeout(handle);
  }, [mentionOpen, mentionQuery, loadMentionUsers]);


  useEffect(() => {
    const query = search.trim();
    if (!query || !leadId.trim()) {
      setSearchHits([]);
      setSearching(false);
      return;
    }
    const handle = window.setTimeout(() => {
      setSearching(true);
      const params = new URLSearchParams(contextQuery.replace(/^\?/, ""));
      params.set("q", query);
      fetch(`/api/crm/lead-chat/${encodeURIComponent(leadId)}?${params.toString()}`, {
        headers: getCrmAuthHeaders(),
        cache: "no-store",
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: LeadChatThread | null) => {
          setSearchHits(data?.searchResults ?? []);
        })
        .catch(() => setSearchHits([]))
        .finally(() => setSearching(false));
    }, 250);
    return () => window.clearTimeout(handle);
  }, [contextQuery, leadId, search]);

  const suggestions = useMemo(() => {
    const scoped = scopeMentionUsers(users);
    const query = mentionQuery.trim().toLowerCase();
    if (!query) return scoped;
    return scoped.filter((user) => {
      const username = (user.username ?? "").toLowerCase();
      const name = (user.name ?? "").toLowerCase();
      const role = (user.role ?? "").toLowerCase();
      return username.includes(query) || name.includes(query) || role.includes(query);
    });
  }, [mentionQuery, scopeMentionUsers, users]);

  useEffect(() => {
    setMentionIndex(0);
  }, [mentionQuery, mentionOpen]);

  const openMessageMenu = useCallback((messageId: string, anchor: HTMLElement, mine: boolean, editable: boolean) => {
    setMenuReadReceipt(false);
    const rect = anchor.getBoundingClientRect();
    const width = 220;
    const height = mine ? (editable ? 260 : 208) : editable ? 208 : 136;
    let left = mine ? rect.right - width : rect.left;
    let top = rect.bottom + 6;
    if (left < 8) left = 8;
    if (left + width > window.innerWidth - 8) left = window.innerWidth - width - 8;
    if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 6);
    setMenu((current) => (current?.id === messageId ? null : { id: messageId, top, left }));
  }, []);

  const focusMessage = useCallback((messageId: string) => {
    setHighlightId(messageId);
    const node = document.getElementById(`lead-chat-msg-${messageId}`);
    node?.scrollIntoView({ behavior: "smooth", block: "center" });
    window.setTimeout(() => setHighlightId((current) => (current === messageId ? null : current)), 1600);
  }, []);

  function syncMention(value: string, caret: number) {
    caretRef.current = caret;
    const match = value.slice(0, caret).match(/@([A-Za-z0-9._-]*)$/);
    if (match) {
      setMentionQuery(match[1] ?? "");
      setMentionOpen(true);
    } else {
      setMentionOpen(false);
    }
  }

  function insertMention(user: MentionUser) {
    const caret = caretRef.current;
    const current = draft;
    const upto = current.slice(0, caret);
    const match = upto.match(/@([A-Za-z0-9._-]*)$/);
    if (!match) return;
    if (!knownMentionsRef.current.some((row) => row.id === user.id)) {
      knownMentionsRef.current = [...knownMentionsRef.current, user];
    }
    const start = caret - match[0].length;
    const next = `${current.slice(0, start)}@${user.username} ${current.slice(caret)}`;
    setDraft(next);
    setMentionOpen(false);
    requestAnimationFrame(() => {
      const el = inputRef.current;
      if (!el) return;
      const pos = start + user.username.length + 2;
      el.focus();
      el.setSelectionRange(pos, pos);
      caretRef.current = pos;
    });
  }

  function mentionedIdsFor(text: string): string[] {
    const handles = new Set(
      [...text.matchAll(/@([A-Za-z0-9._-]+)/g)].map((match) => match[1].toLowerCase()),
    );
    return knownMentionsRef.current
      .filter((user) => handles.has(user.username.toLowerCase()))
      .map((user) => user.id);
  }

  function noteLocalTyping() {
    if (editing) return;
    window.clearTimeout(typingIdleTimerRef.current);
    emitTyping(true);
    typingIdleTimerRef.current = window.setTimeout(() => {
      emitTyping(false);
    }, 2000);
  }

  async function postMessageHttp(text: string) {
    const identifier = (leadIdentifier ?? "").trim() || leadId.trim();
    const res = await fetch(`/api/crm/lead-chat/${encodeURIComponent(leadId)}/messages`, {
      method: "POST",
      headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify({
        message: text,
        mentionedUserIds: mentionedIdsFor(text),
        replyToMessageId: replyTo?.id != null && replyTo.id !== "" ? Number(replyTo.id) : null,
        leadIdentifier: identifier,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      message?: string | LeadChatMessageDto;
    };
    if (!res.ok) {
      const errText = typeof data.message === "string" ? data.message : data.error;
      throw new Error(errText || "Could not send the message.");
    }
  }

  async function submit() {
    const text = draft.trim();
    if (!text || sending || !leadId.trim()) return;
    window.clearTimeout(typingIdleTimerRef.current);
    emitTyping(false);
    setSending(true);
    setError("");
    try {
      if (editing) {
        const res = await fetch(
          `/api/crm/lead-chat/${encodeURIComponent(leadId)}/messages/${encodeURIComponent(editing.id)}`,
          {
            method: "PATCH",
            headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
            body: JSON.stringify({
              message: text,
              mentionedUserIds: mentionedIdsFor(text),
              leadIdentifier: (leadIdentifier ?? "").trim() || leadId.trim(),
            }),
          },
        );
        const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
        if (!res.ok) throw new Error(data.error || data.message || "Could not save the message.");
        await loadThread(false);
      } else {
        const socket = socketRef.current;
        const canSendOnSocket =
          socket?.readyState === WebSocket.OPEN && wsJoinedRef.current;
        if (canSendOnSocket) {
          const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
          await new Promise<void>((resolve, reject) => {
            const timer = window.setTimeout(() => {
              pendingRef.current.delete(requestId);
              reject(new Error("The discussion did not respond."));
            }, 15000);
            pendingRef.current.set(requestId, { resolve, reject, timer });
            socket.send(JSON.stringify({
              action: "send",
              requestId,
              message: text,
              mentionedUserIds: mentionedIdsFor(text),
              replyToMessageId: replyTo?.id != null && replyTo.id !== "" ? Number(replyTo.id) : null,
            }));
          });
        } else {
          await postMessageHttp(text);
          await loadThread(false);
        }
      }
      setDraft("");
      setReplyTo(null);
      setEditing(null);
      setMentionOpen(false);
      nearBottomRef.current = true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the message.");
    } finally {
      setSending(false);
    }
  }

  async function togglePin(message: LeadChatMessageDto) {
    const pinned = thread?.pins.some((pin) => pin.messageId === message.id);
    setMenu(null);
    setError("");
    try {
      const res = await fetch(
        pinned
          ? `/api/crm/lead-chat/${encodeURIComponent(leadId)}/pins?messageId=${encodeURIComponent(message.id)}&leadIdentifier=${encodeURIComponent(leadIdentifier ?? "")}`
          : `/api/crm/lead-chat/${encodeURIComponent(leadId)}/pins`,
        pinned
          ? { method: "DELETE", headers: getCrmAuthHeaders() }
          : {
              method: "POST",
              headers: getCrmAuthHeaders({ "Content-Type": "application/json" }),
              body: JSON.stringify({
                messageId: message.id,
                leadIdentifier: leadIdentifier ?? "",
              }),
            },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || data.message || "Could not update the pin.");
      await loadThread(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update the pin.");
    }
  }

  async function removeMessage(message: LeadChatMessageDto) {
    setMenu(null);
    if (!window.confirm("Delete this message? It will stay in the thread as deleted.")) return;
    const params = new URLSearchParams();
    if (leadIdentifier) params.set("leadIdentifier", leadIdentifier);
    try {
      const res = await fetch(
        `/api/crm/lead-chat/${encodeURIComponent(leadId)}/messages/${encodeURIComponent(message.id)}?${params.toString()}`,
        { method: "DELETE", headers: getCrmAuthHeaders() },
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
      if (!res.ok) throw new Error(data.error || data.message || "Could not delete the message.");
      await loadThread(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete the message.");
      return;
    }
    if (editing?.id === message.id) {
      setEditing(null);
      setDraft("");
    }
  }

  function beginEdit(message: LeadChatMessageDto) {
    setMenu(null);
    setEditing(message);
    setReplyTo(null);
    setDraft(message.message);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  function beginReply(message: LeadChatMessageDto) {
    setMenu(null);
    setReplyTo(message);
    setEditing(null);
    requestAnimationFrame(() => inputRef.current?.focus());
  }

  async function copyMessage(message: LeadChatMessageDto) {
    setMenu(null);
    const text = message.message;
    if (!text) return;
    setError("");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      try {
        const area = document.createElement("textarea");
        area.value = text;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.left = "-9999px";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      } catch {
        setError("Could not copy the message.");
      }
    }
  }

  const viewer = thread?.viewer;
  const messages = thread?.messages ?? [];
  const pins = thread?.pins ?? [];
  const participantNames = useMemo(
    () => participantNameMap(messages, onlineUsers, users),
    [messages, onlineUsers, users],
  );
  const chatAudience = useMemo(() => scopeMentionUsers(users), [scopeMentionUsers, users]);
  const visibleCount = messages.filter((message) => !message.isDeleted).length;
  const activePin =
    pins.length > 0 ? pins[Math.min(pinBannerIndex, pins.length - 1)] : undefined;

  useEffect(() => {
    setPinBannerIndex(0);
  }, [pins.length]);
  const othersOnline = onlineUsers.filter((user) => !viewer || user.id !== viewer.id);
  const othersTyping = typingUsers.filter((user) => !viewer || user.userId !== viewer.id);
  const typingLabel = (() => {
    if (othersTyping.length === 0) return "";
    if (othersTyping.length === 1) return `${othersTyping[0].userName} is typing…`;
    if (othersTyping.length === 2) {
      return `${othersTyping[0].userName} and ${othersTyping[1].userName} are typing…`;
    }
    return `${othersTyping[0].userName} and ${othersTyping.length - 1} others are typing…`;
  })();
  const presenceLabel = (() => {
    if (!live) return "Offline";
    if (othersOnline.length === 0) return "Only you online";
    if (othersOnline.length === 1) return `${othersOnline[0].name} online`;
    if (othersOnline.length <= 3) return `${othersOnline.map((user) => user.name).join(", ")} online`;
    return `${othersOnline.length} others online`;
  })();

  if (!leadId.trim()) {
    return (
      <div className="flex min-h-0 flex-1 items-center justify-center p-8 text-[13px] text-[#6b7280]">
        Open a lead to start the discussion.
      </div>
    );
  }

  return (
    <div data-lead-chat className="flex min-h-0 flex-1 flex-col bg-[var(--crm-surface-subtle)] text-[var(--crm-text-primary)]">
      <div className="flex items-center gap-3 border-b border-[var(--crm-border)] bg-[var(--crm-surface)] px-4 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-bold text-[var(--crm-text-primary)]">Lead discussion</p>
          <p className="text-[11px] text-[var(--crm-text-muted)]">
            A shared conversation space for team communication and lead updates.
            {visibleCount ? ` · ${visibleCount} message${visibleCount === 1 ? "" : "s"}` : ""}
            {live ? " · Live" : " · Reconnecting"}
            {" · "}
            <span className={live ? "text-[#15803d]" : "text-[#9ca3af]"}>{presenceLabel}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSearchOpen((open) => !open)}
          className="rounded-md border border-[var(--crm-border)] bg-[var(--crm-surface)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--crm-text-secondary)]"
          aria-label="Search messages"
        >
          Search
        </button>
      </div>

      {searchOpen ? (
        <div className="relative border-b border-[var(--crm-border)] bg-[var(--crm-surface)] px-4 py-2">
          <div className="flex items-center gap-2">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search this conversation"
              className="w-full rounded-md border border-[var(--crm-border)] bg-[var(--crm-input-bg)] px-3 py-1.5 text-[12px] text-[var(--crm-text-primary)] outline-none focus:border-[var(--crm-accent)]"
            />
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setSearchHits([]);
                setSearchOpen(false);
              }}
              className="text-[11px] font-semibold text-[#6b7280]"
            >
              Clear
            </button>
          </div>
          {search.trim() ? (
            <div className="absolute left-4 right-4 top-full z-20 mt-1 max-h-64 overflow-y-auto rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] shadow-lg">
              {searching ? (
                <p className="px-3 py-3 text-[12px] text-[#6b7280]">Searching…</p>
              ) : searchHits.length === 0 ? (
                <p className="px-3 py-3 text-[12px] text-[#6b7280]">No messages match that search.</p>
              ) : (
                searchHits.map((hit) => (
                  <button
                    key={hit.id}
                    type="button"
                    onClick={() => focusMessage(hit.id)}
                    className="block w-full border-b border-[#f3f4f6] px-3 py-2 text-left last:border-b-0 hover:bg-[#f8fafc]"
                  >
                    <span className="text-[11px] font-semibold text-[#111827]">
                      {personLabel(hit.senderName, hit.senderUsername)}
                    </span>
                    <span className="ml-2 text-[10px] text-[#9ca3af]">{timeLabel(hit.createdAt)}</span>
                    <p className="mt-0.5 line-clamp-2 text-[12px] text-[#374151]">
                      <HighlightedText text={hit.message} query={search} />
                    </p>
                  </button>
                ))
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      {activePin ? (
        <button
          type="button"
          onClick={() => {
            focusMessage(activePin.messageId);
            if (pins.length > 1) {
              setPinBannerIndex((index) => (index + 1) % pins.length);
            }
          }}
          className="flex w-full items-center gap-3 border-b border-[#e9edef] bg-[#f0f2f5] px-4 py-2.5 text-left hover:bg-[#e9edef]"
        >
          <span className="h-8 w-px shrink-0 bg-[#8696a0]" aria-hidden />
          <PinBannerIcon className="h-4 w-4 shrink-0 text-[#8696a0]" />
          <span className="min-w-0 flex-1 truncate text-[13px] text-[#54656f]">{activePin.preview}</span>
          {pins.length > 1 ? (
            <span className="shrink-0 text-[11px] font-semibold text-[#8696a0]">
              {Math.min(pinBannerIndex, pins.length - 1) + 1}/{pins.length}
            </span>
          ) : null}
        </button>
      ) : null}

      <div
        ref={bodyRef}
        onScroll={() => {
          const body = bodyRef.current;
          if (!body) return;
          nearBottomRef.current = body.scrollHeight - body.scrollTop - body.clientHeight < 96;
        }}
        className="min-h-0 flex-1 space-y-3 overflow-y-auto bg-[var(--crm-app-bg)] px-4 py-4"
      >
        {!thread && !error ? (
          <p className="py-10 text-center text-[12px] text-[#6b7280]">Loading conversation…</p>
        ) : null}
        {thread && messages.length === 0 ? (
          <div className="mx-auto mt-10 max-w-sm rounded-xl border border-dashed border-[#d1d5db] bg-white px-4 py-8 text-center">
            <p className="text-[13px] font-semibold text-[#374151]">No messages yet</p>
            <p className="mt-1 text-[12px] text-[#6b7280]">
              Start the discussion. Everyone who opens this lead sees the same thread.
            </p>
          </div>
        ) : null}
        {messages.map((message, index) => {
          const mine = viewer ? isMine(message, viewer.id, viewer.username) : false;
          const showDay = index === 0 || dayKey(message.createdAt) !== dayKey(messages[index - 1].createdAt);
          const editable = mine && stillEditable(message, now);
          const deletable = mine && !message.isDeleted;
          const pinned = pins.some((pin) => pin.messageId === message.id);
          const seenLabels =
            mine && viewer ? seenByLabels(message, viewer.id, participantNames) : [];
          const receiptStatus = messageReceiptStatus(
            message,
            viewer ?? undefined,
            othersOnline.length,
          );
          return (
            <div key={message.id}>
              {showDay ? (
                <div className="mb-3 flex items-center gap-3">
                  <span className="h-px flex-1 bg-[#e5e7eb]" />
                  <span className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#9ca3af]">
                    {dayLabel(message.createdAt)}
                  </span>
                  <span className="h-px flex-1 bg-[#e5e7eb]" />
                </div>
              ) : null}
              <div
                id={`lead-chat-msg-${message.id}`}
                className={`group/message flex ${mine ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`relative max-w-[min(520px,85%)] rounded-xl px-3 py-2 shadow-[0_1px_1px_rgba(15,23,42,0.06)] ${
                    highlightId === message.id ? "ring-2 ring-[#f59e0b]" : ""
                  } ${
                    message.isDeleted
                      ? "border border-dashed border-[var(--crm-border)] bg-[var(--crm-surface)] text-[var(--crm-text-muted)]"
                      : mine
                        ? "bg-[var(--crm-accent)] text-white"
                        : "border border-[var(--crm-border)] bg-[var(--crm-surface)] text-[var(--crm-text-primary)]"
                  }`}
                >
                  <div
                    className={`mb-1 flex items-center gap-1.5 text-[11px] ${
                      mine && !message.isDeleted ? "text-blue-100" : "text-[var(--crm-text-muted)]"
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold text-[inherit]">
                      {personLabel(message.senderName, message.senderUsername)}
                    </span>
                    {message.isEdited && !message.isDeleted ? (
                      <span className="shrink-0 text-[10px] opacity-80">Edited</span>
                    ) : null}
                    {!message.isDeleted ? (
                      <button
                        type="button"
                        data-lead-chat-menu-trigger
                        aria-label="Message actions"
                        aria-expanded={menu?.id === message.id}
                        onClick={(event) => {
                          event.stopPropagation();
                          openMessageMenu(message.id, event.currentTarget, mine, editable);
                        }}
                        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded transition-opacity ${
                          menu?.id === message.id ? "opacity-100" : "opacity-0 group-hover/message:opacity-80"
                        } ${
                          mine
                            ? "text-white hover:bg-white/15"
                            : "text-[var(--crm-text-muted)] hover:bg-[var(--crm-surface-subtle)]"
                        }`}
                      >
                        <ChevronDownIcon className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </div>
                  {message.replyTo ? (
                    <button
                      type="button"
                      onClick={() => focusMessage(message.replyTo!.id)}
                      className={`mb-2 block w-full rounded-md border-l-2 px-2 py-1 text-left text-[11px] ${
                        mine && !message.isDeleted
                          ? "border-white/70 bg-white/15 text-white"
                          : "border-[#93c5fd] bg-[#eff6ff] text-[#1e3a8a]"
                      }`}
                    >
                      <span className="font-semibold">
                        {personLabel(message.replyTo.senderName, message.replyTo.senderUsername)}
                      </span>
                      <span className="mt-0.5 block truncate">{message.replyTo.preview}</span>
                    </button>
                  ) : null}
                  <p className={`whitespace-pre-wrap break-words text-[13px] leading-relaxed ${message.isDeleted ? "italic" : ""}`}>
                    <HighlightedText
                      text={message.message}
                      query={searchOpen ? search : ""}
                      onBlue={mine && !message.isDeleted}
                    />
                  </p>
                  {!message.isDeleted ? (
                    <div className={mine ? "mt-1 text-right" : "mt-1"}>
                      <div
                        className={`flex items-center gap-1 ${
                          mine
                            ? "justify-end text-[10px] text-white/85"
                            : "justify-end text-[10px] text-[var(--crm-text-muted)]"
                        }`}
                      >
                        {mine ? (
                          <>
                            <span>{timeLabel(message.createdAt)}</span>
                            <ReceiptTicks
                              status={receiptStatus}
                              onBlueBubble
                              title={
                                seenLabels.length > 0
                                  ? `Read by ${seenLabels.join(", ")}`
                                  : undefined
                              }
                            />
                          </>
                        ) : (
                          <span>
                            {timeLabel(message.createdAt)}
                            {message.isEdited ? " · Edited" : ""}
                          </span>
                        )}
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="border-t border-[var(--crm-border)] bg-[var(--crm-surface)] px-4 py-3">
        {error ? <p className="mb-2 text-[12px] font-medium text-[#b91c1c]">{error}</p> : null}
        {typingLabel ? (
          <p className="mb-2 text-[11px] font-medium text-[#6b7280]">{typingLabel}</p>
        ) : null}
        {replyTo ? (
          <div className="mb-2 flex items-start justify-between gap-3 rounded-md border border-[var(--crm-border)] bg-[var(--crm-accent-soft)] px-3 py-2">
            <div className="min-w-0">
              <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--crm-accent)]">
                Replying to {replyTo.senderName}
              </p>
              <p className="truncate text-[12px] text-[var(--crm-text-secondary)]">{replyTo.message}</p>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} className="text-[11px] font-semibold text-[var(--crm-text-muted)]">
              Cancel
            </button>
          </div>
        ) : null}
        {editing ? (
          <div className="mb-2 flex items-center justify-between rounded-md border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] px-3 py-2">
            <p className="text-[11px] font-semibold text-[var(--crm-text-secondary)]">Editing your message</p>
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setDraft("");
              }}
              className="text-[11px] font-semibold text-[#6b7280]"
            >
              Cancel
            </button>
          </div>
        ) : null}
        <div className="relative flex items-end gap-2">
          {mentionOpen ? (
            <ul className="absolute bottom-full left-0 z-20 mb-2 max-h-52 w-max min-w-[10.5rem] max-w-[14rem] overflow-y-auto rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] py-1 shadow-lg">
              {suggestions.length === 0 ? (
                <li className="px-3 py-2 text-[12px] text-[var(--crm-text-muted)]">
                  {mentionLoading ? "Loading teammates…" : mentionLoadError || "No teammates found"}
                </li>
              ) : (
                suggestions.map((user, index) => (
                  <li key={user.id}>
                    <button
                      type="button"
                      onMouseDown={(event) => {
                        event.preventDefault();
                        insertMention(user);
                      }}
                      className={`flex w-full flex-col px-3 py-1.5 text-left ${
                        index === mentionIndex ? "bg-[var(--crm-accent-soft)]" : "hover:bg-[var(--crm-surface-subtle)]"
                      }`}
                    >
                      <span className="text-[12px] font-semibold text-[var(--crm-text-primary)]">@{user.username}</span>
                      <span className="text-[11px] text-[var(--crm-text-muted)]">
                        {user.name}
                        {user.role ? ` · ${user.role}` : ""}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
          <textarea
            ref={inputRef}
            value={draft}
            rows={2}
            placeholder="Write a message. Use @ to mention someone."
            onChange={(event) => {
              setDraft(event.target.value);
              syncMention(event.target.value, event.target.selectionStart ?? event.target.value.length);
              if (event.target.value.trim()) noteLocalTyping();
              else {
                window.clearTimeout(typingIdleTimerRef.current);
                emitTyping(false);
              }
            }}
            onClick={(event) => syncMention(draft, event.currentTarget.selectionStart ?? draft.length)}
            onKeyUp={(event) => syncMention(draft, event.currentTarget.selectionStart ?? draft.length)}
            onKeyDown={(event) => {
              if (mentionOpen && suggestions.length > 0) {
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setMentionIndex((index) => (index + 1) % suggestions.length);
                  return;
                }
                if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setMentionIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
                  return;
                }
                if (event.key === "Enter" || event.key === "Tab") {
                  event.preventDefault();
                  insertMention(suggestions[mentionIndex] ?? suggestions[0]);
                  return;
                }
                if (event.key === "Escape") {
                  event.preventDefault();
                  setMentionOpen(false);
                  return;
                }
              }
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void submit();
              }
            }}
            className="max-h-32 min-h-[44px] flex-1 resize-none rounded-lg border border-[var(--crm-border)] bg-[var(--crm-input-bg)] px-3 py-2 text-[13px] text-[var(--crm-text-primary)] outline-none focus:border-[var(--crm-accent)]"
          />
          <button
            type="button"
            disabled={!draft.trim() || sending}
            onClick={() => void submit()}
            aria-label={editing ? "Save edit" : "Send message"}
            className={`flex shrink-0 items-center justify-center text-white disabled:cursor-not-allowed disabled:opacity-50 ${
              editing
                ? "h-11 min-w-[4.5rem] rounded-full bg-[var(--crm-accent)] px-4 text-[12px] font-bold"
                : "h-11 w-11 rounded-full bg-[var(--crm-accent)] shadow-sm"
            }`}
          >
            {editing ? (
              "Save"
            ) : (
              <svg viewBox="0 0 24 24" className="ml-0.5 h-5 w-5" fill="currentColor" aria-hidden>
                <path d="M3.4 20.6 21 12 3.4 3.4l2.8 7.2L17 12l-10.8 1.4-2.8 7.2z" />
              </svg>
            )}
          </button>
        </div>
      </div>
      {menu && typeof document !== "undefined"
        ? createPortal(
            <div
              data-lead-chat-menu
              className={`fixed z-[200] overflow-hidden rounded-lg bg-[var(--crm-surface)] py-1.5 text-left text-[var(--crm-text-primary)] shadow-[0_8px_24px_rgba(15,23,42,0.16)] ring-1 ring-[var(--crm-border)] ${
                menuReadReceipt ? "min-w-[220px] max-w-[280px]" : "min-w-[176px]"
              }`}
              style={{ top: menu.top, left: menu.left }}
              onPointerDown={(event) => event.stopPropagation()}
            >
              {(() => {
                const message = messages.find((item) => String(item.id) === String(menu.id));
                if (!message) return null;
                const mine = viewer ? isMine(message, viewer.id, viewer.username) : false;
                const editable = mine && stillEditable(message, now);
                const pinnedNow = pins.some((pin) => pin.messageId === message.id);
                const { seen, notSeen } = readReceiptSplit(message, chatAudience);
                const itemClass =
                  "flex w-full items-center px-4 py-2.5 text-left text-[13px] text-[var(--crm-text-primary)] transition-colors hover:bg-[var(--crm-surface-subtle)]";
                if (mine && menuReadReceipt) {
                  return (
                    <>
                      <div className="border-b border-[var(--crm-border)] px-4 py-2">
                        <button
                          type="button"
                          className="text-[12px] font-semibold text-[var(--crm-accent)]"
                          onClick={() => setMenuReadReceipt(false)}
                        >
                          ← Back
                        </button>
                        <p className="mt-2 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--crm-text-muted)]">
                          Read by
                        </p>
                        {seen.length > 0 ? (
                          <ul className="mt-1 space-y-1">
                            {seen.map((user) => (
                              <li key={user.id} className="text-[12px] font-medium text-[var(--crm-text-primary)]">
                                {personLabel(user.name, user.username)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[12px] text-[var(--crm-text-muted)]">No one yet</p>
                        )}
                        <p className="mt-3 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--crm-text-muted)]">
                          Not seen yet
                        </p>
                        {notSeen.length > 0 ? (
                          <ul className="mt-1 space-y-1">
                            {notSeen.map((user) => (
                              <li key={user.id} className="text-[12px] text-[var(--crm-text-secondary)]">
                                {personLabel(user.name, user.username)}
                              </li>
                            ))}
                          </ul>
                        ) : (
                          <p className="mt-1 text-[12px] text-[var(--crm-text-muted)]">Everyone has seen this</p>
                        )}
                      </div>
                    </>
                  );
                }
                return (
                  <>
                    {mine ? (
                      <button
                        type="button"
                        className={itemClass}
                        onClick={() => setMenuReadReceipt(true)}
                      >
                        View
                      </button>
                    ) : null}
                    <button type="button" className={itemClass} onClick={() => beginReply(message)}>
                      Reply
                    </button>
                    <button type="button" className={itemClass} onClick={() => void copyMessage(message)}>
                      Copy
                    </button>
                    <button type="button" className={itemClass} onClick={() => void togglePin(message)}>
                      {pinnedNow ? "Unpin" : "Pin message"}
                    </button>
                    {editable ? (
                      <>
                        <div className="my-0.5 h-px bg-[var(--crm-border)]" />
                        <button type="button" className={itemClass} onClick={() => beginEdit(message)}>
                          Edit
                        </button>
                        <button
                          type="button"
                          className={`${itemClass} text-[var(--crm-danger-text)] hover:bg-[var(--crm-danger-bg)]`}
                          onClick={() => void removeMessage(message)}
                        >
                          Delete
                        </button>
                      </>
                    ) : null}
                  </>
                );
              })()}
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
