import { describe, expect, it } from "vitest";
import {
  buildQuestionAnswer,
  createQuestionForm,
  questionFormView,
  selectOption,
  setFreeText,
  toggleFreeText,
} from "../../src/answer-forms/question-form.js";
import type { Interaction } from "../../src/answers.js";

const ISSUE = "issue-1";
const ID = "inter-1";

function interaction(payload: unknown, overrides: Partial<Interaction> = {}): Interaction {
  return { id: ID, issueId: ISSUE, kind: "ask_user_questions", status: "pending", payload, ...overrides };
}

const single = {
  id: "plan",
  prompt: "Quel plan ?",
  selectionMode: "single",
  required: true,
  allowOther: false,
  options: [
    { id: "team", label: "GitHub Team" },
    { id: "free", label: "Rester en Free" },
    { id: "autre", label: "Autre (préciser)", freeText: true },
  ],
};

const multi = {
  id: "canaux",
  prompt: "Quels canaux ?",
  selectionMode: "multi",
  required: false,
  allowOther: true,
  options: [
    { id: "mail", label: "Mail" },
    { id: "sms", label: "SMS" },
    { id: "slack", label: "Slack" },
  ],
};

const textOnly = {
  id: "url",
  prompt: "URL du realm ?",
  selectionMode: "single",
  required: true,
  options: [{ id: "text", label: "Réponse", freeText: true }],
};

describe("question form : choisir", () => {
  it("choix simple : une option remplace la précédente et ferme « Autre »", () => {
    let state = createQuestionForm(interaction({ questions: [single] }));
    state = toggleFreeText(state, "plan");
    state = setFreeText(state, "plan", "x");
    state = selectOption(state, "plan", "team");
    let view = questionFormView(state).questions[0];
    expect(view.options.filter((o) => o.selected).map((o) => o.id)).toEqual(["team"]);
    expect(view.other).toMatchObject({ open: false });

    state = selectOption(state, "plan", "free");
    view = questionFormView(state).questions[0];
    expect(view.options.filter((o) => o.selected).map((o) => o.id)).toEqual(["free"]);

    state = toggleFreeText(state, "plan");
    view = questionFormView(state).questions[0];
    expect(view.options.every((o) => !o.selected)).toBe(true);
    expect(view.other).toMatchObject({ open: true });
  });

  it("choix multiple : les options s'ajoutent et se retirent, « Autre » se cumule", () => {
    let state = createQuestionForm(interaction({ questions: [multi] }));
    state = selectOption(state, "canaux", "mail");
    state = selectOption(state, "canaux", "slack");
    state = toggleFreeText(state, "canaux");
    let view = questionFormView(state).questions[0];
    expect(view.options.filter((o) => o.selected).map((o) => o.id)).toEqual(["mail", "slack"]);
    expect(view.other?.open).toBe(true);

    state = selectOption(state, "canaux", "mail");
    view = questionFormView(state).questions[0];
    expect(view.options.filter((o) => o.selected).map((o) => o.id)).toEqual(["slack"]);
  });

  it("question purement textuelle : le champ libre est ouvert dès la création", () => {
    const state = createQuestionForm(interaction({ questions: [textOnly] }));
    const view = questionFormView(state).questions[0];
    expect(view.textOnly).toBe(true);
    expect(view.other).toMatchObject({ open: true, text: "" });
  });
});

describe("question form : cocher et bloquer l'envoi", () => {
  it("bloque l'envoi tant qu'une question obligatoire est sans réponse", () => {
    let state = createQuestionForm(interaction({ questions: [single, multi] }));
    expect(questionFormView(state).canSubmit).toBe(false);
    expect(questionFormView(state).hint).toMatch(/1 question obligatoire/);

    state = selectOption(state, "plan", "team");
    expect(questionFormView(state).canSubmit).toBe(true);
    expect(questionFormView(state).hint).toBe("Prêt à envoyer");
  });

  it("le texte libre vide ne compte pas comme une réponse", () => {
    let state = createQuestionForm(interaction({ questions: [single] }));
    state = toggleFreeText(state, "plan");
    state = setFreeText(state, "plan", "   ");
    expect(questionFormView(state).canSubmit).toBe(false);
    state = setFreeText(state, "plan", "On verra");
    expect(questionFormView(state).canSubmit).toBe(true);
  });
});

describe("question form : réponse envoyée", () => {
  it("une réponse par question répondue, options filtrées, otherText rogné", () => {
    let state = createQuestionForm(interaction({ questions: [single, multi] }));
    state = toggleFreeText(state, "plan");
    state = setFreeText(state, "plan", "  Plan Team l'an prochain  ");
    state = selectOption(state, "canaux", "mail");
    state = selectOption(state, "canaux", "sms");
    expect(buildQuestionAnswer(state)).toEqual({
      kind: "respond",
      issueId: ISSUE,
      interactionId: ID,
      answers: [
        { questionId: "plan", optionIds: [], otherText: "Plan Team l'an prochain" },
        { questionId: "canaux", optionIds: ["mail", "sms"] },
      ],
    });
  });

  it("omet une question facultative sans réponse", () => {
    let state = createQuestionForm(interaction({ questions: [single, multi] }));
    state = selectOption(state, "plan", "team");
    expect(buildQuestionAnswer(state).answers).toEqual([{ questionId: "plan", optionIds: ["team"] }]);
  });
});

describe("question form : payload incomplet", () => {
  it("sans `questions` : aucune question, rien à bloquer, réponse vide", () => {
    const state = createQuestionForm(interaction({}));
    const view = questionFormView(state);
    expect(view.questions).toEqual([]);
    expect(view.canSubmit).toBe(true);
    expect(buildQuestionAnswer(state).answers).toEqual([]);
  });

  it("question malformée (sans options) filtrée sans planter", () => {
    const state = createQuestionForm(interaction({ questions: [{ id: "broken", prompt: "x" }, single] }));
    expect(questionFormView(state).questions.map((q) => q.id)).toEqual(["plan"]);
  });

  it("payload non objet toléré", () => {
    const state = createQuestionForm(interaction(null));
    expect(questionFormView(state).questions).toEqual([]);
  });
});
