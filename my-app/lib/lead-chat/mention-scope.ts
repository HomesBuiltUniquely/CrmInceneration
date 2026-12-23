import { normalizeRole } from "@/lib/auth/api";
import type { MentionUser } from "@/lib/lead-chat/types";

function mentionUserRoleKey(user: MentionUser): string {
  const raw = String(user.role ?? "").trim();
  const normalized = normalizeRole(raw.replace(/^ROLE_/i, ""));
  if (normalized) return normalized;
  const lower = raw.toLowerCase();
  if (lower.includes("super admin")) return "SUPER_ADMIN";
  if (lower.includes("sales admin")) return "SALES_ADMIN";
  if (lower.includes("leads manager") || lower.includes("sales manager") || lower === "manager") {
    return "SALES_MANAGER";
  }
  if (lower.includes("sales executive") || lower.includes("executive")) return "SALES_EXECUTIVE";
  return "";
}

function isSuperAdminRole(role: string): boolean {
  return role === "SUPER_ADMIN";
}

function isSalesAdminRole(role: string): boolean {
  return role === "SALES_ADMIN";
}

function isSalesManagerRole(role: string): boolean {
  return role === "SALES_MANAGER" || role === "MANAGER" || role === "LEADS_MANAGER";
}

function isSalesExecutiveRole(role: string): boolean {
  return role === "SALES_EXECUTIVE";
}

function excludeSelf(users: MentionUser[], viewer?: { id?: string; username?: string }): MentionUser[] {
  const viewerId = viewer?.id?.trim();
  const viewerUsername = viewer?.username?.trim().toLowerCase().replace(/^@/, "");
  return users.filter((user) => {
    if (viewerId && String(user.id) === viewerId) return false;
    const username = user.username.trim().toLowerCase().replace(/^@/, "");
    if (viewerUsername && username && username === viewerUsername) return false;
    return true;
  });
}

function hierarchyRank(user: MentionUser): number {
  const role = mentionUserRoleKey(user);
  if (isSuperAdminRole(role)) return 0;
  if (isSalesAdminRole(role)) return 1;
  if (isSalesManagerRole(role)) return 2;
  if (isSalesExecutiveRole(role)) return 3;
  return 99;
}

/** Super Admin → Sales Admin → Sales Manager → Sales Executive (discussion audience order). */
export function sortDiscussionStakeholders(users: MentionUser[]): MentionUser[] {
  return [...users].sort((left, right) => {
    const byRank = hierarchyRank(left) - hierarchyRank(right);
    if (byRank !== 0) return byRank;
    const leftLabel = (left.name || left.username).trim();
    const rightLabel = (right.name || right.username).trim();
    return leftLabel.localeCompare(rightLabel, undefined, { sensitivity: "base" });
  });
}

/**
 * Lead discussion @mentions and read receipts: Super Admin, this lead's Sales Executive,
 * and that executive's Sales Manager. Hub returns the scoped list; we order and drop self.
 */
export function filterMentionUsersForViewer(
  users: MentionUser[],
  _viewerRoleKey: string,
  options?: {
    salesManagerName?: string;
    assigneeName?: string;
    viewerId?: string;
    viewerUsername?: string;
    viewerName?: string;
  },
): MentionUser[] {
  const scoped = users.filter((user) => {
    const role = mentionUserRoleKey(user);
    return (
      isSuperAdminRole(role) ||
      isSalesAdminRole(role) ||
      isSalesManagerRole(role) ||
      isSalesExecutiveRole(role)
    );
  });
  return sortDiscussionStakeholders(
    excludeSelf(scoped, {
      id: options?.viewerId,
      username: options?.viewerUsername,
    }),
  );
}

/** @deprecated kept for callers that only need the role allow-check */
export function allowedMentionRoleKeysForViewer(_viewerRoleKey: string): Set<string> | null {
  return new Set(["SUPER_ADMIN", "SALES_ADMIN", "SALES_MANAGER", "MANAGER", "LEADS_MANAGER", "SALES_EXECUTIVE"]);
}