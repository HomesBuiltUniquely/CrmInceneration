/** Toast when Complete Task → Renovation cannot auto-assign (empty pool / all at limit). */
export const NO_RENOVATION_CAPACITY_TOAST =
  "No renovation capacity. Raise a limit in Admin Panel → Lead Limits → Renovation, then retry.";

function isBlankDisplayName(value: string): boolean {
  return !value || /^[-–—]+$/.test(value);
}

export function textMentionsNoRenovationCapacity(text: string): boolean {
  return /no\s+renovation\s+capacity|renovation\s+(pool\s+)?limit|renovation\s+capacity|limit\s+is\s+over/i.test(
    text,
  );
}

export function isRenovationCapacityError(err: unknown): boolean {
  const message =
    err instanceof Error
      ? err.message
      : typeof err === "string"
        ? err
        : "";
  return textMentionsNoRenovationCapacity(message);
}

function activityText(activity: {
  description?: string;
  note?: string;
  type?: string;
  rawActivityType?: string;
  change?: { old?: string; new?: string };
}): string {
  return [
    activity.type,
    activity.rawActivityType,
    activity.description,
    activity.note,
    activity.change?.new,
    activity.change?.old,
  ]
    .filter(Boolean)
    .join(" ");
}

function isRenovationAssignmentActivity(activity: {
  description?: string;
  note?: string;
  type?: string;
  rawActivityType?: string;
  change?: { old?: string; new?: string };
}): boolean {
  return /renovation\s*assignment|RENOVATION_ASSIGNMENT|assignee\s*\(renovation\)|sales manager\s*\(renovation\)/i.test(
    activityText(activity),
  );
}

/**
 * Detect Hub “Renovation Assignment” failure text.
 * Only inspect recent renovation-assignment rows so older capacity failures
 * do not poison a successful retry.
 */
export function activitiesMentionNoRenovationCapacity(
  activities: Array<{
    description?: string;
    note?: string;
    type?: string;
    rawActivityType?: string;
    change?: { old?: string; new?: string };
  }>,
): boolean {
  const renovationRows = activities.filter(isRenovationAssignmentActivity);
  const scope = renovationRows.length > 0 ? renovationRows.slice(0, 3) : activities.slice(0, 5);
  return scope.some((activity) => textMentionsNoRenovationCapacity(activityText(activity)));
}

/**
 * Success when Hub assigned (flag and/or exec/manager/assignee present).
 * After handoff Hub often parks the lead on Fresh Lead for the sales owner —
 * UI may clear the locked `renovationAssigned` flag even though assign worked.
 */
export function resolveRenovationAssignToast(args: {
  renovationAssigned: boolean;
  assignee?: string | null;
  renovationSalesExecutive?: string | null;
  renovationSalesManager?: string | null;
  activityHintsNoCapacity?: boolean;
}): { kind: "success" | "error"; message: string } {
  const mgr = (args.renovationSalesManager ?? "").trim();
  const renoExec = (args.renovationSalesExecutive ?? "").trim();
  const fallbackAssignee = (args.assignee ?? "").trim();
  // Do not treat a pre-existing generic assignee alone as success (capacity failure
  // would still leave the old owner on the lead).
  const assigned =
    args.renovationAssigned ||
    !isBlankDisplayName(renoExec) ||
    !isBlankDisplayName(mgr);

  if (assigned) {
    const display =
      (!isBlankDisplayName(renoExec) ? renoExec : "") ||
      (!isBlankDisplayName(fallbackAssignee) ? fallbackAssignee : "");
    return {
      kind: "success",
      message: display
        ? `Assigned to ${display}`
        : `Assigned to renovation team${mgr ? ` (Manager: ${mgr})` : ""}`,
    };
  }

  // No Hub assign evidence — capacity / empty pool.
  return { kind: "error", message: NO_RENOVATION_CAPACITY_TOAST };
}
