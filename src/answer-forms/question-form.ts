/**
 * Answer form for the Question card kind (`ask_user_questions`).
 *
 * Normalises the raw interaction payload (never trusts a cast), holds one
 * draft per question and every transition on it (toggling an option,
 * opening or filling free text), and tells the screen whether the answer
 * can be sent, what's missing, and the labels to show. React only renders
 * `questionFormView()` and forwards clicks/input to the exported actions.
 */
import type { AnswerAction } from "../host-port.js";
import type { AskOption, AskPayload, AskQuestion, Interaction } from "../answers.js";

export interface QuestionFormState {
  readonly issueId: string;
  readonly interactionId: string;
  readonly payload: AskPayload;
  readonly drafts: Readonly<Record<string, QuestionDraft>>;
}

interface QuestionDraft {
  readonly selected: readonly string[];
  readonly otherOpen: boolean;
  readonly otherText: string;
}

function clean(text: string | null | undefined): string {
  return (text ?? "").trim();
}

function isAskOption(value: unknown): value is AskOption {
  return Boolean(value) && typeof value === "object" && typeof (value as AskOption).id === "string" && typeof (value as AskOption).label === "string";
}

function isAskQuestion(value: unknown): value is AskQuestion {
  if (!value || typeof value !== "object") return false;
  const q = value as AskQuestion;
  return typeof q.id === "string" && typeof q.prompt === "string" && Array.isArray(q.options) && q.options.every(isAskOption);
}

/** Tolère un payload absent ou malformé : moins de questions plutôt qu'un plantage. */
function normalizePayload(raw: unknown): AskPayload {
  const value = (raw && typeof raw === "object" ? raw : {}) as Partial<AskPayload>;
  return {
    title: typeof value.title === "string" ? value.title : null,
    submitLabel: typeof value.submitLabel === "string" ? value.submitLabel : null,
    questions: Array.isArray(value.questions) ? value.questions.filter(isAskQuestion) : [],
  };
}

function choiceOptions(question: AskQuestion): AskOption[] {
  return question.options.filter((option) => !option.freeText);
}

function freeTextOption(question: AskQuestion): AskOption | null {
  return question.options.find((option) => option.freeText) ?? null;
}

function isTextQuestion(question: AskQuestion): boolean {
  return choiceOptions(question).length === 0;
}

function allowsOther(question: AskQuestion): boolean {
  return Boolean(freeTextOption(question)) || question.allowOther === true;
}

function otherLabel(question: AskQuestion): string {
  return freeTextOption(question)?.label ?? "Autre";
}

function initialDraft(question: AskQuestion): QuestionDraft {
  return { selected: [], otherOpen: isTextQuestion(question), otherText: "" };
}

function isAnswered(question: AskQuestion, draft: QuestionDraft | undefined): boolean {
  if (!draft) return false;
  return draft.selected.length > 0 || (draft.otherOpen && clean(draft.otherText).length > 0);
}

export function createQuestionForm(interaction: Pick<Interaction, "issueId" | "id" | "payload">): QuestionFormState {
  const payload = normalizePayload(interaction.payload);
  const drafts = Object.fromEntries(payload.questions.map((question) => [question.id, initialDraft(question)]));
  return { issueId: interaction.issueId, interactionId: interaction.id, payload, drafts };
}

function updateDraft(
  state: QuestionFormState,
  questionId: string,
  update: (question: AskQuestion, draft: QuestionDraft) => QuestionDraft,
): QuestionFormState {
  const question = state.payload.questions.find((q) => q.id === questionId);
  if (!question) return state;
  const current = state.drafts[questionId] ?? initialDraft(question);
  return { ...state, drafts: { ...state.drafts, [questionId]: update(question, current) } };
}

/** Choix simple : une option remplace la précédente et ferme « Autre ». Choix multiple : bascule. */
export function selectOption(state: QuestionFormState, questionId: string, optionId: string): QuestionFormState {
  return updateDraft(state, questionId, (question, draft) => {
    if (question.selectionMode === "single") return { ...draft, selected: [optionId], otherOpen: false };
    const selected = draft.selected.includes(optionId)
      ? draft.selected.filter((id) => id !== optionId)
      : [...draft.selected, optionId];
    return { ...draft, selected };
  });
}

/** Bascule le champ « Autre » ; en choix simple, l'ouvrir décoche les options. */
export function toggleFreeText(state: QuestionFormState, questionId: string): QuestionFormState {
  return updateDraft(state, questionId, (question, draft) => {
    if (isTextQuestion(question)) return { ...draft, otherOpen: true };
    const otherOpen = !draft.otherOpen;
    return { ...draft, otherOpen, selected: question.selectionMode === "single" && otherOpen ? [] : draft.selected };
  });
}

export function setFreeText(state: QuestionFormState, questionId: string, text: string): QuestionFormState {
  return updateDraft(state, questionId, (_question, draft) => ({ ...draft, otherOpen: true, otherText: text }));
}

export interface QuestionOptionView {
  id: string;
  label: string;
  description: string | null;
  selected: boolean;
}

export interface QuestionView {
  id: string;
  prompt: string;
  helpText: string | null;
  required: boolean;
  multi: boolean;
  textOnly: boolean;
  /** « Question 2 / 3 », ou « Question » s'il n'y en a qu'une. */
  position: string;
  options: QuestionOptionView[];
  other: { label: string; open: boolean; text: string } | null;
}

function questionView(state: QuestionFormState, question: AskQuestion, index: number): QuestionView {
  const draft = state.drafts[question.id] ?? initialDraft(question);
  const total = state.payload.questions.length;
  return {
    id: question.id,
    prompt: question.prompt,
    helpText: question.helpText ?? null,
    required: question.required === true,
    multi: question.selectionMode === "multi",
    textOnly: isTextQuestion(question),
    position: total > 1 ? `Question ${index + 1} / ${total}` : "Question",
    options: choiceOptions(question).map((option) => ({
      id: option.id,
      label: option.label,
      description: option.description ?? null,
      selected: draft.selected.includes(option.id),
    })),
    other: allowsOther(question) ? { label: otherLabel(question), open: draft.otherOpen, text: draft.otherText } : null,
  };
}

export interface QuestionFormView {
  questions: QuestionView[];
  canSubmit: boolean;
  hint: string;
  submitLabel: string;
}

export function questionFormView(state: QuestionFormState): QuestionFormView {
  const missing = state.payload.questions.filter((q) => q.required && !isAnswered(q, state.drafts[q.id]));
  return {
    questions: state.payload.questions.map((q, index) => questionView(state, q, index)),
    canSubmit: missing.length === 0,
    hint:
      missing.length > 0
        ? `Encore ${missing.length} question${missing.length > 1 ? "s" : ""} obligatoire${missing.length > 1 ? "s" : ""} sans réponse`
        : "Prêt à envoyer",
    submitLabel: clean(state.payload.submitLabel) || "Envoyer mes réponses",
  };
}

export function buildQuestionAnswer(state: QuestionFormState): Extract<AnswerAction, { kind: "respond" }> {
  const answers = state.payload.questions
    .map((question) => {
      const draft = state.drafts[question.id] ?? initialDraft(question);
      const valid = new Set(choiceOptions(question).map((option) => option.id));
      const optionIds = [...new Set(draft.selected)].filter((id) => valid.has(id));
      const otherText = draft.otherOpen ? clean(draft.otherText) : "";
      if (optionIds.length === 0 && !otherText) return null;
      return { questionId: question.id, optionIds, ...(otherText ? { otherText } : {}) };
    })
    .filter((answer): answer is { questionId: string; optionIds: string[]; otherText?: string } => answer !== null);
  return { kind: "respond", issueId: state.issueId, interactionId: state.interactionId, answers };
}
