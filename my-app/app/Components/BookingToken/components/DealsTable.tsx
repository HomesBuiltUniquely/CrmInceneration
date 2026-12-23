"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import type { BookingTokenTab, DealRow, FinanceReviewStatus } from "../types";
import {
  financeReviewBadgeClass,
  financeReviewLabel,
  shouldShowFinanceReview,
} from "@/lib/booking-token-finance-status";
import AppConfirmModal from "@/app/Components/Shared/AppConfirmModal";
import BookingPaymentPanel, {
  type BookingPaymentPanelMode,
} from "./BookingPaymentPanel";
import CancelDealConfirmModal from "./CancelDealConfirmModal";
import ConvertToBookingModal from "./ConvertToBookingModal";
import DeleteCancelledLeadModal from "./DeleteCancelledLeadModal";
import RejectCancellationModal from "./RejectCancellationModal";
import {
  approveBookingTokenCancellation,
  cancelBookingTokenDeal,
  convertBookingTokenDeal,
  retryBookingDesignSync,
  rejectBookingTokenCancellation,
  resubmitBookingTokenCancellation,
} from "@/lib/booking-done-api";
import type { BookingTokenCancelInput } from "@/lib/booking-done-api";
import { CRM_ROLE_STORAGE_KEY, normalizeRole } from "@/lib/auth/api";
import { deleteBookingTokenForLead } from "@/lib/booking-token-delete";
import { canSuperAdminDeleteBookingTokenDeal } from "@/lib/booking-token-cancellation";
import {
  dealLevelLabel,
  dealLevelTone,
  resolveShowCancellationButton,
} from "@/lib/booking-token-listing-type";
import { persistClosedWonBookingDoneMilestone } from "@/lib/closed-won-customer-milestone";
import { restoreBookingTokenCancellation } from "@/lib/cancellation-milestone";
import { isCrmLeadType } from "@/lib/crm-lead-endpoints";
import type { CrmLeadType } from "@/lib/leads-filter";
import { isSuperAdminRole } from "@/lib/roleUtils";
import {
  BOOKING_TOKEN_DEALS_PAGE_SIZE,
  fetchDashboardDealRows,
  fetchDashboardDealsPage,
  filterDealRowsForTab,
} from "@/lib/booking-token-deals-fetch";
import type { BookingDateFilterState } from "@/lib/booking-token-date-filter";
import type { BookingDealFilterState } from "@/lib/booking-token-deal-filters";
import { formatQuoteAmount } from "@/lib/crm-quote-links";
import {
  bookingTokenProjectAmountColumnHeader,
  resolveBookingTokenProjectAmount,
} from "@/lib/booking-token-project-amount";
import { formatBookingDateDisplay } from "@/lib/booking-token-display-format";
import {
  canCorrectDealAmount,
  canEditDealBookingDate,
  canEditDealQuote,
} from "@/lib/booking-token-edit-permissions";
import { notifyBookingTokenDealEdited } from "@/lib/booking-token-edit-api";
import { EditableCell } from "./EditPencilButton";
import EditBookingDateModal from "./EditBookingDateModal";
import ChangeDealQuoteModal from "./ChangeDealQuoteModal";
import CorrectPaymentAmountModal from "./CorrectPaymentAmountModal";

/** Lock chip only for roles that would otherwise see a pencil (Super Admin / Sales Admin). */
function editLockHint(row: DealRow, viewerCanEditMoney: boolean): string | null {
  if (!viewerCanEditMoney || row.listingType !== "token") return null;
  if (row.easebuzzLocked) {
    return "Easebuzz online payment received — quote, amount and proof are locked.";
  }
  return null;
}

const PAGE_SIZE_OPTIONS = [10, 20, 30, 40, 50] as const;
type DealsPageSize = (typeof PAGE_SIZE_OPTIONS)[number];

function normalizeDealsPageSize(value: number): DealsPageSize {
  if ((PAGE_SIZE_OPTIONS as readonly number[]).includes(value)) {
    return value as DealsPageSize;
  }
  return BOOKING_TOKEN_DEALS_PAGE_SIZE as DealsPageSize;
}

const MONEY_CELL =
  "px-3 py-3.5 text-right text-[13px] tabular-nums text-[var(--bt-text)] whitespace-nowrap";
const HEAD_CELL =
  "px-3 py-3 text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bt-muted)] whitespace-nowrap";
const MONEY_HEAD = `${HEAD_CELL} text-right`;
const STATUS_HEAD = `${HEAD_CELL} text-center`;
const BODY_CELL = "px-3 py-3.5 align-middle";
const STATUS_CELL = `${BODY_CELL} text-center`;
const STICKY_ACTION_HEAD =
  "sticky right-0 z-20 w-[148px] min-w-[148px] max-w-[148px] bg-slate-50/95 px-2 py-3 text-right text-[10px] font-bold uppercase tracking-[0.08em] text-[var(--bt-muted)] shadow-[-8px_0_12px_rgba(15,23,42,0.04)]";
const STICKY_ACTION_CELL =
  "sticky right-0 z-10 w-[148px] min-w-[148px] max-w-[148px] px-2 py-3 align-middle shadow-[-8px_0_12px_rgba(15,23,42,0.04)]";

const ACTION_COL_WIDTH = 148;

type TableColumn = {
  id: string;
  header: string;
  width: string;
  headClassName: string;
};

function buildTableColumns(
  showRemaining: boolean,
  tab: BookingTokenTab,
): TableColumn[] {
  const cols: TableColumn[] = [
    {
      id: "serialNo",
      header: "No.",
      width: "44px",
      headClassName: `${HEAD_CELL} text-center`,
    },
    {
      id: "customer",
      header: "Customer",
      width: showRemaining ? "180px" : "196px",
      headClassName: HEAD_CELL,
    },
    {
      id: "assign",
      header: "Assign",
      width: "96px",
      headClassName: HEAD_CELL,
    },
    {
      id: "bookingDate",
      header: "Booking Date",
      width: "124px",
      headClassName: HEAD_CELL,
    },
    {
      id: "dealValue",
      header: bookingTokenProjectAmountColumnHeader(tab),
      width: "118px",
      headClassName: MONEY_HEAD,
    },
    {
      id: "received",
      header: "Received",
      width: "100px",
      headClassName: MONEY_HEAD,
    },
    {
      id: "tenPercent",
      header: "10% Target",
      width: "100px",
      headClassName: MONEY_HEAD,
    },
  ];

  if (showRemaining) {
    cols.push({
      id: "remaining",
      header: "Remaining",
      width: "96px",
      headClassName: MONEY_HEAD,
    });
  }

  cols.push(
    {
      id: "status",
      header: "Status",
      width: "96px",
      headClassName: STATUS_HEAD,
    },
    {
      id: "finance",
      header: "Finance",
      width: "118px",
      headClassName: STATUS_HEAD,
    },
    {
      id: "action",
      header: "Action",
      width: `${ACTION_COL_WIDTH}px`,
      headClassName: STICKY_ACTION_HEAD,
    },
  );

  return cols;
}

function tableMinWidth(columns: TableColumn[]): number {
  return columns.reduce((sum, col) => {
    const match = col.width.match(/^(\d+(?:\.\d+)?)px$/);
    return sum + (match ? Number(match[1]) : 96);
  }, 0);
}

const ACTION_BTN_VIEW = "bt-btn bt-btn-action bt-btn-action-view";
const ACTION_BTN_PAY = "bt-btn bt-btn-action bt-btn-action-pay";
const ACTION_BTN_CONVERT = "bt-btn bt-btn-action bt-btn-action-convert";
const ACTION_BTN_CANCEL = "bt-btn bt-btn-action bt-btn-action-danger";
const ACTION_BTN_DELETE = "bt-btn bt-btn-action bt-btn-action-danger";
const ACTION_BTN_APPROVE = "bt-btn bt-btn-action bt-btn-action-convert";
const ACTION_BTN_REJECT = "bt-btn bt-btn-action bt-btn-action-danger";
const ACTION_BTN_RESTORE = "bt-btn bt-btn-action bt-btn-action-convert";
const ACTION_BTN_RESUBMIT = "bt-btn bt-btn-action bt-btn-action-pay";

function ActionButtonStack({ children }: { children: ReactNode }) {
  return (
    <div
      className="bt-action-box"
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      {children}
    </div>
  );
}

function tableTextCell(value: string, muted = false): ReactNode {
  return (
    <span
      className={`block truncate text-xs whitespace-nowrap ${
        muted ? "text-[var(--bt-muted)]" : "text-[var(--bt-text)]"
      }`}
      title={value === "—" ? undefined : value}
    >
      {value}
    </span>
  );
}

function renderDealCell(
  row: DealRow,
  columnId: string,
  opts: {
    showRemainingColumn: boolean;
    stickyBg: string;
    highlighted: boolean;
    nowMs: number;
    isSuperAdmin: boolean;
    viewerCanEditMoney: boolean;
    approveSubmitting: boolean;
    rowIndex: number;
    onView: (row: DealRow) => void;
    onPay: (row: DealRow) => void;
    onCancel: (row: DealRow) => void;
    onConvert: (row: DealRow) => void;
    onDelete: (row: DealRow) => void;
    onApproveCancellation: (row: DealRow) => void;
    onRejectCancellation: (row: DealRow) => void;
    onRestore: (row: DealRow) => void;
    onResubmit: (row: DealRow) => void;
    onEditBookingDate: (row: DealRow) => void;
    onEditQuote: (row: DealRow) => void;
    onCorrectAmount: (row: DealRow) => void;
    onResendDesign: (row: DealRow) => void;
    designSyncBusyId: string | null;
    designSyncFailedId: string | null;
    designSyncError: string;
    actionBusyId: string | null;
  },
): ReactNode {
  switch (columnId) {
    case "serialNo":
      return (
        <span className="block text-center text-[11px] font-semibold tabular-nums text-[var(--bt-muted)]">
          {opts.rowIndex}
        </span>
      );
    case "customer":
      return (
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#EEF3F8] text-[11px] font-bold tracking-wide text-[#334155]">
            {row.initials}
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="truncate text-[13px] font-semibold tracking-[-0.01em] text-[var(--bt-text)]">
                {row.customer}
              </span>
              {row.fromBookingDone ? (
                <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-emerald-700">
                  Done
                </span>
              ) : null}
            </div>
            <div className="truncate text-[11px] text-[var(--bt-muted)]">{row.asset}</div>
          </div>
        </div>
      );
    case "assign":
      return (
        <>
          {tableTextCell(row.assign)}
          {row.cancellationApprovalStatus === "PENDING" ? (
            <span className="mt-0.5 inline-flex rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-amber-700">
              Cancel pending
            </span>
          ) : null}
        </>
      );
    case "bookingDate":
      return (
        <EditableCell
          editLabel="Change booking date"
          onEdit={canEditDealBookingDate(row) ? () => opts.onEditBookingDate(row) : undefined}
        >
          <span className="text-xs tabular-nums text-[var(--bt-text)]">
            {formatBookingDateDisplay(row.bookingDate)}
          </span>
        </EditableCell>
      );
    case "dealValue": {
      // Full project amount (tokenAmount / bookingAmount) — never tenPercentAmount.
      const projectAmount = resolveBookingTokenProjectAmount({
        listingType: row.listingType,
        tokenAmount: row.tokenAmount,
        bookingAmount: row.bookingAmount,
        dealValue: row.dealValueAmount,
      });
      return (
        <EditableCell
          align="end"
          editLabel="Change quote"
          onEdit={canEditDealQuote(row) ? () => opts.onEditQuote(row) : undefined}
          locked={editLockHint(row, opts.viewerCanEditMoney)}
        >
          <span className="font-semibold">
            {formatQuoteAmount(projectAmount) || row.dealValue}
          </span>
        </EditableCell>
      );
    }
    case "received":
      return (
        <EditableCell
          align="end"
          editLabel="Correct payment amount"
          onEdit={canCorrectDealAmount(row) ? () => opts.onCorrectAmount(row) : undefined}
        >
          {row.preBooking}
        </EditableCell>
      );
    case "tenPercent":
      return <span className="text-[var(--bt-muted)]">{row.tenPercentTarget}</span>;
    case "remaining":
      return opts.showRemainingColumn ? (
        <span className="font-semibold">{row.remaining}</span>
      ) : null;
    case "status":
      return <DealStatusBadge row={row} />;
    case "finance":
      return (
        <FinanceDesignCell
          row={row}
          isSuperAdmin={opts.isSuperAdmin}
          busy={opts.designSyncBusyId === row.id}
          error={opts.designSyncFailedId === row.id ? opts.designSyncError : ""}
          onResend={() => opts.onResendDesign(row)}
        />
      );
    case "action":
      return (
        <DealRowActions
          row={row}
          onView={opts.onView}
          onPay={opts.onPay}
          onCancel={opts.onCancel}
          onConvert={opts.onConvert}
          onDelete={opts.onDelete}
          onApproveCancellation={opts.onApproveCancellation}
          onRejectCancellation={opts.onRejectCancellation}
          onRestore={opts.onRestore}
          onResubmit={opts.onResubmit}
          actionBusyId={opts.actionBusyId}
          showDelete={opts.isSuperAdmin && canSuperAdminDeleteBookingTokenDeal(row, opts.nowMs)}
          showCancel={!opts.approveSubmitting && !opts.actionBusyId}
        />
      );
    default:
      return null;
  }
}

function dealCellClassName(columnId: string, stickyBg: string, highlighted: boolean): string {
  if (columnId === "action") {
    void stickyBg;
    void highlighted;
    return STICKY_ACTION_CELL;
  }
  if (columnId === "serialNo") {
    return `${BODY_CELL} text-center`;
  }
  if (columnId === "dealValue" || columnId === "received" || columnId === "tenPercent" || columnId === "remaining") {
    return `${MONEY_CELL}${columnId === "dealValue" || columnId === "remaining" ? " font-semibold" : ""}${
      columnId === "tenPercent" ? " text-[var(--bt-muted)]" : ""
    }`;
  }
  if (columnId === "status" || columnId === "finance") {
    return STATUS_CELL;
  }
  return BODY_CELL;
}

type Props = {
  tab: BookingTokenTab;
  dateFilter: BookingDateFilterState;
  dealFilters?: BookingDealFilterState;
  onDealCancelled?: () => void;
  onDealsChanged?: () => void;
  onConvertedToBooking?: () => void;
};

function DealStatusBadge({ row }: { row: DealRow }) {
  const label = dealLevelLabel(row);
  const tone = dealLevelTone(row);
  const toneClass =
    tone === "booking"
      ? "border-blue-200 bg-blue-50 text-blue-700"
      : tone === "cancel"
        ? "border-red-200 bg-red-50 text-red-700"
        : "border-amber-200 bg-amber-50 text-amber-700";
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${toneClass}`}
    >
      {label}
    </span>
  );
}

function needsDesignResend(row: DealRow): boolean {
  return (
    row.listingType === "booking" &&
    String(row.designSyncStatus ?? "").trim().toUpperCase() === "PENDING"
  );
}

function FinanceDesignCell({
  row,
  isSuperAdmin,
  busy,
  error,
  onResend,
}: {
  row: DealRow;
  isSuperAdmin: boolean;
  busy: boolean;
  error: string;
  onResend: () => void;
}) {
  if (isSuperAdmin && needsDesignResend(row)) {
    return (
      <div className="flex flex-col items-start gap-1" onClick={(event) => event.stopPropagation()}>
        <button
          type="button"
          disabled={busy}
          onClick={(event) => {
            event.stopPropagation();
            onResend();
          }}
          className="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide text-sky-700 hover:border-sky-300 hover:bg-sky-100 disabled:opacity-60"
        >
          {busy ? "Sending" : "Sent"}
        </button>
        {error ? (
          <span className="max-w-[108px] text-[9px] font-medium leading-tight text-red-600">
            {error}
          </span>
        ) : null}
      </div>
    );
  }
  return (
    <FinanceReviewBadge
      status={row.financeReviewStatus}
      remainingAmount={row.remainingAmount}
      rejectReason={row.financeRejectReason}
    />
  );
}

function FinanceReviewBadge({
  status,
  remainingAmount,
  rejectReason,
}: {
  status?: FinanceReviewStatus;
  remainingAmount: number;
  rejectReason?: string | null;
}) {
  const normalized = status ?? "NOT_READY";
  if (!shouldShowFinanceReview(normalized, remainingAmount)) {
    return <span className="text-[10px] text-[var(--bt-muted)]">—</span>;
  }
  const label = financeReviewLabel(normalized);
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${financeReviewBadgeClass(normalized)}`}
      title={normalized === "REJECTED" && rejectReason ? rejectReason : undefined}
    >
      {label}
    </span>
  );
}

function DealRowActions({
  row,
  onView,
  onPay,
  onCancel,
  onConvert,
  onDelete,
  onApproveCancellation,
  onRejectCancellation,
  onRestore,
  onResubmit,
  actionBusyId,
  showDelete,
  showCancel,
}: {
  row: DealRow;
  onView: (row: DealRow) => void;
  onPay: (row: DealRow) => void;
  onCancel: (row: DealRow) => void;
  onConvert: (row: DealRow) => void;
  onDelete: (row: DealRow) => void;
  onApproveCancellation: (row: DealRow) => void;
  onRejectCancellation: (row: DealRow) => void;
  onRestore: (row: DealRow) => void;
  onResubmit: (row: DealRow) => void;
  actionBusyId: string | null;
  showDelete: boolean;
  showCancel: boolean;
}) {
  const busy = actionBusyId === row.id;
  return (
    <ActionButtonStack>
      <button type="button" title="View" aria-label="View" onClick={() => onView(row)} className={ACTION_BTN_VIEW}>
        <ActionIcon name="view" />
      </button>

      {row.canApproveCancellation ? (
        <>
          <button
            type="button"
            title="Approve"
            aria-label="Approve"
            onClick={() => onApproveCancellation(row)}
            className={ACTION_BTN_APPROVE}
          >
            <ActionIcon name="approve" />
          </button>
          <button
            type="button"
            title="Reject"
            aria-label="Reject"
            onClick={() => onRejectCancellation(row)}
            className={ACTION_BTN_REJECT}
          >
            <ActionIcon name="reject" />
          </button>
        </>
      ) : null}

      {row.canRestoreBookingTokenCancellation ? (
        <button
          type="button"
          title="Restore"
          aria-label="Restore"
          disabled={busy}
          onClick={() => onRestore(row)}
          className={ACTION_BTN_RESTORE}
        >
          <ActionIcon name="restore" />
        </button>
      ) : null}

      {row.canResubmitBookingTokenCancellation ? (
        <button
          type="button"
          title="Send again"
          aria-label="Send again"
          disabled={busy}
          onClick={() => onResubmit(row)}
          className={ACTION_BTN_RESUBMIT}
        >
          <ActionIcon name="send" />
        </button>
      ) : null}

      {showDelete ? (
        <button type="button" title="Delete" aria-label="Delete" onClick={() => onDelete(row)} className={ACTION_BTN_DELETE}>
          <ActionIcon name="delete" />
        </button>
      ) : null}

      {row.showPay ? (
        <button type="button" title="Pay" aria-label="Pay" onClick={() => onPay(row)} className={ACTION_BTN_PAY}>
          <ActionIcon name="pay" />
        </button>
      ) : null}

      {row.showConvert ? (
        <button
          type="button"
          title="Convert to booking"
          aria-label="Convert to booking"
          onClick={() => onConvert(row)}
          className={ACTION_BTN_CONVERT}
        >
          <ActionIcon name="convert" />
        </button>
      ) : null}

      {row.showCancellation && showCancel ? (
        <button
          type="button"
          title="Cancellation"
          aria-label="Cancellation"
          onClick={() => onCancel(row)}
          className={ACTION_BTN_CANCEL}
        >
          <ActionIcon name="cancel" />
        </button>
      ) : null}
    </ActionButtonStack>
  );
}

function ActionIcon({
  name,
}: {
  name: "view" | "delete" | "pay" | "convert" | "cancel" | "approve" | "reject" | "restore" | "send";
}) {
  const props = {
    width: 16,
    height: 16,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
    className: "shrink-0",
  };
  if (name === "view") {
    return (
      <svg {...props}>
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (name === "delete") {
    return (
      <svg {...props}>
        <path d="M4 7h16" />
        <path d="M9 7V5h6v2" />
        <path d="M8 7l1 13h6l1-13" />
        <path d="M10 11v6M14 11v6" />
      </svg>
    );
  }
  if (name === "pay") {
    return (
      <svg {...props}>
        <rect x="3" y="5" width="18" height="14" rx="2.5" />
        <path d="M3 9.5h18" />
        <path d="M8 13.2h5.2" />
        <path d="M8 13.2c2.6 0 4.2 1.2 4.2 2.8S10.6 18.6 8 18.6" />
        <path d="M8 13.2V18.6" />
      </svg>
    );
  }
  if (name === "convert") {
    return (
      <svg {...props}>
        <path d="M4 7h11" />
        <path d="M12 4l3 3-3 3" />
        <path d="M20 17H9" />
        <path d="M12 20l-3-3 3-3" />
      </svg>
    );
  }
  if (name === "cancel") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="8" />
        <path d="M9 9l6 6M15 9l-6 6" />
      </svg>
    );
  }
  if (name === "approve") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="8" />
        <path d="M8.5 12.5l2.2 2.2 4.8-5" />
      </svg>
    );
  }
  if (name === "reject") {
    return (
      <svg {...props}>
        <circle cx="12" cy="12" r="8" />
        <path d="M9 9l6 6" />
      </svg>
    );
  }
  if (name === "restore") {
    return (
      <svg {...props}>
        <path d="M4 12a8 8 0 1 0 2.2-5.5" />
        <path d="M4 5v5h5" />
      </svg>
    );
  }
  return (
    <svg {...props}>
      <path d="M4 12h12" />
      <path d="M12 8l4 4-4 4" />
    </svg>
  );
}

function applyCancellationWindow(rows: DealRow[], nowMs: number): DealRow[] {
  return rows.map((row) => ({
    ...row,
    showCancellation: resolveShowCancellationButton(row, nowMs),
  }));
}

export default function DealsTable({
  tab,
  dateFilter,
  dealFilters,
  onDealCancelled,
  onDealsChanged,
  onConvertedToBooking,
}: Props) {
  const searchParams = useSearchParams();
  const highlightId = searchParams.get("highlight") ?? "";
  const fromBookingDone = searchParams.get("from") === "booking-done";

  const [rows, setRows] = useState<DealRow[]>([]);
  const [page, setPage] = useState(0);
  const [totalElements, setTotalElements] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [loading, setLoading] = useState(true);
  const [panelOpen, setPanelOpen] = useState(false);
  const [panelMode, setPanelMode] = useState<BookingPaymentPanelMode>("view");
  const [selectedDeal, setSelectedDeal] = useState<DealRow | null>(null);
  const [cancelTarget, setCancelTarget] = useState<DealRow | null>(null);
  const [convertTarget, setConvertTarget] = useState<DealRow | null>(null);
  const [cancelSubmitting, setCancelSubmitting] = useState(false);
  const [convertSubmitting, setConvertSubmitting] = useState(false);
  const [cancelError, setCancelError] = useState("");
  const [convertError, setConvertError] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<DealRow | null>(null);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [deleteError, setDeleteError] = useState("");
  const [approveSubmitting, setApproveSubmitting] = useState(false);
  const [rejectTarget, setRejectTarget] = useState<DealRow | null>(null);
  const [rejectSubmitting, setRejectSubmitting] = useState(false);
  const [approvalError, setApprovalError] = useState("");
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [viewerRole, setViewerRole] = useState("");
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [allTabCounts, setAllTabCounts] = useState<{ token: number; booking: number } | null>(
    null,
  );
  const [tabSearchInput, setTabSearchInput] = useState("");
  const [tabSearch, setTabSearch] = useState("");
  const [pageSize, setPageSize] = useState<DealsPageSize>(
    normalizeDealsPageSize(BOOKING_TOKEN_DEALS_PAGE_SIZE),
  );
  const [convertNotice, setConvertNotice] = useState("");
  const [editDateTarget, setEditDateTarget] = useState<DealRow | null>(null);
  const [editQuoteTarget, setEditQuoteTarget] = useState<DealRow | null>(null);
  const [editAmountTarget, setEditAmountTarget] = useState<DealRow | null>(null);
  const [designSyncBusyId, setDesignSyncBusyId] = useState<string | null>(null);
  const [designSyncFailedId, setDesignSyncFailedId] = useState<string | null>(null);
  const [designSyncError, setDesignSyncError] = useState("");

  useEffect(() => {
    const t = window.setTimeout(() => setTabSearch(tabSearchInput.trim()), 300);
    return () => window.clearTimeout(t);
  }, [tabSearchInput]);

  useEffect(() => {
    setViewerRole(normalizeRole(window.localStorage.getItem(CRM_ROLE_STORAGE_KEY) ?? ""));
  }, []);

  const isSuperAdmin = isSuperAdminRole(viewerRole);
  const viewerCanEditMoney = isSuperAdmin || viewerRole === "SALES_ADMIN";

  const displayRows = useMemo(
    () => applyCancellationWindow(filterDealRowsForTab(rows, tab), nowMs),
    [rows, tab, nowMs],
  );

  /** Token rows, plus converted 9.9% buffer bookings that still owe a shortfall to Finance. */
  const showRemainingColumn = useMemo(
    () =>
      displayRows.some(
        (row) =>
          row.listingType === "token" ||
          (row.listingType === "booking" && row.remainingAmount > 0),
      ),
    [displayRows],
  );

  const tableColumns = useMemo(
    () => buildTableColumns(showRemainingColumn, tab),
    [showRemainingColumn, tab],
  );
  const columnCount = tableColumns.length;
  const minTableWidth = useMemo(() => tableMinWidth(tableColumns), [tableColumns]);

  const openPanel = useCallback((row: DealRow, mode: BookingPaymentPanelMode) => {
    setSelectedDeal(row);
    setPanelMode(mode);
    setPanelOpen(true);
  }, []);

  const closePanel = useCallback(() => {
    setPanelOpen(false);
    setSelectedDeal(null);
  }, []);

  const loadDeals = useCallback(async () => {
    setLoading(true);
    setLoadError("");
    try {
      const result = await fetchDashboardDealsPage({
        tab,
        dateFilter,
        dealFilters,
        search: tabSearch || undefined,
        page,
        size: pageSize,
      });

      setRows(result.rows);
      setTotalElements(result.totalElements);
      setTotalPages(result.totalPages);
      if (result.page !== page) {
        setPage(result.page);
      }
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : "Unable to load deals.");
      setRows([]);
      setTotalElements(0);
      setTotalPages(0);
    } finally {
      setLoading(false);
    }
  }, [tab, dateFilter, dealFilters, tabSearch, page, pageSize]);

  const handleDealEdited = useCallback(
    (row: DealRow) => {
      setEditDateTarget(null);
      setEditQuoteTarget(null);
      setEditAmountTarget(null);
      void loadDeals();
      onDealsChanged?.();
      notifyBookingTokenDealEdited({
        recordId: row.id,
        leadType: row.leadType,
        leadId: String(row.leadId),
      });
    },
    [loadDeals, onDealsChanged],
  );

  useEffect(() => {
    setPage(0);
  }, [tab, dateFilter, dealFilters, tabSearch, pageSize]);

  useEffect(() => {
    void loadDeals();
  }, [loadDeals, fromBookingDone, highlightId]);

  useEffect(() => {
    if (tab !== "all") {
      setAllTabCounts(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        /** Same date + deal filters + Hub role visibility as table/KPIs. */
        const rows = await fetchDashboardDealRows({
          tab: "all",
          dateFilter,
          dealFilters,
        });
        if (cancelled) return;
        setAllTabCounts({
          token: rows.filter((row) => row.listingType === "token").length,
          booking: rows.filter((row) => row.listingType === "booking").length,
        });
      } catch {
        if (!cancelled) setAllTabCounts(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [tab, dateFilter, dealFilters, fromBookingDone, highlightId, totalElements]);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const handleConfirmCancel = useCallback(
    async (input: BookingTokenCancelInput) => {
      if (!cancelTarget) return;
      setCancelSubmitting(true);
      setCancelError("");
      try {
        const result = await cancelBookingTokenDeal(cancelTarget.id, input);
        const movedToCancel =
          input.scope === "deal" &&
          (result.listingType === "cancel" ||
            result.bookingStatus?.trim().toLowerCase() === "cancelled" ||
            result.bookingStatus?.trim().toLowerCase() === "pending_cancellation");
        setCancelTarget(null);
        await loadDeals();
        onDealsChanged?.();
        if (movedToCancel) {
          onDealCancelled?.();
        }
      } catch (error) {
        setCancelError(error instanceof Error ? error.message : "Unable to cancel deal.");
      } finally {
        setCancelSubmitting(false);
      }
    },
    [cancelTarget, loadDeals, onDealCancelled, onDealsChanged],
  );

  const handleConfirmConvert = useCallback(async () => {
    if (!convertTarget) return;
    setConvertSubmitting(true);
    setConvertError("");
    try {
      const result = await convertBookingTokenDeal(convertTarget.id);
      if (isCrmLeadType(convertTarget.leadType)) {
        await persistClosedWonBookingDoneMilestone(
          convertTarget.leadType as CrmLeadType,
          String(convertTarget.leadId),
        );
      }
      await loadDeals();
      onDealsChanged?.();
      onConvertedToBooking?.();
      if (result.designSyncError?.trim()) {
        setConvertNotice("Converted. Design Module is down. Try again later.");
      } else {
        const mode = String(result.financeHandlingMode ?? "").toUpperCase();
        if (mode === "AUTO_APPROVED") {
          setConvertNotice(
            "Converted. Finance auto-approved via online payment — Design stage moved toward 10–20%.",
          );
        } else if (mode === "MANUAL_QUEUE") {
          setConvertNotice(
            "Converted. Awaiting Design finance approval (offline / proofs or mixed payments).",
          );
        }
      }
    } catch (error) {
      setConvertError(error instanceof Error ? error.message : "Unable to convert to booking.");
      throw error;
    } finally {
      setConvertSubmitting(false);
    }
  }, [convertTarget, loadDeals, onConvertedToBooking, onDealsChanged]);

  const handleResendDesign = useCallback(
    async (row: DealRow) => {
      setDesignSyncBusyId(row.id);
      setDesignSyncFailedId(null);
      setDesignSyncError("");
      try {
        await retryBookingDesignSync(row.id);
        await loadDeals();
        onDealsChanged?.();
      } catch {
        setDesignSyncFailedId(row.id);
        setDesignSyncError("Design Module is down. Try again later.");
      } finally {
        setDesignSyncBusyId(null);
      }
    },
    [loadDeals, onDealsChanged],
  );

  const handleConfirmDelete = useCallback(async () => {
    if (!deleteTarget) return;
    if (!isCrmLeadType(deleteTarget.leadType)) {
      setDeleteError("Invalid lead type for delete.");
      return;
    }
    setDeleteSubmitting(true);
    setDeleteError("");
    try {
      await deleteBookingTokenForLead(deleteTarget.leadType, deleteTarget.leadId);
      setDeleteTarget(null);
      await loadDeals();
      onDealsChanged?.();
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : "Unable to remove this deal from Booking & Token.");
    } finally {
      setDeleteSubmitting(false);
    }
  }, [deleteTarget, loadDeals, onDealsChanged]);

  const handleApproveCancellation = useCallback(
    async (row: DealRow) => {
      setApproveSubmitting(true);
      setApprovalError("");
      try {
        await approveBookingTokenCancellation(row.id);
        await loadDeals();
        onDealsChanged?.();
      } catch (error) {
        setApprovalError(
          error instanceof Error ? error.message : "Unable to approve cancellation.",
        );
      } finally {
        setApproveSubmitting(false);
      }
    },
    [loadDeals, onDealsChanged],
  );

  const handleRejectCancellation = useCallback(
    async (reason: string) => {
      if (!rejectTarget) return;
      setRejectSubmitting(true);
      setApprovalError("");
      try {
        await rejectBookingTokenCancellation(rejectTarget.id, reason);
        setRejectTarget(null);
        await loadDeals();
        onDealsChanged?.();
      } catch (error) {
        setApprovalError(
          error instanceof Error ? error.message : "Unable to reject cancellation.",
        );
      } finally {
        setRejectSubmitting(false);
      }
    },
    [rejectTarget, loadDeals, onDealsChanged],
  );

  const handleRestoreDeal = useCallback(
    async (row: DealRow) => {
      if (!isCrmLeadType(row.leadType)) return;
      setActionBusyId(row.id);
      setApprovalError("");
      try {
        await restoreBookingTokenCancellation(
          row.leadType as CrmLeadType,
          String(row.leadId),
        );
        await loadDeals();
        onDealsChanged?.();
      } catch (error) {
        setApprovalError(error instanceof Error ? error.message : "Unable to restore deal.");
      } finally {
        setActionBusyId(null);
      }
    },
    [loadDeals, onDealsChanged],
  );

  const handleResubmitDeal = useCallback(
    async (row: DealRow) => {
      setActionBusyId(row.id);
      setApprovalError("");
      try {
        await resubmitBookingTokenCancellation(row.id);
        await loadDeals();
        onDealsChanged?.();
      } catch (error) {
        setApprovalError(error instanceof Error ? error.message : "Unable to send again.");
      } finally {
        setActionBusyId(null);
      }
    },
    [loadDeals, onDealsChanged],
  );

  const tabLabel =
    tab === "all"
      ? "all active"
      : tab === "booking"
        ? "booking (10% done)"
        : tab === "token"
          ? "token"
          : "cancelled";

  const showingFrom = totalElements === 0 ? 0 : page * pageSize + 1;
  const showingTo = Math.min((page + 1) * pageSize, totalElements);
  const canGoPrevious = page > 0 && !loading;
  const canGoNext = page + 1 < totalPages && !loading;

  const emptyMessage =
    tabSearch
      ? `No ${tabLabel} deals match “${tabSearch}”`
      : tab === "cancel"
        ? "No cancelled bookings yet"
        : tab === "booking"
          ? "No booking deals yet"
          : tab === "token"
            ? "No token deals yet"
            : "No deals yet";
  const emptyHint =
    tabSearch
      ? "Try another name or phone."
      : tab === "cancel"
        ? "Deals cancelled within 24 hours of Booking Done appear here with payment history."
        : tab === "booking"
          ? "Only leads with full 10% booking advance appear here."
          : tab === "token"
            ? "Leads still paying toward 10% (token / partial) appear here."
            : "All active token and booking deals appear here.";

  return (
    <>
      <BookingPaymentPanel
        open={panelOpen}
        mode={panelMode}
        deal={selectedDeal}
        onClose={closePanel}
        onUpdated={() => {
          void loadDeals();
          onDealsChanged?.();
        }}
      />
      <EditBookingDateModal
        open={editDateTarget != null}
        deal={editDateTarget}
        onClose={() => setEditDateTarget(null)}
        onSaved={handleDealEdited}
      />
      <ChangeDealQuoteModal
        open={editQuoteTarget != null}
        deal={editQuoteTarget}
        onClose={() => setEditQuoteTarget(null)}
        onSaved={handleDealEdited}
      />
      <CorrectPaymentAmountModal
        open={editAmountTarget != null}
        deal={editAmountTarget}
        onClose={() => setEditAmountTarget(null)}
        onSaved={handleDealEdited}
      />
      <CancelDealConfirmModal
        open={cancelTarget != null}
        deal={cancelTarget}
        submitting={cancelSubmitting}
        error={cancelError}
        onClose={() => {
          if (cancelSubmitting) return;
          setCancelTarget(null);
          setCancelError("");
        }}
        onConfirm={(input) => void handleConfirmCancel(input)}
      />
      <ConvertToBookingModal
        open={convertTarget != null}
        deal={convertTarget}
        submitting={convertSubmitting}
        error={convertError}
        onClose={() => {
          if (convertSubmitting) return;
          setConvertTarget(null);
          setConvertError("");
        }}
        onConfirm={handleConfirmConvert}
      />
      <DeleteCancelledLeadModal
        open={deleteTarget != null}
        deal={deleteTarget}
        submitting={deleteSubmitting}
        error={deleteError}
        onClose={() => {
          if (deleteSubmitting) return;
          setDeleteTarget(null);
          setDeleteError("");
        }}
        onConfirm={handleConfirmDelete}
      />
      <RejectCancellationModal
        open={rejectTarget != null}
        deal={rejectTarget}
        submitting={rejectSubmitting}
        error={approvalError}
        onClose={() => {
          if (rejectSubmitting) return;
          setRejectTarget(null);
          setApprovalError("");
        }}
        onConfirm={(reason) => void handleRejectCancellation(reason)}
      />
      <AppConfirmModal
        open={Boolean(convertNotice)}
        title="Converted to booking"
        message={convertNotice}
        confirmLabel="OK"
        noticeOnly
        onClose={() => setConvertNotice("")}
        onConfirm={() => setConvertNotice("")}
      />
      <div className="overflow-hidden rounded-xl border border-[var(--bt-border)] bg-[var(--bt-surface)] shadow-sm">
        <div className="border-b border-[var(--bt-border)] px-3 py-2">
          <div className="relative w-full max-w-sm">
            <svg
              className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--bt-muted)]"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden
            >
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              type="search"
              value={tabSearchInput}
              onChange={(event) => setTabSearchInput(event.target.value)}
              placeholder="Search name or phone…"
              className="h-8 w-full rounded-md border border-slate-500/70 bg-white py-0 pl-8 pr-3 text-[12px] text-[var(--bt-text)] outline-none transition placeholder:text-slate-400 hover:border-slate-600 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/80"
              aria-label={`Search ${tabLabel} deals`}
            />
          </div>
        </div>
        {loadError || approvalError ? (
          <div className="border-b border-[var(--bt-border)] bg-amber-50 px-4 py-3 text-sm text-amber-800">
            {loadError || approvalError}
          </div>
        ) : null}
        {tab === "all" && allTabCounts ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-[var(--bt-border)] bg-slate-50/70 px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--bt-muted)]">
            <span>
              Token{" "}
              <span className="tabular-nums text-amber-700">{allTabCounts.token}</span>
            </span>
            <span className="text-[var(--bt-border)]">·</span>
            <span>
              Booking{" "}
              <span className="tabular-nums text-blue-700">{allTabCounts.booking}</span>
            </span>
            <span className="text-[var(--bt-border)]">·</span>
            <span>
              All{" "}
              <span className="tabular-nums text-[var(--bt-text)]">
                {allTabCounts.token + allTabCounts.booking}
              </span>
            </span>
          </div>
        ) : null}
        <div className="overflow-x-auto">
          <table
            className="w-full text-left text-sm"
            style={{ minWidth: minTableWidth }}
          >
            <colgroup>
              {tableColumns.map((col) => (
                <col key={col.id} style={{ width: col.width }} />
              ))}
            </colgroup>
            <thead>
              <tr className="border-b border-[var(--bt-border)] bg-slate-50/80">
                {tableColumns.map((col) => (
                  <th key={col.id} className={col.headClassName}>
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading && displayRows.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-4 py-8 text-center text-sm text-[var(--bt-muted)]">
                    Loading deals…
                  </td>
                </tr>
              ) : null}
              {!loading && displayRows.length === 0 ? (
                <tr>
                  <td colSpan={columnCount} className="px-4 py-12 text-center">
                    <p className="text-sm font-semibold text-[var(--bt-text)]">{emptyMessage}</p>
                    <p className="mt-1 text-xs text-[var(--bt-muted)]">{emptyHint}</p>
                  </td>
                </tr>
              ) : null}
              {displayRows.map((row, index) => {
                const highlighted = highlightId && row.id === highlightId;
                const stickyBg = highlighted ? "bg-emerald-50/80" : "bg-[var(--bt-surface)]";
                const cellOpts = {
                  showRemainingColumn,
                  stickyBg,
                  highlighted: Boolean(highlighted),
                  nowMs,
                  isSuperAdmin,
                  viewerCanEditMoney,
                  approveSubmitting,
                  rowIndex: page * pageSize + index + 1,
                  onView: (dealRow: DealRow) => openPanel(dealRow, "view"),
                  onPay: (dealRow: DealRow) => openPanel(dealRow, "pay"),
                  onCancel: setCancelTarget,
                  onConvert: setConvertTarget,
                  onDelete: setDeleteTarget,
                  onApproveCancellation: (dealRow: DealRow) => void handleApproveCancellation(dealRow),
                  onRejectCancellation: setRejectTarget,
                  onRestore: (dealRow: DealRow) => void handleRestoreDeal(dealRow),
                  onResubmit: (dealRow: DealRow) => void handleResubmitDeal(dealRow),
                  onEditBookingDate: setEditDateTarget,
                  onEditQuote: setEditQuoteTarget,
                  onCorrectAmount: setEditAmountTarget,
                  onResendDesign: (dealRow: DealRow) => void handleResendDesign(dealRow),
                  designSyncBusyId,
                  designSyncFailedId,
                  designSyncError,
                  actionBusyId,
                };
                return (
                  <tr
                    key={row.id}
                    id={row.fromBookingDone ? `deal-${row.id}` : undefined}
                    tabIndex={0}
                    onClick={() => openPanel(row, "view")}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openPanel(row, "view");
                      }
                    }}
                    className={`bt-deal-row group relative z-0 cursor-pointer border-b border-[var(--bt-border)] outline-none last:border-0 hover:z-10 focus-visible:z-10 ${
                      highlighted ? "is-highlight ring-1 ring-inset ring-emerald-200" : ""
                    }`}
                  >
                    {tableColumns.map((col) => {
                      const content = renderDealCell(row, col.id, cellOpts);
                      if (col.id === "remaining" && !showRemainingColumn) return null;
                      return (
                        <td key={col.id} className={dealCellClassName(col.id, stickyBg, Boolean(highlighted))}>
                          {content}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--bt-border)] bg-slate-50/60 px-4 py-2.5 text-xs text-[var(--bt-muted)]">
          <span className="font-medium tabular-nums tracking-wide text-[var(--bt-muted)]">
            {totalElements === 0
              ? "Showing 0 deals"
              : `Showing ${showingFrom}–${showingTo} of ${totalElements}`}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label
                htmlFor="bt-deals-page-size"
                className="text-[10px] font-semibold uppercase tracking-wide text-slate-400"
              >
                Rows
              </label>
              <div className="relative">
                <select
                  id="bt-deals-page-size"
                  value={pageSize}
                  disabled={loading}
                  onChange={(event) => {
                    setPageSize(normalizeDealsPageSize(Number(event.target.value)));
                  }}
                  className="h-8 appearance-none rounded-lg border border-slate-300 bg-white py-0 pl-2.5 pr-7 text-[12px] font-semibold tabular-nums text-slate-800 outline-none transition hover:border-slate-400 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/70 disabled:opacity-60"
                  aria-label="Rows per page"
                >
                  {PAGE_SIZE_OPTIONS.map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
                <svg
                  className="pointer-events-none absolute right-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500"
                  viewBox="0 0 12 12"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  aria-hidden
                >
                  <path d="M2.5 4.5 L6 8 L9.5 4.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
            </div>
            <span className="text-[10px] font-medium tabular-nums text-slate-500">
              Page {totalPages === 0 ? 0 : page + 1} of {totalPages}
            </span>
            <button
              type="button"
              onClick={() => setPage((prev) => Math.max(0, prev - 1))}
              disabled={!canGoPrevious}
              className="bt-btn bt-btn-pagination disabled:cursor-not-allowed disabled:opacity-40"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((prev) => prev + 1)}
              disabled={!canGoNext}
              className="bt-btn bt-btn-pagination disabled:cursor-not-allowed disabled:opacity-40"
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
