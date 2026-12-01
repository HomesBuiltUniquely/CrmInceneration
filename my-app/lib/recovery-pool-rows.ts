import type { CrmLeadType, LeadRowModel, LeadSummaryTotals } from "@/lib/leads-filter";
import type { RecoveryPoolLead } from "@/lib/recovery-pool-api";

const HUB_TO_CRM: Record<string, CrmLeadType> = {
  "Form Lead": "formlead",
  "G Lead": "glead",
  "M Lead": "mlead",
  "Add Lead": "addlead",
  "Website Lead": "websitelead",
  "WhatsApp Lead": "whatsapplead",
  "IVR Lead": "ivrlead",
  "Quikr Lead": "quikrlead",
  "Walk-in Lead": "walkinlead",
};

export function hubRecoveryLeadTypeToCrm(leadType: string): CrmLeadType {
  const key = HUB_TO_CRM[leadType.trim()];
  if (key) return key;
  const compact = leadType.trim().toLowerCase().replace(/[\s_-]/g, "");
  if (compact === "formlead" || compact === "form") return "formlead";
  if (compact === "glead" || compact === "googleads") return "glead";
  if (compact === "mlead" || compact === "metaads") return "mlead";
  if (compact === "addlead") return "addlead";
  if (compact === "websitelead") return "websitelead";
  if (compact === "whatsapplead") return "whatsapplead";
  if (compact === "ivrlead") return "ivrlead";
  if (compact === "quikrlead") return "quikrlead";
  if (compact === "walkinlead" || compact === "walkin") return "walkinlead";
  return "formlead";
}

export function recoveryRowSelectionId(crmType: CrmLeadType, id: number): string {
  return `${crmType}:${id}`;
}

/** Strip composite recovery ids (`addlead:1020`) for Hub API paths. */
export function hubNumericLeadIdFromString(raw: string): string {
  const s = String(raw).trim();
  const idx = s.lastIndexOf(":");
  if (idx >= 0) {
    const tail = s.slice(idx + 1).trim();
    if (/^\d+$/.test(tail)) return tail;
  }
  return s;
}

export function hubNumericLeadIdFromRow(row: LeadRowModel): string {
  return hubNumericLeadIdFromString(String(row.id));
}

export function numericLeadIdFromRecoveryRow(row: LeadRowModel): number {
  const n = Number(hubNumericLeadIdFromString(String(row.id)));
  return Number.isFinite(n) ? n : 0;
}

function formatEnquiryDate(iso?: string | null): string {
  if (!iso?.trim()) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

const SALES_LEAD_MILESTONE_STAGES = new Set(["fresh lead", "discovery", "connection"]);

export function recoveryPoolSummaryTotals(leads: RecoveryPoolLead[]): LeadSummaryTotals {
  let lead = 0;
  let opportunity = 0;
  for (const item of leads) {
    const ms = (item.milestoneStage ?? "").trim().toLowerCase();
    if (!ms || SALES_LEAD_MILESTONE_STAGES.has(ms)) {
      lead += 1;
    } else {
      opportunity += 1;
    }
  }
  return { lead, opportunity };
}

export function filterRecoveryRowsBySearch(rows: LeadRowModel[], query: string): LeadRowModel[] {
  const q = query.trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => {
    const hay = [
      row.name,
      row.company,
      row.owner.name,
      row.recoveryLastAssignee ?? "",
      row.leadSource ?? "",
      row.statusLabel ?? "",
      row.leadType,
    ]
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

export function mapRecoveryLeadToRow(lead: RecoveryPoolLead): LeadRowModel {
  const crmType = hubRecoveryLeadTypeToCrm(lead.leadType);
  const rowId = recoveryRowSelectionId(crmType, lead.id);
  const last = (lead.lastAssignee?.trim() || "").length > 0 ? lead.lastAssignee!.trim() : null;
  return {
    id: rowId,
    leadType: crmType,
    enquiryDate: formatEnquiryDate(lead.createdAt),
    name: (lead.name?.trim() || lead.leadId || `Lead #${lead.id}`).toString(),
    company: lead.leadId?.trim() || String(lead.id),
    statusLabel: lead.status === "GHOST_ASSIGNEE" ? "Ghost assignee" : "Unassigned",
    leadSource: lead.leadType,
    owner: { name: last ?? "—" },
    journey: {
      stage: lead.milestoneStage?.trim() || "Unassigned",
      progressLabel: "—",
      progressPct: 0,
    },
    engagement: { time: "—", action: "" },
    dueDate: { label: "—", detail: "", tone: "default" },
    recoveryLastAssignee: last,
    recoveryPoolStatus: lead.status,
  };
}