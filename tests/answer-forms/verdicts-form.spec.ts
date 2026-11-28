import { describe, expect, it } from "vitest";
import {
  approveAll,
  buildVerdictsAnswer,
  createVerdictsForm,
  setReason,
  setVerdict,
  verdictsFormView,
} from "../../src/answer-forms/verdicts-form.js";
import type { Interaction } from "../../src/answers.js";

const ISSUE = "issue-1";
const ID = "inter-1";

function interaction(payload: unknown, result?: Interaction["result"]): Interaction {
  return { id: ID, issueId: ISSUE, kind: "request_item_verdicts", status: "pending", payload, result };
}

const payload = {
  prompt: "Verdict par post ?",
  items: [
    { id: "P01", label: "P01" },
    { id: "P02", label: "P02" },
    { id: "P03", label: "P03" },
  ],
  verdicts: ["approve", "reject", "defer"],
  requireReasonOn: ["reject", "defer"],
};

describe("verdicts form : choisir", () => {
  it("expose les choix du payload et les défauts du schéma sinon", () => {
    expect(verdictsFormView(createVerdictsForm(interaction(payload))).choices).toEqual(["approve", "reject", "defer"]);
    const defaults = createVerdictsForm(interaction({ prompt: "x", items: [] }));
    expect(verdictsFormView(defaults).choices).toEqual(["approve", "reject"]);
  });

  it("un verdict par élément, raison requise selon requireReasonOn", () => {
    let state = createVerdictsForm(interaction(payload));
    state = setVerdict(state, "P01", "approve");
    state = setVerdict(state, "P02", "defer");
    const view = verdictsFormView(state);
    expect(view.items.find((i) => i.id === "P01")?.reasonNeeded).toBe(false);
    expect(view.items.find((i) => i.id === "P02")?.reasonNeeded).toBe(true);
  });
});

describe("verdicts form : tout approuver", () => {
  it("approuve tous les éléments en attente et garde une raison déjà saisie", () => {
    let state = createVerdictsForm(interaction(payload));
    state = setReason(state, "P02", "déjà motivé");
    state = approveAll(state);
    const view = verdictsFormView(state);
    expect(view.items.map((i) => i.verdict)).toEqual(["approve", "approve", "approve"]);
    expect(view.items.find((i) => i.id === "P02")?.reason).toBe("déjà motivé");
  });

  it("« tout approuver » invisible s'il y a un seul élément ou si désactivé", () => {
    const single = createVerdictsForm(interaction({ ...payload, items: [payload.items[0]] }));
    expect(verdictsFormView(single).canBulkApprove).toBe(false);
    const disabled = createVerdictsForm(interaction({ ...payload, allowBulkApprove: false }));
    expect(verdictsFormView(disabled).canBulkApprove).toBe(false);
  });
});

describe("verdicts form : bloque l'envoi puis construit la réponse", () => {
  it("bloque tant qu'un élément n'a pas de verdict ou de raison requise", () => {
    let state = createVerdictsForm(interaction(payload));
    state = setVerdict(state, "P01", "approve");
    state = setVerdict(state, "P02", "reject");
    expect(verdictsFormView(state).canSubmit).toBe(false);
    expect(verdictsFormView(state).hint).toMatch(/P03|1 élément sans verdict/);
  });

  it("construit { verdicts: [{ id, verdict, reason? }] }, raison rognée", () => {
    let state = createVerdictsForm(interaction(payload));
    state = setVerdict(state, "P01", "approve");
    state = setVerdict(state, "P02", "reject");
    state = setReason(state, "P02", " trop long ");
    state = setVerdict(state, "P03", "defer");
    state = setReason(state, "P03", "après Noël");
    expect(buildVerdictsAnswer(state)).toEqual({
      kind: "verdicts",
      issueId: ISSUE,
      interactionId: ID,
      verdicts: [
        { id: "P01", verdict: "approve" },
        { id: "P02", verdict: "reject", reason: "trop long" },
        { id: "P03", verdict: "defer", reason: "après Noël" },
      ],
    });
  });

  it("n'inclut plus les éléments déjà tranchés (résultat partiel)", () => {
    const state = createVerdictsForm(interaction(payload, { items: [{ id: "P02" }] }));
    expect(verdictsFormView(state).items.map((i) => i.id)).toEqual(["P01", "P03"]);
  });
});

describe("verdicts form : payload incomplet", () => {
  it("sans `items` : aucun élément, rien à bloquer, réponse vide", () => {
    const state = createVerdictsForm(interaction({ prompt: "x" }));
    const view = verdictsFormView(state);
    expect(view.items).toEqual([]);
    expect(view.canSubmit).toBe(true);
    expect(buildVerdictsAnswer(state).verdicts).toEqual([]);
  });

  it("élément malformé filtré, payload non objet toléré", () => {
    const state = createVerdictsForm(interaction({ prompt: "x", items: [{ label: "sans id" }, payload.items[0]] }));
    expect(verdictsFormView(state).items.map((i) => i.id)).toEqual(["P01"]);
    expect(verdictsFormView(createVerdictsForm(interaction(null))).items).toEqual([]);
  });
});
