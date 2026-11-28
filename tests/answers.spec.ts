import { describe, expect, it } from "vitest";
import {
  allowsOther,
  buildAcceptCall,
  buildRejectCall,
  buildRespondCall,
  buildVerdictsCall,
  checkboxSelectionError,
  initialDraft,
  isTextQuestion,
  missingRequired,
  otherLabel,
  pendingVerdictItems,
  reasonRequiredFor,
  rejectReasonMode,
  targetDocumentPath,
  toggleOption,
  toggleOther,
  verdictChoices,
  verdictProblems,
  type AskPayload,
  type AskQuestion,
  type ConfirmationPayload,
  type QuestionDrafts,
  type VerdictsPayload,
} from "../src/answers.js";
import { parseInline, parseMarkdown, safeHref } from "../src/markdown.js";

const ISSUE = "issue-1";
const ID = "inter-1";

const single: AskQuestion = {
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

const multi: AskQuestion = {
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

const textOnly: AskQuestion = {
  id: "url",
  prompt: "URL du realm ?",
  selectionMode: "single",
  required: true,
  options: [{ id: "text", label: "Réponse", freeText: true }],
};

const ask: AskPayload = { version: 1, questions: [single, multi] };

describe("questions : état du formulaire", () => {
  it("le texte libre vient de l'option freeText ou d'allowOther", () => {
    expect(allowsOther(single)).toBe(true);
    expect(otherLabel(single)).toBe("Autre (préciser)");
    expect(allowsOther(multi)).toBe(true);
    expect(otherLabel(multi)).toBe("Autre");
    expect(allowsOther({ ...multi, allowOther: false })).toBe(false);
    expect(isTextQuestion(textOnly)).toBe(true);
    expect(initialDraft(textOnly).otherOpen).toBe(true);
  });

  it("choix simple : une option remplace la précédente et ferme « Autre »", () => {
    let d = initialDraft(single);
    d = toggleOther(single, d);
    d = { ...d, otherText: "x" };
    d = toggleOption(single, d, "team");
    expect(d).toMatchObject({ selected: ["team"], otherOpen: false });
    d = toggleOption(single, d, "free");
    expect(d.selected).toEqual(["free"]);
    d = toggleOther(single, d);
    expect(d).toMatchObject({ selected: [], otherOpen: true });
  });

  it("choix multiple : les options s'ajoutent et se retirent, « Autre » se cumule", () => {
    let d = initialDraft(multi);
    d = toggleOption(multi, d, "mail");
    d = toggleOption(multi, d, "slack");
    d = toggleOther(multi, d);
    expect(d).toMatchObject({ selected: ["mail", "slack"], otherOpen: true });
    d = toggleOption(multi, d, "mail");
    expect(d.selected).toEqual(["slack"]);
  });

  it("signale les questions obligatoires sans réponse (texte libre vide = sans réponse)", () => {
    const drafts: QuestionDrafts = { plan: { selected: [], otherOpen: true, otherText: "   " } };
    expect(missingRequired(ask, drafts)).toEqual(["plan"]);
    drafts.plan = { selected: [], otherOpen: true, otherText: "On verra" };
    expect(missingRequired(ask, drafts)).toEqual([]);
  });
});

describe("questions : carte sans `questions`", () => {
  it("missingRequired ne plante pas et ne bloque rien", () => {
    expect(missingRequired({ version: 1 } as AskPayload, {})).toEqual([]);
  });

  it("buildRespondCall envoie un tableau de réponses vide", () => {
    expect(buildRespondCall(ISSUE, ID, { version: 1 } as AskPayload, {}).body).toEqual({ answers: [] });
  });
});

describe("questions : corps de POST .../respond", () => {
  it("une réponse par question répondue, options sans l'option de texte libre, otherText rogné", () => {
    const drafts: QuestionDrafts = {
      plan: { selected: [], otherOpen: true, otherText: "  Plan Team l'an prochain  " },
      canaux: { selected: ["mail", "sms", "mail", "inconnue"], otherOpen: false, otherText: "ignoré" },
    };
    expect(buildRespondCall(ISSUE, ID, ask, drafts)).toEqual({
      method: "POST",
      path: "/api/issues/issue-1/interactions/inter-1/respond",
      body: {
        answers: [
          { questionId: "plan", optionIds: [], otherText: "Plan Team l'an prochain" },
          { questionId: "canaux", optionIds: ["mail", "sms"] },
        ],
      },
    });
  });

  it("omet une question facultative sans réponse", () => {
    const drafts: QuestionDrafts = { plan: { selected: ["team"], otherOpen: false, otherText: "" } };
    expect(buildRespondCall(ISSUE, ID, ask, drafts).body).toEqual({
      answers: [{ questionId: "plan", optionIds: ["team"] }],
    });
  });

  it("question purement textuelle : optionIds vide et texte", () => {
    const payload: AskPayload = { questions: [textOnly] };
    const drafts: QuestionDrafts = { url: { selected: [], otherOpen: true, otherText: "https://sso/realms/x" } };
    expect(buildRespondCall(ISSUE, ID, payload, drafts).body).toEqual({
      answers: [{ questionId: "url", optionIds: [], otherText: "https://sso/realms/x" }],
    });
  });
});

describe("confirmations : corps de accept / reject", () => {
  const confirm: ConfirmationPayload = {
    prompt: "Publier ?",
    acceptLabel: "Oui, publie",
    rejectLabel: "Non",
    rejectRequiresReason: true,
  };

  it("accept simple : corps vide", () => {
    expect(buildAcceptCall(ISSUE, ID, confirm)).toEqual({
      method: "POST",
      path: "/api/issues/issue-1/interactions/inter-1/accept",
      body: {},
    });
  });

  it("accept à cases : selectedOptionIds filtrés et dédoublonnés", () => {
    const checkbox: ConfirmationPayload = {
      prompt: "Quels posts ?",
      options: [
        { id: "p1", label: "P1" },
        { id: "p2", label: "P2" },
      ],
      minSelected: 1,
      maxSelected: 1,
    };
    expect(buildAcceptCall(ISSUE, ID, checkbox, ["p2", "p2", "zz"]).body).toEqual({ selectedOptionIds: ["p2"] });
    expect(checkboxSelectionError(checkbox, [])).toMatch(/au moins 1/);
    expect(checkboxSelectionError(checkbox, ["p1", "p2"])).toMatch(/au plus 1/);
    expect(checkboxSelectionError(checkbox, ["p1"])).toBeNull();
  });

  it("reject : raison rognée, obligatoire si rejectRequiresReason", () => {
    expect(rejectReasonMode(confirm)).toBe("required");
    expect(rejectReasonMode({ prompt: "x" })).toBe("optional");
    expect(rejectReasonMode({ prompt: "x", allowDeclineReason: false })).toBe("none");
    expect(buildRejectCall(ISSUE, ID, "  pas maintenant ")).toEqual({
      method: "POST",
      path: "/api/issues/issue-1/interactions/inter-1/reject",
      body: { reason: "pas maintenant" },
    });
    expect(buildRejectCall(ISSUE, ID, "  ").body).toEqual({});
  });

  it("document cible d'une confirmation de plan", () => {
    expect(targetDocumentPath(ISSUE, { type: "issue_document", key: "plan", revisionId: "r" })).toBe(
      "/api/issues/issue-1/documents/plan",
    );
    expect(targetDocumentPath(ISSUE, { type: "custom", key: "k" })).toBeNull();
  });
});

describe("verdicts : corps de POST .../verdicts", () => {
  const payload: VerdictsPayload = {
    prompt: "Verdict par post ?",
    items: [
      { id: "P01", label: "P01" },
      { id: "P02", label: "P02" },
      { id: "P03", label: "P03" },
    ],
    verdicts: ["approve", "reject", "defer"],
    requireReasonOn: ["reject", "defer"],
  };

  it("valeurs proposées et raison obligatoire selon le payload (défauts du schéma sinon)", () => {
    expect(verdictChoices(payload)).toEqual(["approve", "reject", "defer"]);
    expect(verdictChoices({ prompt: "x", items: [] })).toEqual(["approve", "reject"]);
    expect(reasonRequiredFor(payload, "defer")).toBe(true);
    expect(reasonRequiredFor({ prompt: "x", items: [] }, "defer")).toBe(false);
    expect(reasonRequiredFor({ prompt: "x", items: [] }, "reject")).toBe(true);
  });

  it("bloque l'envoi tant qu'un élément n'a pas de verdict ou de raison requise", () => {
    expect(
      verdictProblems(payload, payload.items, {
        P01: { verdict: "approve", reason: "" },
        P02: { verdict: "reject", reason: " " },
      }),
    ).toEqual({ missing: ["P03"], needReason: ["P02"] });
  });

  it("construit { verdicts: [{ id, verdict, reason? }] }", () => {
    const call = buildVerdictsCall(ISSUE, ID, payload.items, {
      P01: { verdict: "approve", reason: "" },
      P02: { verdict: "reject", reason: " trop long " },
      P03: { verdict: "defer", reason: "après Noël" },
    });
    expect(call).toEqual({
      method: "POST",
      path: "/api/issues/issue-1/interactions/inter-1/verdicts",
      body: {
        verdicts: [
          { id: "P01", verdict: "approve" },
          { id: "P02", verdict: "reject", reason: "trop long" },
          { id: "P03", verdict: "defer", reason: "après Noël" },
        ],
      },
    });
  });

  it("n'affiche plus les éléments déjà tranchés", () => {
    expect(pendingVerdictItems(payload, { items: [{ id: "P02" }] }).map((i) => i.id)).toEqual(["P01", "P03"]);
  });

  it("pendingVerdictItems ne plante pas sur une carte sans `items`", () => {
    expect(pendingVerdictItems({ prompt: "x" } as VerdictsPayload)).toEqual([]);
  });
});

describe("markdown", () => {
  it("blocs : titres, listes, citations, code, paragraphes", () => {
    const blocks = parseMarkdown("# Titre\n\nTexte **gras**\nsuite\n\n- a\n- b\n\n1. un\n2. deux\n\n> cité\n\n```\ncode\n```");
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "list", "quote", "code"]);
    expect(blocks[2]).toMatchObject({ type: "list", ordered: false });
    expect(blocks[3]).toMatchObject({ type: "list", ordered: true });
  });

  it("en ligne : gras, italique, code, liens sûrs seulement", () => {
    expect(parseInline("a **b** _c_ `d` [e](/api/x) [f](javascript:void0)")).toEqual([
      { type: "text", text: "a " },
      { type: "strong", children: [{ type: "text", text: "b" }] },
      { type: "text", text: " " },
      { type: "em", children: [{ type: "text", text: "c" }] },
      { type: "text", text: " " },
      { type: "code", text: "d" },
      { type: "text", text: " " },
      { type: "link", href: "/api/x", children: [{ type: "text", text: "e" }] },
      { type: "text", text: " f" },
    ]);
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("https://ok.example")).toBe("https://ok.example");
  });

  it("garde les mots avec tiret bas intacts", () => {
    expect(parseInline("required_status_checks")).toEqual([{ type: "text", text: "required_status_checks" }]);
  });
});
