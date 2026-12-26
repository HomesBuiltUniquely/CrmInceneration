import { isLostCategory } from "@/lib/crm-pipeline";
import {
  normalizeHubScheduleDateString,
  FOLLOW_UP_DATE_CLEAR_SENTINEL,
} from "@/lib/lead-schedule-payload";
import { putHubScheduleDates } from "@/lib/lead-details-client";
import {
  defaultFollowUpFromEnquiryRaw,
  isStaleLegacyOneHourAutoFollowUp,
  isStaleMidnightAutoFollowUp,
  parseFollowUpTimestampMs,
} from "@/lib/follow-up-date";
import {
  readFollowUpDateRaw,
  readLeadCreatedAtRaw,
} from "@/lib/lead-follow-up-insights";
import {
  asCrmLeadType,
  crmLeadTopLevelStage,
  type ApiLead,
  type CrmLeadType,
} from "@/lib/leads-filter";

const persistedKeys = new Set<string>();

function isApiLeadFollowUpAutoPersistSkipped(lead: ApiLead): boolean {
  if (crmLeadTopLevelStage(lead) === "Closed") return true;
  const st = lead.stage;
  const category = String(
    st?.milestoneStageCategory ?? lead.presalesMilestoneCategory ?? "",
  ).trim();
  return isLostCategory(category);
}

/** Hub value to write when list/detail shows an auto-derived follow-up. */
export function computeAutoFollowUpDateToPersist(lead: ApiLead): string | null {
  if (isApiLeadFollowUpAutoPersistSkipped(lead)) return null;

  const storedRaw = readFollowUpDateRaw(lead);
  const storedNorm = normalizeHubScheduleDateString(storedRaw);
  if (storedNorm === FOLLOW_UP_DATE_CLEAR_SENTINEL) return null;

  const createdRaw = readLeadCreatedAtRaw(lead);

  // Only a brand-new lead (created < 2h ago) gets an auto follow-up. Basing this on
  // updatedAt re-filled dates users had just cleared/changed, under whichever viewer's account loaded the list.
  if (!storedNorm) {
    const intakeDefault = normalizeHubScheduleDateString(defaultFollowUpFromEnquiryRaw(createdRaw));
    const intakeMs = parseFollowUpTimestampMs(intakeDefault);
    if (intakeMs === null || intakeMs <= Date.now()) return null;
    return intakeDefault;
  }

  if (isStaleMidnightAutoFollowUp(storedRaw, createdRaw) || isStaleLegacyOneHourAutoFollowUp(storedRaw, createdRaw)) {
    const effectiveNorm = normalizeHubScheduleDateString(defaultFollowUpFromEnquiryRaw(createdRaw));
    if (effectiveNorm && effectiveNorm !== storedNorm) return effectiveNorm;
  }

  return null;
}

/**
 * Save auto follow-up via existing lead PUT (`/api/crm/lead/{type}/{id}`) with
 * `{ followUpDate }` only — same contract as Complete Task schedule save.
 */
export async function tryPersistAutoFollowUpDateForLead(
  lead: ApiLead,
  leadTypeFallback: CrmLeadType,
): Promise<boolean> {
  const followUpDate = computeAutoFollowUpDateToPersist(lead);
  if (!followUpDate) return false;

  const id = String(lead.id ?? "").trim();
  if (!id) return false;

  const leadType = asCrmLeadType(lead.leadType, leadTypeFallback);
  const key = `${leadType}:${id}:${followUpDate}`;
  if (persistedKeys.has(key)) return false;

  try {
    await putHubScheduleDates(leadType, id, { followUpDate });
    persistedKeys.add(key);
    return true;
  } catch (error) {
    console.warn("[lead:follow-up-autosave] PUT failed", { leadType, id, followUpDate }, error);
    return false;
  }
}

export async function persistAutoFollowUpDatesForLeads(
  leads: ApiLead[],
  leadTypeFallback: CrmLeadType,
): Promise<number> {
  let saved = 0;
  for (const lead of leads) {
    const ok = await tryPersistAutoFollowUpDateForLead(lead, leadTypeFallback);
    if (ok) saved += 1;
  }
  return saved;
}
