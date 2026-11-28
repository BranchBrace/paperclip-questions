/**
 * Réponse en ligne aux cartes, sans ouvrir la tâche.
 *
 * Logique pure : forme des interactions renvoyées par
 * `GET /api/issues/:issueId/interactions`, état des formulaires, validation
 * et construction des requêtes `respond`, `accept`, `reject` et `verdicts`
 * (schémas de @paperclipai/shared, validators/issue.js).
 */

import type { AnswerAction, DocumentTarget } from "./host-port.js";

// --- Forme des interactions -----------------------------------------------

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
  questionSet?: {
    description?: string;
    questions?: Array<{
      id: string;
      header?: string;
      answerMode?: "single_select" | "multi_select" | "text";
      customAnswer?: { label?: string; placeholder?: string };
    }>;
  };
}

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

function clean(text: string | null | undefined): string {
  return (text ?? "").trim();
}

// --- Questions (ask_user_questions) ---------------------------------------

export interface QuestionDraft {
  /** Options ordinaires cochées (jamais l'option de texte libre). */
  selected: string[];
  /** Champ « Autre » / texte libre ouvert. */
  otherOpen: boolean;
  otherText: string;
}

export type QuestionDrafts = Record<string, QuestionDraft>;

export const EMPTY_DRAFT: QuestionDraft = { selected: [], otherOpen: false, otherText: "" };

/** Options affichées comme choix (l'option de texte libre devient le champ « Autre »). */
export function choiceOptions(question: AskQuestion): AskOption[] {
  return question.options.filter((option) => !option.freeText);
}

export function freeTextOption(question: AskQuestion): AskOption | null {
  return question.options.find((option) => option.freeText) ?? null;
}

/** Question à réponse purement textuelle (seule option = texte libre). */
export function isTextQuestion(question: AskQuestion): boolean {
  return choiceOptions(question).length === 0;
}

/** Le payload autorise une réponse libre (option freeText ou allowOther). */
export function allowsOther(question: AskQuestion): boolean {
  return Boolean(freeTextOption(question)) || question.allowOther === true;
}

/** Libellé du champ libre : celui de l'option freeText, sinon « Autre ». */
export function otherLabel(question: AskQuestion): string {
  return freeTextOption(question)?.label ?? "Autre";
}

export function initialDraft(question: AskQuestion): QuestionDraft {
  return { selected: [], otherOpen: isTextQuestion(question), otherText: "" };
}

/** Même règle que le rendu natif : en choix simple, une option ferme « Autre ». */
export function toggleOption(question: AskQuestion, draft: QuestionDraft, optionId: string): QuestionDraft {
  if (question.selectionMode === "single") {
    return { ...draft, selected: [optionId], otherOpen: false };
  }
  const selected = draft.selected.includes(optionId)
    ? draft.selected.filter((id) => id !== optionId)
    : [...draft.selected, optionId];
  return { ...draft, selected };
}

/** En choix simple, ouvrir « Autre » décoche les options. */
export function toggleOther(question: AskQuestion, draft: QuestionDraft): QuestionDraft {
  if (isTextQuestion(question)) return { ...draft, otherOpen: true };
  const otherOpen = !draft.otherOpen;
  return {
    ...draft,
    otherOpen,
    selected: question.selectionMode === "single" && otherOpen ? [] : draft.selected,
  };
}

export function isQuestionAnswered(question: AskQuestion, draft: QuestionDraft | undefined): boolean {
  if (!draft) return false;
  return draft.selected.length > 0 || (draft.otherOpen && clean(draft.otherText).length > 0);
}

/** Questions obligatoires encore sans réponse. */
export function missingRequired(payload: AskPayload, drafts: QuestionDrafts): string[] {
  return (payload.questions ?? [])
    .filter((question) => question.required && !isQuestionAnswered(question, drafts[question.id]))
    .map((question) => question.id);
}

/** Réponses à envoyer : une par question répondue, dédoublonnées, filtrées sur les options valides. */
export function buildRespondAnswers(
  payload: AskPayload,
  drafts: QuestionDrafts,
): Array<{ questionId: string; optionIds: string[]; otherText?: string }> {
  return (payload.questions ?? [])
    .map((question) => {
      const draft = drafts[question.id] ?? EMPTY_DRAFT;
      const valid = new Set(choiceOptions(question).map((option) => option.id));
      const optionIds = [...new Set(draft.selected)].filter((id) => valid.has(id));
      const otherText = draft.otherOpen ? clean(draft.otherText) : "";
      if (optionIds.length === 0 && !otherText) return null;
      return { questionId: question.id, optionIds, ...(otherText ? { otherText } : {}) };
    })
    .filter((answer): answer is { questionId: string; optionIds: string[]; otherText?: string } => answer !== null);
}

export function buildRespondAction(
  issueId: string,
  interactionId: string,
  payload: AskPayload,
  drafts: QuestionDrafts,
): Extract<AnswerAction, { kind: "respond" }> {
  return { kind: "respond", issueId, interactionId, answers: buildRespondAnswers(payload, drafts) };
}

// --- Confirmations ---------------------------------------------------------

export function acceptLabel(payload: ConfirmationPayload): string {
  return clean(payload.acceptLabel) || "Accepter";
}

export function rejectLabel(payload: ConfirmationPayload): string {
  return clean(payload.rejectLabel) || "Refuser";
}

/** Raison de refus : obligatoire, facultative ou absente. */
export function rejectReasonMode(payload: ConfirmationPayload): "required" | "optional" | "none" {
  if (payload.rejectRequiresReason) return "required";
  return payload.allowDeclineReason === false ? "none" : "optional";
}

export function initialCheckboxSelection(payload: ConfirmationPayload): string[] {
  return [...(payload.defaultSelectedOptionIds ?? [])];
}

/** Message d'erreur si la sélection d'une confirmation à cases ne respecte pas min/max. */
export function checkboxSelectionError(payload: ConfirmationPayload, selected: string[]): string | null {
  if (!payload.options?.length) return null;
  const min = payload.minSelected ?? 0;
  const max = payload.maxSelected ?? null;
  if (selected.length < min) return `Coche au moins ${min} option${min > 1 ? "s" : ""}.`;
  if (max != null && selected.length > max) return `Coche au plus ${max} option${max > 1 ? "s" : ""}.`;
  return null;
}

/** `selectedOptionIds` filtrés et dédoublonnés ; absent si la confirmation n'a pas d'options à cases. */
export function buildAcceptSelection(payload: ConfirmationPayload, selectedOptionIds?: string[]): string[] | undefined {
  if (!payload.options?.length) return undefined;
  const valid = new Set(payload.options.map((option) => option.id));
  return [...new Set(selectedOptionIds ?? [])].filter((id) => valid.has(id));
}

export function buildAcceptAction(
  issueId: string,
  interactionId: string,
  payload: ConfirmationPayload,
  selectedOptionIds?: string[],
): Extract<AnswerAction, { kind: "accept" }> {
  const selection = buildAcceptSelection(payload, selectedOptionIds);
  return { kind: "accept", issueId, interactionId, ...(selection !== undefined ? { selectedOptionIds: selection } : {}) };
}

export function buildRejectAction(
  issueId: string,
  interactionId: string,
  reason: string,
): Extract<AnswerAction, { kind: "reject" }> {
  const text = clean(reason);
  return { kind: "reject", issueId, interactionId, ...(text ? { reason: text } : {}) };
}

// --- Verdicts (request_item_verdicts) --------------------------------------

export const VERDICT_LABELS: Record<VerdictValue, string> = {
  approve: "Approuver",
  reject: "Rejeter",
  defer: "Différer",
};

export function verdictChoices(payload: VerdictsPayload): VerdictValue[] {
  return payload.verdicts?.length ? payload.verdicts : ["approve", "reject"];
}

export function reasonRequiredFor(payload: VerdictsPayload, verdict: VerdictValue | undefined): boolean {
  if (!verdict) return false;
  return (payload.requireReasonOn ?? ["reject"]).includes(verdict);
}

/** Éléments encore à trancher (une soumission partielle laisse la carte ouverte). */
export function pendingVerdictItems(payload: VerdictsPayload, result?: Interaction["result"]): VerdictItem[] {
  const done = new Set((result?.items ?? []).map((item) => item.id));
  return (payload.items ?? []).filter((item) => !done.has(item.id));
}

export interface VerdictDraft {
  verdict?: VerdictValue;
  reason: string;
}

export type VerdictDrafts = Record<string, VerdictDraft>;

/** Problèmes bloquants avant envoi : élément sans verdict ou raison manquante. */
export function verdictProblems(
  payload: VerdictsPayload,
  items: VerdictItem[],
  drafts: VerdictDrafts,
): { missing: string[]; needReason: string[] } {
  const missing: string[] = [];
  const needReason: string[] = [];
  for (const item of items) {
    const draft = drafts[item.id];
    if (!draft?.verdict) missing.push(item.id);
    else if (reasonRequiredFor(payload, draft.verdict) && !clean(draft.reason)) needReason.push(item.id);
  }
  return { missing, needReason };
}

/** Corps du verdict final : { id, verdict, reason? } pour chaque élément tranché. */
export function buildVerdictsList(
  items: VerdictItem[],
  drafts: VerdictDrafts,
): Array<{ id: string; verdict: VerdictValue; reason?: string }> {
  return items
    .filter((item) => drafts[item.id]?.verdict)
    .map((item) => {
      const draft = drafts[item.id];
      const reason = clean(draft.reason);
      return { id: item.id, verdict: draft.verdict as VerdictValue, ...(reason ? { reason } : {}) };
    });
}

export function buildVerdictsAction(
  issueId: string,
  interactionId: string,
  items: VerdictItem[],
  drafts: VerdictDrafts,
): Extract<AnswerAction, { kind: "verdicts" }> {
  return { kind: "verdicts", issueId, interactionId, verdicts: buildVerdictsList(items, drafts) };
}

// --- Document cible --------------------------------------------------------

/** Cible document d'une confirmation (ex. le plan), si elle en vise une, sinon null. */
export function documentTarget(issueId: string, target: ConfirmationTarget | null | undefined): DocumentTarget | null {
  if (!target || target.type !== "issue_document" || !target.key) return null;
  return { issueId: target.issueId ?? issueId, key: target.key };
}
