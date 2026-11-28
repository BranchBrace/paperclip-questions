/**
 * Wire shapes for the interactions API (`GET /api/issues/:issueId/interactions`,
 * schemas from @paperclipai/shared validators/issue.js) and the one piece of
 * logic every answer form shares: resolving a confirmation's document
 * target. Per-card draft state and submission logic live in
 * src/answer-forms/*, one deep module per card kind.
 */

import type { DocumentTarget } from "./host-port.js";

// --- Question (ask_user_questions) -----------------------------------------

export interface AskOption {
  id: string;
  label: string;
  description?: string | null;
  freeText?: boolean;
}

export interface AskQuestion {
  id: string;
  prompt: string;
  helpText?: string | null;
  selectionMode: "single" | "multi";
  required?: boolean;
  allowOther?: boolean;
  options: AskOption[];
}

export interface AskPayload {
  version?: number;
  title?: string | null;
  submitLabel?: string | null;
  questions: AskQuestion[];
}

// --- Confirmation (request_confirmation / request_checkbox_confirmation) ---

export interface ConfirmationTarget {
  type: string;
  key?: string;
  label?: string | null;
  href?: string | null;
  issueId?: string | null;
  revisionId?: string | null;
  revisionNumber?: number | null;
}

export interface ConfirmationPayload {
  prompt: string;
  acceptLabel?: string | null;
  rejectLabel?: string | null;
  rejectRequiresReason?: boolean;
  rejectReasonLabel?: string | null;
  allowDeclineReason?: boolean;
  declineReasonPlaceholder?: string | null;
  detailsMarkdown?: string | null;
  target?: ConfirmationTarget | null;
  /** request_checkbox_confirmation uniquement. */
  options?: Array<{ id: string; label: string; description?: string | null }>;
  defaultSelectedOptionIds?: string[];
  minSelected?: number;
  maxSelected?: number | null;
}

// --- Verdicts (request_item_verdicts) ---------------------------------------

export type VerdictValue = "approve" | "reject" | "defer";

export interface VerdictItem {
  id: string;
  label: string;
  description?: string | null;
  previewMarkdown?: string | null;
  href?: string | null;
}

export interface VerdictsPayload {
  prompt: string;
  detailsMarkdown?: string | null;
  items: VerdictItem[];
  verdicts?: VerdictValue[];
  requireReasonOn?: VerdictValue[];
  reasonLabel?: string | null;
  allowBulkApprove?: boolean;
  target?: ConfirmationTarget | null;
}

// --- Interaction (any card kind) --------------------------------------------

export interface Interaction {
  id: string;
  issueId: string;
  kind: string;
  status: string;
  title?: string | null;
  summary?: string | null;
  payload: unknown;
  result?: { items?: Array<{ id: string }> } | null;
}

// --- Document cible ----------------------------------------------------------

/** Cible document d'une confirmation ou d'un verdict (ex. le plan), si elle en vise une, sinon null. */
export function documentTarget(issueId: string, target: ConfirmationTarget | null | undefined): DocumentTarget | null {
  if (!target || target.type !== "issue_document" || !target.key) return null;
  return { issueId: target.issueId ?? issueId, key: target.key };
}
