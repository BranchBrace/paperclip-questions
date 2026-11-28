/**
 * Answer form for the Verdicts card kind (`request_item_verdicts`).
 *
 * Normalises the raw interaction payload, keeps only the items still
 * pending (a partial submission leaves the card open), holds one verdict
 * draft per item and its transitions ("approve all" included), and tells
 * the screen what blocks the send and the labels to show. React only
 * renders `verdictsFormView()` and forwards clicks/input to the exported
 * actions.
 */
import type { AnswerAction, AnswerVerdictValue, DocumentTarget } from "../host-port.js";
import { documentTarget, type ConfirmationTarget, type Interaction, type VerdictItem, type VerdictsPayload, type VerdictValue } from "../answers.js";

export interface VerdictsFormState {
  readonly issueId: string;
  readonly interactionId: string;
  readonly payload: VerdictsPayload;
  readonly target: DocumentTarget | null;
  /** Éléments encore à trancher : un résultat partiel laisse la carte ouverte. */
  readonly items: readonly VerdictItem[];
  readonly drafts: Readonly<Record<string, VerdictDraft>>;
}

interface VerdictDraft {
  verdict?: VerdictValue;
  reason: string;
}

const VERDICT_VALUES: readonly VerdictValue[] = ["approve", "reject", "defer"];

export const VERDICT_LABELS: Record<VerdictValue, string> = {
  approve: "Approuver",
  reject: "Rejeter",
  defer: "Différer",
};

function clean(text: string | null | undefined): string {
  return (text ?? "").trim();
}

function isVerdictValue(value: unknown): value is VerdictValue {
  return typeof value === "string" && (VERDICT_VALUES as readonly string[]).includes(value);
}

function isVerdictItem(value: unknown): value is VerdictItem {
  return Boolean(value) && typeof value === "object" && typeof (value as VerdictItem).id === "string" && typeof (value as VerdictItem).label === "string";
}

/** Tolère un payload absent ou malformé : aucun élément plutôt qu'un plantage. */
function normalizePayload(raw: unknown): VerdictsPayload {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<VerdictsPayload>;
  return {
    prompt: typeof value.prompt === "string" ? value.prompt : "",
    detailsMarkdown: typeof value.detailsMarkdown === "string" ? value.detailsMarkdown : null,
    items: Array.isArray(value.items) ? value.items.filter(isVerdictItem) : [],
    verdicts: Array.isArray(value.verdicts) ? value.verdicts.filter(isVerdictValue) : undefined,
    requireReasonOn: Array.isArray(value.requireReasonOn) ? value.requireReasonOn.filter(isVerdictValue) : undefined,
    reasonLabel: typeof value.reasonLabel === "string" ? value.reasonLabel : null,
    allowBulkApprove: typeof value.allowBulkApprove === "boolean" ? value.allowBulkApprove : undefined,
    target: (value.target && typeof value.target === "object" ? value.target : null) as ConfirmationTarget | null,
  };
}

function choicesOf(payload: VerdictsPayload): VerdictValue[] {
  return payload.verdicts?.length ? payload.verdicts : ["approve", "reject"];
}

function reasonRequiredFor(payload: VerdictsPayload, verdict: VerdictValue | undefined): boolean {
  if (!verdict) return false;
  return (payload.requireReasonOn ?? ["reject"]).includes(verdict);
}

function pendingItems(payload: VerdictsPayload, result: Interaction["result"]): VerdictItem[] {
  const done = new Set((result?.items ?? []).map((item) => item.id));
  return payload.items.filter((item) => !done.has(item.id));
}

export function createVerdictsForm(interaction: Pick<Interaction, "issueId" | "id" | "payload" | "result">): VerdictsFormState {
  const payload = normalizePayload(interaction.payload);
  return {
    issueId: interaction.issueId,
    interactionId: interaction.id,
    payload,
    target: documentTarget(interaction.issueId, payload.target),
    items: pendingItems(payload, interaction.result),
    drafts: {},
  };
}

export function setVerdict(state: VerdictsFormState, itemId: string, verdict: VerdictValue): VerdictsFormState {
  return { ...state, drafts: { ...state.drafts, [itemId]: { reason: state.drafts[itemId]?.reason ?? "", verdict } } };
}

export function setReason(state: VerdictsFormState, itemId: string, reason: string): VerdictsFormState {
  return { ...state, drafts: { ...state.drafts, [itemId]: { verdict: state.drafts[itemId]?.verdict, reason } } };
}

/** Approuve tous les éléments en attente, en gardant une raison déjà saisie. */
export function approveAll(state: VerdictsFormState): VerdictsFormState {
  const drafts = Object.fromEntries(
    state.items.map((item) => [item.id, { reason: state.drafts[item.id]?.reason ?? "", verdict: "approve" as const }]),
  );
  return { ...state, drafts };
}

export interface VerdictItemView {
  id: string;
  label: string;
  description: string | null;
  previewMarkdown: string | null;
  href: string | null;
  verdict: VerdictValue | null;
  reasonNeeded: boolean;
  reason: string;
  reasonLabel: string;
}

export interface VerdictsFormView {
  prompt: string;
  detailsMarkdown: string | null;
  target: DocumentTarget | null;
  targetLabel: string;
  choices: VerdictValue[];
  canBulkApprove: boolean;
  items: VerdictItemView[];
  canSubmit: boolean;
  hint: string;
}

export function verdictsFormView(state: VerdictsFormState): VerdictsFormView {
  const missing: string[] = [];
  const needReason: string[] = [];
  const items = state.items.map((item) => {
    const draft = state.drafts[item.id];
    const needsReason = reasonRequiredFor(state.payload, draft?.verdict);
    if (!draft?.verdict) missing.push(item.id);
    else if (needsReason && !clean(draft.reason)) needReason.push(item.id);
    return {
      id: item.id,
      label: item.label,
      description: item.description ?? null,
      previewMarkdown: item.previewMarkdown ?? null,
      href: item.href ?? null,
      verdict: draft?.verdict ?? null,
      reasonNeeded: needsReason,
      reason: draft?.reason ?? "",
      reasonLabel: `${clean(state.payload.reasonLabel) || "Raison"} ${needsReason ? "(obligatoire)" : "(facultative)"}`,
    };
  });
  const hint =
    missing.length > 0
      ? `${missing.length} élément${missing.length > 1 ? "s" : ""} sans verdict`
      : needReason.length > 0
        ? `Raison manquante pour ${needReason.length} élément${needReason.length > 1 ? "s" : ""}`
        : "Prêt à envoyer";
  return {
    prompt: state.payload.prompt,
    detailsMarkdown: state.payload.detailsMarkdown ?? null,
    target: state.target,
    targetLabel: state.payload.target?.label ?? state.payload.target?.key ?? "document",
    choices: choicesOf(state.payload),
    canBulkApprove: state.payload.allowBulkApprove !== false && state.items.length > 1,
    items,
    canSubmit: missing.length === 0 && needReason.length === 0,
    hint,
  };
}

export function buildVerdictsAnswer(state: VerdictsFormState): Extract<AnswerAction, { kind: "verdicts" }> {
  const verdicts = state.items
    .filter((item) => state.drafts[item.id]?.verdict)
    .map((item) => {
      const draft = state.drafts[item.id];
      const reason = clean(draft.reason);
      const verdict = draft.verdict as AnswerVerdictValue;
      return { id: item.id, verdict, ...(reason ? { reason } : {}) };
    });
  return { kind: "verdicts", issueId: state.issueId, interactionId: state.interactionId, verdicts };
}
