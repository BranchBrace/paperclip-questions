import { describe, expect, it } from "vitest";
import {
  buildAccept,
  cancelReject,
  confirmationFormView,
  createConfirmationForm,
  requestReject,
  setReason,
  submitReject,
  toggleCheckboxOption,
} from "../../src/answer-forms/confirmation-form.js";
import type { Interaction } from "../../src/answers.js";

const ISSUE = "issue-1";
const ID = "inter-1";

function interaction(payload: unknown): Interaction {
  return { id: ID, issueId: ISSUE, kind: "request_confirmation", status: "pending", payload };
}

describe("confirmation form : accepter", () => {
  it("accept simple : pas de sélection", () => {
    const state = createConfirmationForm(interaction({ prompt: "Publier ?", acceptLabel: "Oui, publie" }));
    expect(buildAccept(state)).toEqual({ kind: "accept", issueId: ISSUE, interactionId: ID });
    expect(confirmationFormView(state).acceptLabel).toBe("Oui, publie");
  });

  it("cocher : sélection filtrée et dédoublonnée, erreur min/max", () => {
    let state = createConfirmationForm(
      interaction({
        prompt: "Quels posts ?",
        options: [
          { id: "p1", label: "P1" },
          { id: "p2", label: "P2" },
        ],
        minSelected: 1,
        maxSelected: 1,
      }),
    );
    expect(confirmationFormView(state).selectionError).toMatch(/au moins 1/);
    state = toggleCheckboxOption(state, "p2");
    state = toggleCheckboxOption(state, "p2"); // décoche
    state = toggleCheckboxOption(state, "p1");
    state = toggleCheckboxOption(state, "p2");
    expect(confirmationFormView(state).selectionError).toMatch(/au plus 1/);
    state = toggleCheckboxOption(state, "p1");
    expect(confirmationFormView(state).selectionError).toBeNull();
    expect(buildAccept(state).selectedOptionIds).toEqual(["p2"]);
  });
});

describe("confirmation form : refuser sans motif", () => {
  it("rejectRequiresReason absent et allowDeclineReason false : refus immédiat sans motif", () => {
    const state = createConfirmationForm(interaction({ prompt: "x", allowDeclineReason: false }));
    const intent = requestReject(state);
    expect(intent).toEqual({ kind: "submit", action: { kind: "reject", issueId: ISSUE, interactionId: ID } });
  });
});

describe("confirmation form : refuser avec motif", () => {
  const confirm = { prompt: "Publier ?", rejectLabel: "Non", rejectRequiresReason: true };

  it("motif obligatoire : bloque l'envoi tant qu'il est vide, rogné à l'envoi", () => {
    let state = createConfirmationForm(interaction(confirm));
    const intent = requestReject(state);
    expect(intent.kind).toBe("continue");
    state = intent.kind === "continue" ? intent.state : state;
    expect(confirmationFormView(state).rejecting).toBe(true);
    expect(confirmationFormView(state).canSubmitReject).toBe(false);

    state = setReason(state, "  pas maintenant  ");
    expect(confirmationFormView(state).canSubmitReject).toBe(true);
    expect(submitReject(state)).toEqual({
      kind: "reject",
      issueId: ISSUE,
      interactionId: ID,
      reason: "pas maintenant",
    });
  });

  it("annuler referme le formulaire de refus", () => {
    let state = createConfirmationForm(interaction(confirm));
    const intent = requestReject(state);
    state = intent.kind === "continue" ? intent.state : state;
    state = cancelReject(state);
    expect(confirmationFormView(state).rejecting).toBe(false);
  });
});

describe("confirmation form : payload incomplet", () => {
  it("sans prompt ni options : prompt vide, pas d'options, acceptLabel par défaut", () => {
    const state = createConfirmationForm(interaction({}));
    const view = confirmationFormView(state);
    expect(view.prompt).toBe("");
    expect(view.options).toEqual([]);
    expect(view.acceptLabel).toBe("Accepter");
    expect(view.selectionError).toBeNull();
  });

  it("payload non objet toléré", () => {
    const state = createConfirmationForm(interaction(null));
    expect(confirmationFormView(state).prompt).toBe("");
  });

  it("cible document ignorée si ce n'est pas un document d'issue", () => {
    const state = createConfirmationForm(interaction({ prompt: "x", target: { type: "custom", key: "k" } }));
    expect(confirmationFormView(state).target).toBeNull();
  });

  it("cible document résolue pour un document d'issue", () => {
    const state = createConfirmationForm(interaction({ prompt: "x", target: { type: "issue_document", key: "plan" } }));
    expect(confirmationFormView(state).target).toEqual({ issueId: ISSUE, key: "plan" });
  });
});
