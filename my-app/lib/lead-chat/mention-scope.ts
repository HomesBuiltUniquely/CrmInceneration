import { normalizeRole } from "@/lib/auth/api";
import type { MentionUser } from "@/lib/lead-chat/types";

function mentionUserRoleKey(user: MentionUser): string {
  const raw = String(user.role ?? "").trim();
  const normalized = normalizeRole(raw.replace(/^ROLE_/i, ""));
  if (normalized) return normalized;
  // Fallback for free-text labels from Hub.
  const lower = raw.toLowerCase();
  if (lower.includes("super admin") || lower === "admin") return "SUPER_ADMIN";
  if (lower.includes("sales admin")) return "SALES_ADMIN";
  if (lower.includes("leads manager") || lower.includes("sales manager") || lower === "manager") {
    return "SALES_MANAGER";
  }
  if (lower.includes("sales executive") || lower.includes("executive")) return "SALES_EXECUTIVE";
  return "";
}

function isSuperAdminRole(role: string): boolean {
  return role === "SUPER_ADMIN" || role === "ADMIN";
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

function namesRoughlyMatch(left: string, right: string): boolean {
  const a = left.trim().toLowerCase();
  const b = right.trim().toLowerCase();
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.includes(b) || b.includes(a)) return true;
  const aParts = a.split(/\s+/).filter(Boolean);
  const bParts = b.split(/\s+/).filter(Boolean);
  if (aParts[0] && bParts[0] && aParts[0] === bParts[0] && aParts[0].length >= 3) return true;
  return false;
}

function userMatchesHint(user: MentionUser, hint: string): boolean {
  const value = hint.trim();
  if (!value) return false;
  return (
    namesRoughlyMatch(user.name, value) ||
    namesRoughlyMatch(user.username, value) ||
    namesRoughlyMatch(user.username.replace(/^@/, ""), value)
  );
}

function pickOne(
  users: MentionUser[],
  predicate: (user: MentionUser) => boolean,
  hint?: string,
): MentionUser | undefined {
  const pool = users.filter(predicate);
  if (pool.length === 0) return undefined;
  if (hint?.trim()) {
    const matched = pool.find((user) => userMatchesHint(user, hint));
    if (matched) return matched;
  }
  return pool[0];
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

function viewerRoleBucket(viewerRoleKey: string): "SALES_EXECUTIVE" | "SALES_ADMIN" | "OTHER" {
  const viewer = normalizeRole(viewerRoleKey);
  const compact = viewer.replace(/_/g, "");
  if (
    viewer === "SALES_EXECUTIVE" ||
    compact === "SALESEXECUTIVE" ||
    (viewer.includes("SALES") && viewer.includes("EXECUTIVE"))
  ) {
    return "SALES_EXECUTIVE";
  }
  if (viewer === "SALES_ADMIN" || compact === "SALESADMIN" || (viewer.includes("SALES") && viewer.includes("ADMIN"))) {
    return "SALES_ADMIN";
  }
  return "OTHER";
}

/**
 * Sales Executive → exactly that lead's Sales Manager, one Sales Admin, one Super Admin (max 3).
 * Sales Admin → Super Admin, that lead's Sales Executive, one Leads/Sales Manager (max 3).
 * Other roles → unfiltered (minus self).
 */
export function filterMentionUsersForViewer(
  users: MentionUser[],
  viewerRoleKey: string,
  options?: {
    salesManagerName?: string;
    assigneeName?: string;
    viewerId?: string;
    viewerUsername?: string;
    viewerName?: string;
  },
): MentionUser[] {
  const withoutSelf = excludeSelf(users, {
    id: options?.viewerId,
    username: options?.viewerUsername,
  });

  let bucket = viewerRoleBucket(viewerRoleKey);

  // If role storage is missing/wrong but this lead is assigned to the viewer, treat as SE.
  if (
    bucket === "OTHER" &&
    options?.assigneeName &&
    (userMatchesHint(
      {
        id: options.viewerId ?? "",
        name: options.viewerName ?? "",
        username: options.viewerUsername ?? "",
      },
      options.assigneeName,
    ) ||
      userMatchesHint(
        {
          id: options.viewerId ?? "",
          name: options.viewerUsername ?? "",
          username: options.viewerUsername ?? "",
        },
        options.assigneeName,
      ))
  ) {
    bucket = "SALES_EXECUTIVE";
  }

  if (bucket === "SALES_EXECUTIVE") {
    const manager = pickOne(
      withoutSelf,
      (user) => isSalesManagerRole(mentionUserRoleKey(user)),
      options?.salesManagerName,
    );
    const salesAdmin = pickOne(withoutSelf, (user) => isSalesAdminRole(mentionUserRoleKey(user)));
    const superAdmin = pickOne(withoutSelf, (user) => isSuperAdminRole(mentionUserRoleKey(user)));
    return [manager, salesAdmin, superAdmin].filter((user): user is MentionUser => Boolean(user));
  }

  if (bucket === "SALES_ADMIN") {
    const superAdmin = pickOne(withoutSelf, (user) => isSuperAdminRole(mentionUserRoleKey(user)));
    const salesExecutive = pickOne(
      withoutSelf,
      (user) => isSalesExecutiveRole(mentionUserRoleKey(user)),
      options?.assigneeName,
    );
    const leadsManager = pickOne(
      withoutSelf,
      (user) => isSalesManagerRole(mentionUserRoleKey(user)),
      options?.salesManagerName,
    );
    return [superAdmin, salesExecutive, leadsManager].filter((user): user is MentionUser => Boolean(user));
  }

  return withoutSelf;
}

/** @deprecated kept for callers that only need the role allow-check */
export function allowedMentionRoleKeysForViewer(viewerRoleKey: string): Set<string> | null {
  const viewer = normalizeRole(viewerRoleKey);
  if (viewer === "SALES_EXECUTIVE") {
    return new Set(["SALES_MANAGER", "MANAGER", "LEADS_MANAGER", "SALES_ADMIN", "SUPER_ADMIN", "ADMIN"]);
  }
  if (viewer === "SALES_ADMIN") {
    return new Set([
      "SUPER_ADMIN",
      "ADMIN",
      "SALES_EXECUTIVE",
      "SALES_MANAGER",
      "MANAGER",
      "LEADS_MANAGER",
    ]);
  }
  return null;
}
