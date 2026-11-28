/**
 * Answer form for the Confirmation card kind (`request_confirmation` /
 * `request_checkbox_confirmation`).
 *
 * Normalises the raw interaction payload, holds the checkbox selection and
 * the whole reject flow (skip straight to reject when no reason is needed,
 * otherwise open a reason field and block until it's filled), and produces
 * the outgoing accept or reject answer. React only renders
 * `confirmationFormView()` and forwards clicks/input to the exported actions.
 */
import type { AnswerAction, DocumentTarget } from "../host-port.js";
import { documentTarget, type ConfirmationPayload, type ConfirmationTarget, type Interaction } from "../answers.js";

export interface ConfirmationFormState {
  readonly issueId: string;
  readonly interactionId: string;
  readonly payload: ConfirmationPayload;
  readonly target: DocumentTarget | null;
  readonly selectedOptionIds: readonly string[];
  readonly rejecting: boolean;
  readonly reason: string;
}

function clean(text: string | null | undefined): string {
  return (text ?? "").trim();
}

function isConfirmationOption(value: unknown): value is NonNullable<ConfirmationPayload["options"]>[number] {
  return (
    Boolean(value) &&
    typeof value === "object" &&
    typeof (value as { id: unknown }).id === "string" &&
    typeof (value as { label: unknown }).label === "string"
  );
}

/** Tolère un payload absent ou malformé : prompt vide, pas d'options, plutôt qu'un plantage. */
function normalizePayload(raw: unknown): ConfirmationPayload {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<ConfirmationPayload>;
  return {
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    acceptLabel: typeof value.acceptLabel === "string" ? value.acceptLabel : null,
    rejectLabel: typeof value.rejectLabel === "string" ? value.rejectLabel : null,
    rejectRequiresReason: value.rejectRequiresReason === true,
    rejectReasonLabel: typeof value.rejectReasonLabel === "string" ? value.rejectReasonLabel : null,
    allowDeclineReason: typeof value.allowDeclineReason === "boolean" ? value.allowDeclineReason : undefined,
    declineReasonPlaceholder: typeof value.declineReasonPlaceholder === "string" ? value.declineReasonPlaceholder : null,
    detailsMarkdown: typeof value.detailsMarkdown === "string" ? value.detailsMarkdown : null,
    target: (value.target && typeof value.target === "object" ? value.target : null) as ConfirmationTarget | null,
    options: Array.isArray(value.options) ? value.options.filter(isConfirmationOption) : undefined,
    defaultSelectedOptionIds: Array.isArray(value.defaultSelectedOptionIds)
      ? value.defaultSelectedOptionIds.filter((id): id is string => typeof id === "string")
      : undefined,
    minSelected: typeof value.minSelected === "number" ? value.minSelected : undefined,
    maxSelected: typeof value.maxSelected === "number" ? value.maxSelected : undefined,
  };
}

function reasonModeOf(payload: ConfirmationPayload): "required" | "optional" | "none" {
  if (payload.rejectRequiresReason) return "required";
  return payload.allowDeclineReason === false ? "none" : "optional";
}

/** Message d'erreur si la sélection d'une confirmation à cases ne respecte pas min/max. */
function selectionErrorOf(payload: ConfirmationPayload, selected: readonly string[]): string | null {
  if (!payload.options?.length) return null;
  const min = payload.minSelected ?? 0;
  const max = payload.maxSelected ?? null;
  if (selected.length < min) return `Coche au moins ${min} option${min > 1 ? "s" : ""}.`;
  if (max != null && selected.length > max) return `Coche au plus ${max} option${max > 1 ? "s" : ""}.`;
  return null;
}

/** `selectedOptionIds` filtrés et dédoublonnés ; absent si la confirmation n'a pas d'options à cases. */
function acceptSelection(payload: ConfirmationPayload, selected: readonly string[]): string[] | undefined {
  if (!payload.options?.length) return undefined;
  const valid = new Set(payload.options.map((option) => option.id));
  return [...new Set(selected)].filter((id) => valid.has(id));
}

export function createConfirmationForm(interaction: Pick<Interaction, "issueId" | "id" | "payload">): ConfirmationFormState {
  const payload = normalizePayload(interaction.payload);
  return {
    issueId: interaction.issueId,
    interactionId: interaction.id,
    payload,
    target: documentTarget(interaction.issueId, payload.target),
    selectedOptionIds: [...(payload.defaultSelectedOptionIds ?? [])],
    rejecting: false,
    reason: "",
  };
}

export function toggleCheckboxOption(state: ConfirmationFormState, optionId: string): ConfirmationFormState {
  const on = state.selectedOptionIds.includes(optionId);
  const selectedOptionIds = on
    ? state.selectedOptionIds.filter((id) => id !== optionId)
    : [...state.selectedOptionIds, optionId];
  return { ...state, selectedOptionIds };
}

export function setReason(state: ConfirmationFormState, reason: string): ConfirmationFormState {
  return { ...state, reason };
}

export function cancelReject(state: ConfirmationFormState): ConfirmationFormState {
  return { ...state, rejecting: false };
}

function rejectAnswer(state: ConfirmationFormState): Extract<AnswerAction, { kind: "reject" }> {
  const text = clean(state.reason);
  return { kind: "reject", issueId: state.issueId, interactionId: state.interactionId, ...(text ? { reason: text } : {}) };
}

/**
 * Intention du clic « Refuser » : si aucun motif n'est requis, l'envoi part
 * tout de suite (`submit`) ; sinon l'écran doit encore ouvrir le champ motif
 * (`continue`), que `submitReject` enverra une fois rempli.
 */
export type ConfirmationIntent =
  | { kind: "submit"; action: Extract<AnswerAction, { kind: "reject" }> }
  | { kind: "continue"; state: ConfirmationFormState };

export function requestReject(state: ConfirmationFormState): ConfirmationIntent {
  if (reasonModeOf(state.payload) === "none") return { kind: "submit", action: rejectAnswer(state) };
  return { kind: "continue", state: { ...state, rejecting: true } };
}

export function submitReject(state: ConfirmationFormState): Extract<AnswerAction, { kind: "reject" }> {
  return rejectAnswer(state);
}

export function buildAccept(state: ConfirmationFormState): Extract<AnswerAction, { kind: "accept" }> {
  const selection = acceptSelection(state.payload, state.selectedOptionIds);
  return {
    kind: "accept",
    issueId: state.issueId,
    interactionId: state.interactionId,
    ...(selection !== undefined ? { selectedOptionIds: selection } : {}),
  };
}

export interface ConfirmationOptionView {
  id: string;
  label: string;
  description: string | null;
  selected: boolean;
}

export interface ConfirmationFormView {
  prompt: string;
  detailsMarkdown: string | null;
  target: DocumentTarget | null;
  targetLabel: string;
  options: ConfirmationOptionView[];
  selectionError: string | null;
  acceptLabel: string;
  rejectLabel: string;
  canAccept: boolean;
  rejecting: boolean;
  reasonMode: "required" | "optional" | "none";
  reasonLabel: string;
  reasonPlaceholder: string;
  reason: string;
  canSubmitReject: boolean;
}

export function confirmationFormView(state: ConfirmationFormState): ConfirmationFormView {
  const selectionError = selectionErrorOf(state.payload, state.selectedOptionIds);
  const reasonMode = reasonModeOf(state.payload);
  const reasonMissing = reasonMode === "required" && !clean(state.reason);
  return {
    prompt: state.payload.prompt,
    detailsMarkdown: state.payload.detailsMarkdown ?? null,
    target: state.target,
    targetLabel: state.payload.target?.label ?? state.payload.target?.key ?? "document",
    options: (state.payload.options ?? []).map((option) => ({
      id: option.id,
      label: option.label,
      description: option.description ?? null,
      selected: state.selectedOptionIds.includes(option.id),
    })),
    selectionError,
    acceptLabel: clean(state.payload.acceptLabel) || "Accepter",
    rejectLabel: clean(state.payload.rejectLabel) || "Refuser",
    canAccept: !selectionError,
    rejecting: state.rejecting,
    reasonMode,
    reasonLabel: `${clean(state.payload.rejectReasonLabel) || "Raison du refus"} ${reasonMode === "required" ? "(obligatoire)" : "(facultative)"}`,
    reasonPlaceholder: clean(state.payload.declineReasonPlaceholder) || "Explique ce qui doit changer",
    reason: state.reason,
    canSubmitReject: !reasonMissing,
  };
}
