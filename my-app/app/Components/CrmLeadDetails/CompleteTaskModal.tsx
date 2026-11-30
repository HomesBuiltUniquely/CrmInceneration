"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { Lead } from "@/lib/data";
import { BUDGET_OPTIONS, BOOKING_TYPE_OPTIONS, CONFIGURATION_OPTIONS } from "@/lib/data";
import {
  isDesignRefinementSchedulingSubstage,
  isMeetingCancelledSubstage,
  isMeetingRescheduledSubstage,
  isMeetingScheduleSubstage,
  meetingSchedulePanelTitle,
  pipelineSubStageLabel,
  requiresResoneField,
} from "@/lib/milestone-substage-map";
import { isManualCompleteTaskSubstage } from "@/lib/auto-managed-milestone-substages";
import {
  isRenovationCompleteTaskOptionAllowed,
  isRenovationFeedbackLocked,
  isRenovationFeedbackOption as isRenovationFeedbackOptionPath,
  leadPropertyGateErrorMessage,
  missingLeadPropertyGateFields,
  requiresLeadPropertyGateForCompleteTask,
  resolveLeadPropertyGateField,
  type LeadPropertyGateFields,
} from "@/lib/milestone-advance-gates";
import { Button, FieldLabel, Input, Select, Textarea } from "./ui";
import ScheduleHubMeetingModal, {
  type ScheduleHubMeetingConfirmPayload,
} from "./ScheduleHubMeetingModal";
import DesignerEmailMissingDialog from "@/app/Components/Appointment/DesignerEmailMissingDialog";
import { isDesignerEmailMissingError } from "@/lib/designer-meeting-email";
import MeetingConflictDialog, {
  type MeetingConflictChoice,
} from "./MeetingConflictDialog";
import {
  findAllAppointmentsForLead,
  formatAppointmentCancelLabel,
  fetchUpcomingAppointmentsForLead,
  deleteAppointment,
  type AppointmentRow,
} from "@/lib/appointment-client";
import { fetchCrmPipeline } from "@/lib/crm-pipeline";
import type { CrmNestedStage } from "@/types/crm-pipeline";
import {
  isPresalesTopLevelStage,
  resolveCompleteTaskMappings,
  sortMappingsByNestedPipelineOrder,
} from "@/lib/complete-task-pipeline";
import {
  isPresalesRenovationHandoffSelection,
  isPresalesRenovationPincodeError,
  isPresalesVerifyHandoffSelection,
  PRESALES_RENOVATION_PINCODE_REQUIRED_MESSAGE,
  PRESALES_VERIFY_LEAD_REQUIRED_MESSAGE,
} from "@/lib/presales-milestone-ui";
import { isLeadApiRequestError } from "@/lib/lead-details-client";
import {
  isRenovationCapacityError,
  NO_RENOVATION_CAPACITY_TOAST,
} from "@/lib/renovation-capacity";
import { normalizeStageKey } from "@/lib/milestone-progress";
import PresalesVerifyPanel, {
  type PresalesSalesExecutiveOption,
} from "./PresalesVerifyPanel";
import { isCrmLeadVerified } from "@/lib/leads-filter";
import { isIvrInboundLead } from "@/lib/ivr-lead-source";
import { crmPipelineRoleParam, isPresalesRole } from "@/lib/roleUtils";
import { isLostCategory, isWonCategory } from "@/lib/crm-pipeline";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import { getConfigurationScopeRequirements, withCoherentPropertyNameFields } from "@/lib/configuration-scope-client";
import {
  CONFIGURATION_SCOPE_UPDATED_EVENT,
  notifyOpenConfigurationScope,
  RESUME_MEETING_SCHEDULE_EVENT,
  type ConfigurationScopeUpdatedDetail,
  type ResumeMeetingScheduleDetail,
} from "@/lib/configuration-scope-events";
import {
  configurationScopeValidationSummary,
  hasLeadFloorPlan,
  validateConfigurationScopeForMeeting,
} from "@/lib/configuration-scope-validation";
import { REQUIRED_FIELD_HINTS } from "@/lib/required-field-hints";
import type { CrmLeadType } from "@/lib/leads-filter";
import { getLeadDetail, getLeadFloorPlanMeta } from "@/lib/lead-details-client";
import { detailJsonToLead } from "@/lib/lead-detail-mapper";
import {
  COMPLETE_TASK_ATTACHMENT_MAX_FILES,
  COMPLETE_TASK_IMAGE_ACCEPT,
  formatCompleteTaskFileSize,
  validateCompleteTaskImageFile,
} from "@/lib/complete-task-attachments";

function isValidEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function resolveModalGateFields(
  lead: Lead,
  modal: {
    budget: string;
    propertyNotes: string;
    configuration: string;
    bookingType: string;
  },
): LeadPropertyGateFields {
  return {
    budget: resolveLeadPropertyGateField(modal.budget, lead.budget),
    propertyNotes: resolveLeadPropertyGateField(modal.propertyNotes, lead.propertyNotes),
    configuration: resolveLeadPropertyGateField(modal.configuration, lead.configuration),
    bookingType: resolveLeadPropertyGateField(modal.bookingType, lead.bookingType),
  };
}

function gatePayloadFromModal(
  lead: Lead,
  modal: {
    budget: string;
    propertyNotes: string;
    configuration: string;
    bookingType: string;
  },
  needsGate: boolean,
): Pick<CompleteTaskApiPayload, "budget" | "propertyNotes" | "configuration" | "bookingType"> {
  if (!needsGate) return {};
  const resolved = resolveModalGateFields(lead, modal);
  return {
    budget: resolved.budget || undefined,
    propertyNotes: resolved.propertyNotes || undefined,
    configuration: resolved.configuration || undefined,
    bookingType: resolved.bookingType || undefined,
  };
}

type SubStatusMapping = {
  stage: string;
  stageCategory: string;
  subStageName: string;
};
type FeedbackOption = {
  label: string;
  stage: string;
  stageCategory: string;
  subStageName: string;
};


function toDateTimeLocalValue(value: string) {
  if (!value) {
    return "";
  }

  const parsedDate = new Date(`${value} 11:00 AM`);
  if (Number.isNaN(parsedDate.getTime())) {
    return "";
  }

  const year = parsedDate.getFullYear();
  const month = String(parsedDate.getMonth() + 1).padStart(2, "0");
  const day = String(parsedDate.getDate()).padStart(2, "0");
  const hours = String(parsedDate.getHours()).padStart(2, "0");
  const minutes = String(parsedDate.getMinutes()).padStart(2, "0");

  return `${year}-${month}-${day}T${hours}:${minutes}`;
}

function getTodayStartDateTimeLocal(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}T00:00`;
}

export type PresalesVerifyFromCompleteTaskPayload = {
  pincode: string;
  salesExecutiveId?: number;
  /** Display name of selected sales executive (for activity history). */
  salesExecutiveName?: string;
  note: string;
  attachmentFiles?: File[];
};

function verifyHandoffButtonTitle(lead: Lead): string {
  if (lead.leadType === "whatsapplead") return "Verify WhatsApp Lead";
  if (isIvrInboundLead(lead.leadType, lead.leadSource)) {
    return "Verify IVR Lead";
  }
  return "Verify & hand off to sales";
}

export type PresalesCompleteTaskApiPayload = {
  presalesMilestoneStage: string;
  presalesMilestoneCategory: string;
  presalesMilestoneSubStage: string;
  /** Substage label from pipeline feedback dropdown (same as sales `feedback`). */
  feedback: string;
  note: string;
  /** ISO-ish datetime for follow-up; cleared on LOST path (same rules as sales). */
  nextCallDateLocal: string;
  /** Sent as `resone` on PUT when path category is LOST. */
  lostReason?: string;
  budget?: string;
  propertyNotes?: string;
  configuration?: string;
  bookingType?: string;
  possessionDate?: string;
  /** Required for Data Conversion / Won / Renovation handoff (Hub verify-equivalent). */
  pincode?: string;
  attachmentFiles?: File[];
};

export type CompleteTaskApiPayload = {
  feedback: string;
  milestoneStage: string;
  milestoneStageCategory: string;
  note: string;
  /** ISO-ish datetime for follow-up; empty when using `meetingAppointment` (server derives from slot). */
  nextCallDateLocal: string;
  /** Sent as `resone` on PUT when path category is LOST. */
  lostReason?: string;
  /** Direct property updates when gates apply. */
  budget?: string;
  propertyNotes?: string;
  configuration?: string;
  bookingType?: string;
  possessionDate?: string;
  meetingAppointment?: {
    designerName: string;
    designerEmail?: string;
    date: string;
    slotId?: string;
    startTime?: string;
    endTime?: string;
    meetingType?: "SHOWROOM_VISIT" | "VIRTUAL_MEETING" | "SITE_VISIT";
    virtualMeetingLink?: string;
  };
  /** Hub appointment ids to cancel (DELETE) before lead save — used when multiple meetings exist. */
  cancelAppointmentIds?: number[];
  /** Existing Hub appointment to update when the user chose Reschedule. */
  rescheduleAppointmentId?: number;
  attachmentFiles?: File[];
};

export default function CompleteTaskModal({
  lead,
  open,
  onClose,
  onSave,
  onApiComplete,
  onPresalesApiComplete,
  onPresalesVerify,
  onPhoneCall,
  userRole = "",
  presalesHandedOff = false,
  presalesVerifyAvailable = false,
  /** Opened from footer Verify — show handoff panel without picking Assigned first. */
  forcePresalesVerifyPanel = false,
  salesExecutiveOptions = [],
  salesExecutivesLoading = false,
  salesExecutivesError = null,
  salesExecutiveLabel = (u: PresalesSalesExecutiveOption) =>
    (u.fullName ?? u.username ?? `User ${u.id}`).trim(),
  leadType,
  leadId,
  resumeMeetingSchedule = null,
  onResumeMeetingConsumed,
}: {
  lead: Lead;
  open: boolean;
  onClose: () => void;
  /** Legacy: local-only status update */
  onSave?: (status: string) => void;
  /** CRM API: PUT details + POST note */
  onApiComplete?: (payload: CompleteTaskApiPayload) => Promise<void>;
  /** Presales CRM API: PUT presales milestone fields only */
  onPresalesApiComplete?: (payload: PresalesCompleteTaskApiPayload) => Promise<void>;
  /** When feedback is Assigned (verify handoff), runs verify API instead of milestone PUT. */
  onPresalesVerify?: (payload: PresalesVerifyFromCompleteTaskPayload) => Promise<void>;
  /** Log `POST …/activity` with type CALL before opening the dialer. */
  onPhoneCall?: () => void | Promise<void>;
  userRole?: string;
  presalesHandedOff?: boolean;
  /** Show verify panel when Assigned is selected (parent gates by role / verified state). */
  presalesVerifyAvailable?: boolean;
  forcePresalesVerifyPanel?: boolean;
  salesExecutiveOptions?: PresalesSalesExecutiveOption[];
  salesExecutivesLoading?: boolean;
  salesExecutivesError?: string | null;
  salesExecutiveLabel?: (u: PresalesSalesExecutiveOption) => string;
  /** Needed to validate Configuration Scope before Meeting Scheduled. */
  leadType?: string;
  leadId?: string;
  /** After returning from Configuration Scope (meeting gate), reopen Schedule Hub Meeting. */
  resumeMeetingSchedule?: { meetingFeedback?: string } | null;
  onResumeMeetingConsumed?: () => void;
}) {
  const presalesMode = Boolean(onPresalesApiComplete);
  const presalesLeadVerified =
    lead.verified === true || isCrmLeadVerified(lead as unknown as import("@/lib/leads-filter").ApiLead);
  const defaultNextCallDate = useMemo(() => {
    return toDateTimeLocalValue(lead.followUpDate);
  }, [lead.followUpDate]);

  const [nextCallDate, setNextCallDate] = useState(defaultNextCallDate);
  const [feedback, setFeedback] = useState(lead.status);
  const [status, setStatus] = useState("");
  const [path, setPath] = useState("");
  const [note, setNote] = useState("");
  const [pendingAttachments, setPendingAttachments] = useState<File[]>([]);
  const [attachmentError, setAttachmentError] = useState("");
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [feedbackMappings, setFeedbackMappings] = useState<SubStatusMapping[]>(
    [],
  );
  const [feedbackLoading, setFeedbackLoading] = useState(false);
  const [feedbackError, setFeedbackError] = useState("");
  const [showErrors, setShowErrors] = useState(false);
  const [apiBusy, setApiBusy] = useState(false);
  const [apiError, setApiError] = useState("");
  const [gatePopupMessage, setGatePopupMessage] = useState("");
  const [hubMeetingOpen, setHubMeetingOpen] = useState(false);
  const [hubMeetingBusy, setHubMeetingBusy] = useState(false);
  const [hubMeetingError, setHubMeetingError] = useState("");
  const [designerEmailMissingOpen, setDesignerEmailMissingOpen] = useState(false);
  const [designerEmailMissingName, setDesignerEmailMissingName] = useState("");
  const [configScopeGateBusy, setConfigScopeGateBusy] = useState(false);
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const [cancelAppointmentsLoading, setCancelAppointmentsLoading] = useState(false);
  const [leadAppointments, setLeadAppointments] = useState<AppointmentRow[]>([]);
  const [selectedCancelIds, setSelectedCancelIds] = useState<number[]>([]);
  // --- Conflict detection state ---
  const [conflictDialogOpen, setConflictDialogOpen] = useState(false);
  const [conflictMeetings, setConflictMeetings] = useState<AppointmentRow[]>([]);
  const [conflictBusy, setConflictBusy] = useState(false);
  /** The feedback value that triggered the conflict check — needed when user resolves conflict. */
  const pendingScheduleFeedbackRef = useRef<string>("");
  /** Pending Renovation feedback label while confirm popup is open (not committed yet). */
  const pendingRenovationLabelRef = useRef<string>("");
  const [renovationConfirmOpen, setRenovationConfirmOpen] = useState(false);
  const [lostReason, setLostReason] = useState("");
  const [verifyPincode, setVerifyPincode] = useState("");
  const [verifySalesExecutiveId, setVerifySalesExecutiveId] = useState("");
  const [modalBudget, setModalBudget] = useState(lead.budget ?? "");
  const [modalPropertyNotes, setModalPropertyNotes] = useState(lead.propertyNotes ?? "");
  const [modalConfiguration, setModalConfiguration] = useState(lead.configuration ?? "");
  const [modalBookingType, setModalBookingType] = useState(lead.bookingType ?? "");
  const [modalPossessionDate, setModalPossessionDate] = useState(lead.possessionDate ?? "");
  const minNextCallDate = getTodayStartDateTimeLocal();
  /** Sticky until Complete Task closes so open-reset remounts still reopen Schedule Hub Meeting. */
  const resumeMeetingSessionRef = useRef<{ meetingFeedback?: string } | null>(null);
  /** Latest Connection-field check. The resume effect runs before this render's consts exist. */
  const missingConnectionScheduleMessageRef = useRef<(feedbackLabel?: string) => string | null>(
    () => null,
  );
  /** Set after Configuration Scope is submitted from this meeting, so later checks only warn. */
  const scopeSubmittedForScheduleRef = useRef(false);
  /** Set after an existing meeting is cancelled in this session, so the new booking only warns. */
  const scheduleAfterCancelRef = useRef(false);
  const openScheduleAfterChecksRef = useRef<(feedbackValue: string) => Promise<void>>(
    async () => {},
  );
  const [scheduleScopeWarning, setScheduleScopeWarning] = useState("");
  const [rescheduleAppointmentId, setRescheduleAppointmentId] = useState<number | null>(null);

  const minAppointmentDate = useMemo(() => {
    const d = new Date();
    return d.toISOString().slice(0, 10);
  }, []);

  const scheduleMode = Boolean(
    onApiComplete &&
      !presalesMode &&
      isMeetingScheduleSubstage(feedback),
  );
  const cancelMode = Boolean(
    onApiComplete &&
      !presalesMode &&
      isMeetingCancelledSubstage(pipelineSubStageLabel(feedback)),
  );

  /** Hide the Budget / Property notes / Configuration hint once all are filled on the lead. */
  const showLeadPropertyGateFooterHint = useMemo(
    () => missingLeadPropertyGateFields(lead).length > 0,
    [lead.budget, lead.propertyNotes, lead.configuration, lead.bookingType, lead.possessionDate],
  );

  useEffect(() => {
    if (resumeMeetingSchedule) {
      resumeMeetingSessionRef.current = resumeMeetingSchedule;
      onResumeMeetingConsumed?.();
    }
  }, [onResumeMeetingConsumed, resumeMeetingSchedule]);

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      resumeMeetingSessionRef.current = null;
      scopeSubmittedForScheduleRef.current = false;
      scheduleAfterCancelRef.current = false;
      setRescheduleAppointmentId(null);
      setScheduleScopeWarning("");
      setGatePopupMessage("");
      return;
    }

    // Only reset form when Complete Task newly opens — not while it stays open under Configuration Scope.
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (!justOpened) return;

    const pendingResume =
      onApiComplete && !presalesMode ? resumeMeetingSessionRef.current : null;

    const resumeFeedback = pendingResume?.meetingFeedback?.trim();
    const nextFeedback =
      resumeFeedback && isMeetingScheduleSubstage(resumeFeedback)
        ? resumeFeedback
        : pendingResume
          ? "Meeting Scheduled"
          : lead.status;

    setNextCallDate(defaultNextCallDate);
    setFeedback(nextFeedback);
    setStatus("");
    setPath("");
    setNote("");
    setPendingAttachments([]);
    setAttachmentError("");
    setFeedbackMappings([]);
    setShowErrors(false);
    setHubMeetingOpen(false);
    setHubMeetingBusy(false);
    setHubMeetingError("");
    setConfigScopeGateBusy(false);
    setCancelConfirmed(false);
    setCancelAppointmentsLoading(false);
    setLeadAppointments([]);
    setSelectedCancelIds([]);
    setApiError("");
    setGatePopupMessage("");
    setRenovationConfirmOpen(false);
    pendingRenovationLabelRef.current = "";
    setLostReason(lead.lostReason?.trim() ?? "");
    setVerifyPincode(lead.pincode?.trim() ?? "");
    setVerifySalesExecutiveId("");
    setModalBudget(lead.budget ?? "");
    setModalPropertyNotes(lead.propertyNotes ?? "");
    setModalConfiguration(lead.configuration ?? "");
    setModalBookingType(lead.bookingType ?? "");
    setModalPossessionDate(lead.possessionDate ?? "");
  }, [
    defaultNextCallDate,
    lead.budget,
    lead.configuration,
    lead.bookingType,
    lead.possessionDate,
    lead.lostReason,
    lead.pincode,
    lead.propertyNotes,
    lead.status,
    onApiComplete,
    open,
    presalesMode,
  ]);

  // Load all Hub meetings for this lead when cancel feedback is selected.
  useEffect(() => {
    if (!open || !cancelMode || !leadId?.trim()) {
      setCancelAppointmentsLoading(false);
      setLeadAppointments([]);
      setSelectedCancelIds([]);
      return;
    }

    let cancelled = false;
    setCancelAppointmentsLoading(true);
    void findAllAppointmentsForLead(leadId, { designerName: lead.designerName })
      .then((rows) => {
        if (cancelled) return;
        setLeadAppointments(rows);
        if (rows.length === 1 && rows[0].id != null) {
          setSelectedCancelIds([rows[0].id]);
        } else {
          setSelectedCancelIds([]);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLeadAppointments([]);
          setSelectedCancelIds([]);
        }
      })
      .finally(() => {
        if (!cancelled) setCancelAppointmentsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [cancelMode, lead.designerName, leadId, open]);

  // After Configuration Scope save from a meeting gate: reopen Schedule Hub Meeting only.
  useEffect(() => {
    if (!open) return;

    const applyResume = (meetingFeedback?: string) => {
      if (!onApiComplete || presalesMode) return;
      const nextFeedback =
        meetingFeedback?.trim() && isMeetingScheduleSubstage(meetingFeedback)
          ? meetingFeedback.trim()
          : "Meeting Scheduled";
      resumeMeetingSessionRef.current = { meetingFeedback: nextFeedback };
      scopeSubmittedForScheduleRef.current = true;
      setFeedback(nextFeedback);
      onResumeMeetingConsumed?.();
      void openScheduleAfterChecksRef.current(nextFeedback);
    };

    if (resumeMeetingSchedule) {
      applyResume(resumeMeetingSchedule.meetingFeedback);
    }

    const onResumeMeeting = (event: Event) => {
      const detail = (event as CustomEvent<ResumeMeetingScheduleDetail>).detail;
      if (!detail) return;
      const expectedLeadId = (leadId ?? lead.id ?? "").trim();
      if (detail.leadId && expectedLeadId && detail.leadId !== expectedLeadId) return;
      applyResume(detail.meetingFeedback);
    };

    window.addEventListener(RESUME_MEETING_SCHEDULE_EVENT, onResumeMeeting);
    return () => window.removeEventListener(RESUME_MEETING_SCHEDULE_EVENT, onResumeMeeting);
  }, [
    lead.id,
    leadId,
    onApiComplete,
    onResumeMeetingConsumed,
    open,
    presalesMode,
    resumeMeetingSchedule,
  ]);

  // After Configuration Scope finalize, apply BHK / booking so Meeting gate does not use stale modal state.
  useEffect(() => {
    if (!open) return;
    const onScopeUpdated = (event: Event) => {
      const detail = (event as CustomEvent<ConfigurationScopeUpdatedDetail>).detail;
      if (!detail) return;
      const expectedLeadId = (leadId ?? lead.id ?? "").trim();
      if (detail.leadId && expectedLeadId && detail.leadId !== expectedLeadId) return;
      if (detail.configuration?.trim()) {
        setModalConfiguration(detail.configuration.trim());
      }
      if (detail.bookingType?.trim()) {
        setModalBookingType(detail.bookingType.trim());
      }
    };
    window.addEventListener(CONFIGURATION_SCOPE_UPDATED_EVENT, onScopeUpdated);
    return () => window.removeEventListener(CONFIGURATION_SCOPE_UPDATED_EVENT, onScopeUpdated);
  }, [lead.id, leadId, open]);

  useEffect(() => {
    if (!open) {
      return;
    }

    let cancelled = false;

    async function loadSubStatuses() {
      setFeedbackLoading(true);
      setFeedbackError("");

      try {
        let mappings: SubStatusMapping[] = [];
        let nestedForOrder: CrmNestedStage[] = [];
        const pipelineRole = presalesMode
          ? "PRESALES_EXECUTIVE"
          : crmPipelineRoleParam(userRole);
        const currentStage = presalesMode
          ? (lead.stageBlock?.presalesMilestoneStage?.trim() || "Fresh Data")
          : (lead.stageBlock?.milestoneStage?.trim() ?? "");
        const currentCategory = presalesMode
          ? (lead.stageBlock?.presalesMilestoneCategory?.trim() ?? "")
          : (lead.stageBlock?.milestoneStageCategory?.trim() ?? "");
        const currentSubStage = presalesMode
          ? (lead.stageBlock?.presalesMilestoneSubStage?.trim() ?? "")
          : (lead.stageBlock?.milestoneSubStage?.trim() ?? lead.status?.trim() ?? "");

        try {
          if (presalesMode) {
            const [completeTaskPipeline, fullPresalesPipeline] = await Promise.all([
              fetchCrmPipeline({
                nested: true,
                forCompleteTask: true,
                currentStage: currentStage || "Fresh Data",
                role: pipelineRole,
              }),
              fetchCrmPipeline({ nested: true, role: pipelineRole }),
            ]);
            nestedForOrder =
              fullPresalesPipeline.nested?.length
                ? fullPresalesPipeline.nested
                : completeTaskPipeline.nested ?? [];
            mappings = resolveCompleteTaskMappings({
              completeTaskEntries: completeTaskPipeline.entries ?? [],
              nested: nestedForOrder,
              presalesMode: true,
              currentStage: currentStage || "Fresh Data",
              currentCategory,
              currentSubStage,
              applyPresalesClientFilter: false,
            });
          } else {
            const salesCurrentStage = (
              lead.stageBlock?.milestoneStage ??
              lead.status ??
              ""
            ).trim();

            const mergeUniqueMappings = (
              primary: SubStatusMapping[],
              secondary: SubStatusMapping[],
            ): SubStatusMapping[] => {
              const out: SubStatusMapping[] = [];
              const seen = new Set<string>();
              for (const row of [...primary, ...secondary]) {
                const stage = String(row.stage ?? "").trim();
                const stageCategory = String(row.stageCategory ?? "").trim();
                const subStageName = String(row.subStageName ?? "").trim();
                if (!stage) continue;
                const key = `${stage}||${stageCategory}||${subStageName}`;
                if (seen.has(key)) continue;
                seen.add(key);
                out.push({ stage, stageCategory, subStageName });
              }
              return out;
            };

            const [completeTaskPipeline, fullPipeline] = await Promise.all([
              fetchCrmPipeline({
                nested: true,
                forCompleteTask: true,
                currentStage: salesCurrentStage || undefined,
              }),
              fetchCrmPipeline({ nested: true, role: pipelineRole }),
            ]);
            nestedForOrder =
              fullPipeline.nested?.length
                ? fullPipeline.nested
                : completeTaskPipeline.nested ?? [];
            const completeTaskMappings = (completeTaskPipeline.entries ?? []).map(
              (e) => ({
                stage: String(e.stage ?? "").trim(),
                stageCategory: String(e.stageCategory ?? "").trim(),
                subStageName: String(e.subStageName ?? "").trim(),
              }),
            );
            const currentStageMappings = (fullPipeline.entries ?? [])
              .filter((e) => {
                const stage = String(e.stage ?? "").trim().toLowerCase();
                return stage && stage === salesCurrentStage.trim().toLowerCase();
              })
              .map((e) => ({
                stage: String(e.stage ?? "").trim(),
                stageCategory: String(e.stageCategory ?? "").trim(),
                subStageName: String(e.subStageName ?? "").trim(),
              }));
            mappings = mergeUniqueMappings(
              currentStageMappings,
              completeTaskMappings,
            );
            if (mappings.length === 0) {
              mappings = completeTaskMappings;
            }
            if (nestedForOrder.length > 0) {
              mappings = sortMappingsByNestedPipelineOrder(nestedForOrder, mappings);
            }
          }
        } catch (pipelineError) {
          // Fallback to existing milestone endpoint only if complete-task
          // filtered endpoint is not reachable.
          const subStatusQs = new URLSearchParams({ resource: "sub-status" });
          if (presalesMode && pipelineRole) {
            subStatusQs.set("role", pipelineRole);
          }
          const response = await fetch(
            `/api/milestone-count?${subStatusQs.toString()}`,
            {
              method: "GET",
              cache: "no-store",
            },
          );

          if (!response.ok) {
            throw new Error(`Request failed with ${response.status}`);
          }

          const data: { mappings?: SubStatusMapping[] } = await response.json();
          const raw = Array.isArray(data.mappings) ? data.mappings : [];
          const normalized = raw.map((m) => ({
            stage: String(m.stage ?? "").trim(),
            stageCategory: String(m.stageCategory ?? "").trim(),
            subStageName: String(m.subStageName ?? "").trim(),
          }));
          mappings = presalesMode
            ? normalized.filter((m) => isPresalesTopLevelStage(m.stage))
            : normalized;
          if (mappings.length === 0) {
            throw pipelineError;
          }
          if (nestedForOrder.length === 0) {
            try {
              const orderPipeline = await fetchCrmPipeline({
                nested: true,
                role: pipelineRole,
              });
              nestedForOrder = orderPipeline.nested ?? [];
            } catch {
              // keep fallback order as returned
            }
          }
          mappings = sortMappingsByNestedPipelineOrder(nestedForOrder, mappings);
        }

        if (!cancelled) {
          if (!presalesMode && !mappings.some((m) => m.subStageName.trim().toUpperCase() === "RENOVATION")) {
            let insertIdx = mappings.length;
            for (let i = 0; i < mappings.length; i++) {
              if (mappings[i].stage.trim().toLowerCase() === "discovery") {
                insertIdx = i + 1;
              }
            }
            mappings.splice(insertIdx, 0, {
              stage: "Discovery",
              stageCategory: "Discovery Won",
              subStageName: "Renovation",
            });
          }
          // PE/PM: always expose Data Conversion → Won → Assigned for verify handoff.
          if (
            presalesMode &&
            !presalesLeadVerified &&
            !presalesHandedOff &&
            !mappings.some((m) =>
              isPresalesVerifyHandoffSelection({
                stage: m.stage,
                category: m.stageCategory,
                subStage: m.subStageName,
              }),
            )
          ) {
            mappings.push({
              stage: "Data Conversion",
              stageCategory: "Won",
              subStageName: "Assigned",
            });
          }
          setFeedbackMappings(mappings);
          if (presalesMode) {
            const presetSub =
              lead.stageBlock?.presalesMilestoneSubStage?.trim() ?? "";
            const preset = presetSub
              ? mappings.find((m) => m.subStageName.trim() === presetSub)
              : undefined;
            if (preset) {
              const sub = preset.subStageName.trim();
              const st = preset.stage.trim();
              const feedbackLabel =
                sub && !sub.toLowerCase().includes(st.toLowerCase())
                  ? `${sub} (${st})`
                  : sub;
              setFeedback(feedbackLabel);
              setStatus(preset.stage);
              setPath(preset.stageCategory);
            } else {
              setFeedback("");
              setStatus("");
              setPath("");
            }
          } else {
            setFeedback("");
            setStatus("");
            setPath("");
          }
        }
      } catch (error) {
        if (!cancelled) {
          setFeedbackError(
            error instanceof Error
              ? error.message
              : "Could not load feedback options",
          );
          setFeedbackMappings([]);
          setFeedback("");
          setStatus("");
          setPath("");
        }
      } finally {
        if (!cancelled) {
          setFeedbackLoading(false);
        }
      }
    }

    loadSubStatuses();

    return () => {
      cancelled = true;
    };
  }, [
    lead.stageBlock?.milestoneStage,
    lead.stageBlock?.milestoneStageCategory,
    lead.stageBlock?.milestoneSubStage,
    lead.stageBlock?.presalesMilestoneStage,
    lead.stageBlock?.presalesMilestoneCategory,
    lead.stageBlock?.presalesMilestoneSubStage,
    lead.status,
    open,
    presalesMode,
    presalesLeadVerified,
    presalesHandedOff,
    userRole,
  ]);

  useEffect(() => {
    if (!open) {
      setHubMeetingOpen(false);
      setHubMeetingError("");
    }
  }, [open]);

  const presalesOnFreshData = useMemo(
    () =>
      presalesMode &&
      normalizeStageKey(
        lead.stageBlock?.presalesMilestoneStage?.trim() || "Fresh Data",
      ) === "fresh data",
    [lead.stageBlock?.presalesMilestoneStage, presalesMode],
  );

  const feedbackOptions = useMemo<FeedbackOption[]>(() => {
    const seen = new Set<string>();
    const rows: FeedbackOption[] = [];
    for (const m of feedbackMappings) {
      const stage = m.stage.trim();
      const stageCategory = m.stageCategory.trim();
      const subStageName = m.subStageName.trim();
      if (!stage) continue;
      if (!presalesMode && subStageName && !isManualCompleteTaskSubstage(subStageName)) {
        continue;
      }
      if (subStageName.trim().toUpperCase() === "RENOVATION") {
        const renovationStage = presalesMode
          ? lead.stageBlock?.presalesMilestoneStage
          : lead.stageBlock?.milestoneStage;
        const renovationSub = presalesMode
          ? lead.stageBlock?.presalesMilestoneSubStage
          : lead.stageBlock?.milestoneSubStage;
        const renovationCat = presalesMode
          ? lead.stageBlock?.presalesMilestoneCategory
          : lead.stageBlock?.milestoneStageCategory;
        if (
          !isRenovationCompleteTaskOptionAllowed(
            renovationStage,
            renovationSub,
            renovationCat,
          )
        ) {
          continue;
        }
      }
      if (presalesMode && !isPresalesTopLevelStage(stage)) continue;
      const stageKey = stage.toLowerCase();
      const subKey = subStageName.toLowerCase();
      const label = presalesMode
        ? subStageName && !subKey.includes(stageKey)
          ? `${subStageName} (${stage})`
          : subStageName || stage
        : subStageName || stage;
      const key = `${stage}||${stageCategory}||${label}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push({ label, stage, stageCategory, subStageName });
    }
    return rows;
  }, [
    feedbackMappings,
    presalesMode,
    lead.stageBlock?.milestoneStage,
    lead.stageBlock?.milestoneSubStage,
    lead.stageBlock?.milestoneStageCategory,
    lead.stageBlock?.presalesMilestoneStage,
    lead.stageBlock?.presalesMilestoneSubStage,
    lead.stageBlock?.presalesMilestoneCategory,
  ]);
  const budgetOptions = useMemo(() => {
    const normalizedBudget = (lead.budget ?? "").trim();
    return normalizedBudget && !BUDGET_OPTIONS.includes(normalizedBudget)
      ? [normalizedBudget, ...BUDGET_OPTIONS]
      : BUDGET_OPTIONS;
  }, [lead.budget]);
  const configurationOptions = useMemo(() => {
    const normalizedConfiguration = (lead.configuration ?? "").trim();
    return normalizedConfiguration &&
      !CONFIGURATION_OPTIONS.some((option) => option === normalizedConfiguration)
      ? [normalizedConfiguration, ...CONFIGURATION_OPTIONS]
      : CONFIGURATION_OPTIONS;
  }, [lead.configuration]);

  const feedbackSelectEnabled = !feedbackLoading && feedbackOptions.length > 0;
  const feedbackPlaceholder = feedbackLoading
    ? "Loading feedback options…"
    : feedbackOptions.length > 0
      ? "Select feedback"
      : feedbackError
        ? "Could not load options"
        : "No feedback options for this stage";
  useEffect(() => {
    const selected = feedbackOptions.find((m) => m.label === feedback);
    if (selected) {
      if (status !== selected.stage) setStatus(selected.stage);
      if (path !== selected.stageCategory) setPath(selected.stageCategory);
      return;
    }
    if (!feedback.trim()) {
      if (status) setStatus("");
      if (path) setPath("");
    }
  }, [feedback, feedbackOptions, path, status]);
  const selectedFeedbackOption = useMemo(
    () => feedbackOptions.find((m) => m.label === feedback),
    [feedback, feedbackOptions],
  );

  const isHoldSubstageSelected = useMemo(() => {
    if (!selectedFeedbackOption) return false;
    const subStage = selectedFeedbackOption.subStageName.trim();
    return (
      subStage === "Discovery Hold" ||
      subStage === "Connection Hold" ||
      subStage === "Experience & Design Hold" ||
      subStage === "Decision Hold" ||
      subStage.toLowerCase().includes("hold")
    );
  }, [selectedFeedbackOption]);
  const verifyHandoffMode = Boolean(
    presalesMode &&
      presalesVerifyAvailable &&
      onPresalesVerify &&
      !presalesLeadVerified &&
      !presalesHandedOff &&
      (forcePresalesVerifyPanel ||
        (selectedFeedbackOption &&
          isPresalesVerifyHandoffSelection({
            stage: selectedFeedbackOption.stage,
            category: selectedFeedbackOption.stageCategory,
            subStage: selectedFeedbackOption.subStageName,
            feedbackLabel: feedback,
          }))),
  );
  const presalesDataConversionWonVisible = useMemo(
    () =>
      presalesMode &&
      !presalesLeadVerified &&
      !presalesHandedOff &&
      feedbackOptions.some(
        (o) =>
          normalizeStageKey(o.stage) === "data conversion" &&
          isWonCategory(o.stageCategory),
      ),
    [feedbackOptions, presalesHandedOff, presalesLeadVerified, presalesMode],
  );
  const reasonRequired = requiresResoneField(path, feedback);
  const isClosedWonCustomer =
    !presalesMode &&
    status.trim() === "Closed" &&
    path.trim() === "Closed Won" &&
    (feedback.trim() === "Booking Done (Booking)" ||
      feedback.trim() === "Token Done");
  const renovationFeedbackLocked = isRenovationFeedbackLocked(
    lead.stageBlock?.renovationAssigned,
    lead.stageBlock?.milestoneStage,
    lead.stageBlock?.milestoneSubStage,
    lead.stageBlock?.milestoneStageCategory,
    lead.stageBlock?.presalesMilestoneStage,
    lead.stageBlock?.presalesMilestoneSubStage,
    lead.stageBlock?.presalesMilestoneCategory,
  );
  /** Data Conversion / Won / Renovation — Complete Task PUT handoff (never Verify API). */
  const isPresalesRenovationSelected = Boolean(
    presalesMode &&
      !presalesLeadVerified &&
      !presalesHandedOff &&
      selectedFeedbackOption &&
      !renovationFeedbackLocked &&
      isRenovationFeedbackOptionPath({
        stage: selectedFeedbackOption.stage,
        stageCategory: selectedFeedbackOption.stageCategory,
        subStageName: selectedFeedbackOption.subStageName,
        presalesMode: true,
      }) &&
      isPresalesRenovationHandoffSelection({
        stage: selectedFeedbackOption.stage,
        category: selectedFeedbackOption.stageCategory,
        subStage: selectedFeedbackOption.subStageName,
        feedbackLabel: feedback,
      }),
  );
  const noFollowUpRequired = presalesMode
    ? isLostCategory(path) || verifyHandoffMode || isPresalesRenovationSelected
    : reasonRequired || isClosedWonCustomer;

  const nextCallDateMissing =
    !scheduleMode &&
    !cancelMode &&
    !noFollowUpRequired &&
    !verifyHandoffMode &&
    nextCallDate.trim().length === 0;
  const verifyPincodeMissing =
    (verifyHandoffMode || isPresalesRenovationSelected) &&
    verifyPincode.trim().length === 0;
  const resoneMissing = Boolean(
    (onApiComplete || presalesMode) && reasonRequired && lostReason.trim().length === 0,
  );
  const noteMissing = scheduleMode ? false : note.trim().length === 0;
  const feedbackMissing = feedback.trim().length === 0;

  const needsLeadPropertyGate = useMemo(() => {
    return requiresLeadPropertyGateForCompleteTask({
      currentMilestoneStage: lead.stageBlock?.milestoneStage,
      currentMilestoneSubStage: lead.stageBlock?.milestoneSubStage,
      currentMilestoneStageCategory: lead.stageBlock?.milestoneStageCategory,
      currentStatus: lead.status,
      newMilestoneStage: status,
      newStageCategory: path,
      cancelMode,
    });
  }, [lead, status, path, cancelMode]);

  missingConnectionScheduleMessageRef.current = (feedbackLabel?: string) => {
    const selected = feedbackLabel
      ? feedbackOptions.find((option) => option.label === feedbackLabel)
      : undefined;
    const gateOn = requiresLeadPropertyGateForCompleteTask({
      currentMilestoneStage: lead.stageBlock?.milestoneStage,
      currentMilestoneSubStage: lead.stageBlock?.milestoneSubStage,
      currentMilestoneStageCategory: lead.stageBlock?.milestoneStageCategory,
      currentStatus: lead.status,
      newMilestoneStage: selected?.stage || status,
      newStageCategory: selected?.stageCategory || path,
      cancelMode,
    });
    if (presalesMode || !gateOn) return null;
    const missing = missingLeadPropertyGateFields(
      resolveModalGateFields(lead, {
        budget: modalBudget,
        propertyNotes: modalPropertyNotes,
        configuration: modalConfiguration,
        bookingType: modalBookingType,
      }),
    );
    if (missing.length === 0) return null;
    return `Please fill ${missing.join(", ")} below before scheduling.`;
  };

  const emailMissingForMeeting = scheduleMode && !isValidEmail(lead.email);

  const resolvedConfigLeadType = useMemo((): CrmLeadType | null => {
    if (leadType && isCrmLeadType(leadType)) return leadType;
    return null;
  }, [leadType]);

  const resolvedConfigLeadId = (leadId ?? lead.id ?? "").trim();

  /**
   * Hard Configuration Scope gate only for the first Meeting Scheduled.
   * Reschedule, a booking after cancel, or a scope form already submitted this time only warns.
   * A site-visit date or Fix Appointment is not a completed Meeting Scheduled.
   */
  const isRepeatMeetingSchedule = (feedbackLabel?: string) => {
    if (scopeSubmittedForScheduleRef.current || scheduleAfterCancelRef.current) return true;
    if (rescheduleAppointmentId != null) return true;
    const selected = feedbackLabel
      ? feedbackOptions.find((option) => option.label === feedbackLabel)
      : undefined;
    const chosen = pipelineSubStageLabel(selected?.subStageName || feedbackLabel || "");
    if (chosen !== "Meeting Scheduled") return true;
    const current = pipelineSubStageLabel(
      lead.stageBlock?.milestoneSubStage || lead.status || "",
    );
    return (
      current === "Meeting Scheduled" ||
      isMeetingRescheduledSubstage(current) ||
      isMeetingCancelledSubstage(current)
    );
  };

  /** Returns true when the scheduler may open. First booking still opens Configuration Scope. */
  const ensureConfigScopeReadyForMeeting = async (options?: {
    setError?: (message: string) => void;
    meetingFeedback?: string;
  }): Promise<boolean> => {
    const meetingFeedback =
      options?.meetingFeedback?.trim() ||
      (isMeetingScheduleSubstage(feedback) ? feedback : undefined);
    const warnAndAllow = (message: string) => {
      setScheduleScopeWarning(message);
      return true;
    };

    if (!resolvedConfigLeadType || !resolvedConfigLeadId) {
      if (isRepeatMeetingSchedule(meetingFeedback)) {
        return warnAndAllow(
          "Configuration Scope could not be checked. You can still schedule this meeting.",
        );
      }
      options?.setError?.(
        "Configuration Scope could not be checked. Complete it before scheduling this meeting.",
      );
      return false;
    }

    setConfigScopeGateBusy(true);
    try {
      let requirements;
      let loadFailed = false;
      try {
        requirements = await getConfigurationScopeRequirements(
          resolvedConfigLeadType,
          resolvedConfigLeadId,
        );
      } catch {
        requirements = null;
        loadFailed = true;
      }

      if (loadFailed || !requirements) {
        if (isRepeatMeetingSchedule(meetingFeedback)) {
          return warnAndAllow(
            "Configuration Scope could not be loaded. You can still schedule this meeting.",
          );
        }
        options?.setError?.(
          "Configuration Scope could not be loaded. Complete it before scheduling this meeting.",
        );
        notifyOpenConfigurationScope({
          leadType: resolvedConfigLeadType,
          leadId: resolvedConfigLeadId,
          highlightMissing: true,
          reason: "meeting-scheduled",
          meetingFeedback,
        });
        if (meetingFeedback && isMeetingScheduleSubstage(meetingFeedback)) {
          setFeedback(meetingFeedback);
        }
        setHubMeetingOpen(false);
        return false;
      }

      // BHK lives on the lead row (not configuration-scope). Re-fetch so a just-saved
      // Configuration Scope finalize is visible even if parent lead props are still stale.
      let configuration =
        (modalConfiguration || lead.configuration || "").trim();
      let bookingType =
        (modalBookingType || lead.bookingType || requirements.bookingType || "").trim();
      try {
        const detailJson = await getLeadDetail(
          resolvedConfigLeadType,
          resolvedConfigLeadId,
        );
        const mapped = detailJsonToLead(detailJson, resolvedConfigLeadType);
        if (mapped.configuration?.trim()) {
          configuration = mapped.configuration.trim();
          setModalConfiguration(configuration);
        }
        if (mapped.bookingType?.trim()) {
          bookingType = mapped.bookingType.trim();
          setModalBookingType(bookingType);
        }
      } catch {
        /* keep modal / lead values */
      }

      const coherent = withCoherentPropertyNameFields(requirements);

      let hasFloorPlan = hasLeadFloorPlan(lead);
      try {
        const floorPlanMeta = await getLeadFloorPlanMeta(
          resolvedConfigLeadType,
          resolvedConfigLeadId,
        );
        if (
          floorPlanMeta &&
          (floorPlanMeta.s3Key.trim() ||
            floorPlanMeta.publicLink.trim() ||
            floorPlanMeta.viewPath.trim())
        ) {
          hasFloorPlan = true;
        }
      } catch {
        /* keep the floor plan already on the open lead */
      }

      const issues = validateConfigurationScopeForMeeting({
        requirements: coherent,
        configuration,
        bookingType: bookingType || coherent.bookingType,
        hasFloorPlan,
      });

      if (issues.length === 0) {
        setScheduleScopeWarning("");
        return true;
      }

      const summary = configurationScopeValidationSummary(issues);
      if (isRepeatMeetingSchedule(meetingFeedback)) {
        return warnAndAllow(
          summary
            ? `${summary} You can still schedule this meeting.`
            : "Some Configuration Scope details are still open. You can still schedule this meeting.",
        );
      }

      setScheduleScopeWarning("");
      options?.setError?.(summary);
      notifyOpenConfigurationScope({
        leadType: resolvedConfigLeadType,
        leadId: resolvedConfigLeadId,
        highlightMissing: true,
        reason: "meeting-scheduled",
        meetingFeedback,
      });
      // Keep Complete Task open under Configuration Scope so Schedule Hub Meeting
      // can reopen immediately after scope is saved.
      if (meetingFeedback && isMeetingScheduleSubstage(meetingFeedback)) {
        setFeedback(meetingFeedback);
      }
      setHubMeetingOpen(false);
      return false;
    } finally {
      setConfigScopeGateBusy(false);
    }
  };

  const openScheduleMeetingAfterConflictCheck = async (feedbackValue: string) => {
    setRescheduleAppointmentId(null);
    // Step 1: First booking still requires Configuration Scope. Later bookings only warn.
    const ready = await ensureConfigScopeReadyForMeeting({
      setError: (message) => setApiError(message),
      meetingFeedback: feedbackValue,
    });
    if (!ready) {
      setHubMeetingOpen(false);
      return;
    }

    const gateMessage = missingConnectionScheduleMessageRef.current(feedbackValue);
    if (gateMessage) {
      setHubMeetingOpen(false);
      setShowErrors(true);
      setApiError(gateMessage);
      return;
    }

    // Step 2: Check for existing upcoming meetings for this lead
    const effectiveLeadId = (leadId ?? lead.id ?? "").trim();
    if (effectiveLeadId) {
      try {
        const upcoming = await fetchUpcomingAppointmentsForLead(effectiveLeadId);
        if (upcoming.length > 0) {
          pendingScheduleFeedbackRef.current = feedbackValue;
          setConflictMeetings(upcoming);
          setConflictDialogOpen(true);
          setHubMeetingOpen(false);
          return;
        }
      } catch {
        setScheduleScopeWarning(
          (current) =>
            current ||
            "Existing meetings could not be checked. You can still schedule this meeting.",
        );
      }
    }

    setHubMeetingOpen(true);
    setHubMeetingError("");
    setApiError("");
  };
  openScheduleAfterChecksRef.current = openScheduleMeetingAfterConflictCheck;

  const handleConflictChoice = async (choice: MeetingConflictChoice) => {
    setConflictDialogOpen(false);
    const fb = pendingScheduleFeedbackRef.current || feedback;

    if (choice.action === "reschedule") {
      const rescheduleOption = feedbackOptions.find(
        (option) =>
          isMeetingRescheduledSubstage(option.subStageName) ||
          isMeetingRescheduledSubstage(option.label),
      );
      const keepDrr =
        isDesignRefinementSchedulingSubstage(fb) ||
        isDesignRefinementSchedulingSubstage(lead.stageBlock?.milestoneSubStage || "") ||
        isDesignRefinementSchedulingSubstage(lead.status || "");
      setRescheduleAppointmentId(choice.appointmentId);
      setFeedback(keepDrr ? fb : rescheduleOption?.label || fb);
      setHubMeetingOpen(true);
      setHubMeetingError("");
      setApiError("");
      return;
    }

    if (choice.action === "cancel_and_new") {
      setConflictBusy(true);
      try {
        await deleteAppointment(choice.appointmentId);
      } catch (error) {
        setHubMeetingOpen(false);
        setApiError(
          error instanceof Error
            ? error.message
            : "Could not cancel the existing meeting. A new meeting was not opened.",
        );
        return;
      } finally {
        setConflictBusy(false);
      }
      scheduleAfterCancelRef.current = true;
      setRescheduleAppointmentId(null);
      setFeedback(fb);
      setHubMeetingOpen(true);
      setHubMeetingError("");
      setApiError("");
      return;
    }

    setRescheduleAppointmentId(null);
    setFeedback(fb);
    setHubMeetingOpen(true);
    setHubMeetingError("");
    setApiError("");
  };

  const isRenovationFeedbackOption = (option: FeedbackOption | undefined): boolean =>
    Boolean(
      option &&
        isRenovationFeedbackOptionPath({
          stage: option.stage,
          stageCategory: option.stageCategory,
          subStageName: option.subStageName,
          presalesMode,
        }),
    );

  const applyFeedbackSelection = async (value: string) => {
    setFeedback(value);
    if (onApiComplete && !presalesMode && isMeetingScheduleSubstage(value)) {
      await openScheduleMeetingAfterConflictCheck(value);
    } else {
      setHubMeetingOpen(false);
    }
  };

  const handleFeedbackSelect = async (value: string) => {
    const option = feedbackOptions.find((o) => o.label === value);
    // Renovation: confirm popup before committing selection (no PUT until Save).
    // Sales: Discovery → Discovery Won → Renovation
    // Presales: Data Conversion → Won → Renovation
    if (isRenovationFeedbackOption(option) && !renovationFeedbackLocked) {
      pendingRenovationLabelRef.current = value;
      setRenovationConfirmOpen(true);
      return;
    }
    await applyFeedbackSelection(value);
  };

  const handleRenovationConfirmCancel = () => {
    pendingRenovationLabelRef.current = "";
    setRenovationConfirmOpen(false);
  };

  const handleRenovationConfirmAccept = () => {
    const label = pendingRenovationLabelRef.current.trim();
    pendingRenovationLabelRef.current = "";
    setRenovationConfirmOpen(false);
    if (!label) return;
    void applyFeedbackSelection(label);
  };

  const handleHubMeetingConfirm = async (payload: ScheduleHubMeetingConfirmPayload) => {
    if (emailMissingForMeeting) {
      setHubMeetingError(
        "Add a valid customer email on the lead (Lead tab) before scheduling.",
      );
      return;
    }

    if (!onApiComplete) return;

    if (!presalesMode) {
      const configReady = await ensureConfigScopeReadyForMeeting({
        setError: (message) => setHubMeetingError(message),
        meetingFeedback: feedback,
      });
      if (!configReady) return;

      const effectivelyMissingFields = missingLeadPropertyGateFields(
        resolveModalGateFields(lead, {
          budget: modalBudget,
          propertyNotes: modalPropertyNotes,
          configuration: modalConfiguration,
          bookingType: modalBookingType,
        }),
      );

      if (needsLeadPropertyGate && effectivelyMissingFields.length > 0) {
        const gateMessage = `Please fill ${effectivelyMissingFields.join(", ")} below before scheduling.`;
        setShowErrors(true);
        setApiError(gateMessage);
        setHubMeetingError(gateMessage);
        setHubMeetingOpen(false);
        return;
      }
    }

    setHubMeetingBusy(true);
    setHubMeetingError("");
    const trimmedNotes = payload.notes.trim();
    setNote(trimmedNotes);
    try {
      await onApiComplete({
        feedback,
        milestoneStage: status,
        milestoneStageCategory: path,
        note: trimmedNotes,
        nextCallDateLocal: "",
        lostReason: reasonRequired ? lostReason.trim() : undefined,
        ...gatePayloadFromModal(
          lead,
          {
            budget: modalBudget,
            propertyNotes: modalPropertyNotes,
            configuration: modalConfiguration,
            bookingType: modalBookingType,
          },
          needsLeadPropertyGate,
        ),
        possessionDate:
          needsLeadPropertyGate || isHoldSubstageSelected
            ? modalPossessionDate.trim()
            : undefined,
        meetingAppointment: {
          designerName: payload.designerName,
          designerEmail: payload.designerEmail,
          date: payload.date,
          startTime: payload.startTime,
          endTime: payload.endTime,
          meetingType: payload.meetingType,
          virtualMeetingLink: payload.virtualMeetingLink,
        },
        rescheduleAppointmentId: rescheduleAppointmentId ?? undefined,
      });
      setHubMeetingOpen(false);
      onClose();
    } catch (e) {
      if (isDesignerEmailMissingError(e)) {
        setDesignerEmailMissingName(e.designerName);
        setDesignerEmailMissingOpen(true);
        setHubMeetingError("");
      } else {
        setHubMeetingError(e instanceof Error ? e.message : "Could not schedule meeting");
      }
    } finally {
      setHubMeetingBusy(false);
    }
  };

  if (!open) {
    return null;
  }

  if (presalesMode && presalesHandedOff) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 py-6 backdrop-blur-[2px]">
        <div className="w-full max-w-md rounded-[18px] border border-[var(--crm-border)] bg-[var(--crm-surface)] p-6 shadow-xl">
          <h2 className="text-[16px] font-semibold text-[var(--crm-text-primary)]">
            Complete Task
          </h2>
          <p className="mt-3 text-[13px] text-[var(--crm-text-secondary)]">
            This lead has been handed off to sales. No further updates allowed.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-5 w-full rounded-xl bg-[var(--crm-accent)] py-2.5 text-[13px] font-semibold text-white"
          >
            Close
          </button>
        </div>
      </div>
    );
  }

  const handleSave = async () => {
    setShowErrors(true);

    if (cancelMode && !cancelConfirmed) {
      setApiError("Please confirm meeting cancellation below.");
      return;
    }

    if (
      cancelMode &&
      !cancelAppointmentsLoading &&
      leadAppointments.length > 0 &&
      selectedCancelIds.length === 0
    ) {
      setApiError("Select at least one meeting to cancel.");
      return;
    }

    if (scheduleMode && emailMissingForMeeting) {
      setApiError(
        "Add a valid customer email on the lead (Lead tab) before scheduling.",
      );
      return;
    }

    // Previously we blocked saving when the designer's design-preference email
    // was missing. That prevented the Save flow from calling the API and
    // sending emails. We now allow the save to proceed so the server/client
    // email-sending logic can run; if the designer email exists it will be
    // used to send the Design QA email, otherwise it will be skipped and we
    // show a non-blocking warning below (see UI render).

    if (scheduleMode) {
      await openScheduleMeetingAfterConflictCheck(feedback);
      if (!hubMeetingOpen && !conflictDialogOpen) {
        // Config scope was not ready — error already set; don't open anything
      }
      return;
    }

    // In presalesMode the connection-gate panel is hidden; only validate the gate in sales (non-presales) mode.
    if (!presalesMode) {
      const effectivelyMissingFields = missingLeadPropertyGateFields(
        resolveModalGateFields(lead, {
          budget: modalBudget,
          propertyNotes: modalPropertyNotes,
          configuration: modalConfiguration,
          bookingType: modalBookingType,
        }),
      );

      if (needsLeadPropertyGate && effectivelyMissingFields.length > 0) {
        setApiError(
          `Please fill ${effectivelyMissingFields.join(", ")} below before moving to Connection.`
        );
        return;
      }
    }

    if (resoneMissing) {
      setApiError(
        "Reason (resone) is required for LOST or this closure substage.",
      );
      return;
    }

    if (isHoldSubstageSelected && !modalPossessionDate.trim()) {
      setApiError("Possession is required when placing a lead on hold.");
      return;
    }

    const verifyOnlyFromFooter = Boolean(
      presalesMode && verifyHandoffMode && forcePresalesVerifyPanel,
    );
    if (
      nextCallDateMissing ||
      noteMissing ||
      (feedbackMissing && !verifyOnlyFromFooter)
    ) {
      return;
    }

    if (presalesMode && verifyHandoffMode && onPresalesVerify) {
      if (verifyPincodeMissing) {
        return;
      }
      setApiBusy(true);
      setApiError("");
      try {
        const salesExecutiveId = Number(verifySalesExecutiveId);
        const selectedExec = salesExecutiveOptions.find(
          (u) => Number(u.id) === salesExecutiveId,
        );
        await onPresalesVerify({
          pincode: verifyPincode.trim(),
          salesExecutiveId:
            Number.isFinite(salesExecutiveId) && salesExecutiveId > 0
              ? salesExecutiveId
              : undefined,
          salesExecutiveName: selectedExec
            ? salesExecutiveLabel(selectedExec)
            : undefined,
          note: note.trim(),
          attachmentFiles:
            pendingAttachments.length > 0 ? [...pendingAttachments] : undefined,
        });
        onClose();
      } catch (e) {
        setApiError(e instanceof Error ? e.message : "Could not verify lead");
      } finally {
        setApiBusy(false);
      }
      return;
    }

    if (presalesMode && onPresalesApiComplete) {
      const selected = feedbackOptions.find((o) => o.label === feedback);
      const substageToSave = selected?.subStageName.trim() || feedback.trim();
      const stageToSave = (selected?.stage ?? status).trim();
      const catToSave = (selected?.stageCategory ?? path).trim();
      const renovationHandoff = isPresalesRenovationHandoffSelection({
        stage: stageToSave,
        category: catToSave,
        subStage: substageToSave,
        feedbackLabel: feedback,
      });
      if (
        !presalesLeadVerified &&
        !presalesHandedOff &&
        isPresalesVerifyHandoffSelection({
          stage: stageToSave,
          category: catToSave,
          subStage: substageToSave,
          feedbackLabel: feedback,
        })
      ) {
        setApiError(PRESALES_VERIFY_LEAD_REQUIRED_MESSAGE);
        return;
      }
      if (renovationHandoff && !verifyPincode.trim()) {
        setShowErrors(true);
        setApiError(PRESALES_RENOVATION_PINCODE_REQUIRED_MESSAGE);
        return;
      }
      setApiBusy(true);
      setApiError("");
      try {
        await onPresalesApiComplete({
          presalesMilestoneStage: stageToSave,
          presalesMilestoneCategory: catToSave,
          presalesMilestoneSubStage: substageToSave,
          feedback: substageToSave,
          note: note.trim(),
          nextCallDateLocal: nextCallDate,
          lostReason: reasonRequired ? lostReason.trim() : undefined,
          ...gatePayloadFromModal(
            lead,
            {
              budget: modalBudget,
              propertyNotes: modalPropertyNotes,
              configuration: modalConfiguration,
              bookingType: modalBookingType,
            },
            needsLeadPropertyGate,
          ),
          possessionDate: (needsLeadPropertyGate || isHoldSubstageSelected) ? modalPossessionDate.trim() : undefined,
          pincode: renovationHandoff ? verifyPincode.trim() : undefined,
          attachmentFiles:
            pendingAttachments.length > 0 ? [...pendingAttachments] : undefined,
        });
        onClose();
      } catch (e) {
        const message = e instanceof Error ? e.message : "Could not save";
        if (
          renovationHandoff &&
          ((isLeadApiRequestError(e) && e.status === 400) ||
            isPresalesRenovationPincodeError(message))
        ) {
          setShowErrors(true);
          setApiError(
            isPresalesRenovationPincodeError(message)
              ? message
              : PRESALES_RENOVATION_PINCODE_REQUIRED_MESSAGE,
          );
        } else if (renovationHandoff && isRenovationCapacityError(e)) {
          setApiError(NO_RENOVATION_CAPACITY_TOAST);
        } else {
          setApiError(message);
        }
      } finally {
        setApiBusy(false);
      }
      return;
    }

    if (onApiComplete) {
      const selected = feedbackOptions.find((o) => o.label === feedback);
      // Hub renovation assign requires exact milestone strings.
      const substageToSave = selected?.subStageName.trim() || feedback.trim();
      const stageToSave = (selected?.stage ?? status).trim();
      const catToSave = (selected?.stageCategory ?? path).trim();
      setApiBusy(true);
      setApiError("");
      try {
        await onApiComplete({
          feedback: substageToSave,
          milestoneStage: stageToSave,
          milestoneStageCategory: catToSave,
          note,
          nextCallDateLocal: scheduleMode || noFollowUpRequired ? "" : nextCallDate,
          lostReason: reasonRequired ? lostReason.trim() : undefined,
          ...gatePayloadFromModal(
            lead,
            {
              budget: modalBudget,
              propertyNotes: modalPropertyNotes,
              configuration: modalConfiguration,
              bookingType: modalBookingType,
            },
            needsLeadPropertyGate,
          ),
          possessionDate: (needsLeadPropertyGate || isHoldSubstageSelected) ? modalPossessionDate.trim() : undefined,
          meetingAppointment: undefined,
          cancelAppointmentIds:
            cancelMode && selectedCancelIds.length > 0 ? selectedCancelIds : undefined,
          attachmentFiles:
            pendingAttachments.length > 0 ? [...pendingAttachments] : undefined,
        });
        onClose();
      } catch (e) {
        setApiError(e instanceof Error ? e.message : "Could not save");
      } finally {
        setApiBusy(false);
      }
      return;
    }

    onSave?.(feedback);
  };

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 px-4 py-6 backdrop-blur-[2px]">
        <div className="w-full max-w-[560px] max-h-[85vh] overflow-y-auto rounded-[18px] border border-[var(--crm-border)] bg-[var(--crm-surface)] shadow-[0_20px_60px_rgba(15,23,42,0.18)]">
          <div className="flex items-start justify-between gap-4 border-b border-[var(--crm-border)] px-4 py-4 md:px-4">
            <div className="flex min-w-0 items-start gap-2">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-[var(--crm-accent-soft)] text-[var(--crm-accent)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
                <svg
                  viewBox="0 0 24 24"
                  className="h-4 w-4 fill-none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 4h3a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a2 2 0 0 1 2-2h3" />
                  <path d="M9 12.75 16.5 5.25a2.12 2.12 0 1 1 3 3L12 15.75 8 16l.25-4Z" />
                </svg>
              </div>
              <div className="min-w-0">
                <h2 className="text-[12px] font-semibold tracking-[-0.02em] text-[var(--crm-text-primary)] md:text-[18px]">
                  Add note
                </h2>
                <p className="mt-0.5 text-[12px] text-[var(--crm-text-muted)] md:text-[12px]">
                  {lead.customerId}{" "}
                  <span className="px-1 text-slate-400">·</span> Lead note
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              aria-label="Close modal"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[15px] border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] text-[var(--crm-text-muted)] transition hover:border-[var(--crm-border-strong)] hover:text-[var(--crm-text-primary)]"
            >
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4 fill-none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </div>

          <div className="space-y-4 px-4 py-4 md:px-6 md:py-5">
            <div className="rounded-[18px] border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] p-3.5 md:p-4">
              <FieldLabel>PHONE NUMBER</FieldLabel>
              <div className="mt-2 flex gap-2.5">
                <Input
                  value={lead.phone}
                  readOnly
                  className="h-[48px] rounded-[14px] border-[var(--crm-border)] bg-[var(--crm-input-bg)] px-4 text-[15px] font-medium tracking-[0.02em] text-[var(--crm-text-primary)]"
                />
                <button
                  type="button"
                  disabled={!lead.phone?.trim()}
                  onClick={() => {
                    void (async () => {
                      try {
                        await onPhoneCall?.();
                      } catch {
                        /* still open dialer */
                      }
                      const n = lead.phone.replace(/\s+/g, "");
                      if (n) window.location.href = `tel:${n}`;
                    })();
                  }}
                  className="inline-flex h-[48px] shrink-0 items-center justify-center gap-2 rounded-[14px] border border-[#5e933f] bg-[#e5efd8] px-4 text-[14px] font-medium text-[#2d6b2e] transition hover:bg-[#ddeac9] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="h-4 w-4 fill-none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.12 4.18 2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.12.9.33 1.78.63 2.63a2 2 0 0 1-.45 2.11L8 9.91a16 16 0 0 0 6.09 6.09l1.45-1.29a2 2 0 0 1 2.11-.45c.85.3 1.73.51 2.63.63A2 2 0 0 1 22 16.92Z" />
                  </svg>
                  Call
                </button>
              </div>
              <div className="mt-3 rounded-[14px] border border-[var(--crm-border)] bg-[var(--crm-surface)] px-3.5 py-2.5 text-[12px] text-[var(--crm-text-muted)]">
                <div className="flex items-start gap-2.5">
                  <svg
                    viewBox="0 0 24 24"
                    className="mt-0.5 h-4 w-4 shrink-0 fill-none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="12" cy="12" r="10" />
                    <path d="M12 8v4" />
                    <path d="M12 16h.01" />
                  </svg>
                  <p>
                    After calling, update feedback and next call date before
                    saving.
                  </p>
                </div>
              </div>
            </div>
            <div className="space-y-3">
              {/* Next Call Date */}
              {!verifyHandoffMode ? (
              <div>
                <div className=" flex items-center gap-2">
                  <FieldLabel
                    required={!scheduleMode && !cancelMode && !noFollowUpRequired}
                  >
                    Next call date
                  </FieldLabel>
                  {!scheduleMode && !cancelMode && !noFollowUpRequired ? (
                    <span className="text-[12px] text-[var(--crm-danger)]">
                      required
                    </span>
                  ) : (
                    <span className="text-[12px] text-[var(--crm-text-muted)]">
                      optional
                    </span>
                  )}
                </div>

                <Input
                  type="datetime-local"
                  min={minNextCallDate}
                  value={noFollowUpRequired ? "" : nextCallDate}
                  onChange={(e) => setNextCallDate(e.target.value)}
                  disabled={noFollowUpRequired}
                  onClick={(event) => {
                    if (noFollowUpRequired) return;
                    const input = event.currentTarget as HTMLInputElement & {
                      showPicker?: () => void;
                    };
                    input.showPicker?.();
                  }}
                  missing={showErrors && nextCallDateMissing && !noFollowUpRequired}
                  className={["h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]", noFollowUpRequired ? "opacity-60 cursor-not-allowed" : ""].join(" ")}
                />

                <p className="mt-1 text-[12px] text-[var(--crm-text-muted)]">
                  {scheduleMode
                    ? isDesignRefinementSchedulingSubstage(feedback)
                      ? "For refinement meetings, the Hub appointment time will be used as follow-up."
                      : "For Meeting Scheduled / Rescheduled (and fix-appointment scheduling), the Hub appointment time will be used as follow-up."
                    : noFollowUpRequired
                      ? "Follow-up is not required for this path."
                      : "Click the field to open calendar and time picker."}
                </p>
                {showErrors && nextCallDateMissing && !noFollowUpRequired && (
                  <p className="mt-1 text-[12px] text-red-500">
                    Next call date is required unless a reason (resone) applies
                    below (LOST / closure substages) or for Closed Won customers.
                  </p>
                )}
              </div>
              ) : null}

              {/* Status */}
              <div>
                <FieldLabel>Status</FieldLabel>
                <Input
                  value={status}
                  readOnly
                  placeholder="Auto from feedback"
                  className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px] opacity-85"
                />
              </div>

              {/* Path */}
              <div>
                <FieldLabel>Path</FieldLabel>
                <Input
                  value={path}
                  readOnly
                  placeholder="Auto from feedback"
                  className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px] opacity-85"
                />
              </div>

              {/* Feedback */}
              <div>
                <FieldLabel required>Feedback</FieldLabel>
                <Select
                  value={feedback}
                  onChange={(e) => {
                    handleFeedbackSelect(e.target.value);
                  }}
                  disabled={!feedbackSelectEnabled}
                  className={[
                    "h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]",
                    !feedbackSelectEnabled
                      ? "opacity-60 cursor-not-allowed"
                      : "",
                  ].join(" ")}
                >
                  <option value="">{feedbackPlaceholder}</option>
                  {feedbackOptions.map((option) => {
                    const isRenovation = option.subStageName.trim().toUpperCase() === "RENOVATION";
                    const isAlreadyAssigned = isRenovation && renovationFeedbackLocked;
                    return (
                      <option
                        key={`${option.stage}-${option.stageCategory}-${option.label}`}
                        value={option.label}
                        disabled={isAlreadyAssigned}
                      >
                        {option.label}{isAlreadyAssigned ? " (locked)" : ""}
                      </option>
                    );
                  })}
                </Select>

                {renovationFeedbackLocked ? (
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--crm-text-muted)]">
                    Renovation already assigned
                    {lead.stageBlock?.renovationSalesManager
                      ? ` · Manager: ${lead.stageBlock.renovationSalesManager}`
                      : ""}
                    {lead.stageBlock?.renovationSalesExecutive || lead.assignee
                      ? ` · Exec: ${lead.stageBlock?.renovationSalesExecutive || lead.assignee}`
                      : ""}
                    . Re-selecting Renovation is disabled.
                  </p>
                ) : null}

                {feedbackLoading && (
                  <p className="mt-1 text-[12px] text-[var(--crm-text-muted)]">
                    Loading feedback options...
                  </p>
                )}
                {feedbackError && (
                  <p className="mt-1 text-[12px] text-amber-600">
                    Using current status because sub-status list could not be
                    loaded.
                  </p>
                )}
                {showErrors && feedbackMissing && (
                  <p className="mt-1 text-[12px] text-red-500">
                    Feedback is required.
                  </p>
                )}
                {presalesOnFreshData ? (
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--crm-text-muted)]">
                    You can move to{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Data Discovery
                    </strong>{" "}
                    or skip to{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Data Conversion
                    </strong>
                    .{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Assigned
                    </strong>{" "}
                    uses Verify Lead (pincode + sales pool).{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Renovation
                    </strong>{" "}
                    hands off via Complete Task (pincode; renovation pool assigns owner).
                  </p>
                ) : null}
                {presalesDataConversionWonVisible && !presalesOnFreshData ? (
                  <p className="mt-1.5 text-[11px] leading-snug text-[var(--crm-text-muted)]">
                    Data Conversion Won substages are available.{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Assigned
                    </strong>{" "}
                    opens Verify Lead.{" "}
                    <strong className="font-medium text-[var(--crm-text-secondary)]">
                      Renovation
                    </strong>{" "}
                    saves with pincode and assigns from the renovation pool — no Verify click.
                  </p>
                ) : null}
              </div>

              {verifyHandoffMode ? (
                <PresalesVerifyPanel
                  title={verifyHandoffButtonTitle(lead)}
                  handoffLabel={
                    feedback.trim() ||
                    "Data Conversion → Won → Assigned"
                  }
                  pincode={verifyPincode}
                  onPincodeChange={setVerifyPincode}
                  salesExecutiveId={verifySalesExecutiveId}
                  onSalesExecutiveIdChange={setVerifySalesExecutiveId}
                  salesExecutiveOptions={salesExecutiveOptions}
                  salesExecutivesLoading={salesExecutivesLoading}
                  salesExecutivesError={salesExecutivesError}
                  salesExecutiveLabel={salesExecutiveLabel}
                  showErrors={showErrors}
                  pincodeMissing={verifyPincodeMissing}
                />
              ) : null}

              {isPresalesRenovationSelected && !verifyHandoffMode ? (
                <PresalesVerifyPanel
                  mode="renovation"
                  title="Renovation handoff"
                  handoffLabel={
                    feedback.trim() || "Data Conversion → Won → Renovation"
                  }
                  description="Pincode required · renovation pool assigns owner · sales stage Fresh Lead"
                  pincode={verifyPincode}
                  onPincodeChange={setVerifyPincode}
                  salesExecutiveId={verifySalesExecutiveId}
                  onSalesExecutiveIdChange={setVerifySalesExecutiveId}
                  salesExecutiveOptions={salesExecutiveOptions}
                  salesExecutiveLabel={salesExecutiveLabel}
                  showErrors={showErrors}
                  pincodeMissing={verifyPincodeMissing}
                  pincodeMissingMessage="Required for Renovation handoff."
                />
              ) : null}

                            {isHoldSubstageSelected ? (
                <div className="rounded-[14px] border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] p-3.5 space-y-3 animate-fade-in">
                  <div className="flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-orange-500/10 text-orange-500">
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 17c-.77 1.333.192 3 1.732 3z" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <p className="text-[13px] font-semibold text-[var(--crm-text-primary)]">
                      Possession Required for Hold
                    </p>
                  </div>
                  <p className="text-[11px] text-[var(--crm-text-muted)] leading-relaxed">
                    Please provide the possession details to place this lead on hold.
                  </p>
                  <div>
                    <FieldLabel required>Possession</FieldLabel>
                    <Input
                      value={modalPossessionDate}
                      onChange={(e) => setModalPossessionDate(e.target.value)}
                      placeholder="Add possession..."
                      missing={showErrors && !modalPossessionDate.trim()}
                      className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]"
                    />
                  </div>
                </div>
              ) : null}

              {/* Conditional Property Fields (Budget, Property Notes, Configuration) */}
              {presalesMode || cancelMode || !needsLeadPropertyGate ? null : (
                <div className="rounded-[14px] border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] p-3.5 space-y-3 animate-fade-in">
                  <div className="flex items-center gap-2">
                    <div className="flex h-6 w-6 items-center justify-center rounded-full bg-blue-500/10 text-blue-500">
                      <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5">
                        <path d="M12 9v4m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 17c-.77 1.333.192 3 1.732 3z" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                    </div>
                    <p className="text-[13px] font-semibold text-[var(--crm-text-primary)]">
                      Required Details for Connection
                    </p>
                  </div>
                  <p className="text-[11px] text-[var(--crm-text-muted)] leading-relaxed">
                    The Connection milestone requires these property details. Fill them below to proceed without leaving this task.
                  </p>
                  
                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <FieldLabel required requiredHint={REQUIRED_FIELD_HINTS.budget}>
                        Budget
                      </FieldLabel>
                      <Select
                        value={modalBudget}
                        onChange={(e) => setModalBudget(e.target.value)}
                        missing={showErrors && !modalBudget.trim()}
                        className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]"
                      >
                        <option value="">Select Budget</option>
                        {budgetOptions.map((b) => (
                          <option key={b} value={b}>
                            {b}
                          </option>
                        ))}
                      </Select>
                    </div>
                    <div>
                      <FieldLabel required requiredHint={REQUIRED_FIELD_HINTS.configuration}>
                        Configuration
                      </FieldLabel>
                      <Select
                        value={modalConfiguration}
                        onChange={(e) => setModalConfiguration(e.target.value)}
                        missing={showErrors && !modalConfiguration.trim()}
                        className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]"
                      >
                        <option value="">Select Configuration</option>
                        {configurationOptions.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-3.5">
                    <div>
                      <FieldLabel required requiredHint={REQUIRED_FIELD_HINTS.bookingType}>
                        Property Type
                      </FieldLabel>
                      <Select
                        value={modalBookingType}
                        onChange={(e) => setModalBookingType(e.target.value)}
                        missing={showErrors && !modalBookingType.trim()}
                        className="h-[42px] rounded-[12px] bg-[var(--crm-input-bg)] text-[14px]"
                      >
                        <option value="">Select Property Type</option>
                        {BOOKING_TYPE_OPTIONS.map((b) => (
                          <option key={b} value={b}>{b}</option>
                        ))}
                      </Select>
                    </div>

                  </div>

                  <div>
                    <FieldLabel required requiredHint={REQUIRED_FIELD_HINTS.propertyNotes}>
                      Property Notes
                    </FieldLabel>
                    <Textarea
                      value={modalPropertyNotes}
                      onChange={(e) => setModalPropertyNotes(e.target.value)}
                      placeholder="Add property notes..."
                      missing={showErrors && !modalPropertyNotes.trim()}
                      className="rounded-[12px] bg-[var(--crm-input-bg)] text-[14px] min-h-[80px]"
                    />
                  </div>
                </div>
              )}

              {!presalesMode && scheduleMode ? (
                <div className="rounded-[14px] border border-emerald-200/80 bg-emerald-50/60 p-3.5 space-y-3">
                  <p className="text-[13px] font-semibold text-[var(--crm-text-primary)]">
                    {meetingSchedulePanelTitle(feedback)}
                  </p>
                  <p className="text-[11px] text-[var(--crm-text-muted)]">
                    Schedule the Hub meeting in the popup. Notes, designer, meeting type, and a 90-minute slot are configured there.
                  </p>
                  {scheduleScopeWarning ? (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                      {scheduleScopeWarning}
                    </p>
                  ) : null}
                  <Button
                    type="button"
                    variant="success"
                    disabled={configScopeGateBusy || conflictBusy}
                    onClick={() => {
                      void openScheduleMeetingAfterConflictCheck(feedback);
                    }}
                  >
                    {configScopeGateBusy
                      ? "Checking Configuration Scope…"
                      : hubMeetingOpen
                        ? "Reopen Schedule Hub Meeting"
                        : "Schedule Hub Meeting"}
                  </Button>
                </div>
              ) : null}

              {/* Note */}
              {!scheduleMode ? (
              <div>
                <div className="flex items-center justify-between gap-2">
                  <FieldLabel required>Note</FieldLabel>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-[12px] font-semibold text-[var(--crm-accent)] transition-colors hover:bg-[var(--crm-accent)]/10 hover:underline"
                    onClick={() => attachmentInputRef.current?.click()}
                    disabled={apiBusy}
                    aria-label="Add image attachment"
                  >
                    <svg
                      xmlns="http://www.w3.org/2000/svg"
                      width="16"
                      height="16"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      className="shrink-0"
                      aria-hidden
                    >
                      <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                    </svg>
                    Attachment
                  </button>
                  <input
                    ref={attachmentInputRef}
                    type="file"
                    accept={COMPLETE_TASK_IMAGE_ACCEPT}
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      const picked = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (!picked.length) return;
                      const next = [...pendingAttachments];
                      const errors: string[] = [];
                      for (const file of picked) {
                        if (next.length >= COMPLETE_TASK_ATTACHMENT_MAX_FILES) {
                          errors.push(
                            `You can attach at most ${COMPLETE_TASK_ATTACHMENT_MAX_FILES} images.`,
                          );
                          break;
                        }
                        const err = validateCompleteTaskImageFile(file);
                        if (err) {
                          errors.push(`${file.name}: ${err}`);
                          continue;
                        }
                        const dup = next.some(
                          (f) =>
                            f.name === file.name &&
                            f.size === file.size &&
                            f.lastModified === file.lastModified,
                        );
                        if (!dup) next.push(file);
                      }
                      setPendingAttachments(next);
                      setAttachmentError(errors[0] ?? "");
                    }}
                  />
                </div>
                <Textarea
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Enter your note here..."
                  className={[
                    "mt-2 w-full min-h-[110px] rounded-[14px] bg-[var(--crm-input-bg)]",
                    showErrors && noteMissing
                      ? "border-red-500 bg-red-100"
                      : "",
                  ].join(" ")}
                />
                {pendingAttachments.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {pendingAttachments.map((file, index) => (
                      <li
                        key={`${file.name}-${file.lastModified}-${index}`}
                        className="flex items-center justify-between gap-2 rounded-lg border border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] px-3 py-2 text-[12px]"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="rounded border border-[var(--crm-border)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--crm-text-muted)]">
                            IMG
                          </span>
                          <span className="truncate font-medium text-[var(--crm-text-primary)]">
                            {file.name}
                          </span>
                          <span className="shrink-0 text-[var(--crm-text-muted)]">
                            {formatCompleteTaskFileSize(file.size)}
                          </span>
                        </span>
                        <button
                          type="button"
                          className="shrink-0 rounded p-1 text-[var(--crm-text-muted)] hover:bg-[var(--crm-surface)] hover:text-red-500"
                          aria-label={`Remove ${file.name}`}
                          onClick={() =>
                            setPendingAttachments((prev) =>
                              prev.filter((_, i) => i !== index),
                            )
                          }
                        >
                          ✕
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
                {attachmentError ? (
                  <p className="mt-1 text-[12px] text-red-500">{attachmentError}</p>
                ) : null}
                {showErrors && noteMissing && (
                  <p className="mt-1 text-[12px] text-red-500">
                    Note is required.
                  </p>
                )}
              </div>
              ) : null}

              {(onApiComplete || presalesMode) && reasonRequired ? (
                <div>
                  <FieldLabel required>Reason (resone)</FieldLabel>
                  <p className="mt-1 text-[11px] text-[var(--crm-text-muted)]">
                    Required for LOST paths and for: Project cancelled after
                    token / after booking, Refund processed.
                  </p>
                  <Textarea
                    value={lostReason}
                    onChange={(e) => setLostReason(e.target.value)}
                    placeholder="Enter reason for LOST or closure substage…"
                    className={[
                      "mt-2 w-full min-h-[88px] rounded-[14px] bg-[var(--crm-input-bg)]",
                      showErrors && resoneMissing
                        ? "border border-red-500"
                        : "",
                    ].join(" ")}
                  />
                  {showErrors && resoneMissing ? (
                    <p className="mt-1 text-[12px] text-red-500">
                      Reason is required for this feedback.
                    </p>
                  ) : null}
                </div>
              ) : null}

              {!presalesMode && cancelMode ? (
                <div className="rounded-[14px] border border-amber-200/80 bg-amber-50/90 dark:border-amber-900/50 dark:bg-amber-950/40 p-3.5">
                  <p className="text-[12px] font-semibold text-amber-900 dark:text-amber-100">
                    Cancel meeting
                  </p>
                  {cancelAppointmentsLoading ? (
                    <p className="mt-2 text-[11px] text-amber-800 dark:text-amber-200/90">
                      Loading scheduled meetings for this lead…
                    </p>
                  ) : leadAppointments.length > 1 ? (
                    <>
                      <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200/90">
                        This lead has {leadAppointments.length} Hub meetings. Choose which
                        meeting(s) to cancel, or select all.
                      </p>
                      <div className="mt-3 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          className="text-[11px] font-medium text-[var(--crm-accent)] underline-offset-2 hover:underline"
                          onClick={() =>
                            setSelectedCancelIds(
                              leadAppointments
                                .map((row) => row.id)
                                .filter((id): id is number => id != null),
                            )
                          }
                        >
                          Select all
                        </button>
                        <button
                          type="button"
                          className="text-[11px] font-medium text-[var(--crm-text-muted)] underline-offset-2 hover:underline"
                          onClick={() => setSelectedCancelIds([])}
                        >
                          Clear selection
                        </button>
                      </div>
                      <ul className="mt-2 space-y-2">
                        {leadAppointments.map((row) => {
                          if (row.id == null) return null;
                          const checked = selectedCancelIds.includes(row.id);
                          return (
                            <li key={row.id}>
                              <label className="flex cursor-pointer items-start gap-2 rounded-[10px] border border-amber-200/70 bg-white/70 px-2.5 py-2 text-[12px] text-[var(--crm-text-primary)] dark:border-amber-900/40 dark:bg-black/20">
                                <input
                                  type="checkbox"
                                  className="mt-0.5 h-4 w-4 accent-[var(--crm-accent)]"
                                  checked={checked}
                                  onChange={(e) => {
                                    setSelectedCancelIds((prev) =>
                                      e.target.checked
                                        ? [...prev, row.id!]
                                        : prev.filter((id) => id !== row.id),
                                    );
                                  }}
                                />
                                <span>{formatAppointmentCancelLabel(row)}</span>
                              </label>
                            </li>
                          );
                        })}
                      </ul>
                      {showErrors && selectedCancelIds.length === 0 ? (
                        <p className="mt-2 text-[12px] text-red-500">
                          Select at least one meeting to cancel.
                        </p>
                      ) : null}
                      <p className="mt-2 text-[11px] text-amber-800/90 dark:text-amber-200/80">
                        If you cancel only some meetings, the lead stays{" "}
                        <strong>Meeting Scheduled</strong> with the remaining slot. Cancel all
                        to set <strong>Meeting Cancelled</strong> and notify the customer.
                      </p>
                    </>
                  ) : leadAppointments.length === 1 ? (
                    <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200/90">
                      Meeting to cancel:{" "}
                      <strong>{formatAppointmentCancelLabel(leadAppointments[0])}</strong>
                    </p>
                  ) : (
                    <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200/90">
                      No Hub meeting was found for this lead. Saving will still set{" "}
                      <strong>Meeting Cancelled</strong> on the lead.
                    </p>
                  )}
                  <label className="mt-3 flex cursor-pointer items-start gap-2 text-[12px] text-[var(--crm-text-primary)]">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-4 w-4 accent-[var(--crm-accent)]"
                      checked={cancelConfirmed}
                      onChange={(e) => setCancelConfirmed(e.target.checked)}
                    />
                    <span>
                      I confirm cancelling the selected meeting(s) for this lead.
                    </span>
                  </label>
                </div>
              ) : null}
            </div>
          </div>

          {!presalesMode && onApiComplete && showLeadPropertyGateFooterHint ? (
            <p className="border-t border-[var(--crm-border)] px-4 py-2 text-[11px] leading-snug text-[var(--crm-text-muted)] md:px-5">
              For{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Discovery</strong> →{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Connection</strong>, fill{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Budget</strong>,{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Property notes</strong>,{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Configuration</strong>, and{" "}
              <strong className="font-semibold text-[var(--crm-text-secondary)]">Booking type</strong> on the Lead tab (all required).
            </p>
          ) : null}

          {apiError ? (
            <p className="border-t border-[var(--crm-border)] bg-[var(--crm-danger-bg)] px-4 py-2 text-[12px] text-[var(--crm-danger-text)] md:px-5">
              {apiError}
            </p>
          ) : null}
          <div className="flex flex-col-reverse items-stretch justify-end gap-2 border-t border-[var(--crm-border)] bg-[var(--crm-surface-subtle)] px-4 py-3 md:flex-row md:px-5">
            <Button
              variant="ghost"
              onClick={onClose}
              disabled={apiBusy}
              className="h-[40px] rounded-[12px] border-[var(--crm-border)] bg-[var(--crm-surface)] px-5 text-[13px] font-medium text-[var(--crm-text-primary)] hover:border-[var(--crm-border-strong)]"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={() => void handleSave()}
              disabled={apiBusy}
              className="h-[40px] rounded-[12px] border border-[var(--crm-accent-ring)] bg-[var(--crm-accent-soft)] px-5 text-[13px] font-medium text-[var(--crm-accent)] shadow-none transition-all duration-150 hover:-translate-y-px hover:brightness-105"
              icon={
                <svg
                  viewBox="0 0 24 24"
                  className="h-3.5 w-3.5 fill-none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z" />
                  <path d="M17 21v-8H7v8" />
                  <path d="M7 3v5h8" />
                </svg>
              }
            >
              {apiBusy
                ? verifyHandoffMode
                  ? "Verifying..."
                  : "Saving..."
                : verifyHandoffMode
                  ? verifyHandoffButtonTitle(lead)
                  : "Save note"}
            </Button>
          </div>
        </div>
      </div>

      {gatePopupMessage ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="milestone-gate-popup-title"
          onClick={() => setGatePopupMessage("")}
        >
          <div
            className="w-full max-w-md rounded-[18px] border border-[var(--crm-border)] bg-[var(--crm-surface)] p-5 shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="milestone-gate-popup-title"
              className="text-[15px] font-semibold text-[var(--crm-text-primary)]"
            >
              Required details missing
            </h3>
            <p className="mt-2 text-[13px] text-[var(--crm-text-secondary)]">
              {gatePopupMessage}
            </p>
            <div className="mt-4 flex justify-end">
              <Button
                type="button"
                variant="primary"
                onClick={() => setGatePopupMessage("")}
              >
                OK
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      <ScheduleHubMeetingModal
        open={hubMeetingOpen && scheduleMode}
        onClose={() => setHubMeetingOpen(false)}
        onConfirm={handleHubMeetingConfirm}
        busy={hubMeetingBusy}
        error={hubMeetingError}
        notice={scheduleScopeWarning}
        leadCustomerName={lead.name}
        leadDisplayId={lead.customerId || lead.leadId || lead.id}
        status={status}
        path={path}
        feedback={feedback}
        hubMeetingPanelTitle={meetingSchedulePanelTitle(feedback)}
        initialNote={note}
        minDate={minAppointmentDate}
        emailMissing={emailMissingForMeeting}
        onNotesChange={setNote}
        scheduleInstruction={
          <>
            <p>
              Pick date and time first, then choose an available designer. Hub creates the booking;
              description uses: Meeting with [Lead type] - Lead ID: [id].
            </p>
            {isDesignRefinementSchedulingSubstage(feedback) ? (
              <p>
                Same flow as the first meeting. The server does not send a second Style Discovery
                invitation to the customer. Calendar sync and internal emails may still apply.
              </p>
            ) : (
              <p>
                When you move into Meeting Scheduled, the server may email the customer the Style
                Discovery link if their email is set. Creating the appointment can also notify
                participants and sync Google Calendar when configured.
              </p>
            )}
          </>
        }
      />

      {/* Meeting conflict detection dialog — shown before opening Schedule Hub Meeting */}
      <MeetingConflictDialog
        open={conflictDialogOpen}
        existingMeetings={conflictMeetings}
        onChoice={(choice) => void handleConflictChoice(choice)}
        onClose={() => setConflictDialogOpen(false)}
        busy={conflictBusy}
      />

      <DesignerEmailMissingDialog
        open={designerEmailMissingOpen}
        designerName={designerEmailMissingName}
        onClose={() => setDesignerEmailMissingOpen(false)}
      />

      {renovationConfirmOpen ? (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/55 px-4 py-6 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="renovation-confirm-title"
          onClick={handleRenovationConfirmCancel}
        >
          <div
            className="w-full max-w-md rounded-[18px] border border-[var(--crm-border)] bg-[var(--crm-surface)] p-5 shadow-[0_24px_64px_rgba(15,23,42,0.28)]"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="renovation-confirm-title"
              className="text-[15px] font-semibold text-[var(--crm-text-primary)]"
            >
              Confirm Renovation lead?
            </h3>
            <p className="mt-2 text-[13px] leading-relaxed text-[var(--crm-text-secondary)]">
              This lead will be marked as Renovation and reassigned to the renovation team
              (manager + executive) using round-robin. Continue?
            </p>
            <p className="mt-2 text-[12px] text-[var(--crm-text-muted)]">
              This cannot be undone from Complete Task. Saving will apply the assignment
              {presalesMode ? " and write Renovation activity history" : ""}.
            </p>
            <div className="mt-5 flex flex-col-reverse justify-end gap-2 sm:flex-row">
              <Button
                type="button"
                variant="ghost"
                onClick={handleRenovationConfirmCancel}
                className="h-[40px] rounded-[12px] border-[var(--crm-border)] bg-[var(--crm-surface)] px-5 text-[13px] font-medium text-[var(--crm-text-primary)]"
              >
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={handleRenovationConfirmAccept}
                className="h-[40px] rounded-[12px] px-5 text-[13px] font-medium"
              >
                Confirm & assign
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

