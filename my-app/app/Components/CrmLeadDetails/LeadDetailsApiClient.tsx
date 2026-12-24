"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Lead } from "@/lib/data";
import {
  getLeadActivities,
  getLeadDetail,
  resolveNewCrmQuoteInternalLink,
  postLeadVerifiedActivity,
  postManualActivity,
  postQuoteSend,
  postStageRollback,
  postVerifyLead,
  putLeadDetail,
  putPresalesMilestoneDetail,
  putHubScheduleDates,
  floorPlanFieldsFromState,
  getLeadFloorPlanMeta,
  leadPreservingServerFloorPlan,
  removeLeadFloorPlan,
  uploadLeadFloorPlan,
} from "@/lib/lead-details-client";
import {
  QUOTE_NOT_READY_USER_MESSAGE,
  toFriendlyQuoteErrorMessage,
} from "@/lib/friendly-api-error";
import {
  detailJsonToLead,
  mapLeadActivitiesJson,
  mergeLeadIntoDetail,
  applyCustomerNameToDetail,
  pickCustomerNameFromDetail,
  mergePresalesMilestoneIntoDetail,
  mergeSecondBoxIntoDetail,
  buildPresalesCompleteTaskPutBody,
  buildMinimalPresalesMilestonePutBody,
  pickConfigurationFromDetail,
  pickPropertyNotesFromDetail,
} from "@/lib/lead-detail-mapper";
import type { CrmLeadType } from "@/lib/leads-filter";
import {
  hydratePropertyNameFromConfigurationScope,
  preserveLeadStickyFields,
  syncPropertyNameToConfigurationScope,
  type DiscoveryPhaseSaveDraft,
} from "@/lib/lead-discovery-field-sync";
import {
  activitiesMentionNoRenovationCapacity,
  isRenovationCapacityError,
  NO_RENOVATION_CAPACITY_TOAST,
  resolveRenovationAssignToast,
} from "@/lib/renovation-capacity";
import {
  buildPhaseFieldsForDesignModule,
  fetchConfigScopeSummary,
  syncCrmLeadToDesignModule,
} from "@/lib/design-module-phase-sync";
import {
  canEditLeadPhoneAndEmail,
  shouldMaskLeadPhoneForRole,
} from "@/lib/lead-contact-access";
import {
  isPlaceholderLeadName,
  recoverLeadBookingTypeFromActivities,
  recoverLeadCustomerNameFromActivities,
  recoverLeadPossessionFromActivities,
  recoverLeadPropertyNotesFromActivities,
} from "@/lib/lead-display";
import TopBar from "./TopBar";
import LeadHeader from "./LeadHeader";
import DesignQaPanel from "./DesignQaPanel";
import StatsRow from "./StatsRow";
import Tabs, { type TabId } from "./Tabs";
import LeadInfoTab from "./LeadInfoTab";
import AssignmentsTab from "./AssignmentsTab";
import ActivityTimeline from "./ActivityTimeline";
import BookingTokenCancellationBar from "./BookingTokenCancellationBar";
import FooterActions from "./FooterActions";
import CompleteTaskModal, {
  type CompleteTaskApiPayload,
  type PresalesCompleteTaskApiPayload,
  type PresalesVerifyFromCompleteTaskPayload,
} from "./CompleteTaskModal";
import {
  CONFIGURATION_SCOPE_UPDATED_EVENT,
  RESUME_MEETING_SCHEDULE_EVENT,
  type ConfigurationScopeUpdatedDetail,
  type ResumeMeetingScheduleDetail,
} from "@/lib/configuration-scope-events";
import {
  createAppointment,
  deleteAppointment,
  findAllAppointmentsForLead,
  findLatestAppointmentForLead,
  markAppointmentMeetingSuccessful,
  resolveDesignModuleDesignerEmail,
  updateAppointment,
  type CreateAppointmentBody,
  type CreateAppointmentResponse,
  resolveAppointmentContextForLead,
} from "@/lib/appointment-client";
import { isDesignerEmailMissingError } from "@/lib/designer-meeting-email";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import {
  CompleteTaskAttachmentUploadError,
  saveNoteAndCompleteTaskAttachments,
} from "@/lib/complete-task-attachments";
import { crmLeadTypeToApiLabel } from "@/lib/crm-lead-type-label";
import { validateDiscoveryToConnectionTransition } from "@/lib/discovery-to-connection-validation";
import {
  isFreshLeadMilestonePosition,
  resolveLeadPropertyGateField,
} from "@/lib/milestone-advance-gates";
import {
  DESIGN_REFINEMENT_REVISIT_SUBSTAGE,
  isDesignRefinementSchedulingSubstage,
  isMeetingCancelledSubstage,
  isMeetingRescheduledSubstage,
  isMeetingScheduleSubstage,
  isMeetingSuccessfulSubstage,
  normalizeMilestoneSubStageForApi,
} from "@/lib/milestone-substage-map";
import {
  buildSalesClosureUrl,
  canAccessClosedLeadHeaderActions,
  canShowClosedLeadQuickAction,
  isCloserStageBookingDone,
  maybeOpenSalesClosureOnWon,
  validateClosedLeadQuickAction,
} from "@/lib/sales-closure";
import {
  PAYMENT_LINK_STATE_EVENT,
  PAYMENT_LINK_UPDATED_EVENT,
  doesPaymentLinkBlockMarkAsWon,
  fetchLeadPaymentLinkActive,
  isBannerPaymentLink,
  markPaymentLinkHoldMarkAsWon,
  markPaymentLinkOnlineSuccess,
  notifyPaymentLinkUpdated,
  readCachedPaymentLinkAttempt,
  readPaymentLinkOnlineSuccess,
} from "@/lib/booking-payment-link-api";
import {
  BOOKING_TOKEN_DEAL_EDITED_EVENT,
  type BookingTokenDealEditedDetail,
} from "@/lib/booking-token-edit-api";
import { shouldProbeActivePaymentLink } from "@/lib/lead-payment-link-probe";
import { clearFollowUpDateAliases, FOLLOW_UP_DATE_CLEAR_SENTINEL } from "@/lib/lead-schedule-payload";
import {
  applyStoredPresalesMilestoneToDetail,
  clearStoredPresalesMilestone,
  presalesMilestonePersistedInDetail,
  setStoredPresalesMilestone,
  usesPresalesMilestoneClientOverlay,
} from "@/lib/lead-presales-milestone-store";
import { useGlobalNotifier } from "../Shared/GlobalNotifier";
import { normalizeLeadTypeLabel } from "@/lib/lead-source-utils";
import { dispatchCrmLeadsInvalidate } from "@/lib/crm-leads-invalidate";
import {
  CRM_USER_NAME_STORAGE_KEY,
  CRM_LOGIN_USERNAME_KEY,
  CRM_ROLE_STORAGE_KEY,
  CRM_TOKEN_STORAGE_KEY,
  getAuthApiBaseUrl,
  getMe,
  getNameFromUser,
  getRoleFromUser,
  fetchSalesExecutivesForManager,
  getSalesExecEndpointForVerify,
  normalizeRole,
  unwrapAuthUserPayload,
} from "@/lib/auth/api";
import {
  buildEmailRequest,
  sendEmailNotification,
} from "@/lib/email-request-builder";
import { formatCrmDateTime, parseCrmDateTime } from "@/lib/date-time-format";
import { fetchCrmPipeline, isLostCategory } from "@/lib/crm-pipeline";
import type { CrmNestedStage } from "@/types/crm-pipeline";
import {
  canShowGetQuoteButton,
  isExperienceDesignQuoteSentStage,
  persistGetQuoteUnlock,
  readPersistedGetQuoteUnlock,
} from "@/lib/quote-email-stage";
import {
  isClosedWonBookingDoneSubstage,
  isClosedWonCustomerSubstage,
  isClosedWonPathCategory,
} from "@/lib/milestone-substage-map";
import { fetchPresalesExecutiveNamesForManager } from "@/lib/fetch-presales-executives-for-manager";
import { resolveLeadDetailUiPhase } from "@/lib/lead-detail-v2-display";
import { assigneeAliasNorms } from "@/lib/lead-follow-up-insights";
import { isCrmLeadVerified, type ApiLead } from "@/lib/leads-filter";
import {
  computeAutoFollowUpDateToPersist,
  tryPersistAutoFollowUpDateForLead,
} from "@/lib/lead-follow-up-persist";
import { getConfigurationScopeRequirements } from "@/lib/configuration-scope-client";
import { openWhatsAppChat } from "@/lib/whatsapp-chat";
import {
  resolveLeadIdentityWriteAccess,
  stripUnauthorizedLeadIdentityFromPutBody,
} from "@/lib/lead-identity-edit-access";
import { adminPanelApi } from "@/lib/admin-panel-api";
import {
  collectHierarchyUserAssigneeAliases,
  hierarchyUserDisplayName,
  normalizeLegacyHierarchyUser,
} from "@/lib/hierarchy-user-display";
import {
  isLeadHandedOffToSales,
  isPresalesHandedOffReadOnly,
} from "@/lib/presales-milestone";
import {
  isPresalesVerifyHandoffSelection,
  PRESALES_VERIFY_LEAD_REQUIRED_MESSAGE,
} from "@/lib/presales-milestone-ui";
import { canViewBothMilestonePipelines, isAdminRole, isPresalesRole } from "@/lib/roleUtils";
import NewLeadDetailPage from "@/app/Components/CrmLeadDetailsV2/NewLeadDetailPage";
import BookingDoneModal from "@/app/Components/CrmLeadDetailsV2/BookingDoneModal";
import QuoteSentCelebrationOverlay from "@/app/Components/CrmLeadDetailsV2/QuoteSentCelebrationOverlay";
import { pickRandomQuoteSentMotivateLine } from "@/lib/quote-sent-motivate";
import {
  extractCustomerQuoteLink,
  extractInternalQuoteLink,
  extractQuoteIdFromUrl,
  isInternalDesignQuoteUrl,
  resolveDesignDiscountQuoteUrl,
  toCustomerQuoteLink,
} from "@/lib/crm-quote-links";
import {
  fetchQuoteOptionsForLeadDetail,
  leadToQuoteDetailPayload,
  pickLatestQuoteOption,
  resolveQuoteAmount,
} from "@/lib/lead-quote-options";
import {
  LeadDetailV2Provider,
  type LeadDetailV2ContextValue,
} from "@/app/Components/CrmLeadDetailsV2/LeadDetailV2Context";
import {
  resolveDesignQaLink,
  resolveMilestoneLabels,
  resolveScheduleDisplays,
} from "@/lib/lead-detail-v2-display";
import {
  markWhatsappPresalesNameUpdateBeenUsed,
  resolveWhatsappPresalesNameLocked,
  isDefaultInboundPlaceholderName,
  isPresalesOneTimeNameEditLead,
  shouldShowWhatsappPresalesNameHint,
  validateWhatsappCustomerNameForSave,
} from "@/lib/whatsapp-presales-name-lock";

type SalesExecutiveOption = {
  id: number;
  fullName?: string;
  name?: string;
  username?: string;
  email?: string;
  managerId?: number | null;
  active?: boolean;
};

function salesExecutiveLabel(u: SalesExecutiveOption): string {
  return (u.fullName ?? u.username ?? `User ${u.id}`).trim();
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function userRecordId(row: Record<string, unknown>): number {
  const id = Number(row.id ?? row.userId ?? 0);
  return Number.isFinite(id) ? id : 0;
}

function pickPersistedQuoteLink(
  updatedDetail: Record<string, unknown>,
  fallbackLead: Lead,
): string {
  const fromUpdated = [
    updatedDetail.quoteLink,
    updatedDetail.quoteURL,
    updatedDetail.proposalLink,
  ]
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .find(Boolean);
  if (fromUpdated) return fromUpdated;
  return (fallbackLead.quoteLink ?? "").trim();
}

function withStickyQuoteInDetail(
  updatedDetail: Record<string, unknown>,
  quoteLink: string,
): Record<string, unknown> {
  if (!quoteLink.trim()) return updatedDetail;
  return {
    ...updatedDetail,
    quoteLink: quoteLink.trim(),
    quoteURL: quoteLink.trim(),
    proposalLink: quoteLink.trim(),
  };
}

async function fetchSalesExecutivesForPicker(
  token: string,
): Promise<SalesExecutiveOption[]> {
  const header = {
    Authorization: token.startsWith("Bearer ") ? token : `Bearer ${token}`,
  };
  const res = await fetch(
    `${getAuthApiBaseUrl()}${getSalesExecEndpointForVerify()}`,
    { cache: "no-store", headers: header },
  );
  if (!res.ok) {
    throw new Error(`SALES_EXEC_FETCH_FAILED:${res.status}`);
  }
  const data = (await res.json()) as SalesExecutiveOption[];
  if (!Array.isArray(data)) return [];
  return data
    .filter((u) => u.active !== false)
    .sort((a, b) =>
      salesExecutiveLabel(a).localeCompare(salesExecutiveLabel(b), undefined, {
        sensitivity: "base",
      }),
    );
}

const emptyLead = (id: string, leadType: CrmLeadType): Lead => ({
  id,
  leadId: "",
  externalReferenceId: "",
  name: "—",
  customerId: "—",
  status: "—",
  createdAt: "—",
  firstCallAt: "",
  assignee: "—",
  designerName: "—",
  email: "",
  phone: "",
  altPhone: "",
  pincode: "",
  configuration: "",
  floorPlan: "",
  possessionDate: "",
  propertyLocation: "",
  budget: "",
  language: "English",
  leadSource: leadType,
  salesManagerName: "",
  bookingType: "",
  meetingType: "",
  propertyNotes: "",
  requirements: [],
  meetingDate: "",
  meetingVenue: "",
  followUpDate: "",
  agentName: "",
  activities: [],
  leadType,
  additionalLeadSources: "",
  additionalLeadSourcesList: [],
  lostReason: "",
  quoteLink: "",
  quoteSentInfo: null,
  quoteSentToCustomer: false,
  quoteSentAt: null,
  quoteSentBy: null,
  quoteSentCount: 0,
  lastQuoteSentAt: null,
  lastQuoteSentBy: null,
  quoteId: null,
  designerEmail: "",
});

type TimelineEntry = {
  key: string;
  createdAt: string;
  sourceType: string;
  name: string;
  leadType: CrmLeadType;
  leadId: string;
};
function pickCityForExternalIntake(
  lead: Lead,
  baseDetail: Record<string, unknown>,
): string {
  const dynamicFields =
    baseDetail.dynamicFields &&
    typeof baseDetail.dynamicFields === "object" &&
    !Array.isArray(baseDetail.dynamicFields)
      ? (baseDetail.dynamicFields as Record<string, unknown>)
      : {};

  const directCityCandidates = [
    baseDetail.city,
    baseDetail.City,
    baseDetail.locationCity,
    baseDetail.propertyCity,
    dynamicFields.city,
    dynamicFields.City,
    dynamicFields.locationCity,
    dynamicFields.propertyCity,
  ];

  for (const candidate of directCityCandidates) {
    if (typeof candidate === "string" && candidate.trim())
      return candidate.trim();
  }

  return "";
}

function parseBudgetForExternalIntake(rawBudget: string): number | string {
  const cleaned = rawBudget.trim();
  if (!cleaned) return "";
  const numeric = Number(cleaned.replace(/,/g, ""));
  if (Number.isFinite(numeric)) return numeric;
  return cleaned;
}

/** Hub `external-intake` schedule fields — IANA tz per API contract. */
const EXTERNAL_INTAKE_DEFAULT_TZ =
  (typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_EXTERNAL_INTAKE_SCHEDULE_TIMEZONE?.trim()) ||
  "Asia/Kolkata";

function normalizeExternalIntakeAppointmentDate(
  raw: string,
  timeZone: string,
): string {
  const t = raw.trim();
  if (!t) return "";
  const ymd = t.match(/^(\d{4}-\d{2}-\d{2})/);
  if (ymd) return ymd[1]!;
  const d = new Date(t);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone });
}

function formatExternalIntakeSlotRange(
  startIso: string | undefined,
  endIso: string | undefined,
  timeZone: string,
): string {
  const sIn = startIso?.trim();
  const eIn = endIso?.trim();
  if (!sIn || !eIn) return "";
  const s = new Date(sIn);
  const e = new Date(eIn);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "";
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
  return `${fmt.format(s)} – ${fmt.format(e)}`;
}

function buildExternalIntakeScheduleFromAppointment(args: {
  meetingDate: string;
  appt: CreateAppointmentResponse;
  designerName?: string;
  rescheduleCount?: number;
}): {
  appointmentDate: string;
  appointmentSlot: string;
  scheduleTimezone: string;
  designerName: string;
  rescheduleCount?: number;
} {
  const scheduleTimezone = EXTERNAL_INTAKE_DEFAULT_TZ;
  const appointmentDate =
    normalizeExternalIntakeAppointmentDate(
      args.meetingDate,
      scheduleTimezone,
    ) ||
    normalizeExternalIntakeAppointmentDate(
      args.appt.startTime ?? args.appt.date ?? "",
      scheduleTimezone,
    );
  const appointmentSlot =
    args.appt.slotDisplayName?.trim() ||
    formatExternalIntakeSlotRange(
      args.appt.startTime,
      args.appt.endTime,
      scheduleTimezone,
    );
  const designerName = args.designerName?.trim() ?? "";
  const rescheduleCount =
    typeof args.rescheduleCount === "number" && args.rescheduleCount > 0
      ? args.rescheduleCount
      : typeof args.appt.rescheduleCount === "number" && args.appt.rescheduleCount > 0
        ? args.appt.rescheduleCount
        : undefined;
  return { appointmentDate, appointmentSlot, scheduleTimezone, designerName, rescheduleCount };
}
function crmDrrAppointmentFields(feedback: string, lead: Lead): {
  meetingLabel?: string;
  milestoneSubStage?: string;
} {
  const current = lead.stageBlock?.milestoneSubStage || lead.status || "";
  if (
    isDesignRefinementSchedulingSubstage(feedback) ||
    isDesignRefinementSchedulingSubstage(current)
  ) {
    return {
      meetingLabel: DESIGN_REFINEMENT_REVISIT_SUBSTAGE,
      milestoneSubStage: DESIGN_REFINEMENT_REVISIT_SUBSTAGE,
    };
  }
  return {};
}

async function postExternalIntakeLead(args: {
  lead: Lead;
  baseDetail: Record<string, unknown>;
  authUser?: Record<string, unknown> | null;
  leadType?: CrmLeadType;
  /** Complete Task / modal overrides (sent before PUT lead detail). */
  propertyNotes?: string;
  configuration?: string;
  /** Config scope summary for Design Module designer handoff. */
  scopeSummary?: import("@/lib/design-module-phase-sync").DesignModuleConfigScopeSummary | null;
  /** When set (e.g. after scheduling), forwarded to Hub external-intake. */
  schedule?: {
    appointmentDate: string;
    appointmentSlot: string;
    scheduleTimezone: string;
    designerName?: string;
    rescheduleCount?: number;
    meetingLabel?: string;
    milestoneSubStage?: string;
  };
}): Promise<void> {
  const pickText = (value: unknown): string => {
    if (typeof value === "string" && value.trim()) return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    return "";
  };
  const normalizeOptionalPersonField = (value: string): string => {
    const v = value.trim();
    if (!v) return "";
    if (/^[-–—]+$/.test(v)) return "";
    const token = v.toLowerCase().replace(/[\s._\-–—/]+/g, "");
    if (
      !token ||
      token === "na" ||
      token === "none" ||
      token === "null" ||
      token === "undefined" ||
      token === "notassigned" ||
      token === "unassigned" ||
      token === "unknown"
    ) {
      return "";
    }
    return v;
  };
  const pickUserLikeName = (value: unknown): string => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "";
    const row = value as Record<string, unknown>;
    return (
      pickText(row.fullName) ||
      pickText(row.name) ||
      pickText(row.displayName) ||
      pickText(row.username)
    );
  };
  const pickUserLikeEmail = (value: unknown): string => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return "";
    const row = value as Record<string, unknown>;
    return (
      pickText(row.email) ||
      pickText(row.mail) ||
      pickText(row.emailAddress) ||
      pickText(row.workEmail)
    );
  };
  const isLikelyEmail = (value: string): boolean =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
  const normalizeExternalLeadId = (value: string): string => {
    const compactHyphen = value.replace(/\s*-\s*/g, "-");
    const noSpaces = compactHyphen.replace(/\s+/g, "");
    return noSpaces.trim().toUpperCase();
  };

  const idCandidates: Array<{ source: string; value: string }> = [
    { source: "baseDetail.externalLeadId", value: pickText(args.baseDetail.externalLeadId) },
    { source: "baseDetail.leadIdentifier", value: pickText(args.baseDetail.leadIdentifier) },
    { source: "baseDetail.uniqueId", value: pickText(args.baseDetail.uniqueId) },
    { source: "lead.leadId", value: pickText(args.lead.leadId) },
    { source: "lead.externalReferenceId", value: pickText(args.lead.externalReferenceId) },
    { source: "baseDetail.leadId", value: pickText(args.baseDetail.leadId) },
    { source: "baseDetail.id", value: pickText(args.baseDetail.id) },
    { source: "baseDetail.customerId", value: pickText(args.baseDetail.customerId) },
  ];
  // Prefer business ids like AL-xxx over bare numeric Hub ids ("35")
  const chosen =
    idCandidates.find((c) => c.value && !/^\d+$/.test(c.value.trim())) ||
    idCandidates.find((c) => c.value);
  const externalLeadId = chosen ? normalizeExternalLeadId(chosen.value) : "";
  const numericCrmLeadId = (() => {
    const raw =
      args.baseDetail.id ??
      (typeof args.baseDetail.hubLeadId === "number" ? args.baseDetail.hubLeadId : undefined) ??
      (typeof args.lead.id === "number" && args.lead.id > 0 ? args.lead.id : undefined);
    const n = Number(raw);
    return Number.isFinite(n) && n > 0 ? n : null;
  })();
  const payload: Record<string, unknown> = {
    projectName:
      pickText(args.baseDetail.fullName) ||
      pickText(args.baseDetail.customerName) ||
      pickText(args.baseDetail.name),
    contactNo:
      pickText(args.baseDetail.phone) ||
      pickText(args.baseDetail.phoneNumber) ||
      pickText(args.baseDetail.mobile),
    clientEmail:
      pickText(args.baseDetail.email) ||
      pickText(args.baseDetail.emailAddress) ||
      pickText(args.baseDetail.mail),
    externalLeadId,
    pid: externalLeadId,
    sourceProject: "crm-inceneration",
    salesExecutive: "",
    salesExecutiveEmail: "",
  };
  if (args.leadType && isCrmLeadType(args.leadType)) {
    payload.leadType = args.leadType;
    payload.crmLeadType = args.leadType;
  }
  if (numericCrmLeadId != null) {
    payload.leadId = numericCrmLeadId;
    payload.crmLeadId = numericCrmLeadId;
  }
  const resolvedDesignerName = normalizeOptionalPersonField(
    pickText(args.schedule?.designerName) ||
      pickText(args.lead.designerName) ||
      pickText(args.baseDetail.designerName) ||
      pickText(args.baseDetail.designer) ||
      pickUserLikeName(args.baseDetail.designer) ||
      pickUserLikeName(args.baseDetail.interiorDesigner),
  );
  if (resolvedDesignerName) payload.designerName = resolvedDesignerName;
  const salesExecutive = normalizeOptionalPersonField(
    pickText(args.lead.assignee) ||
    pickText(args.baseDetail.assignedTo) ||
    pickText(args.baseDetail.assignee) ||
    pickText(args.baseDetail.salesOwnerName) ||
    pickText(args.baseDetail.ownerName) ||
    pickUserLikeName(args.baseDetail.assignee) ||
    pickUserLikeName(args.baseDetail.assignedTo) ||
    pickUserLikeName(args.baseDetail.salesOwner) ||
    pickUserLikeName(args.baseDetail.owner) ||
    pickUserLikeName(args.baseDetail.salesExecutive) ||
    pickText(args.authUser?.fullName) ||
    pickText(args.authUser?.name) ||
    pickText(args.authUser?.username),
  );
  payload.salesExecutive = salesExecutive;
  const salesExecutiveEmailCandidate = normalizeOptionalPersonField(
    pickText((args.baseDetail.assignee as Record<string, unknown> | undefined)?.email) ||
    pickText((args.baseDetail.assignedTo as Record<string, unknown> | undefined)?.email) ||
    pickText((args.baseDetail.salesOwner as Record<string, unknown> | undefined)?.email) ||
    pickText((args.baseDetail.owner as Record<string, unknown> | undefined)?.email) ||
    pickUserLikeEmail(args.baseDetail.assignee) ||
    pickUserLikeEmail(args.baseDetail.assignedTo) ||
    pickUserLikeEmail(args.baseDetail.salesOwner) ||
    pickUserLikeEmail(args.baseDetail.owner) ||
    pickUserLikeEmail(args.baseDetail.salesExecutive) ||
    pickText(args.authUser?.email) ||
    pickText(args.authUser?.mail) ||
    pickText(args.authUser?.emailAddress) ||
    pickText(args.authUser?.workEmail),
  );
  payload.salesExecutiveEmail =
    salesExecutiveEmailCandidate && isLikelyEmail(salesExecutiveEmailCandidate)
      ? salesExecutiveEmailCandidate
      : "";

  const intakeLeadType: CrmLeadType =
    args.leadType && isCrmLeadType(args.leadType) ? args.leadType : "formlead";
  const propertyNotes = (
    args.propertyNotes?.trim() ||
    args.lead.propertyNotes?.trim() ||
    pickPropertyNotesFromDetail(args.baseDetail, intakeLeadType)
  ).trim();
  const configuration = (
    args.configuration?.trim() ||
    args.lead.configuration?.trim() ||
    pickConfigurationFromDetail(args.baseDetail, intakeLeadType)
  ).trim();
  if (propertyNotes) payload.propertyNotes = propertyNotes;
  if (configuration) payload.configuration = configuration;

  if (args.schedule) {
    const {
      appointmentDate,
      appointmentSlot,
      scheduleTimezone,
      designerName,
    } = args.schedule;
    if (appointmentDate) payload.appointmentDate = appointmentDate;
    if (appointmentSlot) payload.appointmentSlot = appointmentSlot;
    if (scheduleTimezone) payload.scheduleTimezone = scheduleTimezone;
    const scheduleDesignerName = normalizeOptionalPersonField(designerName?.trim() || "");
    if (scheduleDesignerName) payload.designerName = scheduleDesignerName;
    if (typeof args.schedule.rescheduleCount === "number" && args.schedule.rescheduleCount > 0) {
      payload.rescheduleCount = args.schedule.rescheduleCount;
    }
    if (args.schedule.meetingLabel?.trim()) {
      payload.meetingLabel = args.schedule.meetingLabel.trim();
    }
    if (args.schedule.milestoneSubStage?.trim()) {
      payload.milestoneSubStage = args.schedule.milestoneSubStage.trim();
    }

    const floorPlanPublicLink =
      args.lead.floorPlanPublicLink?.trim() ||
      pickText(args.baseDetail.floorPlanPublicLink) ||
      pickText(args.baseDetail.publicUrl);
    if (floorPlanPublicLink) {
      payload.floorPlanPublicLink = floorPlanPublicLink;
      payload.floorPlanUrl = floorPlanPublicLink;
    }
  }

  // Discovery + Connection summary (designer handoff) — keep in sync with upsert
  const phaseFields = buildPhaseFieldsForDesignModule({
    lead: {
      ...args.lead,
      propertyNotes: propertyNotes || args.lead.propertyNotes,
      configuration: configuration || args.lead.configuration,
    },
    scopeSummary: args.scopeSummary ?? null,
    schedule: args.schedule,
    salesExecutive: pickText(payload.salesExecutive),
    salesExecutiveEmail: pickText(payload.salesExecutiveEmail),
    pincode: pickText(args.lead.pincode) || pickText(args.baseDetail.pincode),
    leadSource: pickText(args.lead.leadSource) || pickText(args.baseDetail.leadSource),
    possessionDate:
      pickText(args.lead.possessionDate) || pickText(args.baseDetail.possessionDate),
    altPhone: pickText(args.lead.altPhone) || pickText(args.baseDetail.altPhone),
  });
  Object.assign(payload, phaseFields);
  if (args.schedule?.meetingLabel?.trim()) {
    payload.meetingLabel = args.schedule.meetingLabel.trim();
  }
  if (args.schedule?.milestoneSubStage?.trim()) {
    payload.milestoneSubStage = args.schedule.milestoneSubStage.trim();
  }

  if (!payload.externalLeadId) {
    console.warn(
      "Skipping external intake: no externalLeadId found.",
      {
        idCandidates,
        customerId: args.baseDetail.customerId ?? null,
        baseDetailKeys: Object.keys(args.baseDetail),
      },
    );
    return;
  }

  console.info("External intake id mapping", {
    selectedSource: chosen?.source ?? null,
    externalLeadId: payload.externalLeadId,
    hasDesignerName: Boolean(
      typeof payload.designerName === "string" && payload.designerName.trim(),
    ),
    hasSalesExecutive: Boolean(
      typeof payload.salesExecutive === "string" && payload.salesExecutive.trim(),
    ),
    hasSalesExecutiveEmail: Boolean(
      typeof payload.salesExecutiveEmail === "string" &&
        payload.salesExecutiveEmail.trim(),
    ),
    hasPropertyNotes: Boolean(propertyNotes),
    hasConfiguration: Boolean(configuration),
    hasFloorPlanLink: Boolean(
      typeof payload.floorPlanPublicLink === "string" &&
        payload.floorPlanPublicLink.trim(),
    ),
    floorPlansCount: Array.isArray(payload.floor_plans)
      ? payload.floor_plans.length
      : Array.isArray(payload.floorPlans)
        ? payload.floorPlans.length
        : 0,
  });

  const res = await fetch("/api/crm/external-intake", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(
      `External intake failed (${res.status})${msg ? `: ${msg}` : ""}`,
    );
  }
}

async function postDesignModuleCrmLeadUpsert(args: {
  leadType: CrmLeadType;
  leadId: number;
  leadIdentifier: string;
  projectName?: string;
  contactNo?: string;
  clientEmail?: string;
  designerName?: string;
  lead?: Lead;
  scopeSummary?: import("@/lib/design-module-phase-sync").DesignModuleConfigScopeSummary | null;
  salesExecutive?: string;
  salesExecutiveEmail?: string;
  schedule?: {
    appointmentDate?: string;
    appointmentSlot?: string;
    scheduleTimezone?: string;
    meetingLabel?: string;
    milestoneSubStage?: string;
  };
}): Promise<void> {
  if (!args.leadIdentifier.trim() || !Number.isFinite(args.leadId)) {
    return;
  }
  const body: Record<string, unknown> = {
    leadType: args.leadType,
    leadId: args.leadId,
    leadIdentifier: args.leadIdentifier.trim(),
    externalLeadId: args.leadIdentifier.trim(),
  };
  if (args.projectName?.trim()) body.projectName = args.projectName.trim();
  if (args.contactNo?.trim()) body.contactNo = args.contactNo.trim();
  if (args.clientEmail?.trim()) body.clientEmail = args.clientEmail.trim();
  if (args.designerName?.trim()) body.designerName = args.designerName.trim();
  if (args.schedule?.appointmentDate?.trim()) {
    body.appointmentDate = args.schedule.appointmentDate.trim();
  }
  if (args.schedule?.appointmentSlot?.trim()) {
    body.appointmentSlot = args.schedule.appointmentSlot.trim();
  }
  if (args.schedule?.scheduleTimezone?.trim()) {
    body.scheduleTimezone = args.schedule.scheduleTimezone.trim();
  }

  if (args.lead) {
    Object.assign(
      body,
      buildPhaseFieldsForDesignModule({
        lead: args.lead,
        scopeSummary: args.scopeSummary ?? null,
        schedule: {
          ...args.schedule,
          designerName: args.designerName,
        },
        salesExecutive: args.salesExecutive,
        salesExecutiveEmail: args.salesExecutiveEmail,
        pincode: args.lead.pincode,
        leadSource: args.lead.leadSource,
        possessionDate: args.lead.possessionDate,
        altPhone: args.lead.altPhone,
      }),
    );
  }
  if (args.schedule?.meetingLabel?.trim()) {
    body.meetingLabel = args.schedule.meetingLabel.trim();
  }
  if (args.schedule?.milestoneSubStage?.trim()) {
    body.milestoneSubStage = args.schedule.milestoneSubStage.trim();
  }

  const res = await fetch("/api/crm/design-module/crm-lead/upsert", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const msg = await res.text().catch(() => "");
    throw new Error(
      `Design Module CRM lead upsert failed (${res.status})${msg ? `: ${msg}` : ""}`,
    );
  }
} 

const SOURCE_LABELS: Record<CrmLeadType, string> = {
  formlead: "External Lead",
  glead: "Google Ads",
  mlead: "Meta Ads",
  addlead: "Add Lead",
  quikrlead: "Quikr Leads",
  ivrlead: "IVR Lead",
  websitelead: "Website Lead",
  walkinlead: "Walk-in Lead",
  whatsapplead: "WhatsApp",
};

function parseDateLoose(input: unknown): Date | null {
  return parseCrmDateTime(input);
}

function formatTimelineDate(input: string): string {
  const formatted = formatCrmDateTime(input);
  return formatted === "—" ? "Unknown date" : formatted;
}

function relativeDayText(input: string): string {
  const dt = parseDateLoose(input);
  if (!dt) return "some day";
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const target = new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  const diffDays = Math.floor(
    (today.getTime() - target.getTime()) / (24 * 60 * 60 * 1000),
  );
  if (diffDays <= 0) return "today";
  if (diffDays === 1) return "yesterday";
  return `${diffDays} days ago`;
}

function buildTimelineLabel(entry: TimelineEntry): string {
  return `${relativeDayText(entry.createdAt)} it came on ${formatTimelineDate(entry.createdAt)} in ${entry.sourceType} as ${entry.name}`;
}

function parseSourceTypeFromDescription(description: unknown): string | null {
  if (typeof description !== "string") return null;
  const text = description.trim();
  if (!text) return null;
  const match = text.match(/\breceived\s+from\s+(.+?)(?:\s+as\s+|$)/i);
  if (!match?.[1]) return null;
  const parsed = match[1].trim().replace(/[.,;:]$/, "");
  return parsed ? normalizeLeadTypeLabel(parsed) : null;
}

function parseNameFromDescription(description: unknown): string | null {
  if (typeof description !== "string") return null;
  const text = description.trim();
  if (!text) return null;
  const match = text.match(/\bfor\s+(.+?)(?:[.!,;:]|$)/i);
  if (!match?.[1]) return null;
  const parsed = match[1].trim().replace(/[.,;:]$/, "");
  return parsed || null;
}

function truncateLabel(label: string, max = 80): string {
  if (label.length <= max) return label;
  return `${label.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
}

function isClosedWonBookingDone(stageBlock: Lead["stageBlock"] | undefined): boolean {
  return (
    (stageBlock?.milestoneStage ?? "").trim().toLowerCase() === "closed" &&
    isClosedWonPathCategory(stageBlock?.milestoneStageCategory ?? "") &&
    isClosedWonBookingDoneSubstage(stageBlock?.milestoneSubStage ?? "")
  );
}

/**
 * Returns true when the next stage requires NO future follow-up and the
 * follow-up date should be cleared on save:
 *   • Any LOST path category (e.g. "Discovery Lost", "Connection Lost")
 *   • Closed → Closed Won → Booking Done (Booking)  ← lead is now a customer
 *   • Closed → Closed Won → Token Done              ← lead is now a customer
 */
function isNoFollowUpRequired(args: {
  milestoneStage: string;
  milestoneStageCategory: string;
  milestoneSubStage: string;
}): boolean {
  // LOST path — any stage category containing the word "lost"
  if (isLostCategory(args.milestoneStageCategory)) return true;

  // Closed Won customer milestones
  const stage    = args.milestoneStage.trim();
  const category = args.milestoneStageCategory.trim();
  const sub      = args.milestoneSubStage.trim();
  if (
    stage.toLowerCase() === "closed" &&
    isClosedWonPathCategory(category) &&
    isClosedWonCustomerSubstage(sub)
  ) {
    return true;
  }

  return false;
}

function readTextValue(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return "";
}

function readNumberValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value.replace(/,/g, "").trim());
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function mapMilestoneValidationError(error: unknown): string {
  const fallback = "Booking Done is allowed only under Closed Won.";
  const text = error instanceof Error ? error.message.trim() : "";
  if (!text) return fallback;
  const lower = text.toLowerCase();
  if (!lower.includes("400") && !lower.includes("bad request")) return text;
  if (lower.includes("booking") || lower.includes("closed won")) {
    return "Please choose Closed -> Closed Won before selecting Booking Done.";
  }
  return fallback;
}

const SALES_CLOSURE_PENDING_KEY = "crm_sales_closure_pending_booking_done";

type PendingSalesClosureState = {
  leadId: string;
  leadType: CrmLeadType;
  previousStage: Lead["stageBlock"];
};

export default function LeadDetailsApiClient({
  leadType: leadTypeParam,
  leadId,
  uiVariant = "legacy",
  isPopupMode = false,
}: {
  leadType: string;
  leadId: string;
  uiVariant?: "legacy" | "v2";
  /** True when rendered inside CrmFullscreenOverlayModal (popup mode). False when rendered via URL routing. */
  isPopupMode?: boolean;
}) {
  const validLeadType = isCrmLeadType(leadTypeParam);
  const leadType = leadTypeParam as CrmLeadType;

  const [activeTab, setActiveTab] = useState<TabId>("lead");
  const [completeTaskOpen, setCompleteTaskOpen] = useState(false);
  const [resumeMeetingSchedule, setResumeMeetingSchedule] = useState<{
    meetingFeedback?: string;
  } | null>(null);
  const [bookingDoneOpen, setBookingDoneOpen] = useState(false);
  const bookingDoneOpenRef = useRef(bookingDoneOpen);
  const loadSeqRef = useRef(0);
  bookingDoneOpenRef.current = bookingDoneOpen;
  const [paymentLinkBlocksMarkAsWon, setPaymentLinkBlocksMarkAsWon] = useState(() =>
    doesPaymentLinkBlockMarkAsWon(leadTypeParam, leadId),
  );
  const [completeTaskVerifyFocus, setCompleteTaskVerifyFocus] = useState(false);
  const [designQaOpen, setDesignQaOpen] = useState(false);
  const [loading, setLoading] = useState(validLeadType);
  const [error, setError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [secondBoxError, setSecondBoxError] = useState<string | null>(null);
  const [toast, setToast] = useState<{
    kind: "success" | "error";
    message: string;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [whatsappNameLockTick, setWhatsappNameLockTick] = useState(0);
  const [whatsappNameLockedFromServer, setWhatsappNameLockedFromServer] =
    useState(false);
  const [whatsappNameSaving, setWhatsappNameSaving] = useState(false);
  const [savingSecondBox, setSavingSecondBox] = useState(false);
  const [floorPlanUploading, setFloorPlanUploading] = useState(false);
  const [floorPlanRemoving, setFloorPlanRemoving] = useState(false);
  const [salesExecutiveOptions, setSalesExecutiveOptions] = useState<
    SalesExecutiveOption[]
  >([]);
  const [salesExecutivesLoading, setSalesExecutivesLoading] = useState(false);
  const [salesExecutivesError, setSalesExecutivesError] = useState<
    string | null
  >(null);
  const [canVerifyRole, setCanVerifyRole] = useState(false);
  const [verifyPresalesTeamNames, setVerifyPresalesTeamNames] = useState<string[]>([]);
  const [salesManagerTeamNames, setSalesManagerTeamNames] = useState<string[]>([]);
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  const [rollbackOpen, setRollbackOpen] = useState(false);
  const [rollbackBusy, setRollbackBusy] = useState(false);
  const [rollbackError, setRollbackError] = useState("");
  const [rollbackStages, setRollbackStages] = useState<CrmNestedStage[]>([]);
  const [rollbackStage, setRollbackStage] = useState("");
  const [rollbackCategory, setRollbackCategory] = useState("");
  const [rollbackSubStage, setRollbackSubStage] = useState("");
  const [rollbackReason, setRollbackReason] = useState("");
  const [quoteSending, setQuoteSending] = useState(false);
  const [quoteCelebrateOpen, setQuoteCelebrateOpen] = useState(false);
  const [quoteCelebrateLine, setQuoteCelebrateLine] = useState("");
  const [quoteFetching, setQuoteFetching] = useState(false);
  const [getQuoteUnlockedSticky, setGetQuoteUnlockedSticky] = useState(false);
  const [quoteLinkPersisting, setQuoteLinkPersisting] = useState(false);
  const [quoteLinkPersistError, setQuoteLinkPersistError] = useState("");
  /** One auto Design→CRM quote sync attempt per opened lead. */
  const autoQuoteSyncKeyRef = useRef("");
  const [quoteSubject, setQuoteSubject] = useState(
    "Your Hub Interior Quote",
  );
  const [quoteBody, setQuoteBody] = useState(
    "Dear Customer,\n\nThank you for your time. Please find your quote in the link below.\n\nIf you have any questions or would like any revisions, feel free to reply to this email.\n\nBest regards,\nHub Interior Team",
  );
  const [createdTimelineOptions, setCreatedTimelineOptions] = useState<
    Array<{
      value: string;
      label: string;
      fullLabel: string;
      leadType: CrmLeadType;
      leadId: string;
    }>
  >([]);
  const [createdTimelineLoading, setCreatedTimelineLoading] = useState(false);
  const [selectedTimelineValue, setSelectedTimelineValue] = useState("");
  const [lead, setLead] = useState<Lead>(() =>
    emptyLead(leadId, validLeadType ? leadType : "formlead"),
  );
  const [baseDetail, setBaseDetail] = useState<Record<string, unknown>>({});
  const [salesClosureLoading, setSalesClosureLoading] = useState(false);
  const [closureReturnHandled, setClosureReturnHandled] = useState(false);
  const { notifySuccess, notifyError, notifyInfo } = useGlobalNotifier();

  const loadCreatedTimeline = useCallback(
    async (detailJson: Record<string, unknown>, activitiesJson: unknown) => {
      await buildCreatedTimeline(detailJson, activitiesJson);
    },
    [leadId, leadType, validLeadType],
  );

  const load = useCallback(async (opts?: { quiet?: boolean }) => {
    if (!isCrmLeadType(leadTypeParam)) {
      return;
    }
    // Never hard-reload while Booking Done is open — that remounts the modal mid-send success.
    const quiet = Boolean(opts?.quiet) || bookingDoneOpenRef.current;
    const seq = ++loadSeqRef.current;
    if (!quiet) {
      setLoading(true);
      setLead(emptyLead(leadId, leadTypeParam as CrmLeadType));
    }
    setError(null);
    try {
      const lt = leadTypeParam as CrmLeadType;
      // Start the slower side requests with the lead GET so the page is not waiting on them in series.
      void getConfigurationScopeRequirements(lt, leadId).catch(() => null);
      const floorPlanPromise = getLeadFloorPlanMeta(lt, leadId);
      const activitiesPromise = getLeadActivities(lt, leadId).catch(() => null);
      let detailJson = await getLeadDetail(lt, leadId);
      if (seq !== loadSeqRef.current) return;
      if (lt === "whatsapplead") {
        clearStoredPresalesMilestone(lt, leadId);
      } else if (usesPresalesMilestoneClientOverlay(lt)) {
        detailJson = applyStoredPresalesMilestoneToDetail(detailJson, lt, leadId);
      }
      setBaseDetail(detailJson);
      const mapped = detailJsonToLead(detailJson, lt);
      const followUpSource = { ...detailJson, id: leadId, leadType: lt } as ApiLead;
      const autoFollowUpDate = computeAutoFollowUpDateToPersist(followUpSource);
      void tryPersistAutoFollowUpDateForLead(followUpSource, lt).then((saved) => {
        if (!saved || !autoFollowUpDate || seq !== loadSeqRef.current) return;
        setBaseDetail((prev) => ({ ...prev, followUpDate: autoFollowUpDate }));
        setLead((prev) =>
          preserveLeadStickyFields(prev, {
            ...prev,
            followUpDate: autoFollowUpDate,
          }),
        );
      });
      if (isPresalesOneTimeNameEditLead(lt, mapped.leadSource)) {
        const serverName = (mapped.name ?? "").trim();
        const serverPhone = mapped.phone ?? "";
        setWhatsappNameLockedFromServer(
          Boolean(serverName) &&
            !isDefaultInboundPlaceholderName(
              lt,
              mapped.leadSource,
              serverName,
              serverPhone,
            ),
        );
      } else {
        setWhatsappNameLockedFromServer(false);
      }
      setLead((prev) =>
        preserveLeadStickyFields(prev, {
          ...mapped,
          id: leadId,
          activities: prev.activities,
        }),
      );
      setLoading(false);
      void hydratePropertyNameFromConfigurationScope(mapped, lt, leadId, detailJson).then(
        (hydrated) => {
          if (seq !== loadSeqRef.current) return;
          const propertyName = hydrated.propertyLocation?.trim() ?? "";
          if (!propertyName) return;
          setLead((prev) => {
            if (prev.propertyLocation?.trim()) return prev;
            return preserveLeadStickyFields(prev, {
              ...prev,
              propertyLocation: propertyName,
            });
          });
        },
      );
      void resolveAppointmentContextForLead(leadId, {
        designerName: mapped.designerName,
        leadType: lt,
      }).then((apptCtx) => {
          // Meeting type may come from Hub appointments. Never copy designer onto
          // the lead — IDs collide across lead types and would fake an assignment.
          if (seq !== loadSeqRef.current) return;
          if (!apptCtx.meetingType?.trim()) return;
          setLead((prev) => {
            if (prev.meetingType?.trim()) return prev;
            return preserveLeadStickyFields(prev, {
              ...prev,
              meetingType: apptCtx.meetingType ?? prev.meetingType,
            });
          });
        },
      );
      void floorPlanPromise
        .then((meta) => {
          if (seq !== loadSeqRef.current) return;
          setLead((prev) => ({
            ...prev,
            ...floorPlanFieldsFromState(meta),
          }));
        })
        .catch(() => {
          /* keep the lead visible if floor-plan metadata fails */
        });
      void activitiesPromise.then((actJson) => {
        if (seq !== loadSeqRef.current) return;
        if (actJson == null) {
          void loadCreatedTimeline(detailJson, []);
          return;
        }
        const activities = mapLeadActivitiesJson(actJson, lt, leadId);
        const recoveredName = recoverLeadCustomerNameFromActivities(actJson);
        const recoveredNotes = recoverLeadPropertyNotesFromActivities(actJson);
        const recoveredBookingType = recoverLeadBookingTypeFromActivities(actJson);
        const recoveredPossession = recoverLeadPossessionFromActivities(actJson);
        setLead((prev) => ({
          ...prev,
          activities,
          name: isPlaceholderLeadName(prev.name) && recoveredName ? recoveredName : prev.name,
          propertyNotes: prev.propertyNotes?.trim()
            ? prev.propertyNotes
            : recoveredNotes || prev.propertyNotes,
          bookingType: prev.bookingType?.trim()
            ? prev.bookingType
            : recoveredBookingType || prev.bookingType,
          possessionDate: prev.possessionDate?.trim()
            ? prev.possessionDate
            : recoveredPossession || prev.possessionDate,
        }));
        const currentNotes = pickPropertyNotesFromDetail(detailJson, lt);
        const shouldHealName = Boolean(recoveredName) && isPlaceholderLeadName(mapped.name);
        const shouldHealNotes = Boolean(recoveredNotes) && !currentNotes;
        const shouldHealBookingType = Boolean(recoveredBookingType) && !mapped.bookingType?.trim();
        const shouldHealPossession = Boolean(recoveredPossession) && !mapped.possessionDate?.trim();
        if (shouldHealName || shouldHealNotes || shouldHealBookingType || shouldHealPossession) {
          const healedLead = {
            ...mapped,
            name: shouldHealName ? recoveredName : mapped.name,
            propertyNotes: shouldHealNotes ? recoveredNotes : mapped.propertyNotes,
            bookingType: shouldHealBookingType ? recoveredBookingType : mapped.bookingType,
            possessionDate: shouldHealPossession ? recoveredPossession : mapped.possessionDate,
          };
          void putLeadDetail(lt, leadId, mergeLeadIntoDetail(detailJson, healedLead))
            .then((updated) => {
              if (seq !== loadSeqRef.current) return;
              setBaseDetail(updated);
              const healedMapped = detailJsonToLead(updated, lt);
              setLead((prev) =>
                preserveLeadStickyFields(prev, {
                  ...healedMapped,
                  id: leadId,
                  activities: prev.activities,
                  name:
                    isPlaceholderLeadName(healedMapped.name) && recoveredName
                      ? recoveredName
                      : healedMapped.name,
                  propertyNotes: healedMapped.propertyNotes || recoveredNotes || prev.propertyNotes,
                  bookingType: healedMapped.bookingType || recoveredBookingType || prev.bookingType,
                  possessionDate:
                    healedMapped.possessionDate || recoveredPossession || prev.possessionDate,
                }),
              );
            })
            .catch(() => {
              /* keep recovered values on screen even if Hub heal fails */
            });
        }
        return loadCreatedTimeline(detailJson, actJson);
      });
    } catch (e) {
      if (seq !== loadSeqRef.current) return;
      setError(e instanceof Error ? e.message : "Could not load lead");
      setLead(emptyLead(leadId, leadTypeParam as CrmLeadType));
      setLoading(false);
    }
  }, [leadId, leadTypeParam]);

  useEffect(() => {
    if (!validLeadType) {
      setLoading(false);
      return;
    }
    void load();
  }, [load, validLeadType]);

  useEffect(() => {
    if (typeof window === "undefined" || uiVariant !== "v2") return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("bookingDone") !== "1") return;
    setBookingDoneOpen(true);
    params.delete("bookingDone");
    const nextSearch = params.toString();
    const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ""}`;
    window.history.replaceState({}, "", nextUrl);
  }, [leadId, leadType, uiVariant]);

  useEffect(() => {
    const openBookingDone = () => setBookingDoneOpen(true);
    window.addEventListener("crm-open-booking-done", openBookingDone);
    return () => window.removeEventListener("crm-open-booking-done", openBookingDone);
  }, []);

  const [salesClosureAuthUser, setSalesClosureAuthUser] = useState<
    Record<string, unknown> | null
  >(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const roleKey = normalizeRole(
      window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "",
    );
    // PE/PM can verify via Complete Task → Assigned (pincode + sales). Footer "Verify lead" stays hidden.
    setCanVerifyRole(
      roleKey === "PRESALES_EXECUTIVE" ||
        roleKey === "PRESALES_MANAGER" ||
        roleKey === "SUPER_ADMIN",
    );
    setIsSuperAdmin(roleKey === "SUPER_ADMIN");
  }, []);

  useEffect(() => {
    if (!salesClosureAuthUser) return;
    const roleKey = normalizeRole(getRoleFromUser(salesClosureAuthUser));
    setCanVerifyRole(
      roleKey === "PRESALES_EXECUTIVE" ||
        roleKey === "PRESALES_MANAGER" ||
        roleKey === "SUPER_ADMIN",
    );
    setIsSuperAdmin(roleKey === "SUPER_ADMIN");
  }, [salesClosureAuthUser]);

  useEffect(() => {
    if (!validLeadType || typeof window === "undefined") return;
    const raw = window.localStorage.getItem(CRM_TOKEN_STORAGE_KEY) ?? "";
    const token = raw.trim();
    if (!token) {
      setSalesClosureAuthUser(null);
      return;
    }
    let cancelled = false;
    void getMe(token.startsWith("Bearer ") ? token : `Bearer ${token}`)
      .then((data) => {
        if (!cancelled) setSalesClosureAuthUser(unwrapAuthUserPayload(data));
      })
      .catch(() => {
        if (!cancelled) setSalesClosureAuthUser(null);
      });
    return () => {
      cancelled = true;
    };
  }, [validLeadType]);

  const patchLead = useCallback((patch: Partial<Lead>) => {
    setLead((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleFloorPlanUpload = useCallback(
    async (files: File[]) => {
      if (!validLeadType) return;
      setFloorPlanUploading(true);
      try {
        const state = await uploadLeadFloorPlan(leadType, leadId, files);
        const fields = floorPlanFieldsFromState(state);
        patchLead(fields);
        setBaseDetail((prev) => ({
          ...prev,
          floorPlanUrl: fields.floorPlan,
          floorPlanS3Key: fields.floorPlan,
          ...(fields.floorPlanPublicLink
            ? {
                floorPlanPublicLink: fields.floorPlanPublicLink,
                publicUrl: fields.floorPlanPublicLink,
              }
            : {}),
        }));
        notifySuccess(
          files.length > 1 ? `${files.length} floor plans added.` : "Floor plan added.",
        );
      } catch (e) {
        notifyError(e instanceof Error ? e.message : "Floor plan upload failed.");
        throw e;
      } finally {
        setFloorPlanUploading(false);
      }
    },
    [validLeadType, leadType, leadId, patchLead, notifySuccess, notifyError],
  );

  const handleFloorPlanMissing = useCallback(() => {
    patchLead(floorPlanFieldsFromState(null));
    setBaseDetail((prev) => {
      const next = { ...prev };
      next.floorPlanUrl = null;
      next.floorPlanS3Key = null;
      next.floorPlan = null;
      next.floorPlanPublicLink = null;
      next.publicUrl = null;
      return next;
    });
  }, [patchLead]);

  const handleFloorPlanRemove = useCallback(async (index?: number) => {
    if (!validLeadType) return;
    setFloorPlanRemoving(true);
    try {
      await removeLeadFloorPlan(leadType, leadId, baseDetail, lead, index);
      if (index == null) {
        handleFloorPlanMissing();
        notifySuccess("Floor plans removed");
      } else {
        const meta = await getLeadFloorPlanMeta(leadType, leadId);
        const fields = floorPlanFieldsFromState(meta);
        patchLead(fields);
        setBaseDetail((prev) => ({
          ...prev,
          floorPlanUrl: fields.floorPlan || null,
          floorPlanS3Key: fields.floorPlan || null,
          floorPlanPublicLink: fields.floorPlanPublicLink ?? null,
        }));
        notifySuccess("Floor plan removed");
      }
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Could not remove floor plan.");
    } finally {
      setFloorPlanRemoving(false);
    }
  }, [
    validLeadType,
    leadType,
    leadId,
    baseDetail,
    lead,
    handleFloorPlanMissing,
    patchLead,
    notifySuccess,
    notifyError,
  ]);

  async function buildCreatedTimeline(
    detailJson: Record<string, unknown>,
    activitiesJson: unknown,
  ) {
    if (!validLeadType) return;
    setCreatedTimelineLoading(true);
    const entries: TimelineEntry[] = [];
    let fallbackCreatedAt = "";
    let fallbackName = "Unknown";
    try {
      const currentCreatedAt =
        typeof detailJson.createdAt === "string" && detailJson.createdAt.trim()
          ? detailJson.createdAt.trim()
          : "";
      const currentName =
        (typeof detailJson.name === "string" && detailJson.name.trim()) ||
        (typeof detailJson.fullName === "string" && detailJson.fullName.trim()) ||
        (
          (detailJson.dynamicFields as Record<string, unknown> | undefined)
            ?.customerName as string | undefined
        )?.trim() ||
        "" ||
        "Unknown";

      fallbackCreatedAt = currentCreatedAt;
      fallbackName = currentName;

      if (currentCreatedAt) {
        entries.push({
          key: `original:${leadType}:${leadId}:${currentCreatedAt}`,
          createdAt: currentCreatedAt,
          sourceType: SOURCE_LABELS[leadType],
          name: currentName,
          leadType,
          leadId,
        });
      }

      const activityRows = Array.isArray(activitiesJson)
        ? activitiesJson
        : Array.isArray((activitiesJson as { content?: unknown[] } | null)?.content)
          ? ((activitiesJson as { content?: unknown[] }).content ?? [])
          : [];

      for (let idx = 0; idx < activityRows.length; idx++) {
        const row = activityRows[idx];
        const item = row as Record<string, unknown>;
        const type = String(item.activityType ?? "").toUpperCase();
        if (type !== "REINQUIRY_RECEIVED" && type !== "DUPLICATE_RECEIVED")
          continue;

        const createdAt =
          typeof item.createdAt === "string" ? item.createdAt.trim() : "";
        if (!createdAt) continue;

        const sourceType =
          parseSourceTypeFromDescription(item.description) ??
          SOURCE_LABELS[leadType];
        const name = parseNameFromDescription(item.description) ?? currentName;
        entries.push({
          key: `${type}:${createdAt}:${idx}`,
          createdAt,
          sourceType,
          name,
          leadType,
          leadId,
        });
      }
    } catch {
      // keep fallback and avoid page failure
    } finally {
      const dedup = new Map<string, TimelineEntry>();
      for (const entry of entries) {
        const dedupKey = `${entry.createdAt}|${entry.sourceType.toLowerCase()}|${entry.name.toLowerCase()}`;
        if (!dedup.has(dedupKey)) dedup.set(dedupKey, entry);
      }
      const sorted = [...dedup.values()].sort((a, b) => {
        const bt = parseDateLoose(b.createdAt)?.getTime() ?? 0;
        const at = parseDateLoose(a.createdAt)?.getTime() ?? 0;
        return bt - at;
      });
      const options = sorted.length
        ? sorted.map((entry) => ({
            value: entry.key,
            fullLabel: buildTimelineLabel(entry),
            label: truncateLabel(buildTimelineLabel(entry)),
            leadType: entry.leadType,
            leadId: entry.leadId,
          }))
        : [
            {
              value: `fallback:${leadType}:${leadId}`,
              fullLabel: `${relativeDayText(fallbackCreatedAt)} it came on ${formatTimelineDate(
                fallbackCreatedAt,
              )} in ${SOURCE_LABELS[leadType]} as ${fallbackName}`,
              label: truncateLabel(
                `${relativeDayText(fallbackCreatedAt)} it came on ${formatTimelineDate(fallbackCreatedAt)} in ${
                  SOURCE_LABELS[leadType]
                } as ${fallbackName}`,
              ),
              leadType,
              leadId,
            },
          ];
      setCreatedTimelineOptions(options);
      setSelectedTimelineValue(options[0]?.value ?? "");
      setCreatedTimelineLoading(false);
    }
  }

  useEffect(() => {
    if (!rollbackOpen) return;
    let cancelled = false;
    setRollbackError("");
    setRollbackReason("");
    setRollbackStage(lead.stageBlock?.milestoneStage?.trim() ?? "");
    setRollbackCategory(lead.stageBlock?.milestoneStageCategory?.trim() ?? "");
    setRollbackSubStage(lead.stageBlock?.milestoneSubStage?.trim() ?? "");
    void fetchCrmPipeline({ nested: true })
      .then((pipeline) => {
        if (cancelled) return;
        setRollbackStages(pipeline.nested ?? []);
      })
      .catch(() => {
        if (cancelled) return;
        setRollbackStages([]);
      });
    return () => {
      cancelled = true;
    };
  }, [
    lead.stageBlock?.milestoneStage,
    lead.stageBlock?.milestoneStageCategory,
    lead.stageBlock?.milestoneSubStage,
    rollbackOpen,
  ]);

  const rollbackCategories = useMemo(() => {
    const selected = rollbackStages.find(
      (stage) => stage.stage.trim() === rollbackStage.trim(),
    );
    return selected?.categories ?? [];
  }, [rollbackStage, rollbackStages]);

  const rollbackSubStages = useMemo(() => {
    const selected = rollbackCategories.find(
      (cat) => cat.stageCategory.trim() === rollbackCategory.trim(),
    );
    return selected?.subStages ?? [];
  }, [rollbackCategories, rollbackCategory]);

  const rollbackIsFreshLead = useMemo(
    () => isFreshLeadMilestonePosition(rollbackStage, "", ""),
    [rollbackStage],
  );

  useEffect(() => {
    if (!rollbackStage.trim() || rollbackIsFreshLead) {
      setRollbackCategory("");
      setRollbackSubStage("");
      return;
    }
    if (
      rollbackCategory.trim() &&
      rollbackCategories.every(
        (cat) => cat.stageCategory.trim() !== rollbackCategory.trim(),
      )
    ) {
      setRollbackCategory("");
      setRollbackSubStage("");
    }
  }, [
    rollbackCategories,
    rollbackCategory,
    rollbackIsFreshLead,
    rollbackStage,
  ]);

  useEffect(() => {
    if (rollbackIsFreshLead || !rollbackCategory.trim()) {
      setRollbackSubStage("");
      return;
    }
    if (
      rollbackSubStage.trim() &&
      !rollbackSubStages.some((sub) => sub.trim() === rollbackSubStage.trim())
    ) {
      setRollbackSubStage("");
    }
  }, [
    rollbackCategory,
    rollbackIsFreshLead,
    rollbackSubStage,
    rollbackSubStages,
  ]);

  const viewerRoleKey = useMemo(() => {
    if (salesClosureAuthUser) {
      return normalizeRole(getRoleFromUser(salesClosureAuthUser));
    }
    if (typeof window !== "undefined") {
      return normalizeRole(
        window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? "",
      );
    }
    return "";
  }, [salesClosureAuthUser]);

  const verifyViewerAliasSet = useMemo(() => {
    const aliases = [
      salesClosureAuthUser ? getNameFromUser(salesClosureAuthUser) : "",
      typeof salesClosureAuthUser?.fullName === "string" ? salesClosureAuthUser.fullName : "",
      typeof salesClosureAuthUser?.name === "string" ? salesClosureAuthUser.name : "",
      typeof salesClosureAuthUser?.username === "string" ? salesClosureAuthUser.username : "",
      typeof window !== "undefined"
        ? (window.localStorage.getItem(CRM_USER_NAME_STORAGE_KEY) ?? "")
        : "",
    ];
    return new Set(
      aliases.map((value) => value.trim().toLowerCase()).filter(Boolean),
    );
  }, [salesClosureAuthUser]);

  useEffect(() => {
    let cancelled = false;
    if (viewerRoleKey !== "PRESALES_MANAGER") {
      setVerifyPresalesTeamNames([]);
      return;
    }
    const currentUserId = Number(salesClosureAuthUser?.id ?? 0);
    if (!Number.isFinite(currentUserId) || currentUserId <= 0) {
      setVerifyPresalesTeamNames([]);
      return;
    }
    void fetchPresalesExecutiveNamesForManager(currentUserId)
      .then((names) => {
        if (!cancelled) setVerifyPresalesTeamNames(names);
      })
      .catch(() => {
        if (!cancelled) setVerifyPresalesTeamNames([]);
      });
    return () => {
      cancelled = true;
    };
  }, [salesClosureAuthUser, viewerRoleKey]);

  useEffect(() => {
    let cancelled = false;
    if (viewerRoleKey !== "SALES_MANAGER" && viewerRoleKey !== "MANAGER") {
      setSalesManagerTeamNames([]);
      return;
    }
    if (typeof window === "undefined") return;
    const raw = window.localStorage.getItem(CRM_TOKEN_STORAGE_KEY) ?? "";
    const token = raw.trim();
    if (!token) {
      setSalesManagerTeamNames([]);
      return;
    }
    void fetchSalesExecutivesForManager(
      token.startsWith("Bearer ") ? token : `Bearer ${token}`,
    )
      .then((users) => {
        if (cancelled) return;
        setSalesManagerTeamNames(
          users
            .map((user) =>
              hierarchyUserDisplayName(
                user as { fullName?: string; name?: string; username?: string },
              ),
            )
            .filter(Boolean),
        );
      })
      .catch(() => {
        if (!cancelled) setSalesManagerTeamNames([]);
      });
    return () => {
      cancelled = true;
    };
  }, [viewerRoleKey]);

  const verifyLeadRecord = useMemo<ApiLead>(() => {
    const detail = baseDetail as Record<string, unknown>;
    const stageBlock = lead.stageBlock ?? detail.stageBlock;
    const stageFromDetail =
      detail.stage && typeof detail.stage === "object" && !Array.isArray(detail.stage)
        ? (detail.stage as Record<string, unknown>)
        : null;
    const renovationAssigned =
      lead.stageBlock?.renovationAssigned === true ||
      (stageBlock &&
        typeof stageBlock === "object" &&
        !Array.isArray(stageBlock) &&
        (stageBlock as { renovationAssigned?: boolean }).renovationAssigned === true) ||
      stageFromDetail?.renovationAssigned === true;
    return {
      ...(baseDetail as ApiLead),
      assignee: lead.assignee || (baseDetail as ApiLead).assignee,
      salesOwner: (baseDetail as ApiLead).salesOwner,
      verified: lead.verified ?? (baseDetail as ApiLead).verified,
      // Hub detail / Lead UI carry renovationAssigned on stageBlock (not on ApiLead type).
      ...(stageBlock ? { stageBlock } : {}),
      ...(renovationAssigned ? { renovationAssigned: true } : {}),
      stage: {
        ...((baseDetail as ApiLead).stage ?? {}),
        ...(renovationAssigned ? { renovationAssigned: true } : {}),
      },
    } as ApiLead;
  }, [baseDetail, lead.assignee, lead.stageBlock, lead.verified]);

  const identityWriteAccess = useMemo(
    () =>
      resolveLeadIdentityWriteAccess({
        viewerRole: viewerRoleKey,
        lead: verifyLeadRecord,
        managerTeamNames: salesManagerTeamNames,
        viewerAliases: [...verifyViewerAliasSet],
      }),
    [viewerRoleKey, verifyLeadRecord, salesManagerTeamNames, verifyViewerAliasSet],
  );
  /** Full name + email + phone (SA / Admin / SM-on-team). */
  const canEditLeadEmailPhone =
    identityWriteAccess.name &&
    identityWriteAccess.email &&
    identityWriteAccess.phone;
  /** Email only — includes Sales Executive on own assigned leads. */
  const canEditLeadEmail = identityWriteAccess.email;

  const canVerifyCurrentLead = useMemo(() => {
    if (!canVerifyRole) return false;
    // WhatsApp (and all sources): never show Verify once Hub marks verified (pin auto-verify included).
    if (isCrmLeadVerified(verifyLeadRecord)) return false;
    if (viewerRoleKey === "SUPER_ADMIN") return true;

    // PE: Assigned (Data Conversion) → pincode + sales picker must stay available.
    // Lead list is already PE-scoped; name-only matching was hiding the handoff panel.
    if (viewerRoleKey === "PRESALES_EXECUTIVE") {
      return true;
    }

    const assigneeAliases = assigneeAliasNorms(verifyLeadRecord);
    const isSelfAssigned = [...verifyViewerAliasSet].some((alias) =>
      assigneeAliases.has(alias),
    );
    if (viewerRoleKey === "PRESALES_MANAGER") {
      if (isSelfAssigned) return true;
      const teamAliasSet = new Set(
        verifyPresalesTeamNames.map((name) => name.trim().toLowerCase()).filter(Boolean),
      );
      for (const alias of assigneeAliases) {
        if (teamAliasSet.has(alias)) return true;
      }
      return false;
    }
    return false;
  }, [
    canVerifyRole,
    verifyLeadRecord,
    viewerRoleKey,
    verifyViewerAliasSet,
    verifyPresalesTeamNames,
  ]);

  const canClosedLeadHeader = useMemo(
    () => canAccessClosedLeadHeaderActions(viewerRoleKey),
    [viewerRoleKey],
  );
  const syncPaymentLinkBlocksMarkAsWon = useCallback(() => {
    setPaymentLinkBlocksMarkAsWon(
      doesPaymentLinkBlockMarkAsWon(leadType, leadId, lead.activities),
    );
  }, [lead.activities, leadId, leadType]);

  useEffect(() => {
    syncPaymentLinkBlocksMarkAsWon();

    const onPaymentLinkEvent = (event: Event) => {
      const detail = (
        event as CustomEvent<{ leadType?: string; leadId?: string }>
      ).detail;
      if (detail?.leadType !== leadType || String(detail?.leadId) !== String(leadId)) {
        return;
      }
      syncPaymentLinkBlocksMarkAsWon();
    };

    window.addEventListener(PAYMENT_LINK_UPDATED_EVENT, onPaymentLinkEvent);
    window.addEventListener(PAYMENT_LINK_STATE_EVENT, onPaymentLinkEvent);
    return () => {
      window.removeEventListener(PAYMENT_LINK_UPDATED_EVENT, onPaymentLinkEvent);
      window.removeEventListener(PAYMENT_LINK_STATE_EVENT, onPaymentLinkEvent);
    };
  }, [leadId, leadType, syncPaymentLinkBlocksMarkAsWon]);

  useEffect(() => {
    if (!validLeadType) return;
    const cached = readCachedPaymentLinkAttempt(leadType, leadId);
    if (cached) {
      syncPaymentLinkBlocksMarkAsWon();
      return;
    }
    if (readPaymentLinkOnlineSuccess(leadType, leadId)) {
      syncPaymentLinkBlocksMarkAsWon();
      return;
    }
    if (!shouldProbeActivePaymentLink(lead)) {
      syncPaymentLinkBlocksMarkAsWon();
      return;
    }

    let cancelled = false;
    void (async () => {
      try {
        const attempt = await fetchLeadPaymentLinkActive(leadType, leadId);
        if (cancelled) return;
        const paid = String(attempt?.status ?? "").toUpperCase() === "PAID";
        const status = String(attempt?.status ?? "").toUpperCase();
        if (isBannerPaymentLink(attempt)) {
          notifyPaymentLinkUpdated(leadType, leadId, attempt);
        } else if (paid) {
          markPaymentLinkOnlineSuccess(leadType, leadId);
        } else if (status === "EXPIRED") {
          // Keep Mark as Won hidden until user deletes — do not release gate
          notifyPaymentLinkUpdated(leadType, leadId, null);
          markPaymentLinkHoldMarkAsWon(leadType, leadId);
        } else {
          notifyPaymentLinkUpdated(leadType, leadId, null);
        }
      } catch {
        /* keep cache */
      } finally {
        if (!cancelled) syncPaymentLinkBlocksMarkAsWon();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [lead, leadId, leadType, syncPaymentLinkBlocksMarkAsWon, validLeadType]);

  const showMarkAsWon = useMemo(
    () =>
      canClosedLeadHeader &&
      canShowClosedLeadQuickAction(lead) &&
      !paymentLinkBlocksMarkAsWon,
    [canClosedLeadHeader, lead, paymentLinkBlocksMarkAsWon],
  );

  useEffect(() => {
    if (readPersistedGetQuoteUnlock(leadId)) {
      setGetQuoteUnlockedSticky(true);
    }
  }, [leadId]);

  useEffect(() => {
    if (!isExperienceDesignQuoteSentStage(lead)) return;
    setGetQuoteUnlockedSticky(true);
    persistGetQuoteUnlock(leadId);
  }, [lead, leadId]);

  useEffect(() => {
    if (lead.quoteLink?.trim()) {
      setGetQuoteUnlockedSticky(true);
      persistGetQuoteUnlock(leadId);
    }
  }, [lead.quoteLink, leadId]);

  const canShowGetQuote = useMemo(
    () =>
      canShowGetQuoteButton(lead, {
        quoteUnlockedInSession: getQuoteUnlockedSticky,
      }),
    [getQuoteUnlockedSticky, lead],
  );

  const loadSalesClosureAuthUser = useCallback(async () => {
    if (salesClosureAuthUser) return salesClosureAuthUser;
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(CRM_TOKEN_STORAGE_KEY) ?? "";
    const token = raw.trim();
    if (!token) return null;
    const data = await getMe(token.startsWith("Bearer ") ? token : `Bearer ${token}`);
    const user = unwrapAuthUserPayload(data);
    setSalesClosureAuthUser(user);
    return user;
  }, [salesClosureAuthUser]);

  const loadLatestLeadForSalesClosure = useCallback(async () => {
    const latestDetail = await getLeadDetail(leadType, leadId);
    const latestLead = {
      ...detailJsonToLead(latestDetail, leadType),
      id: leadId,
    };
    console.info("[sales-closure] latest lead detail fetched", {
      leadType,
      leadId,
      rawKeys: Object.keys(latestDetail),
      rawLeadId: latestDetail.leadId,
      rawName: latestDetail.name ?? latestDetail.fullName ?? latestDetail.customerName,
      rawEmail: latestDetail.email ?? latestDetail.emailAddress ?? latestDetail.mail,
      rawPhone: latestDetail.phone ?? latestDetail.phoneNumber ?? latestDetail.mobile,
      rawUniqueId: latestDetail.uniqueId,
      rawLeadIdentifier: latestDetail.lead_identifier,
      rawExternalReferenceId: latestDetail.externalReferenceId,
    });
    console.info("[sales-closure] mapped lead prefill fields", {
      leadId: latestLead.leadId,
      externalReferenceId: latestLead.externalReferenceId,
      name: latestLead.name,
      email: latestLead.email,
      phone: latestLead.phone,
      propertyLocation: latestLead.propertyLocation,
      propertyNotes: latestLead.propertyNotes,
      possessionDate: latestLead.possessionDate,
      leadSource: latestLead.leadSource,
      salesManagerName: latestLead.salesManagerName,
      configuration: latestLead.configuration,
      bookingType: latestLead.bookingType,
    });
    setBaseDetail(latestDetail);
    setLead((prev) => ({
      ...latestLead,
      activities: prev.activities,
      quoteLink: latestLead.quoteLink?.trim() || prev.quoteLink || "",
    }));
    return latestLead;
  }, [leadId, leadType]);

  const resolveSalesManagerNameForLead = useCallback(
    async (targetLead: Lead): Promise<string> => {
      const existing = targetLead.salesManagerName?.trim();
      if (existing) return existing;

      const assigneeName = targetLead.assignee?.trim();
      if (!assigneeName || /^[-–—]+$/.test(assigneeName)) return "";

      try {
        const [legacyExecRows, managerRows] = await Promise.all([
          adminPanelApi.listSalesExecutivesLegacyAll().catch(() => []),
          adminPanelApi.listSalesManagersMerged().catch(() => []),
        ]);
        const execs = legacyExecRows
          .map((row) => normalizeLegacyHierarchyUser(row))
          .filter((row) => row.active !== false);
        const assigneeKey = normalizeName(assigneeName);
        const matchedExec = execs.find((exec) =>
          collectHierarchyUserAssigneeAliases(exec).some(
            (alias) => normalizeName(alias) === assigneeKey,
          ),
        );
        const managerId = Number(matchedExec?.managerId ?? 0);
        if (!Number.isFinite(managerId) || managerId <= 0) return "";

        const manager = managerRows.find((row) => userRecordId(row) === managerId);
        if (!manager) return "";
        return hierarchyUserDisplayName(manager).trim();
      } catch (e) {
        console.warn("[sales-closure] sales manager lookup failed", e);
        return "";
      }
    },
    [],
  );

  const buildStrictSalesClosureUrl = useCallback(async () => {
    const returnUrl = new URL(window.location.href);
    returnUrl.searchParams.set("salesClosureReturned", "1");
    const [latestLeadResult, authUserResult] = await Promise.allSettled([
      loadLatestLeadForSalesClosure(),
      loadSalesClosureAuthUser(),
    ]);
    const latestLead =
      latestLeadResult.status === "fulfilled" ? latestLeadResult.value : lead;
    const latestAuthUser =
      authUserResult.status === "fulfilled"
        ? authUserResult.value
        : salesClosureAuthUser;
    if (latestLeadResult.status === "rejected") {
      console.error("[sales-closure] latest lead fetch failed", latestLeadResult.reason);
    }
    if (authUserResult.status === "rejected") {
      console.error("[sales-closure] current user fetch failed", authUserResult.reason);
    }
    const resolvedSalesManagerName =
      (await resolveSalesManagerNameForLead(latestLead)) ||
      latestLead.salesManagerName ||
      "";
    const salesClosureLead = {
      ...latestLead,
      salesManagerName: resolvedSalesManagerName,
      bookingType: latestLead.bookingType?.trim() || lead.bookingType || "",
    };
    console.info("[sales-closure] auth user for prefill", {
      hasUser: Boolean(latestAuthUser),
      email:
        latestAuthUser?.email ??
        latestAuthUser?.mail ??
        latestAuthUser?.emailAddress ??
        latestAuthUser?.workEmail ??
        latestAuthUser?.username ??
        "",
      role: latestAuthUser ? getRoleFromUser(latestAuthUser) : "",
    });
    return buildSalesClosureUrl({
      leadTypeLabel: crmLeadTypeToApiLabel(leadType),
      returnUrl: returnUrl.toString(),
      lead: salesClosureLead,
      authUser: latestAuthUser,
    });
  }, [
    lead,
    leadId,
    leadType,
    loadLatestLeadForSalesClosure,
    loadSalesClosureAuthUser,
    resolveSalesManagerNameForLead,
    salesClosureAuthUser,
  ]);

  const redirectToStrictSalesClosure = useCallback(
    async (previousStage: Lead["stageBlock"]) => {
      if (!canClosedLeadHeader) {
        notifyError(
          "Sales closure is not available for Admin or Sales Admin. Use a sales role to complete closure.",
        );
        return;
      }
      const payload: PendingSalesClosureState = {
        leadId,
        leadType,
        previousStage,
      };
      window.sessionStorage.setItem(SALES_CLOSURE_PENDING_KEY, JSON.stringify(payload));
      const url = await buildStrictSalesClosureUrl();
      console.info("[sales-closure] redirect URL:", url);
      console.info(
        "[sales-closure] redirect params:",
        Object.fromEntries(new URL(url).searchParams.entries()),
      );
      window.open(url, "_blank");
      // Optionally listen for when the user returns to this tab to refresh the lead
      window.addEventListener(
        "focus",
        () => {
          console.info("[sales-closure] user returned to CRM, refreshing lead...");
        },
        { once: true }
      );
    },
    [buildStrictSalesClosureUrl, canClosedLeadHeader, leadId, leadType, notifyError],
  );

  const openStrictSalesClosureNewTab = useCallback(async () => {
    if (!canClosedLeadHeader) {
      notifyError("Sales closure is not available for your role.");
      return;
    }
    try {
      setSalesClosureLoading(true);
      const url = await buildStrictSalesClosureUrl();
      window.open(url, "_blank");
    } catch (err) {
      console.error(err);
      notifyError("Failed to fetch latest lead data for Sales Closure.");
    } finally {
      setSalesClosureLoading(false);
    }
  }, [buildStrictSalesClosureUrl, canClosedLeadHeader, notifyError]);

  useEffect(() => {
    if (!validLeadType || loading || closureReturnHandled) return;
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const returned = params.get("salesClosureReturned") === "1";
    if (!returned) return;
    setClosureReturnHandled(true);

    const completedRaw = (params.get("salesClosureCompleted") ?? "").toLowerCase();
    const completed =
      completedRaw === "1" || completedRaw === "true" || completedRaw === "yes";
    const pendingRaw = window.sessionStorage.getItem(SALES_CLOSURE_PENDING_KEY);
    const clearReturnParams = () => {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("salesClosureReturned");
      cleanUrl.searchParams.delete("salesClosureCompleted");
      window.history.replaceState({}, "", cleanUrl.toString());
    };
    if (!pendingRaw) {
      clearReturnParams();
      return;
    }

    let pending: PendingSalesClosureState | null = null;
    try {
      pending = JSON.parse(pendingRaw) as PendingSalesClosureState;
    } catch {
      window.sessionStorage.removeItem(SALES_CLOSURE_PENDING_KEY);
      clearReturnParams();
      return;
    }
    if (!pending || pending.leadId !== leadId || pending.leadType !== leadType) {
      clearReturnParams();
      return;
    }

    if (completed) {
      window.sessionStorage.removeItem(SALES_CLOSURE_PENDING_KEY);
      notifySuccess("Sales Closure completed. Lead remains in Booking Done.");
      clearReturnParams();
      return;
    }

    const previousStage = pending.previousStage;
    if (!previousStage) {
      window.sessionStorage.removeItem(SALES_CLOSURE_PENDING_KEY);
      notifyError("Lead moved back because Sales Closure is pending.");
      clearReturnParams();
      return;
    }

    const lt = leadTypeParam as CrmLeadType;
    const revertedLead: Lead = {
      ...lead,
      stageBlock: previousStage,
      status: previousStage.milestoneSubStage?.trim() || lead.status,
    };
    const revertBody = mergeLeadIntoDetail(baseDetail, revertedLead);
    void putLeadDetail(lt, leadId, revertBody)
      .then((updated) => {
        const stickyQuote = pickPersistedQuoteLink(updated, lead);
        const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
        setBaseDetail(stickyDetail);
        setLead((prev) => ({
          ...detailJsonToLead(stickyDetail, lt),
          id: leadId,
          activities: prev.activities,
          bookingType: prev.bookingType,
          salesManagerName: prev.salesManagerName,
          quoteLink: stickyQuote || prev.quoteLink || "",
        }));
        notifyError("Lead moved back because Sales Closure is pending.");
      })
      .catch(() => {
        notifyError("Please complete Sales Closure form to keep this lead in Booking Done.");
      })
      .finally(() => {
        window.sessionStorage.removeItem(SALES_CLOSURE_PENDING_KEY);
        clearReturnParams();
      });
  }, [
    baseDetail,
    closureReturnHandled,
    lead,
    leadId,
    leadType,
    leadTypeParam,
    loading,
    notifyError,
    notifySuccess,
    validLeadType,
  ]);

  const refreshActivities = useCallback(async () => {
    if (!validLeadType) return;
    const lt = leadTypeParam as CrmLeadType;
    try {
      const actJson = await getLeadActivities(lt, leadId);
      setLead((prev) => ({
        ...prev,
        activities: mapLeadActivitiesJson(actJson, lt, leadId),
      }));
    } catch {
      /* ignore */
    }
  }, [leadId, leadTypeParam, validLeadType]);

  useEffect(() => {
    const onDealEdited = (event: Event) => {
      const detail = (event as CustomEvent<BookingTokenDealEditedDetail>).detail;
      if (detail?.leadType !== leadTypeParam || String(detail?.leadId) !== String(leadId)) return;
      void refreshActivities();
    };
    window.addEventListener(BOOKING_TOKEN_DEAL_EDITED_EVENT, onDealEdited);
    return () => window.removeEventListener(BOOKING_TOKEN_DEAL_EDITED_EVENT, onDealEdited);
  }, [leadId, leadTypeParam, refreshActivities]);

  const refreshLeadAfterSalesClosure = useCallback(() => {
    notifyInfo("Refreshing latest lead updates...");
    void load();
    void refreshActivities();
  }, [load, notifyInfo, refreshActivities]);

  const maybeOpenSalesClosureAfterWon = useCallback(
    (statusCandidates: unknown[]) => {
      if (typeof window === "undefined") return;
      maybeOpenSalesClosureOnWon({
        statusCandidates,
        currentUser: salesClosureAuthUser,
        openUrl: buildSalesClosureUrl({
          leadTypeLabel: crmLeadTypeToApiLabel(leadType),
          returnUrl: window.location.href,
          lead,
          authUser: salesClosureAuthUser,
        }),
        onReturnRefresh: refreshLeadAfterSalesClosure,
      });
    },
    [
      lead,
      leadId,
      leadType,
      refreshLeadAfterSalesClosure,
      salesClosureAuthUser,
    ],
  );

  const handleSave = useCallback(async () => {
    if (!validLeadType) return;
    if (!leadId.trim()) {
      setSaveError("Lead ID is required.");
      return;
    }
    if (!lead.stageBlock?.milestoneStage?.trim()) {
      setSaveError("Please select a milestone stage.");
      return;
    }
    if (!lead.stageBlock?.milestoneStageCategory?.trim()) {
      setSaveError("Please select a milestone category.");
      return;
    }
    if (!lead.stageBlock?.milestoneSubStage?.trim()) {
      setSaveError("Please select a milestone sub-stage.");
      return;
    }
    const bookingAmountCandidate = readNumberValue(
      baseDetail.bookingAmount ?? baseDetail.booking_value,
    );
    if (bookingAmountCandidate !== null && bookingAmountCandidate <= 0) {
      setSaveError("Booking amount must be greater than 0.");
      return;
    }

    const previousLead = lead;
    if (isClosedWonBookingDone(previousLead.stageBlock)) {
      if (!canClosedLeadHeader) {
        notifyError(
          "Sales closure is not available for Admin or Sales Admin accounts.",
        );
        return;
      }
      notifyError("Please complete Sales Closure form to keep this lead in Booking Done.");
      void redirectToStrictSalesClosure(previousLead.stageBlock);
      return;
    }
    const lt = leadTypeParam as CrmLeadType;
    setSaving(true);
    setSaveError(null);
    try {
      let body = mergeLeadIntoDetail(baseDetail, lead);
      body = stripUnauthorizedLeadIdentityFromPutBody(
        body,
        baseDetail,
        identityWriteAccess,
      );
      // WhatsApp one-time name flow: don't commit name on general save unless
      // this viewer has privileged identity edit (SA / Admin / Super Admin / SM team).
      if (
        !identityWriteAccess.name &&
        shouldShowWhatsappPresalesNameHint({
          leadType: lt,
          leadId,
          leadSource: previousLead.leadSource,
          phone: previousLead.phone,
          handedOffToSales:
            isLeadHandedOffToSales(previousLead) ||
            isLeadHandedOffToSales(verifyLeadRecord),
          viewerRoleKey,
          nameLockedFromServer: whatsappNameLockedFromServer,
          nameHasValue: Boolean((previousLead.name ?? "").trim()),
        })
      ) {
        body = applyCustomerNameToDetail(
          body,
          pickCustomerNameFromDetail(baseDetail),
        );
      }
      const updated = await putLeadDetail(lt, leadId, body);
      const stickyQuote = pickPersistedQuoteLink(updated, lead);
      const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
      setBaseDetail(stickyDetail);
      const mapped = detailJsonToLead(stickyDetail, lt);
      setLead((prev) => ({
        ...mapped,
        id: leadId,
        activities: prev.activities,
        bookingType: mapped.bookingType || lead.bookingType || prev.bookingType,
        salesManagerName:
          mapped.salesManagerName || lead.salesManagerName || prev.salesManagerName,
        quoteLink: mapped.quoteLink?.trim() || prev.quoteLink || "",
      }));
      maybeOpenSalesClosureAfterWon([
        lead.status,
        lead.stageBlock?.milestoneStage,
        lead.stageBlock?.milestoneSubStage,
        body.status,
        (body.stageBlock as Record<string, unknown> | undefined)?.milestoneStage,
        (body.stageBlock as Record<string, unknown> | undefined)?.milestoneSubStage,
        updated.status,
        updated.milestoneStage,
        updated.milestoneSubStage,
      ]);
    } catch (e) {
      setLead(previousLead);
      setSaveError(mapMilestoneValidationError(e));
    } finally {
      setSaving(false);
    }
  }, [
    baseDetail,
    lead,
    leadId,
    leadTypeParam,
    maybeOpenSalesClosureAfterWon,
    canClosedLeadHeader,
    notifyError,
    redirectToStrictSalesClosure,
    validLeadType,
    verifyLeadRecord,
    viewerRoleKey,
    identityWriteAccess,
    whatsappNameLockedFromServer,
  ]);

  const handleSaveContactDetails = useCallback(async () => {
    if (!validLeadType) return;
    if (!identityWriteAccess.email && !identityWriteAccess.phone && !identityWriteAccess.name) {
      throw new Error("You cannot edit contact details on this lead.");
    }
    const lt = leadTypeParam as CrmLeadType;
    const previousLead = lead;
    setSavingSecondBox(true);
    setSecondBoxError(null);
    try {
      let body = mergeLeadIntoDetail(baseDetail, lead);
      body = stripUnauthorizedLeadIdentityFromPutBody(
        body,
        baseDetail,
        identityWriteAccess,
      );
      if (
        !identityWriteAccess.name &&
        shouldShowWhatsappPresalesNameHint({
          leadType: lt,
          leadId,
          leadSource: previousLead.leadSource,
          phone: previousLead.phone,
          handedOffToSales:
            isLeadHandedOffToSales(previousLead) ||
            isLeadHandedOffToSales(verifyLeadRecord),
          viewerRoleKey,
          nameLockedFromServer: whatsappNameLockedFromServer,
          nameHasValue: Boolean((previousLead.name ?? "").trim()),
        })
      ) {
        body = applyCustomerNameToDetail(
          body,
          pickCustomerNameFromDetail(baseDetail),
        );
      }
      const updated = await putLeadDetail(lt, leadId, body);
      const stickyQuote = pickPersistedQuoteLink(updated, lead);
      const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
      setBaseDetail(stickyDetail);
      const mapped = detailJsonToLead(stickyDetail, lt);
      setLead((prev) => ({
        ...mapped,
        id: leadId,
        activities: prev.activities,
        bookingType: mapped.bookingType || lead.bookingType || prev.bookingType,
        salesManagerName:
          mapped.salesManagerName || lead.salesManagerName || prev.salesManagerName,
        quoteLink: mapped.quoteLink?.trim() || prev.quoteLink || "",
      }));
      notifySuccess("Contact details saved.");
      maybeOpenSalesClosureAfterWon([
        lead.status,
        lead.stageBlock?.milestoneStage,
        lead.stageBlock?.milestoneSubStage,
        body.status,
        (body.stageBlock as Record<string, unknown> | undefined)?.milestoneStage,
        (body.stageBlock as Record<string, unknown> | undefined)?.milestoneSubStage,
        updated.status,
        updated.milestoneStage,
        updated.milestoneSubStage,
      ]);
    } catch (e) {
      setSecondBoxError(e instanceof Error ? e.message : "Save failed");
      throw e;
    } finally {
      setSavingSecondBox(false);
    }
  }, [
    baseDetail,
    lead,
    leadId,
    leadTypeParam,
    maybeOpenSalesClosureAfterWon,
    validLeadType,
    notifySuccess,
    verifyLeadRecord,
    viewerRoleKey,
    identityWriteAccess,
    whatsappNameLockedFromServer,
  ]);

  const persistLeadDetailFields = useCallback(
    async (
      successMessage: string,
      leadOverride?: Lead,
      options?: { silent?: boolean },
    ) => {
      if (!validLeadType) return;
      const lt = leadTypeParam as CrmLeadType;
      const leadToSave = leadOverride ?? lead;
      setSavingSecondBox(true);
      setSecondBoxError(null);
      try {
        const body = mergeLeadIntoDetail(baseDetail, leadToSave);
        const updated = await putLeadDetail(lt, leadId, body);
        const stickyQuote = pickPersistedQuoteLink(updated, leadToSave);
        const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
        setBaseDetail(stickyDetail);
        let mapped = detailJsonToLead(stickyDetail, lt);
        mapped = await hydratePropertyNameFromConfigurationScope(mapped, lt, leadId, stickyDetail);
        setLead((prev) => {
          const mergedLead = preserveLeadStickyFields(prev, {
            ...mapped,
            id: leadId,
            activities: prev.activities,
            budget: mapped.budget || leadToSave.budget || prev.budget,
            propertyNotes: mapped.propertyNotes || leadToSave.propertyNotes || prev.propertyNotes,
            configuration: mapped.configuration || leadToSave.configuration || prev.configuration,
            propertyLocation:
              mapped.propertyLocation || leadToSave.propertyLocation || prev.propertyLocation,
            language: mapped.language || leadToSave.language || prev.language,
            bookingType: mapped.bookingType || leadToSave.bookingType || prev.bookingType,
            salesManagerName:
              mapped.salesManagerName || leadToSave.salesManagerName || prev.salesManagerName,
            designerName: mapped.designerName || leadToSave.designerName,
            meetingType: mapped.meetingType || leadToSave.meetingType || prev.meetingType,
            quoteLink: mapped.quoteLink?.trim() || prev.quoteLink || "",
          });
          return mergedLead;
        });
        void syncPropertyNameToConfigurationScope(
          leadToSave.propertyLocation ?? mapped.propertyLocation ?? "",
          lt,
          leadId,
        ).catch(() => undefined);
        if (!options?.silent && successMessage.trim()) {
          notifySuccess(successMessage);
        }
        maybeOpenSalesClosureAfterWon([
          leadToSave.status,
          leadToSave.stageBlock?.milestoneStage,
          leadToSave.stageBlock?.milestoneSubStage,
          body.status,
          (body.stageBlock as Record<string, unknown> | undefined)?.milestoneStage,
          (body.stageBlock as Record<string, unknown> | undefined)?.milestoneSubStage,
          updated.status,
          updated.milestoneStage,
          updated.milestoneSubStage,
        ]);
      } catch (e) {
        const message = e instanceof Error ? e.message : "Save failed";
        setSecondBoxError(message);
        throw new Error(message);
      } finally {
        setSavingSecondBox(false);
      }
    },
    [
      baseDetail,
      lead,
      leadId,
      leadTypeParam,
      maybeOpenSalesClosureAfterWon,
      validLeadType,
      notifySuccess,
    ],
  );

  const handleSaveSecondBox = useCallback(async () => {
    try {
      await persistLeadDetailFields("Additional info saved.");
    } catch {
      // LeadInfoTab keeps edit mode open; error is stored on secondBoxError.
    }
  }, [persistLeadDetailFields]);

  const handleLeadContactSave = useCallback(
    async (patch: Partial<Lead>, options?: { silent?: boolean }) => {
      if (!validLeadType) return;
      if (
        !identityWriteAccess.email &&
        !identityWriteAccess.phone &&
        !identityWriteAccess.name
      ) {
        throw new Error("You cannot edit name or contact on this lead.");
      }
      const lt = leadTypeParam as CrmLeadType;
      const mergedLead = { ...lead, ...patch };
      setLead((prev) => ({ ...prev, ...patch }));
      setSavingSecondBox(true);
      setSecondBoxError(null);
      try {
        let body = mergeLeadIntoDetail(baseDetail, mergedLead);
        body = stripUnauthorizedLeadIdentityFromPutBody(
          body,
          baseDetail,
          identityWriteAccess,
        );
        const updated = await putLeadDetail(lt, leadId, body);
        const stickyQuote = pickPersistedQuoteLink(updated, mergedLead);
        const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
        setBaseDetail(stickyDetail);
        const mapped = detailJsonToLead(stickyDetail, lt);
        setLead((prev) =>
          preserveLeadStickyFields(prev, {
            ...mapped,
            id: leadId,
            activities: prev.activities,
            bookingType: mapped.bookingType || prev.bookingType,
            salesManagerName: mapped.salesManagerName || prev.salesManagerName,
            quoteLink: mapped.quoteLink?.trim() || prev.quoteLink || "",
          }),
        );
        if (!options?.silent) {
          notifySuccess("Contact details saved.");
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : "Save failed";
        setSecondBoxError(message);
        throw new Error(message);
      } finally {
        setSavingSecondBox(false);
      }
    },
    [
      baseDetail,
      identityWriteAccess,
      lead,
      leadId,
      leadTypeParam,
      notifySuccess,
      validLeadType,
    ],
  );

  const handleConnectionPhaseSave = useCallback(
    async (draft?: DiscoveryPhaseSaveDraft, options?: { silent?: boolean }) => {
      const saveLead = draft ? { ...lead, ...draft } : lead;
      if (draft) {
        setLead((prev) => ({ ...prev, ...draft }));
      }
      await persistLeadDetailFields(
        options?.silent ? "" : "Discovery phase saved.",
        saveLead,
        { silent: options?.silent },
      );
      if (!validLeadType) return;
      const lt = leadTypeParam as CrmLeadType;
      const propertyLocation = saveLead.propertyLocation ?? "";
      try {
        await syncPropertyNameToConfigurationScope(propertyLocation, lt, leadId);
      } catch (e) {
        const message =
          e instanceof Error ? e.message : "Property name could not sync to Configuration Scope.";
        notifyError(message);
        throw new Error(message);
      }

      // Keep Design Module View data fresh when Discovery/Connection fields change
      void syncCrmLeadToDesignModule({
        leadType: lt,
        leadId,
        lead: saveLead,
        baseDetail,
        designerName: saveLead.designerName,
        schedule: saveLead.meetingDate?.trim()
          ? {
              appointmentDate: saveLead.meetingDate.trim(),
              scheduleTimezone: "Asia/Kolkata",
            }
          : undefined,
      }).catch((e) => {
        console.error("Design Module upsert after Discovery/Connection save failed:", e);
      });
    },
    [
      baseDetail,
      lead,
      leadId,
      leadTypeParam,
      notifyError,
      persistLeadDetailFields,
      validLeadType,
    ],
  );

  const handleSendQuote = useCallback(async () => {
    if (!validLeadType) return;
    const lt = leadTypeParam as CrmLeadType;
    let link = lead.quoteLink?.trim() ?? "";
    if (!link) {
      try {
        const res = await resolveNewCrmQuoteInternalLink({
          routeLeadId: leadId,
          leadBusinessId: lead.leadId,
          externalReferenceId: lead.externalReferenceId,
          leadType: lt,
          baseDetail,
        });
        link =
          extractCustomerQuoteLink(res) ||
          extractInternalQuoteLink(res) ||
          (res.internalQuoteUrl ?? "").trim() ||
          (res.customerQuoteUrl ?? "").trim();
        if (link) {
          patchLead({ quoteLink: link });
          setBaseDetail((prev) => ({
            ...prev,
            quoteLink: link,
            quoteURL: link,
            proposalLink: link,
          }));
        }
      } catch {
        // ignore fetch-link error and keep user-facing validation below
      }
    }
    if (!link) {
      notifyError(
        "Quote link is not available yet. Generate or Share to CRM from Design Module, then reopen this lead.",
      );
      return;
    }
    if (!lead.email?.trim()) {
      notifyError("Lead email is required to send a quote.");
      return;
    }
    setQuoteSending(true);
    try {
      const quoteId =
        lead.quoteId?.trim() ||
        extractQuoteIdFromUrl(link) ||
        "";

      let quoteVersionNumber: number | undefined;
      let quotedAmount: number | undefined;
      try {
        const detailPayload = leadToQuoteDetailPayload(
          { ...lead, quoteLink: link },
          leadId,
        );
        const { options } = await fetchQuoteOptionsForLeadDetail(detailPayload, leadId);
        const match =
          options.find(
            (option) =>
              (quoteId && (option.quoteId === quoteId || option.id === quoteId)) ||
              (link &&
                option.customerQuoteUrl?.trim() === link.trim()),
          ) ?? pickLatestQuoteOption(options);
        if (match?.version != null && match.version > 0) {
          quoteVersionNumber = match.version;
        }
        const amount = resolveQuoteAmount(match?.amount);
        if (amount != null) quotedAmount = amount;
      } catch {
        // Hub still records send without version metadata.
      }

      // POST /v1/quote/send — Hub updates quote_sent_info only when leadId + leadType are set.
      const formData = new FormData();
      formData.append("leadId", String(leadId));
      formData.append("leadType", String(leadTypeParam));
      formData.append("toEmail", lead.email.trim());
      formData.append("quoteLink", link);
      formData.append("subject", quoteSubject.trim() || "Your Hub Interior Quote");
      formData.append("body", quoteBody.trim() || "Please find your quote in the link below.");
      if (quoteId) formData.append("quoteId", quoteId);
      if (quoteVersionNumber != null) {
        formData.append("quoteVersionNumber", String(quoteVersionNumber));
      }
      if (quotedAmount != null) {
        formData.append("quotedAmount", String(quotedAmount));
      }

      await postQuoteSend(formData);
      notifySuccess("Quote sent.");

      // Reconcile from Hub (quoteSentCount / quoteSentInfo / timeline QUOTE_SENT_TO_CUSTOMER).
      try {
        const refreshed = await getLeadDetail(lt, leadId);
        setBaseDetail(withStickyQuoteInDetail(refreshed, link));
        const refreshedLead = detailJsonToLead(refreshed, lt);
        setLead((prev) => ({
          ...refreshedLead,
          id: leadId,
          quoteLink: link,
          activities: prev.activities,
          bookingType: prev.bookingType,
          salesManagerName: prev.salesManagerName,
        }));
      } catch {
        // Do not bump quoteSentCount locally — Hub owns send count (2 sends = same lead, count 2 on detail only).
        patchLead({
          quoteSentToCustomer: true,
        });
        setBaseDetail((prev) => ({
          ...prev,
          quoteSentToCustomer: true,
        }));
      }

      await refreshActivities().catch(() => undefined);
      setQuoteCelebrateLine(pickRandomQuoteSentMotivateLine());
      setQuoteCelebrateOpen(true);
      dispatchCrmLeadsInvalidate();
    } catch (e) {
      notifyError(
        e instanceof Error
          ? toFriendlyQuoteErrorMessage(e.message, "Unable to send quote right now. Please try again.")
          : "Unable to send quote right now. Please try again.",
      );
    } finally {
      setQuoteSending(false);
    }
  }, [
    baseDetail,
    lead,
    lead.email,
    lead.externalReferenceId,
    lead.leadId,
    lead.quoteId,
    lead.quoteLink,
    lead.quoteSentAt,
    lead.quoteSentCount,
    leadId,
    leadTypeParam,
    notifyError,
    notifySuccess,
    patchLead,
    quoteBody,
    quoteSubject,
    refreshActivities,
    validLeadType,
  ]);

  const persistQuoteLinkOnly = useCallback(
    async (nextQuoteLink: string) => {
      if (!validLeadType) return;
      const link = toCustomerQuoteLink(nextQuoteLink);
      if (!link) throw new Error("Quote link is empty.");
      if (!baseDetail || Object.keys(baseDetail).length === 0) {
        throw new Error("Lead details are still loading.");
      }
      const lt = leadTypeParam as CrmLeadType;
      setQuoteLinkPersisting(true);
      setQuoteLinkPersistError("");
      try {
        // Full merged body (same as other saves) so Hub never sees a bare partial PUT from this path.
        const body = mergeLeadIntoDetail(baseDetail, { ...lead, quoteLink: link });
        body.quoteLink = link;
        const updated = await putLeadDetail(lt, leadId, body);
        const stickyDetail = withStickyQuoteInDetail(updated, link);
        setBaseDetail(stickyDetail);
        setLead((prev) => ({
          ...detailJsonToLead(stickyDetail, lt),
          id: leadId,
          activities: prev.activities,
          bookingType: prev.bookingType,
          salesManagerName: prev.salesManagerName,
          quoteLink: link,
        }));
      } catch (e) {
        const msg =
          e instanceof Error
            ? e.message
            : "Quote generated, but quote link auto-save failed.";
        setQuoteLinkPersistError(msg);
        throw e instanceof Error
          ? e
          : new Error("Quote generated, but quote link auto-save failed.");
      } finally {
        setQuoteLinkPersisting(false);
      }
    },
    [baseDetail, lead, leadId, leadTypeParam, validLeadType],
  );

  const handleRetryQuoteLinkSave = useCallback(async () => {
    const link = lead.quoteLink?.trim() ?? "";
    if (!link) {
      notifyError("No generated quote link to save.");
      return;
    }
    try {
      await persistQuoteLinkOnly(link);
      notifySuccess("Quote link saved successfully.");
    } catch (e) {
      notifyError(
        e instanceof Error
          ? `Quote sent, but quote link auto-save failed (${e.message})`
          : "Quote sent, but quote link auto-save failed.",
      );
    }
  }, [lead.quoteLink, notifyError, notifySuccess, persistQuoteLinkOnly]);

  const handleGetQuote = useCallback(
    async (options?: { silent?: boolean; openInternal?: boolean }) => {
      const silent = options?.silent === true;
      const openInternal = options?.openInternal === true;
      if (!validLeadType) return;
      const candidatesOk =
        Boolean(lead.leadId?.trim()) ||
        Boolean(lead.externalReferenceId?.trim()) ||
        Boolean(leadId.trim());
      if (!candidatesOk) {
        if (!silent) notifyError("Lead ID is required to fetch quote.");
        return;
      }
      setQuoteFetching(true);
      setQuoteLinkPersistError("");
      try {
        const res = await resolveNewCrmQuoteInternalLink({
          routeLeadId: leadId,
          leadBusinessId: lead.leadId,
          externalReferenceId: lead.externalReferenceId,
          leadType: leadTypeParam,
          baseDetail,
        });
        const customerLink = toCustomerQuoteLink(
          extractCustomerQuoteLink(res) || extractInternalQuoteLink(res),
        );
        const internalLink =
          extractInternalQuoteLink(res) ||
          resolveDesignDiscountQuoteUrl({
            quoteLink: customerLink,
            hubLeadId: lead.leadId?.trim() || leadId,
          });
        if (!customerLink) {
          if (!silent) notifyError(QUOTE_NOT_READY_USER_MESSAGE);
          return;
        }
        patchLead({ quoteLink: customerLink });
        setBaseDetail((prev) => ({
          ...prev,
          quoteLink: customerLink,
          quoteURL: customerLink,
          proposalLink: customerLink,
        }));
        try {
          await persistQuoteLinkOnly(customerLink);
          if (!silent) notifySuccess("Quote generated and saved successfully.");
        } catch (e) {
          notifyError(
            e instanceof Error
              ? toFriendlyQuoteErrorMessage(
                  e.message,
                  "Quote was found, but saving the quote link failed. Please retry.",
                )
              : "Quote was found, but saving the quote link failed. Please retry.",
          );
        }
        if (openInternal && internalLink && typeof window !== "undefined") {
          window.open(internalLink, "_blank", "noopener,noreferrer");
        }
      } catch (e) {
        if (!silent) {
          notifyError(
            e instanceof Error
              ? toFriendlyQuoteErrorMessage(e.message, QUOTE_NOT_READY_USER_MESSAGE)
              : QUOTE_NOT_READY_USER_MESSAGE,
          );
        }
      } finally {
        setQuoteFetching(false);
      }
    },
    [
      baseDetail,
      lead.externalReferenceId,
      lead.leadId,
      leadId,
      leadTypeParam,
      notifyError,
      notifySuccess,
      patchLead,
      persistQuoteLinkOnly,
      validLeadType,
    ],
  );

  /**
   * After Design "Share to CRM":
   * - Design pushes quote via CRM callback (no polling)
   * - CRM pulls once on open, and once when the tab becomes visible again
   *   (switch back from Design → quote appears without reload / heavy polling)
   */
  const handleGetQuoteRef = useRef(handleGetQuote);
  handleGetQuoteRef.current = handleGetQuote;

  const leadDetailReady = Object.keys(baseDetail).length > 0;

  useEffect(() => {
    if (!validLeadType || loading || !leadDetailReady) return;
    if (lead.quoteLink?.trim()) return;

    let cancelled = false;
    let inFlight = false;
    const pull = () => {
      if (cancelled || inFlight || lead.quoteLink?.trim()) return;
      inFlight = true;
      void handleGetQuoteRef.current({ silent: true, openInternal: false }).finally(() => {
        inFlight = false;
      });
    };

    pull();
    const onVisible = () => {
      if (document.visibilityState === "visible") pull();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [leadDetailReady, loading, lead.quoteLink, lead.leadId, lead.externalReferenceId, leadId, leadTypeParam, validLeadType]);

  /** If an old internal/discount URL was saved as quoteLink, rewrite it to the customer link. */
  useEffect(() => {
    if (!validLeadType || quoteFetching || quoteLinkPersisting) return;
    const raw = lead.quoteLink?.trim() ?? "";
    if (!raw || !isInternalDesignQuoteUrl(raw)) return;
    const customer = toCustomerQuoteLink(raw);
    if (!customer || customer === raw) return;
    patchLead({ quoteLink: customer });
    setBaseDetail((prev) => ({
      ...prev,
      quoteLink: customer,
      quoteURL: customer,
      proposalLink: customer,
    }));
    void persistQuoteLinkOnly(customer).catch(() => {
      /* keep patched UI; retry available from quote desk */
    });
  }, [
    lead.quoteLink,
    patchLead,
    persistQuoteLinkOnly,
    quoteFetching,
    quoteLinkPersisting,
    validLeadType,
  ]);

  const handleStageRollback = useCallback(async () => {
    if (!validLeadType || !isSuperAdmin) return;
    const toMilestoneStage = rollbackStage.trim();
    const isFreshLeadTarget = isFreshLeadMilestonePosition(
      toMilestoneStage,
      "",
      "",
    );
    // Fresh Lead has no category/sub-stage in the pipeline — persist empty like Complete Task.
    const toMilestoneStageCategory = isFreshLeadTarget
      ? ""
      : rollbackCategory.trim();
    const toMilestoneSubStage = isFreshLeadTarget
      ? ""
      : rollbackSubStage.trim();
    const reason = rollbackReason.trim();
    const currentStage = lead.stageBlock?.milestoneStage?.trim() ?? "";
    const currentCategory =
      lead.stageBlock?.milestoneStageCategory?.trim() ?? "";
    const currentSubStage = lead.stageBlock?.milestoneSubStage?.trim() ?? "";

    if (!toMilestoneStage) {
      setRollbackError("Select a stage.");
      return;
    }
    if (
      !isFreshLeadTarget &&
      (!toMilestoneStageCategory || !toMilestoneSubStage)
    ) {
      setRollbackError("Select stage, category, and sub-stage.");
      return;
    }
    if (reason.length < 5) {
      setRollbackError("Reason is required (minimum 5 characters).");
      return;
    }
    if (
      currentStage === toMilestoneStage &&
      currentCategory === toMilestoneStageCategory &&
      currentSubStage === toMilestoneSubStage
    ) {
      setRollbackError(
        "Target milestone must be different from current milestone.",
      );
      return;
    }

    setRollbackBusy(true);
    setRollbackError("");
    try {
      await postStageRollback(leadTypeParam as CrmLeadType, leadId, {
        toMilestoneStage,
        toMilestoneStageCategory,
        toMilestoneSubStage,
        reason,
      });
      notifySuccess("Stage rollback completed.");
      setRollbackOpen(false);
      await load();
      await refreshActivities();
    } catch (e) {
      setRollbackError(
        e instanceof Error ? e.message : "Stage rollback failed.",
      );
    } finally {
      setRollbackBusy(false);
    }
  }, [
    isSuperAdmin,
    lead.stageBlock?.milestoneStage,
    lead.stageBlock?.milestoneStageCategory,
    lead.stageBlock?.milestoneSubStage,
    leadId,
    leadTypeParam,
    load,
    notifySuccess,
    refreshActivities,
    rollbackCategory,
    rollbackReason,
    rollbackStage,
    rollbackSubStage,
    validLeadType,
  ]);

  const handlePhoneCallLog = useCallback(async () => {
    if (!validLeadType) return;
    const lt = leadTypeParam as CrmLeadType;
    const phone = lead.phone?.trim();
    if (!phone) return;
    await postManualActivity(lt, leadId, "CALL", `Outbound call to ${phone}`);
    await refreshActivities();
  }, [lead.phone, leadId, leadTypeParam, refreshActivities, validLeadType]);

  const handleWhatsAppMessage = useCallback(async () => {
    if (!validLeadType) return;
    const lt = leadTypeParam as CrmLeadType;
    const phone = lead.phone?.trim();
    if (!phone || !openWhatsAppChat(phone)) return;
    await postManualActivity(lt, leadId, "WHATSAPP", `Opened WhatsApp chat with ${phone}`).catch(
      () => undefined,
    );
    await refreshActivities().catch(() => undefined);
  }, [lead.phone, leadId, leadTypeParam, refreshActivities, validLeadType]);

  const handleDesignQaLinkCopied = useCallback(
    async (link: string) => {
      if (!validLeadType) return;
      const lt = leadTypeParam as CrmLeadType;
      await postManualActivity(lt, leadId, "NOTE", `Design QA Link copied: ${link}`);
      await refreshActivities();
    },
    [leadId, leadTypeParam, refreshActivities, validLeadType],
  );

  const presalesHandedOff = useMemo(
    () => isPresalesHandedOffReadOnly(verifyLeadRecord, viewerRoleKey),
    [verifyLeadRecord, viewerRoleKey],
  );
  const inSalesPhase = useMemo(
    () => isLeadHandedOffToSales(lead) || isLeadHandedOffToSales(verifyLeadRecord),
    [lead, verifyLeadRecord],
  );
  const whatsappNameLockInput = useMemo(
    () => ({
      leadType: leadTypeParam,
      leadId,
      leadSource: lead.leadSource,
      phone: lead.phone,
      handedOffToSales: inSalesPhase,
      viewerRoleKey,
      nameLockedFromServer: whatsappNameLockedFromServer,
      nameHasValue: Boolean((lead.name ?? "").trim()),
    }),
    [
      inSalesPhase,
      lead.leadSource,
      lead.name,
      lead.phone,
      leadId,
      leadTypeParam,
      viewerRoleKey,
      whatsappNameLockTick,
      whatsappNameLockedFromServer,
    ],
  );
  const nameFieldLocked = useMemo(() => {
    // Privileged identity editors unlock name (gated in LeadInfoTab via ✎ Update).
    if (canEditLeadEmailPhone) return false;
    return resolveWhatsappPresalesNameLocked(whatsappNameLockInput);
  }, [canEditLeadEmailPhone, whatsappNameLockInput]);
  const showWhatsappPresalesNameHint = useMemo(
    () => shouldShowWhatsappPresalesNameHint(whatsappNameLockInput),
    [whatsappNameLockInput],
  );

  const handleWhatsappNameSave = useCallback(async () => {
    if (!validLeadType || !showWhatsappPresalesNameHint) return;
    const trimmed = (lead.name ?? "").trim();
    const validation = validateWhatsappCustomerNameForSave(
      trimmed,
      lead.phone,
      leadTypeParam,
      lead.leadSource,
    );
    if (!validation.ok) {
      notifyError(validation.message);
      return;
    }
    const lt = leadTypeParam as CrmLeadType;
    setWhatsappNameSaving(true);
    try {
      const body = applyCustomerNameToDetail(baseDetail, trimmed);
      const updated = await putLeadDetail(lt, leadId, body);
      const stickyQuote = pickPersistedQuoteLink(updated, lead);
      const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
      setBaseDetail(stickyDetail);
      const mapped = detailJsonToLead(stickyDetail, lt);
      markWhatsappPresalesNameUpdateBeenUsed(leadId, leadTypeParam, lead.leadSource);
      setWhatsappNameLockedFromServer(true);
      setWhatsappNameLockTick((t) => t + 1);
      setLead((prev) => ({
        ...mapped,
        id: leadId,
        activities: prev.activities,
        bookingType: mapped.bookingType || lead.bookingType || prev.bookingType,
        salesManagerName:
          mapped.salesManagerName || lead.salesManagerName || prev.salesManagerName,
        quoteLink: mapped.quoteLink?.trim() || prev.quoteLink || "",
      }));
      notifySuccess("Customer name saved.");
    } catch (e) {
      notifyError(e instanceof Error ? e.message : "Could not save name.");
    } finally {
      setWhatsappNameSaving(false);
    }
  }, [
    baseDetail,
    lead,
    leadId,
    leadTypeParam,
    notifyError,
    notifySuccess,
    showWhatsappPresalesNameHint,
    validLeadType,
  ]);

  /** After Configuration Scope finalize from a meeting gate, reopen Schedule Hub Meeting. */
  useEffect(() => {
    const onResumeMeeting = (event: Event) => {
      const detail = (event as CustomEvent<ResumeMeetingScheduleDetail>).detail;
      if (!detail?.leadId || detail.leadId !== leadId) return;
      if (detail.leadType && detail.leadType !== leadType) return;
      setResumeMeetingSchedule({
        meetingFeedback: detail.meetingFeedback,
      });
      setCompleteTaskVerifyFocus(false);
      setCompleteTaskOpen(true);
    };
    window.addEventListener(RESUME_MEETING_SCHEDULE_EVENT, onResumeMeeting);
    return () => window.removeEventListener(RESUME_MEETING_SCHEDULE_EVENT, onResumeMeeting);
  }, [leadId, leadType]);

  /** Apply BHK / property name / booking saved from Configuration Scope into lead UI state. */
  useEffect(() => {
    const onScopeUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ConfigurationScopeUpdatedDetail>).detail;
      if (!detail) return;
      if (detail.leadId && detail.leadId !== leadId) return;
      if (detail.leadType && detail.leadType !== leadType) return;
      setLead((prev) => {
        const next = { ...prev };
        if (detail.configuration?.trim()) {
          next.configuration = detail.configuration.trim();
        }
        if (detail.propertyName?.trim()) {
          next.propertyLocation = detail.propertyName.trim();
        }
        if (detail.bookingType?.trim()) {
          next.bookingType = detail.bookingType.trim();
        }
        if (detail.floorPlan?.trim()) next.floorPlan = detail.floorPlan.trim();
        if (detail.floorPlanPublicLink?.trim()) {
          next.floorPlanPublicLink = detail.floorPlanPublicLink.trim();
        }
        if (detail.floorPlanViewPath?.trim()) {
          next.floorPlanViewPath = detail.floorPlanViewPath.trim();
        }
        if (detail.floorPlanOpenPath?.trim()) {
          next.floorPlanOpenPath = detail.floorPlanOpenPath.trim();
        }
        return next;
      });
      if (detail.floorPlan?.trim() || detail.floorPlanPublicLink?.trim()) {
        setBaseDetail((prev) => ({
          ...prev,
          ...(detail.floorPlan?.trim()
            ? {
                floorPlan: detail.floorPlan.trim(),
                floorPlanS3Key: detail.floorPlan.trim(),
                floorPlanUrl: detail.floorPlan.trim(),
              }
            : {}),
          ...(detail.floorPlanPublicLink?.trim()
            ? {
                floorPlanPublicLink: detail.floorPlanPublicLink.trim(),
                publicUrl: detail.floorPlanPublicLink.trim(),
              }
            : {}),
        }));
      }
    };
    window.addEventListener(CONFIGURATION_SCOPE_UPDATED_EVENT, onScopeUpdated);
    return () => window.removeEventListener(CONFIGURATION_SCOPE_UPDATED_EVENT, onScopeUpdated);
  }, [leadId, leadType]);

  /** Presales pipeline Complete Task (full catalog) for presales roles and admin viewers on unverified presales leads. */
  const usePresalesCompleteTask = useMemo(
    () =>
      !inSalesPhase &&
      (isPresalesRole(viewerRoleKey) || canViewBothMilestonePipelines(viewerRoleKey)),
    [inSalesPhase, viewerRoleKey],
  );

  useEffect(() => {
    if (!completeTaskOpen || !usePresalesCompleteTask || !canVerifyCurrentLead) return;
    let cancelled = false;
    const token =
      typeof window !== "undefined"
        ? (window.localStorage.getItem(CRM_TOKEN_STORAGE_KEY) ?? "")
        : "";
    if (!token.trim()) {
      setSalesExecutiveOptions([]);
      setSalesExecutivesError("You don't have access to this resource.");
      return;
    }
    setSalesExecutivesLoading(true);
    setSalesExecutivesError(null);
    void fetchSalesExecutivesForPicker(token)
      .then((list) => {
        if (!cancelled) {
          setSalesExecutiveOptions(list);
          setSalesExecutivesError(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setSalesExecutiveOptions([]);
          const msg = e instanceof Error ? e.message : "";
          if (msg.includes("SALES_EXEC_FETCH_FAILED:403")) {
            setSalesExecutivesError("You don't have access to this resource.");
            console.warn("Sales executive picker permission denied (403).");
          } else {
            setSalesExecutivesError(
              "Could not load the list. You can still verify with pincode only.",
            );
          }
        }
      })
      .finally(() => {
        if (!cancelled) setSalesExecutivesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [completeTaskOpen, canVerifyCurrentLead, usePresalesCompleteTask]);

  const handlePresalesVerifyFromCompleteTask = useCallback(
    async (args: PresalesVerifyFromCompleteTaskPayload) => {
      if (!validLeadType) return;
      if (isCrmLeadVerified(verifyLeadRecord)) {
        throw new Error("This lead is already verified.");
      }
      const pincode = args.pincode.trim();
      if (!pincode) {
        throw new Error("Pincode is required to verify this lead.");
      }

      const payload: Record<string, unknown> = { pincode };
      if (args.salesExecutiveId && args.salesExecutiveId > 0) {
        payload.salesExecutiveId = args.salesExecutiveId;
      }

      const assignedToName =
        (args.salesExecutiveName ?? "").trim() ||
        (args.salesExecutiveId && args.salesExecutiveId > 0
          ? salesExecutiveLabel(
              salesExecutiveOptions.find((u) => u.id === args.salesExecutiveId) ?? {
                id: args.salesExecutiveId,
              },
            )
          : "");

      const verifiedByName =
        (salesClosureAuthUser ? getNameFromUser(salesClosureAuthUser) : "").trim() ||
        (typeof window !== "undefined"
          ? (window.localStorage.getItem(CRM_USER_NAME_STORAGE_KEY) ?? "").trim()
          : "") ||
        "Presales";

      const lt = leadTypeParam as CrmLeadType;
      const verifyResult = await postVerifyLead(lt, leadId, payload);
      const assignedFromHub =
        verifyResult &&
        typeof verifyResult === "object" &&
        typeof (verifyResult as { assignedTo?: unknown }).assignedTo === "string"
          ? String((verifyResult as { assignedTo: string }).assignedTo).trim()
          : "";
      const assignedDisplay = assignedToName || assignedFromHub;

      notifySuccess("Lead successfully handed off to sales team.");
      setLead((prev) => ({
        ...prev,
        verified: true,
        ...(assignedDisplay ? { assignee: assignedDisplay } : {}),
        stageBlock: {
          ...prev.stageBlock,
          presalesMilestoneStage: "Data Conversion",
          presalesMilestoneCategory: "Won",
          presalesMilestoneSubStage: "Assigned",
        },
      }));
      setBaseDetail((prev) =>
        mergePresalesMilestoneIntoDetail(prev, {
          presalesMilestoneStage: "Data Conversion",
          presalesMilestoneCategory: "Won",
          presalesMilestoneSubStage: "Assigned",
        }),
      );

      // Activity history: who verified (Presales) + whom assigned (Sales).
      await postLeadVerifiedActivity(lt, leadId, {
        verifiedBy: verifiedByName,
        assignedTo: assignedDisplay || undefined,
      }).catch(() => undefined);

      try {
        await saveNoteAndCompleteTaskAttachments(lt, leadId, {
          note: args.note,
          files: args.attachmentFiles,
        });
      } catch (e) {
        if (e instanceof CompleteTaskAttachmentUploadError) {
          notifyError(e.message);
        } else {
          throw e;
        }
      }
      await load();
      void refreshActivities();
    },
    [
      leadId,
      leadTypeParam,
      load,
      notifySuccess,
      refreshActivities,
      salesClosureAuthUser,
      salesExecutiveOptions,
      validLeadType,
      verifyLeadRecord,
    ],
  );

  const handlePresalesCompleteTaskApi = async (args: PresalesCompleteTaskApiPayload) => {
    if (!validLeadType) return;
    if (presalesHandedOff) {
      throw new Error(
        "This lead has been handed off to sales. No further updates allowed.",
      );
    }
    const lt = leadTypeParam as CrmLeadType;
    const isFreshData =
      args.presalesMilestoneStage.trim().toLowerCase() === "fresh data";
    const persistedCategory = isFreshData ? "" : args.presalesMilestoneCategory.trim();
    const persistedSubStage = isFreshData
      ? ""
      : (args.presalesMilestoneSubStage.trim() || args.feedback.trim());
    const isPresalesRenovationSave =
      persistedSubStage.trim().toUpperCase() === "RENOVATION";

    if (
      !isCrmLeadVerified(verifyLeadRecord) &&
      isPresalesVerifyHandoffSelection({
        stage: args.presalesMilestoneStage,
        category: persistedCategory,
        subStage: persistedSubStage,
        feedbackLabel: args.feedback,
      })
    ) {
      throw new Error(PRESALES_VERIFY_LEAD_REQUIRED_MESSAGE);
    }

    const noFollowUpNeeded =
      isLostCategory(persistedCategory) || isPresalesRenovationSave;
    const followUpDate = noFollowUpNeeded
      ? ""
      : (args.nextCallDateLocal.trim() || lead.followUpDate);

    const nextPresalesStage = {
      presalesMilestoneStage: args.presalesMilestoneStage.trim(),
      presalesMilestoneCategory: persistedCategory,
      presalesMilestoneSubStage: persistedSubStage,
    };

    const putFields = {
      followUpDate,
      lostReason: args.lostReason,
      budget:
        args.budget !== undefined
          ? resolveLeadPropertyGateField(args.budget, lead.budget)
          : undefined,
      propertyNotes:
        args.propertyNotes !== undefined
          ? resolveLeadPropertyGateField(args.propertyNotes, lead.propertyNotes)
          : undefined,
      configuration:
        args.configuration !== undefined
          ? resolveLeadPropertyGateField(args.configuration, lead.configuration)
          : undefined,
      bookingType:
        args.bookingType !== undefined
          ? resolveLeadPropertyGateField(args.bookingType, lead.bookingType)
          : undefined,
      possessionDate: args.possessionDate,
      clearFollowUp: noFollowUpNeeded,
      pincode: args.pincode?.trim() || undefined,
    };
    const body =
      lt === "whatsapplead" || lt === "walkinlead"
        ? buildMinimalPresalesMilestonePutBody(lt, nextPresalesStage, putFields)
        : buildPresalesCompleteTaskPutBody(baseDetail, lt, nextPresalesStage, putFields);

    let putResponse: Record<string, unknown>;
    try {
      putResponse = await putPresalesMilestoneDetail(lt, leadId, body);
    } catch (err) {
      if (isPresalesRenovationSave && isRenovationCapacityError(err)) {
        notifyError(NO_RENOVATION_CAPACITY_TOAST);
        throw new Error(NO_RENOVATION_CAPACITY_TOAST);
      }
      throw err;
    }

    let detailJson = presalesMilestonePersistedInDetail(putResponse, nextPresalesStage)
      ? putResponse
      : await getLeadDetail(lt, leadId);
    const hubPersisted = presalesMilestonePersistedInDetail(detailJson, nextPresalesStage);

    if (!hubPersisted && usesPresalesMilestoneClientOverlay(lt) && !isPresalesRenovationSave) {
      setStoredPresalesMilestone(lt, leadId, nextPresalesStage);
      detailJson = applyStoredPresalesMilestoneToDetail(detailJson, lt, leadId);
      notifySuccess("Milestone saved");
    } else if (!hubPersisted) {
      throw new Error(
        lt === "whatsapplead"
          ? isAdminRole(viewerRoleKey) || canViewBothMilestonePipelines(viewerRoleKey)
            ? "Milestone did not persist on Hub after save. Backend must apply presales milestone on WhatsappLead PUT for Admin/Super Admin (same as Add Lead) — confirm Hub deploy, then retry."
            : "Milestone did not persist on Hub after save. Confirm backend deploy and retry as the presales assignee."
          : "Milestone did not persist after save. Please retry or contact support.",
      );
    } else {
      clearStoredPresalesMilestone(lt, leadId);
      if (!isPresalesRenovationSave) notifySuccess("Saved");
      dispatchCrmLeadsInvalidate({
        leadTypes: [lt],
        reason: "presales-milestone",
      });
    }

    if (isPresalesRenovationSave) {
      // Full refresh — verified, renovation owner, sales Fresh Lead, handoff badges.
      clearStoredPresalesMilestone(lt, leadId);
      await load({ quiet: true });
      let activityHintsNoCapacity = false;
      try {
        const actJson = await getLeadActivities(lt, leadId);
        const activities = mapLeadActivitiesJson(actJson, lt, leadId);
        activityHintsNoCapacity = activitiesMentionNoRenovationCapacity(activities);
        setLead((prev) => ({ ...prev, activities }));
      } catch {
        /* ignore activity fetch */
      }
      const refreshed = detailJsonToLead(
        await getLeadDetail(lt, leadId).catch(() => detailJson),
        lt,
      );
      const toast = resolveRenovationAssignToast({
        renovationAssigned: Boolean(
          refreshed.stageBlock?.hubRenovationAssigned ??
            refreshed.stageBlock?.renovationAssigned,
        ),
        assignee: refreshed.assignee,
        renovationSalesExecutive: refreshed.stageBlock?.renovationSalesExecutive,
        renovationSalesManager: refreshed.stageBlock?.renovationSalesManager,
        activityHintsNoCapacity,
      });
      if (toast.kind === "success") notifySuccess(toast.message);
      else notifyError(toast.message);
      dispatchCrmLeadsInvalidate({
        leadTypes: [lt],
        reason: "presales-milestone",
      });
      try {
        await saveNoteAndCompleteTaskAttachments(lt, leadId, {
          note: args.note,
          files: args.attachmentFiles,
          feedbackLabel: args.feedback,
          presalesMilestoneStage: args.presalesMilestoneStage,
          presalesMilestoneCategory: persistedCategory,
          presalesMilestoneSubStage: persistedSubStage,
        });
      } catch (e) {
        if (e instanceof CompleteTaskAttachmentUploadError) {
          notifyError(e.message);
        } else {
          throw e;
        }
      }
      void refreshActivities();
      return;
    }

    setBaseDetail(detailJson);
    const mapped = detailJsonToLead(detailJson, lt);
    setLead((prev) => ({
      ...mapped,
      id: leadId,
      activities: prev.activities,
      followUpDate: mapped.followUpDate || followUpDate || prev.followUpDate,
      lostReason: mapped.lostReason || args.lostReason?.trim() || prev.lostReason,
    }));

    try {
      await saveNoteAndCompleteTaskAttachments(lt, leadId, {
        note: args.note,
        files: args.attachmentFiles,
        feedbackLabel: args.feedback,
        presalesMilestoneStage: args.presalesMilestoneStage,
        presalesMilestoneCategory: persistedCategory,
        presalesMilestoneSubStage: persistedSubStage,
      });
    } catch (e) {
      if (e instanceof CompleteTaskAttachmentUploadError) {
        notifyError(e.message);
      } else {
        throw e;
      }
    }
    void refreshActivities();
  };

  const handleCompleteTaskApi = async (args: CompleteTaskApiPayload) => {
      if (!validLeadType) return;
      if (!leadId.trim()) {
        throw new Error("Lead ID is required.");
      }
      if (!args.milestoneStage.trim()) {
        throw new Error("Please select a milestone stage.");
      }
      if (!args.milestoneStageCategory.trim()) {
        throw new Error("Please select a milestone category.");
      }
      if (!args.feedback.trim()) {
        throw new Error("Please select a milestone sub-stage.");
      }

      const currentPhase = resolveLeadDetailUiPhase(lead);
      const nextPhase = resolveLeadDetailUiPhase({
        ...lead,
        stageBlock: {
          ...lead.stageBlock,
          milestoneStage: args.milestoneStage.trim(),
        },
      });
      const phaseRank = { discovery: 0, connection: 1, experience: 2, decision: 3 } as const;
      const isAdvancingPhase = phaseRank[nextPhase] > phaseRank[currentPhase];
      const effectiveMeetingDate =
        args.meetingAppointment?.date?.trim() ||
        lead.meetingDate?.trim() ||
        "";
      if (isAdvancingPhase && currentPhase === "connection" && !effectiveMeetingDate) {
        throw new Error("Meeting date is required before moving from Connection to the next phase.");
      }
      const effectiveQuoteLink =
        lead.quoteLink?.trim() ||
        String(baseDetail.quoteLink ?? baseDetail.quoteURL ?? baseDetail.proposalLink ?? "").trim();
      if (isAdvancingPhase && currentPhase === "experience" && !effectiveQuoteLink) {
        throw new Error("Quote Link is required before moving from Experience to the next phase.");
      }

      const discoveryGate = validateDiscoveryToConnectionTransition(lead, {
        milestoneStage: args.milestoneStage.trim(),
        milestoneStageCategory: args.milestoneStageCategory.trim(),
        feedback: args.feedback.trim(),
        budget: args.budget,
        configuration: args.configuration,
        propertyNotes: args.propertyNotes,
        bookingType: args.bookingType,
      });
      if (!discoveryGate.valid) {
        throw new Error(discoveryGate.message);
      }
      const bookingAmountCandidate = readNumberValue(
        baseDetail.bookingAmount ?? baseDetail.booking_value,
      );
      if (bookingAmountCandidate !== null && bookingAmountCandidate <= 0) {
        throw new Error("Booking amount must be greater than 0.");
      }
      try {
        const lt = leadTypeParam as CrmLeadType;
        const isFreshLeadStage =
          args.milestoneStage.trim().toLowerCase() === "fresh lead";
        const persistedSubstage = isFreshLeadStage
          ? ""
          : normalizeMilestoneSubStageForApi(args.feedback);
        const persistedCategory = isFreshLeadStage
          ? ""
          : args.milestoneStageCategory;

        const leadIdNum = Number(leadId);
        const isCancelFlow = isMeetingCancelledSubstage(persistedSubstage);
        let substageForSave = persistedSubstage;
        let partialMeetingCancel = false;

        // For LOST-path leads and Closed-Won customer milestones (Booking Done / Token Done),
        // clear the follow-up date so these leads never appear as overdue.
        const noFollowUpNeeded = isNoFollowUpRequired({
          milestoneStage:         args.milestoneStage,
          milestoneStageCategory: args.milestoneStageCategory,
          milestoneSubStage:      args.feedback,
        });
        const originalMeetingDateTime = lead.meetingDate || lead.followUpDate;
        let followUpDate = noFollowUpNeeded
          ? ""
          : (args.nextCallDateLocal.trim() || lead.followUpDate);
        let meetingDate = lead.meetingDate;
        let meetingUpdateWarning = "";
        let appointmentScheduleToast = "";
        let designerName = lead.designerName;
        let meetingType = args.meetingAppointment?.meetingType?.trim() ?? lead.meetingType;
        let apptRescheduleCount: number | undefined;

        if (isCancelFlow && args.cancelAppointmentIds?.length) {
          for (const appointmentId of args.cancelAppointmentIds) {
            await deleteAppointment(appointmentId);
          }
          if (Number.isFinite(leadIdNum)) {
            const remaining = await findAllAppointmentsForLead(leadIdNum, {
              designerName: lead.designerName,
            });
            if (remaining.length > 0) {
              partialMeetingCancel = true;
              const keepSubstage = normalizeMilestoneSubStageForApi(
                lead.stageBlock?.milestoneSubStage?.trim() ||
                  lead.status?.trim() ||
                  "Meeting Scheduled",
              );
              substageForSave = keepSubstage;
              const latestRemaining = remaining[0];
              designerName = latestRemaining.designerName?.trim() || lead.designerName;
              meetingType = latestRemaining.meetingType?.trim() || lead.meetingType;
              if (latestRemaining.startTime?.trim()) {
                followUpDate = latestRemaining.startTime;
                meetingDate = latestRemaining.startTime;
              }
            }
          }
        }

        if (args.meetingAppointment) {
          const apptBody: import("@/lib/appointment-client").CreateAppointmentBody = {
            designerName: args.meetingAppointment.designerName,
            designerEmail: args.meetingAppointment.designerEmail,
            meetingType: args.meetingAppointment.meetingType,
            virtualMeetingLink: args.meetingAppointment.virtualMeetingLink,
            meetingLink: args.meetingAppointment.virtualMeetingLink,
            salesName: lead.assignee?.trim() || undefined,
            assignee: lead.assignee?.trim() || undefined,
            description: `Meeting with ${crmLeadTypeToApiLabel(lt)} - Lead ID: ${leadIdNum}`,
            leadType: crmLeadTypeToApiLabel(lt),
            leadId: leadIdNum,
            ...crmDrrAppointmentFields(args.feedback, lead),
          };
          if (args.meetingAppointment.startTime && args.meetingAppointment.endTime) {
            apptBody.startTime = args.meetingAppointment.startTime;
            apptBody.endTime = args.meetingAppointment.endTime;
            apptBody.date = args.meetingAppointment.date;
          } else if (args.meetingAppointment.slotId) {
            apptBody.date = args.meetingAppointment.date;
            apptBody.slotId = args.meetingAppointment.slotId;
          }

          // Reschedule keeps the same Hub appointment. Other bookings create one.
          // Hub may also RESCHEDULED_EXISTING on POST when an open Pre-10/DRR still exists.
          let appt: CreateAppointmentResponse;
          const explicitRescheduleId = args.rescheduleAppointmentId;
          if (explicitRescheduleId != null || isMeetingRescheduledSubstage(persistedSubstage)) {
            const existingId =
              explicitRescheduleId ??
              (
                await findLatestAppointmentForLead(leadIdNum, {
                  designerName:
                    lead.designerName || args.meetingAppointment.designerName,
                })
              )?.id;
            if (existingId != null) {
              appt = await updateAppointment(existingId, apptBody, {
                rescheduleReason: args.note?.trim() || undefined,
              });
              apptRescheduleCount = appt?.rescheduleCount;
              appointmentScheduleToast = "Meeting rescheduled (same meeting)";
            } else {
              appt = await createAppointment(apptBody);
            }
          } else {
            appt = await createAppointment(apptBody);
          }
          const scheduleMode = String(appt.scheduleMode ?? "")
            .trim()
            .toUpperCase();
          if (scheduleMode === "RESCHEDULED_EXISTING") {
            appointmentScheduleToast = "Meeting rescheduled (same meeting)";
            if (typeof appt.rescheduleCount === "number" && appt.rescheduleCount > 0) {
              apptRescheduleCount = appt.rescheduleCount;
            }
          } else if (scheduleMode === "CREATED") {
            appointmentScheduleToast = "New meeting scheduled";
          } else if (!appointmentScheduleToast) {
            appointmentScheduleToast = "New meeting scheduled";
          }
          if (typeof appt.meetingType === "string" && appt.meetingType.trim()) {
            meetingType = appt.meetingType.trim();
          }
          if (typeof appt.startTime === "string" && appt.startTime.trim()) {
            followUpDate = appt.startTime;
            meetingDate = appt.startTime;
          } else if (typeof appt.endTime === "string" && appt.endTime.trim()) {
            followUpDate = appt.endTime;
            meetingDate = appt.endTime;
          } else if (args.meetingAppointment.date.trim()) {
            const slotDate = args.meetingAppointment.date.trim();
            meetingDate = slotDate;
            followUpDate = slotDate;
          }
          const meetingDesignerName = args.meetingAppointment.designerName;
          designerName = meetingDesignerName?.trim() || lead.designerName;
          const schedule = {
            ...buildExternalIntakeScheduleFromAppointment({
              meetingDate: args.meetingAppointment.date,
              appt,
              designerName: args.meetingAppointment.designerName,
              rescheduleCount: apptRescheduleCount,
            }),
            ...crmDrrAppointmentFields(args.feedback, lead),
          };
          void (async () => {
            try {
              const enrichedLead: Lead = {
                ...lead,
                propertyNotes:
                  resolveLeadPropertyGateField(args.propertyNotes, lead.propertyNotes) ||
                  lead.propertyNotes,
                configuration:
                  resolveLeadPropertyGateField(args.configuration, lead.configuration) ||
                  lead.configuration,
                meetingType: meetingType || lead.meetingType,
                designerName: meetingDesignerName || lead.designerName,
              };
              const scopeSummary = await fetchConfigScopeSummary(lt, leadId, {
                budget: enrichedLead.budget,
              });
              await postExternalIntakeLead({
                lead: enrichedLead,
                baseDetail,
                authUser: salesClosureAuthUser,
                leadType: lt,
                propertyNotes: enrichedLead.propertyNotes,
                configuration: enrichedLead.configuration,
                scopeSummary,
                schedule:
                  schedule.appointmentDate ||
                  schedule.appointmentSlot ||
                  schedule.designerName
                    ? schedule
                    : undefined,
              });
              const numericLeadId = Number(baseDetail.id ?? lead.id);
              const externalLeadIdCandidates = [
                typeof lead.externalReferenceId === "string"
                  ? lead.externalReferenceId.trim()
                  : "",
                typeof lead.leadId === "string" && !/^\d+$/.test(lead.leadId.trim())
                  ? lead.leadId.trim()
                  : "",
                String(baseDetail.leadIdentifier ?? "").trim(),
                String(baseDetail.externalLeadId ?? "").trim(),
                typeof lead.leadId === "string" ? lead.leadId.trim() : "",
                String(baseDetail.leadId ?? "").trim(),
              ].filter(Boolean);
              const externalLeadId =
                externalLeadIdCandidates.find((v) => !/^\d+$/.test(v)) ||
                externalLeadIdCandidates[0] ||
                "";
              if (Number.isFinite(numericLeadId) && externalLeadId) {
                await postDesignModuleCrmLeadUpsert({
                  leadType: lt,
                  leadId: numericLeadId,
                  leadIdentifier: externalLeadId,
                  projectName:
                    lead.name?.trim() ||
                    String(baseDetail.fullName ?? baseDetail.customerName ?? "").trim(),
                  contactNo: String(
                    baseDetail.phone ??
                      baseDetail.phoneNumber ??
                      baseDetail.mobile ??
                      "",
                  ).trim(),
                  clientEmail: String(
                    baseDetail.email ?? baseDetail.emailAddress ?? "",
                  ).trim(),
                  designerName: meetingDesignerName,
                  lead: enrichedLead,
                  scopeSummary,
                  schedule,
                });
              }
            } catch (e) {
              console.error(
                "Design Module sync failed after meeting schedule:",
                e,
              );
            }
          })();
        }

        if (
          isMeetingSuccessfulSubstage(substageForSave) &&
          !args.meetingAppointment &&
          Number.isFinite(leadIdNum)
        ) {
          const existing = await findLatestAppointmentForLead(leadIdNum, {
            designerName: lead.designerName,
          });
          if (existing?.id != null) {
            const meetingType = existing.meetingType;
            const knownType: CreateAppointmentBody["meetingType"] | undefined =
              meetingType === "SHOWROOM_VISIT" ||
              meetingType === "VIRTUAL_MEETING" ||
              meetingType === "SITE_VISIT"
                ? meetingType
                : undefined;
            const designerForEmail = (existing.designerName || lead.designerName || "").trim();
            let designerEmail: string | undefined;
            if (designerForEmail) {
              try {
                designerEmail = await resolveDesignModuleDesignerEmail(designerForEmail);
              } catch {
                designerEmail = undefined;
              }
            }
            try {
              await markAppointmentMeetingSuccessful(existing.id, {
                designerName: designerForEmail || undefined,
                designerEmail,
                meetingType: knownType,
                startTime: existing.startTime,
                endTime: existing.endTime,
                leadType: existing.leadType || crmLeadTypeToApiLabel(lt),
                leadId: existing.leadId ?? leadIdNum,
                description: `Meeting with ${crmLeadTypeToApiLabel(lt)} - Lead ID: ${leadIdNum}`,
              });
            } catch (appointmentError) {
              const message =
                appointmentError instanceof Error ? appointmentError.message : "";
              if (
                isDesignerEmailMissingError(appointmentError) ||
                /designerEmail/i.test(message)
              ) {
                meetingUpdateWarning =
                  "Saved. Designer email is missing in Design Module, so the calendar meeting was not updated.";
              } else {
                throw appointmentError;
              }
            }
          }
        }

        if (
          isMeetingScheduleSubstage(substageForSave) &&
          followUpDate.trim()
        ) {
          meetingDate = followUpDate;
        }

        const nextStage = {
          milestoneStage: args.milestoneStage,
          milestoneStageCategory: persistedCategory,
          milestoneSubStage: substageForSave,
          stage: lead.stageBlock?.stage ?? "Initial Stage",
          substage: { substage: substageForSave || null },
        };
        if (isClosedWonBookingDone(nextStage)) {
          if (!canClosedLeadHeader) {
            throw new Error(
              "Admin and Sales Admin cannot move a lead to Booking Done under Closed Won (sales closure is restricted).",
            );
          }
          const activityText =
            args.note.trim() ||
            "Milestone: Closed → Closed Won → Booking Done (pending Sales Closure).";
          void postManualActivity(lt, leadId, "NOTE", activityText).catch(() => {
            /* non-blocking before redirect */
          });
          notifyInfo("Opening Sales Closure — complete the form to confirm Booking Done.");
          await redirectToStrictSalesClosure(lead.stageBlock);
          return;
        }
        const leadForSave = await leadPreservingServerFloorPlan(lt, leadId, {
          ...lead,
          meetingDate,
          followUpDate,
          designerName,
          meetingType: meetingType ?? lead.meetingType,
          status: substageForSave,
          stageBlock: nextStage,
          budget: resolveLeadPropertyGateField(args.budget, lead.budget),
          propertyNotes: resolveLeadPropertyGateField(args.propertyNotes, lead.propertyNotes),
          configuration: resolveLeadPropertyGateField(args.configuration, lead.configuration),
          bookingType: resolveLeadPropertyGateField(args.bookingType, lead.bookingType),
          possessionDate: args.possessionDate?.trim() || lead.possessionDate,
          lostReason: args.lostReason?.trim()
            ? args.lostReason.trim()
            : lead.lostReason,
        });
        const body = mergeLeadIntoDetail(baseDetail, leadForSave);
        if (noFollowUpNeeded) {
          body.followUpDate = null;
        }
        let updated = await putLeadDetail(lt, leadId, body);
        if (partialMeetingCancel) {
          notifyInfo(
            "Selected meeting(s) cancelled. Lead remains Meeting Scheduled because other meetings are still booked.",
          );
        }
        if (followUpDate.trim() || meetingDate.trim() || noFollowUpNeeded) {
          const mirrorMeetingFromFollowUp =
            isMeetingScheduleSubstage(substageForSave) ||
            Boolean(args.meetingAppointment);
          try {
            updated = await putHubScheduleDates(lt, leadId, {
              followUpDate: noFollowUpNeeded ? FOLLOW_UP_DATE_CLEAR_SENTINEL : (followUpDate.trim() || undefined),
              meetingDate: meetingDate.trim() || undefined,
              mirrorFollowUpToMeeting: mirrorMeetingFromFollowUp,
            });
          } catch (scheduleErr) {
            console.warn("[lead:schedule-dates] Hub §14 PUT failed after save", scheduleErr);
          }
        }
        const stickyQuote = pickPersistedQuoteLink(updated, leadForSave);
        const stickyDetail = withStickyQuoteInDetail(updated, stickyQuote);
        setBaseDetail(stickyDetail);
        let mapped = detailJsonToLead(stickyDetail, lt);
        mapped = await hydratePropertyNameFromConfigurationScope(
          mapped,
          lt,
          leadId,
          stickyDetail,
        );
        setLead((prev) => {
          const mergedLead = preserveLeadStickyFields(prev, {
            ...mapped,
            id: leadId,
            activities: prev.activities,
            budget: leadForSave.budget || mapped.budget || prev.budget,
            propertyNotes: leadForSave.propertyNotes || mapped.propertyNotes || prev.propertyNotes,
            configuration: leadForSave.configuration || mapped.configuration || prev.configuration,
            propertyLocation:
              leadForSave.propertyLocation || mapped.propertyLocation || prev.propertyLocation,
            language: leadForSave.language || mapped.language || prev.language,
            bookingType: leadForSave.bookingType || mapped.bookingType || prev.bookingType,
            salesManagerName: leadForSave.salesManagerName || prev.salesManagerName,
            meetingType: leadForSave.meetingType || mapped.meetingType || prev.meetingType,
            designerName: leadForSave.designerName || mapped.designerName,
            // Keep Hub renovation assign fields — don't wipe with local nextStage.
            stageBlock: {
              ...nextStage,
              renovationAssigned: mapped.stageBlock?.renovationAssigned,
              hubRenovationAssigned: mapped.stageBlock?.hubRenovationAssigned,
              renovationSalesExecutive: mapped.stageBlock?.renovationSalesExecutive,
              renovationSalesManager: mapped.stageBlock?.renovationSalesManager,
            },
            quoteLink: stickyQuote || prev.quoteLink || "",
          });
          return mergedLead;
        });
        const propertyLocation = leadForSave.propertyLocation?.trim();
        if (propertyLocation) {
          void syncPropertyNameToConfigurationScope(propertyLocation, lt, leadId).catch((syncErr) => {
            console.warn("[lead:property-name] scope sync failed after complete task", syncErr);
          });
        }
        if (String(args.feedback ?? "").trim().toUpperCase() === "RENOVATION") {
          let activityHintsNoCapacity = false;
          try {
            const actJson = await getLeadActivities(lt, leadId);
            const activities = mapLeadActivitiesJson(actJson, lt, leadId);
            activityHintsNoCapacity =
              activitiesMentionNoRenovationCapacity(activities);
            setLead((prev) => ({ ...prev, activities }));
          } catch {
            /* ignore activity fetch */
          }
          const toast = resolveRenovationAssignToast({
            renovationAssigned: Boolean(
              mapped.stageBlock?.hubRenovationAssigned ??
                mapped.stageBlock?.renovationAssigned,
            ),
            assignee: mapped.assignee,
            renovationSalesExecutive: mapped.stageBlock?.renovationSalesExecutive,
            renovationSalesManager: mapped.stageBlock?.renovationSalesManager,
            activityHintsNoCapacity,
          });
          if (toast.kind === "success") notifySuccess(toast.message);
          else notifyError(toast.message);
        } else if (meetingUpdateWarning) {
          notifyInfo(meetingUpdateWarning, 6000);
        } else if (appointmentScheduleToast) {
          notifySuccess(appointmentScheduleToast);
        } else {
          notifySuccess("Saved");
        }
        maybeOpenSalesClosureAfterWon([
          args.feedback,
          args.milestoneStage,
          args.milestoneStageCategory,
          persistedSubstage,
          nextStage.milestoneStage,
          nextStage.milestoneSubStage,
          body.status,
          (body.stageBlock as Record<string, unknown> | undefined)?.milestoneStage,
          (body.stageBlock as Record<string, unknown> | undefined)?.milestoneSubStage,
          updated.status,
          updated.milestoneStage,
          updated.milestoneSubStage,
        ]);
        try {
          await saveNoteAndCompleteTaskAttachments(lt, leadId, {
            note: args.note,
            files: args.attachmentFiles,
            feedbackLabel: args.feedback,
            milestoneStage: args.milestoneStage,
            milestoneStageCategory: args.milestoneStageCategory,
            milestoneSubStage: args.feedback,
          });
        } catch (e) {
          if (e instanceof CompleteTaskAttachmentUploadError) {
            notifyError(e.message);
          } else if (e instanceof Error && args.note.trim()) {
            notifyError(e.message);
          }
        }
        await refreshActivities();

        let finalRescheduleCount = apptRescheduleCount;
        if (isMeetingRescheduledSubstage(persistedSubstage) && (!finalRescheduleCount || finalRescheduleCount <= 0)) {
          const prevCount = (lead.activities || []).filter((a) => {
            const t = String(a.rawActivityType || a.type || "").toUpperCase();
            const d = String(a.description || "").toLowerCase();
            return t === "MEETING_RESCHEDULED" || d.includes("meeting rescheduled") || d.includes("meeting moved to");
          }).length;
          finalRescheduleCount = Math.max(1, prevCount + 1);
        }

        const emailLead = {
          ...leadForSave,
          meetingDate: leadForSave.meetingDate || originalMeetingDateTime || lead.meetingDate,
          followUpDate: leadForSave.followUpDate || originalMeetingDateTime || lead.followUpDate,
          designerName: designerName || args.meetingAppointment?.designerName || lead.designerName,
          designerEmail: args.meetingAppointment?.designerEmail || lead.designerEmail,
        };
        const emailPayload = buildEmailRequest(emailLead, persistedSubstage, false, finalRescheduleCount);
        if (emailPayload) {
          // Hub quote_sent_info (and other lead-bound emails) need numeric DB id + leadType.
          emailPayload.leadId = String(leadId);
          emailPayload.leadType = String(leadTypeParam);
          if (emailLead.designerName && !emailPayload.designerName) {
            emailPayload.designerName = emailLead.designerName;
          }
          if (emailLead.designerEmail && !emailPayload.designerEmail) {
            emailPayload.designerEmail = emailLead.designerEmail;
          }
          if (emailPayload.subStage === "Quote Sent") {
            const qLink = leadForSave.quoteLink?.trim() || "";
            if (qLink) emailPayload.quoteLink = qLink;
            const qid =
              leadForSave.quoteId?.trim() ||
              (qLink ? extractQuoteIdFromUrl(qLink) : "");
            if (qid) emailPayload.quoteId = qid;
          }
          void sendEmailNotification(emailPayload).then((emailResult) => {
            if (!emailResult.success) {
              notifyError(`Email warning: ${emailResult.message}`);
            }
          });
        }
      } catch (e) {
        if (isDesignerEmailMissingError(e)) throw e;
        throw new Error(mapMilestoneValidationError(e));
      }
  };

  const handleCallClosed = () => {
    const validationError = validateClosedLeadQuickAction({
      role: viewerRoleKey,
      lead,
    });
    if (validationError) {
      notifyError(validationError);
      return;
    }
    void handleCompleteTaskApi({
      feedback: "Booking Done (Booking)",
      milestoneStage: "Closed",
      milestoneStageCategory: "Closed Won",
      note: "Closed (Won) — quick path to Booking Done / Sales Closure (same as Complete Task).",
      nextCallDateLocal: (lead.followUpDate ?? "").trim(),
    }).catch((e) => {
      notifyError(
        e instanceof Error ? e.message : "Closed (Won) could not continue.",
      );
    });
  };

  const handleMarkAsWon = useCallback(() => {
    // Immediate lock — hide/open alone can race before React re-renders.
    if (bookingDoneOpenRef.current) return;
    const validationError = validateClosedLeadQuickAction({
      role: viewerRoleKey,
      lead,
    });
    if (validationError) {
      notifyError(validationError);
      return;
    }
    if (!validLeadType) return;

    // Milestone updates after payment handoff — open popup on lead details (no full-page navigation).
    bookingDoneOpenRef.current = true;
    setBookingDoneOpen(true);
  }, [lead, leadId, leadType, notifyError, validLeadType, viewerRoleKey]);

  if (!validLeadType) {
    return (
      <main className="min-h-screen bg-[var(--crm-app-bg)] p-8">
        <p className="text-rose-600">
          Unknown lead source. Use /Leads/formlead/123 (or glead, mlead,
          addlead, quikrlead, ivrlead, websitelead, walkinlead, whatsapplead).
        </p>
      </main>
    );
  }

  if (loading) {
    return (
      <>
        <main
          className={
            uiVariant === "v2"
              ? "min-h-screen bg-[#eef1f5] px-4 py-12 text-center text-[#8a96a8]"
              : "min-h-screen bg-[var(--crm-app-bg)] px-4 py-12 text-center text-[var(--crm-text-muted)]"
          }
        >
          Loading lead…
        </main>
        {uiVariant === "v2" ? (
          <BookingDoneModal
            open={bookingDoneOpen}
            leadType={leadType}
            leadId={leadId}
            onClose={() => setBookingDoneOpen(false)}
            onHandoffComplete={() => {
              void load({ quiet: true });
              void refreshActivities();
              dispatchCrmLeadsInvalidate();
            }}
          />
        ) : null}
      </>
    );
  }

  if (error) {
    return (
      <main
        className={
          uiVariant === "v2"
            ? "min-h-screen bg-[#eef1f5] px-4 py-8"
            : "min-h-screen bg-[var(--crm-app-bg)] px-4 py-8"
        }
      >
        <p className="text-rose-600">{error}</p>
        <button
          type="button"
          onClick={() => void load()}
          className="mt-4 rounded-full bg-[#047857] px-4 py-2 text-[13px] font-semibold text-white"
        >
          Try again
        </button>
      </main>
    );
  }

  if (uiVariant === "v2") {
    const { stage, subStage, category } = resolveMilestoneLabels(lead, viewerRoleKey);
    const { designQaLink, apiDesignQaLink } = resolveDesignQaLink(lead);
    const scheduleDisplays = resolveScheduleDisplays(lead);
    const v2Context: LeadDetailV2ContextValue = {
      leadType,
      leadId,
      lead,
      viewerRoleKey,
      presalesHandedOff,
      inSalesPhase,
      completeTaskDisabled:
        (presalesHandedOff && isPresalesRole(viewerRoleKey)) ||
        (inSalesPhase && isPresalesRole(viewerRoleKey)),
      canShowGetQuote,
      canStageRollback: isSuperAdmin,
      canClosedLeadHeader,
      showMarkAsWon: showMarkAsWon && !bookingDoneOpen,
      createdTimelineOptions,
      createdTimelineLoading,
      selectedTimelineValue,
      onCreatedTimelineChange: (selected) => {
        if (!selected) return;
        setSelectedTimelineValue(selected);
        const chosen = createdTimelineOptions.find((opt) => opt.value === selected);
        if (!chosen) return;
        const { leadType: nextLeadType, leadId: nextLeadId } = chosen;
        if (nextLeadType === leadType && nextLeadId === leadId) return;
        window.location.href = `/Leads/${nextLeadType}/${nextLeadId}`;
      },
      onGetQuote: () => void handleGetQuote({ silent: false, openInternal: false }),
      quoteFetching,
      onOpenStageRollback: () => setRollbackOpen(true),
      onCompleteTask: () => {
        if (presalesHandedOff && isPresalesRole(viewerRoleKey)) return;
        setCompleteTaskOpen(true);
      },
      onPhoneCall: handlePhoneCallLog,
      onWhatsAppMessage: handleWhatsAppMessage,
      onMarkAsWon: handleMarkAsWon,
      onFloorPlanUpload: handleFloorPlanUpload,
      onFloorPlanRemove: handleFloorPlanRemove,
      onFloorPlanMissing: handleFloorPlanMissing,
      floorPlanUploading,
      floorPlanRemoving,
      quoteSending,
      quoteLinkPersisting,
      quoteLinkPersistError,
      onSendQuote: handleSendQuote,
      onRetrySaveQuoteLink: handleRetryQuoteLinkSave,
      onDesignQaLinkCopied: handleDesignQaLinkCopied,
      designQaLink,
      apiDesignQaLink,
      meetingDateDisplay: scheduleDisplays.meetingDateDisplay,
      followUpDateDisplay: scheduleDisplays.followUpDateDisplay,
      milestoneStageLabel: stage,
      milestoneCategoryLabel: category,
      milestoneSubLabel: subStage,
      onLeadPatch: patchLead,
      onConnectionPhaseSave: handleConnectionPhaseSave,
      connectionPhaseSaving: savingSecondBox,
      canEditLeadPhoneEmail: canEditLeadEmailPhone,
      canEditLeadEmail,
      shouldMaskLeadPhone: shouldMaskLeadPhoneForRole(viewerRoleKey),
      onLeadContactSave: handleLeadContactSave,
      leadContactSaving: savingSecondBox,
    };

    return (
      <>
        <LeadDetailV2Provider value={v2Context}>
          <NewLeadDetailPage leadType={leadType} leadId={leadId} isPopupMode={isPopupMode} />
        </LeadDetailV2Provider>
        <QuoteSentCelebrationOverlay
          open={quoteCelebrateOpen}
          motivateLine={quoteCelebrateLine}
          onDone={() => setQuoteCelebrateOpen(false)}
        />
        <CompleteTaskModal
          lead={lead}
          open={completeTaskOpen}
          onClose={() => {
            setCompleteTaskOpen(false);
            setCompleteTaskVerifyFocus(false);
            setResumeMeetingSchedule(null);
          }}
          forcePresalesVerifyPanel={completeTaskVerifyFocus}
          onApiComplete={usePresalesCompleteTask ? undefined : handleCompleteTaskApi}
          onPresalesApiComplete={
            usePresalesCompleteTask ? handlePresalesCompleteTaskApi : undefined
          }
          onPresalesVerify={
            usePresalesCompleteTask && canVerifyCurrentLead
              ? handlePresalesVerifyFromCompleteTask
              : undefined
          }
          presalesVerifyAvailable={usePresalesCompleteTask && canVerifyCurrentLead}
          salesExecutiveOptions={salesExecutiveOptions}
          salesExecutivesLoading={salesExecutivesLoading}
          salesExecutivesError={salesExecutivesError}
          salesExecutiveLabel={salesExecutiveLabel}
          userRole={viewerRoleKey}
          presalesHandedOff={presalesHandedOff || inSalesPhase}
          onPhoneCall={handlePhoneCallLog}
          leadType={leadType}
          leadId={leadId}
          resumeMeetingSchedule={resumeMeetingSchedule}
          onResumeMeetingConsumed={() => setResumeMeetingSchedule(null)}
        />
        <BookingDoneModal
          open={bookingDoneOpen}
          leadType={leadType}
          leadId={leadId}
          onClose={() => setBookingDoneOpen(false)}
          onHandoffComplete={() => {
            void load({ quiet: true });
            void refreshActivities();
            dispatchCrmLeadsInvalidate();
          }}
        />
        {rollbackOpen ? (
          <div className="fixed inset-0 z-[82] flex items-center justify-center bg-black/45 px-4">
            <div className="w-full max-w-lg rounded-2xl border border-[var(--crm-border)] bg-[var(--crm-surface)] p-5 shadow-xl">
              <h3 className="text-[15px] font-semibold text-[var(--crm-text-primary)]">
                Stage Rollback (Super Admin)
              </h3>
              <p className="mt-1 text-[12px] text-[var(--crm-text-secondary)]">
                Move lead back to a previous milestone with mandatory reason.
              </p>
              <div className="mt-4 space-y-3">
                <label className="block">
                  <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                    Stage *
                  </span>
                  <select
                    value={rollbackStage}
                    onChange={(e) => setRollbackStage(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                    disabled={rollbackBusy}
                  >
                    <option value="">Select stage</option>
                    {rollbackStages.map((stageOption) => (
                      <option key={stageOption.stage} value={stageOption.stage}>
                        {stageOption.stage}
                      </option>
                    ))}
                  </select>
                </label>
                {!rollbackIsFreshLead ? (
                  <>
                    <label className="block">
                      <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                        Stage category *
                      </span>
                      <select
                        value={rollbackCategory}
                        onChange={(e) => setRollbackCategory(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                        disabled={rollbackBusy || !rollbackStage}
                      >
                        <option value="">Select category</option>
                        {rollbackCategories.map((cat) => (
                          <option
                            key={cat.stageCategory}
                            value={cat.stageCategory}
                          >
                            {cat.stageCategory}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                        Sub-stage *
                      </span>
                      <select
                        value={rollbackSubStage}
                        onChange={(e) => setRollbackSubStage(e.target.value)}
                        className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                        disabled={rollbackBusy || !rollbackCategory}
                      >
                        <option value="">Select sub-stage</option>
                        {rollbackSubStages.map((sub) => (
                          <option key={sub} value={sub}>
                            {sub}
                          </option>
                        ))}
                      </select>
                    </label>
                  </>
                ) : (
                  <p className="text-[12px] text-[var(--crm-text-secondary)]">
                    Fresh Lead has no category or sub-stage.
                  </p>
                )}
                <label className="block">
                  <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                    Reason *
                  </span>
                  <textarea
                    value={rollbackReason}
                    onChange={(e) => setRollbackReason(e.target.value)}
                    rows={3}
                    className="mt-1 w-full resize-none rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                    placeholder="Why are you rolling back?"
                    disabled={rollbackBusy}
                  />
                </label>
                {rollbackError ? (
                  <p className="text-[12px] text-rose-600">{rollbackError}</p>
                ) : null}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRollbackOpen(false)}
                  className="rounded-lg border border-[var(--crm-border)] px-4 py-2 text-[13px] font-medium text-[var(--crm-text-secondary)]"
                  disabled={rollbackBusy}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleStageRollback()}
                  className="rounded-lg bg-amber-500 px-4 py-2 text-[13px] font-semibold text-white disabled:opacity-60"
                  disabled={rollbackBusy}
                >
                  {rollbackBusy ? "Rolling back…" : "Confirm Rollback"}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </>
    );
  }

  return (
    <main className="min-h-screen bg-[var(--crm-app-bg)] px-4 py-6 md:px-6 lg:px-8">
      <QuoteSentCelebrationOverlay
        open={quoteCelebrateOpen}
        motivateLine={quoteCelebrateLine}
        onDone={() => setQuoteCelebrateOpen(false)}
      />
      <div className="mx-auto max-w-[1440px]">
        <TopBar
          designQaOpen={designQaOpen}
          onToggleDesignQa={() => setDesignQaOpen((v) => !v)}
          hideCloseButton={isPopupMode}
        />
        <LeadHeader
          lead={lead}
          userRole={viewerRoleKey}
          presalesHandedOff={presalesHandedOff}
          onCompleteTask={() => {
            if (presalesHandedOff && isPresalesRole(viewerRoleKey)) return;
            setCompleteTaskOpen(true);
          }}
          completeTaskDisabled={
            (presalesHandedOff && isPresalesRole(viewerRoleKey)) ||
            (inSalesPhase && isPresalesRole(viewerRoleKey))
          }
          onGetQuote={() => void handleGetQuote({ silent: false, openInternal: false })}
          quoteFetching={quoteFetching}
          showGetQuote={false}
          onCallClosed={showMarkAsWon ? handleCallClosed : undefined}
          showCallClosed={showMarkAsWon}
          canStageRollback={isSuperAdmin}
          onOpenStageRollback={() => setRollbackOpen(true)}
          showSalesClosure={canClosedLeadHeader && isCloserStageBookingDone(lead)}
          onOpenSalesClosure={openStrictSalesClosureNewTab}
          salesClosureLoading={salesClosureLoading}
          createdTimelineOptions={createdTimelineOptions}
          createdTimelineLoading={createdTimelineLoading}
          createdTimelineValue={selectedTimelineValue}
          onCreatedTimelineChange={(selected) => {
            if (!selected) return;
            setSelectedTimelineValue(selected);
            const chosen = createdTimelineOptions.find(
              (opt) => opt.value === selected,
            );
            if (!chosen) return;
            const { leadType: nextLeadType, leadId: nextLeadId } = chosen;
            if (nextLeadType === leadType && nextLeadId === leadId) return;
            window.location.href = `/Leads/${nextLeadType}/${nextLeadId}`;
          }}
        />
        {validLeadType ? (
          <>
            <BookingTokenCancellationBar
              leadType={leadTypeParam as CrmLeadType}
              leadId={leadId}
              lead={lead}
              onLeadReload={() => void load()}
              onActivitiesRefresh={refreshActivities}
            />
          </>
        ) : null}
        <DesignQaPanel leadId={lead.leadId?.trim() || ""} open={designQaOpen} />
        <StatsRow lead={lead} viewerRole={viewerRoleKey} />
        <Tabs active={activeTab} onChange={setActiveTab} />

        {activeTab === "lead" && (
          <LeadInfoTab
            lead={lead}
            viewerRole={viewerRoleKey}
            onLeadChange={patchLead}
            canEditEmailPhone={canEditLeadEmailPhone}
            canEditEmail={canEditLeadEmail}
            nameFieldLocked={nameFieldLocked}
            showWhatsappPresalesNameHint={showWhatsappPresalesNameHint}
            onWhatsappNameSave={handleWhatsappNameSave}
            whatsappNameSaving={whatsappNameSaving}
            onFloorPlanUpload={handleFloorPlanUpload}
            onFloorPlanMissing={handleFloorPlanMissing}
            onFloorPlanRemove={handleFloorPlanRemove}
            floorPlanUploading={floorPlanUploading}
            floorPlanRemoving={floorPlanRemoving}
            onAdditionalInfoSave={handleSaveSecondBox}
            onContactDetailsSave={handleSaveContactDetails}
            onLogCall={handlePhoneCallLog}
            onDesignQaLinkCopied={handleDesignQaLinkCopied}
            quoteExtras={{
              subject: quoteSubject,
              body: quoteBody,
              onSubjectChange: setQuoteSubject,
              onBodyChange: setQuoteBody,
              onSendQuote: handleSendQuote,
              quoteSending,
              quotePersisting: quoteLinkPersisting,
              quoteLinkPersistError,
              onRetrySaveQuoteLink: handleRetryQuoteLinkSave,
              quotePanelVisible: canShowGetQuote,
            }}
          />
        )}
        {activeTab === "assignments" && (
          <AssignmentsTab lead={lead} onLeadChange={patchLead} />
        )}
        {activeTab === "activity" && (
          <ActivityTimeline activities={lead.activities} />
        )}
        {saveError ? (
          <p className="mt-2 text-[12px] text-rose-600">{saveError}</p>
        ) : null}
        {secondBoxError ? (
          <p className="mt-2 text-[12px] text-rose-600">{secondBoxError}</p>
        ) : null}
        <FooterActions
          onSave={handleSave}
          saving={saving}
          onVerify={
            // Standalone "Verify lead" stays hidden for Presales; use Assigned in Complete Task.
            usePresalesCompleteTask &&
            canVerifyCurrentLead &&
            !presalesHandedOff &&
            !inSalesPhase &&
            !isPresalesRole(viewerRoleKey)
              ? () => {
                  setCompleteTaskVerifyFocus(true);
                  setCompleteTaskOpen(true);
                }
              : undefined
          }
        />
      </div>
      <CompleteTaskModal
        lead={lead}
        open={completeTaskOpen}
        onClose={() => {
          setCompleteTaskOpen(false);
          setCompleteTaskVerifyFocus(false);
          setResumeMeetingSchedule(null);
        }}
        forcePresalesVerifyPanel={completeTaskVerifyFocus}
        onApiComplete={usePresalesCompleteTask ? undefined : handleCompleteTaskApi}
        onPresalesApiComplete={
          usePresalesCompleteTask ? handlePresalesCompleteTaskApi : undefined
        }
        onPresalesVerify={
          usePresalesCompleteTask && canVerifyCurrentLead
            ? handlePresalesVerifyFromCompleteTask
            : undefined
        }
        presalesVerifyAvailable={usePresalesCompleteTask && canVerifyCurrentLead}
        salesExecutiveOptions={salesExecutiveOptions}
        salesExecutivesLoading={salesExecutivesLoading}
        salesExecutivesError={salesExecutivesError}
        salesExecutiveLabel={salesExecutiveLabel}
        userRole={viewerRoleKey}
        presalesHandedOff={presalesHandedOff || inSalesPhase}
        onPhoneCall={handlePhoneCallLog}
        leadType={leadType}
        leadId={leadId}
        resumeMeetingSchedule={resumeMeetingSchedule}
        onResumeMeetingConsumed={() => setResumeMeetingSchedule(null)}
      />
      {rollbackOpen ? (
        <div className="fixed inset-0 z-[82] flex items-center justify-center bg-black/45 px-4">
          <div className="w-full max-w-lg rounded-2xl border border-[var(--crm-border)] bg-[var(--crm-surface)] p-5 shadow-xl">
            <h3 className="text-[15px] font-semibold text-[var(--crm-text-primary)]">
              Stage Rollback (Super Admin)
            </h3>
            <p className="mt-1 text-[12px] text-[var(--crm-text-secondary)]">
              Move lead back to a previous milestone with mandatory reason.
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                  Stage *
                </span>
                <select
                  value={rollbackStage}
                  onChange={(e) => setRollbackStage(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                  disabled={rollbackBusy}
                >
                  <option value="">Select stage</option>
                  {rollbackStages.map((stage) => (
                    <option key={stage.stage} value={stage.stage}>
                      {stage.stage}
                    </option>
                  ))}
                </select>
              </label>
              {!rollbackIsFreshLead ? (
                <>
                  <label className="block">
                    <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                      Stage category *
                    </span>
                    <select
                      value={rollbackCategory}
                      onChange={(e) => setRollbackCategory(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                      disabled={rollbackBusy || !rollbackStage.trim()}
                    >
                      <option value="">Select category</option>
                      {rollbackCategories.map((category) => (
                        <option
                          key={category.stageCategory}
                          value={category.stageCategory}
                        >
                          {category.stageCategory}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                      Sub-stage *
                    </span>
                    <select
                      value={rollbackSubStage}
                      onChange={(e) => setRollbackSubStage(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                      disabled={rollbackBusy || !rollbackCategory.trim()}
                    >
                      <option value="">Select sub-stage</option>
                      {rollbackSubStages.map((subStage) => (
                        <option key={subStage} value={subStage}>
                          {subStage}
                        </option>
                      ))}
                    </select>
                  </label>
                </>
              ) : (
                <p className="text-[12px] text-[var(--crm-text-secondary)]">
                  Fresh Lead has no category or sub-stage.
                </p>
              )}
              <label className="block">
                <span className="text-[12px] font-medium text-[var(--crm-text-secondary)]">
                  Reason * (min 5 chars)
                </span>
                <textarea
                  value={rollbackReason}
                  onChange={(e) => setRollbackReason(e.target.value)}
                  className="mt-1 min-h-[82px] w-full rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3 py-2 text-[13px] outline-none focus:border-[var(--crm-accent)]"
                  placeholder="Explain why rollback is required..."
                  disabled={rollbackBusy}
                />
              </label>
              {rollbackError ? (
                <p className="text-[12px] text-rose-600">{rollbackError}</p>
              ) : null}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-[var(--crm-border)] px-3 py-1.5 text-[12px] font-semibold text-[var(--crm-text-secondary)]"
                onClick={() => setRollbackOpen(false)}
                disabled={rollbackBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg bg-[var(--crm-accent)] px-3 py-1.5 text-[12px] font-semibold text-white disabled:opacity-60"
                onClick={() => void handleStageRollback()}
                disabled={rollbackBusy}
              >
                {rollbackBusy ? "Submitting..." : "Rollback Stage"}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}
