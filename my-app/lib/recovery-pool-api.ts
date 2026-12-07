import { getCrmAuthHeaders } from "@/lib/crm-client-auth";

type AnyJson = Record<string, unknown>;

export type RecoveryPoolLead = {
  id: number;
  leadId?: string | null;
  name?: string | null;
  email?: string | null;
  phone?: string | null;
  leadType: string;
  status: string;
  lastAssignee?: string | null;
  lastAssigneeSource?: string | null;
  currentAssignee?: string | null;
  previousAssignee?: string | null;
  createdAt?: string | null;
  milestoneStage?: string | null;
};

export type RecoveryPoolSummary = {
  success?: boolean;
  countEmptyAssignee?: number;
  countRecovery?: number;
  includeGhostAssignees?: boolean;
  message?: string;
};

export type RecoveryPoolListResult = {
  success?: boolean;
  count?: number;
  leads?: RecoveryPoolLead[];
  countsByLastAssignee?: Record<string, number>;
  countsByLeadType?: Record<string, number>;
  countsByStatus?: Record<string, number>;
  message?: string;
};

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/assignment/${path}`, {
    ...init,
    cache: "no-store",
    credentials: "include",
    headers: getCrmAuthHeaders({
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    }),
  });
  const data = (await res.json().catch(() => ({}))) as T & AnyJson;
  if (!res.ok) {
    const message = (data as AnyJson).message;
    const msg = typeof message === "string" ? message : `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

export const recoveryPoolApi = {
  summary: (includeGhostAssignees = true) =>
    call<RecoveryPoolSummary>(
      `recovery-pool/summary?includeGhostAssignees=${includeGhostAssignees ? "true" : "false"}`,
    ),
  list: (params?: {
    leadType?: string;
    lastAssigneeContains?: string;
    includeGhostAssignees?: boolean;
  }) => {
    const q = new URLSearchParams();
    if (params?.leadType) q.set("leadType", params.leadType);
    if (params?.lastAssigneeContains?.trim()) {
      q.set("lastAssigneeContains", params.lastAssigneeContains.trim());
    }
    q.set("includeGhostAssignees", params?.includeGhostAssignees !== false ? "true" : "false");
    return call<RecoveryPoolListResult>(`recovery-pool?${q.toString()}`);
  },
};