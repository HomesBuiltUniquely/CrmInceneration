import type { CrmLeadType } from "@/lib/leads-filter";
import { crmLeadTypeToFloorPlanLeadType } from "@/lib/floor-plan";
import { getCrmAuthHeaders } from "@/lib/crm-client-auth";

export const COMPLETE_TASK_ATTACHMENT_MAX_BYTES = 10 * 1024 * 1024;
export const COMPLETE_TASK_ATTACHMENT_MAX_FILES = 5;
export const COMPLETE_TASK_IMAGE_ACCEPT = ".jpg,.jpeg,.png,.webp,.gif,image/*";

const ALLOWED_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif"]);

export type CompleteTaskAttachmentRef = {
  id: number;
  originalFilename: string;
  sizeBytes?: number;
  contentType?: string;
};

export type CompleteTaskAttachmentUploadContext = {
  activityId: number;
  feedbackLabel?: string;
  milestoneStage?: string;
  milestoneStageCategory?: string;
  milestoneSubStage?: string;
  presalesMilestoneStage?: string;
  presalesMilestoneCategory?: string;
  presalesMilestoneSubStage?: string;
};

export function formatCompleteTaskFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10_240 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function validateCompleteTaskImageFile(file: File): string | null {
  if (!(file instanceof File) || file.size <= 0) {
    return "File is empty.";
  }
  if (file.size > COMPLETE_TASK_ATTACHMENT_MAX_BYTES) {
    return `File is too large (max ${COMPLETE_TASK_ATTACHMENT_MAX_BYTES / (1024 * 1024)} MB).`;
  }
  const name = (file.name || "").toLowerCase();
  const ext = name.includes(".") ? name.split(".").pop() ?? "" : "";
  if (ext === "heic" || ext === "heif") {
    return "HEIC/HEIF is not supported. Save as JPEG or PNG.";
  }
  if (ext && !ALLOWED_EXT.has(ext)) {
    return "Only image files are allowed (jpg, jpeg, png, webp, gif).";
  }
  const type = (file.type || "").toLowerCase();
  if (type && !type.startsWith("image/") && type !== "application/octet-stream") {
    return "Only image files are allowed.";
  }
  return null;
}

export function completeTaskAttachmentContentPath(
  leadType: CrmLeadType,
  leadId: string,
  attachmentId: number,
): string {
  return `/api/crm/lead/${leadType}/${leadId}/complete-task-attachments/${attachmentId}/content`;
}

async function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      resolve(result);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function imageContentType(file: File): string {
  const type = (file.type || "").trim();
  if (type.startsWith("image/")) return type;
  const name = file.name.toLowerCase();
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  if (name.endsWith(".gif")) return "image/gif";
  return "image/jpeg";
}

export type PostManualActivityResult = {
  message: string;
  activityId?: number;
};

/** Parse Hub activity POST — JSON `{ activityId }` or legacy plain text. */
export function parseManualActivityResponse(text: string): PostManualActivityResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { message: "Activity recorded successfully" };
  }
  if (trimmed.startsWith("{")) {
    try {
      const json = JSON.parse(trimmed) as {
        activityId?: number;
        message?: string;
        ok?: boolean;
      };
      const activityId =
        typeof json.activityId === "number" && Number.isFinite(json.activityId)
          ? json.activityId
          : undefined;
      return {
        message: json.message?.trim() || "Activity recorded successfully",
        activityId,
      };
    } catch {
      return { message: trimmed };
    }
  }
  return { message: trimmed };
}

export async function uploadCompleteTaskAttachments(
  leadType: CrmLeadType,
  leadId: string,
  files: File[],
  context: CompleteTaskAttachmentUploadContext,
): Promise<CompleteTaskAttachmentRef[]> {
  const list = files.filter((f) => f instanceof File && f.size > 0);
  if (list.length === 0) return [];
  if (list.length > COMPLETE_TASK_ATTACHMENT_MAX_FILES) {
    throw new Error(`You can attach at most ${COMPLETE_TASK_ATTACHMENT_MAX_FILES} images.`);
  }
  for (const file of list) {
    const err = validateCompleteTaskImageFile(file);
    if (err) throw new Error(`${file.name}: ${err}`);
  }

  const payloadFiles = await Promise.all(
    list.map(async (file) => ({
      fileName: file.name || "image.jpg",
      contentType: imageContentType(file),
      base64: await fileToBase64(file),
    })),
  );

  const body = {
    activityId: context.activityId,
    feedbackLabel: context.feedbackLabel,
    milestoneStage: context.milestoneStage,
    milestoneStageCategory: context.milestoneStageCategory,
    milestoneSubStage: context.milestoneSubStage,
    presalesMilestoneStage: context.presalesMilestoneStage,
    presalesMilestoneCategory: context.presalesMilestoneCategory,
    presalesMilestoneSubStage: context.presalesMilestoneSubStage,
    files: payloadFiles,
  };

  const res = await fetch(
    `/api/crm/lead/${leadType}/${leadId}/complete-task-attachments/json`,
    {
      method: "POST",
      credentials: "include",
      headers: getCrmAuthHeaders({
        Accept: "application/json",
        "Content-Type": "application/json",
      }),
      body: JSON.stringify(body),
      cache: "no-store",
    },
  );

  let data: { success?: boolean; error?: string; attachments?: unknown[] } = {};
  try {
    data = (await res.json()) as typeof data;
  } catch {
    data = {};
  }

  if (!res.ok || data.success === false) {
    const msg = data.error?.trim();
    if (msg) throw new Error(msg);
    throw new Error(
      res.status === 413
        ? "Upload too large for the server."
        : "Unable to upload attachments. Please try again.",
    );
  }

  const raw = Array.isArray(data.attachments) ? data.attachments : [];
  const refs: CompleteTaskAttachmentRef[] = [];
  for (const item of raw) {
    const row = item as Record<string, unknown>;
    const id = Number(row.id);
    if (!Number.isFinite(id)) continue;
    refs.push({
      id,
      originalFilename: String(row.originalFilename ?? row.original_filename ?? "image"),
      sizeBytes: typeof row.sizeBytes === "number" ? row.sizeBytes : undefined,
      contentType: typeof row.contentType === "string" ? row.contentType : undefined,
    });
  }
  return refs;
}

/** Sanity check — BFF maps to same segment as floor plan. */
export function completeTaskAttachmentUpstreamSegment(leadType: CrmLeadType): string {
  return crmLeadTypeToFloorPlanLeadType(leadType);
}

export type CompleteTaskSaveAttachmentArgs = {
  note: string;
  files?: File[];
  feedbackLabel?: string;
  milestoneStage?: string;
  milestoneStageCategory?: string;
  milestoneSubStage?: string;
  presalesMilestoneStage?: string;
  presalesMilestoneCategory?: string;
  presalesMilestoneSubStage?: string;
};

/** Milestone already saved; note or attachment step failed. */
export class CompleteTaskAttachmentUploadError extends Error {
  readonly milestoneSaved: boolean;

  constructor(message: string, milestoneSaved = true) {
    super(message);
    this.name = "CompleteTaskAttachmentUploadError";
    this.milestoneSaved = milestoneSaved;
  }
}

export async function saveNoteAndCompleteTaskAttachments(
  leadType: CrmLeadType,
  leadId: string,
  args: CompleteTaskSaveAttachmentArgs,
): Promise<void> {
  const { postManualActivity } = await import("@/lib/lead-details-client");
  const trimmedNote = args.note.trim();
  const files = (args.files ?? []).filter((f) => f instanceof File && f.size > 0);

  if (files.length === 0) {
    if (trimmedNote) {
      await postManualActivity(leadType, leadId, "NOTE", trimmedNote);
    }
    return;
  }

  if (!trimmedNote) {
    throw new Error("A note is required when attaching images.");
  }

  const noteResult = await postManualActivity(leadType, leadId, "NOTE", trimmedNote);
  const activityId = noteResult.activityId;
  if (!activityId) {
    throw new CompleteTaskAttachmentUploadError(
      "Milestone saved, but we could not link photos (missing activity id). Retry Complete Task or contact support.",
    );
  }

  try {
    await uploadCompleteTaskAttachments(leadType, leadId, files, {
      activityId,
      feedbackLabel: args.feedbackLabel,
      milestoneStage: args.milestoneStage,
      milestoneStageCategory: args.milestoneStageCategory,
      milestoneSubStage: args.milestoneSubStage,
      presalesMilestoneStage: args.presalesMilestoneStage,
      presalesMilestoneCategory: args.presalesMilestoneCategory,
      presalesMilestoneSubStage: args.presalesMilestoneSubStage,
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Photo upload failed.";
    throw new CompleteTaskAttachmentUploadError(
      `Milestone saved and note recorded, but photos failed: ${msg}`,
    );
  }
}