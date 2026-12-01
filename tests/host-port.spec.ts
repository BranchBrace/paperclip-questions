import { describe, expect, it } from "vitest";
import {
  asList,
  createHostPort,
  decodeError,
  type AnswerAction,
  type SnoozeTarget,
  type WakeTarget,
} from "../src/host-port.js";
import { hostPort as productionHostPort } from "../src/ui/host-port.js";
import { createMemoryFetch } from "./support/memory-fetch.js";

const COMPANY = "company-1";
const ISSUE = "issue-1";
const CARD: SnoozeTarget = { sourceKind: "issue_thread_interaction", id: "q1" };

describe("host port : forme des requêtes", () => {
  it("liste les cartes d'attention, toutes, pause comprise", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ body: { items: [{ sourceKind: "x" }] } }));
    const port = createHostPort(fetch);
    const items = await port.listAttentionCards(COMPANY);
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/api/companies/company-1/attention?all=true&includeDismissed=true",
      credentials: "include",
    });
    expect(items).toEqual([{ sourceKind: "x" }]);
  });

  it("liste les tâches bloquées, paginées par 200", async () => {
    const firstPage = Array.from({ length: 200 }, (_, index) => ({ id: `b${index}`, status: "blocked" }));
    const { fetch, calls } = createMemoryFetch((request) =>
      request.path.includes("offset=200")
        ? { body: { items: [{ id: "b-final", status: "blocked" }] } }
        : { body: { items: firstPage } },
    );
    const port = createHostPort(fetch);
    const items = await port.listBlockedIssues(COMPANY);
    expect(calls[0]).toMatchObject({
      method: "GET",
      path: "/api/companies/company-1/issues?status=blocked&limit=200&offset=0",
    });
    expect(calls[1]).toMatchObject({
      method: "GET",
      path: "/api/companies/company-1/issues?status=blocked&limit=200&offset=200",
    });
    expect(items).toHaveLength(201);
    expect(items[200]).toEqual({ id: "b-final", status: "blocked" });
  });

  it("lit les interactions d'une tâche", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ body: [{ id: "i1" }] }));
    const port = createHostPort(fetch);
    const items = await port.readInteractions(ISSUE);
    expect(calls[0]).toMatchObject({ method: "GET", path: "/api/issues/issue-1/interactions" });
    expect(items).toEqual([{ id: "i1" }]);
  });

  it("met une carte en pause via decision-triage", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ status: 204 }));
    const port = createHostPort(fetch);
    await port.snoozeCard(COMPANY, CARD, new Date("2026-11-25T08:00:00.000Z"));
    expect(calls[0]).toMatchObject({
      method: "PUT",
      path: "/api/companies/company-1/decision-triage/issue_thread_interaction/q1",
      body: { snoozedUntil: "2026-11-25T08:00:00.000Z" },
    });
  });

  it("réveille une carte en pause par decision-triage", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ status: 204 }));
    const port = createHostPort(fetch);
    const card: WakeTarget = { ...CARD, snoozeSource: "triage", dismissalKey: null };
    await port.wakeCard(COMPANY, card);
    expect(calls[0]).toMatchObject({
      method: "PUT",
      path: "/api/companies/company-1/decision-triage/issue_thread_interaction/q1",
      body: { snoozedUntil: null },
    });
  });

  it("réveille une carte en pause par l'ancienne Inbox en supprimant l'écartement", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ status: 204 }));
    const port = createHostPort(fetch);
    const card: WakeTarget = { ...CARD, snoozeSource: "inbox", dismissalKey: "attention:interaction:q1" };
    await port.wakeCard(COMPANY, card);
    expect(calls[0]).toMatchObject({
      method: "DELETE",
      path: "/api/companies/company-1/inbox-dismissals/attention%3Ainteraction%3Aq1",
    });
  });

  const answerCases: Array<{ action: AnswerAction; method: string; path: string; body: unknown }> = [
    {
      action: { kind: "respond", issueId: ISSUE, interactionId: "i1", answers: [{ questionId: "q", optionIds: [] }] },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/respond",
      body: { answers: [{ questionId: "q", optionIds: [] }] },
    },
    {
      action: { kind: "accept", issueId: ISSUE, interactionId: "i1", selectedOptionIds: ["p1"] },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/accept",
      body: { selectedOptionIds: ["p1"] },
    },
    {
      action: { kind: "accept", issueId: ISSUE, interactionId: "i1" },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/accept",
      body: {},
    },
    {
      action: { kind: "reject", issueId: ISSUE, interactionId: "i1", reason: "pas maintenant" },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/reject",
      body: { reason: "pas maintenant" },
    },
    {
      action: { kind: "reject", issueId: ISSUE, interactionId: "i1" },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/reject",
      body: {},
    },
    {
      action: {
        kind: "verdicts",
        issueId: ISSUE,
        interactionId: "i1",
        verdicts: [{ id: "P01", verdict: "approve" }],
      },
      method: "POST",
      path: "/api/issues/issue-1/interactions/i1/verdicts",
      body: { verdicts: [{ id: "P01", verdict: "approve" }] },
    },
  ];

  it.each(answerCases)("envoie une action $action.kind", async ({ action, method, path, body }) => {
    const { fetch, calls } = createMemoryFetch(() => ({ status: 204 }));
    const port = createHostPort(fetch);
    await port.sendAnswer(action);
    expect(calls[0]).toMatchObject({ method, path, body });
  });

  it("lit le document cible d'une confirmation, tolère un corps partiel", async () => {
    const { fetch, calls } = createMemoryFetch(() => ({ body: { body: "# Plan" } }));
    const port = createHostPort(fetch);
    const doc = await port.readTargetDocument({ issueId: ISSUE, key: "plan" });
    expect(calls[0]).toMatchObject({ method: "GET", path: "/api/issues/issue-1/documents/plan" });
    expect(doc).toEqual({ title: null, body: "# Plan" });
  });
});

describe("host port : normalisation « tableau ou { items } »", () => {
  it("tolère un tableau brut", () => {
    expect(asList([{ id: "a" }])).toEqual([{ id: "a" }]);
  });

  it("tolère { items }", () => {
    expect(asList({ items: [{ id: "a" }] })).toEqual([{ id: "a" }]);
  });

  it("tolère une absence d'items ou un corps vide", () => {
    expect(asList({})).toEqual([]);
    expect(asList(null)).toEqual([]);
    expect(asList(undefined)).toEqual([]);
  });
});

describe("host port : décodage d'erreur, message lisible pour l'humain", () => {
  it("préfère `error`, puis `message`, ajoute les `details`", async () => {
    expect(await decodeError({ status: 400, statusText: "Bad Request", json: async () => ({ error: "Refusé" }) })).toBe(
      "Refusé",
    );
    expect(await decodeError({ status: 400, statusText: "Bad Request", json: async () => ({ message: "Invalide" }) })).toBe(
      "Invalide",
    );
    expect(
      await decodeError({
        status: 422,
        statusText: "Unprocessable",
        json: async () => ({ message: "Invalide", details: [{ message: "champ manquant" }] }),
      }),
    ).toBe("Invalide (champ manquant)");
  });

  it("retombe sur le statut HTTP si le corps est vide ou illisible", async () => {
    expect(
      await decodeError({
        status: 500,
        statusText: "Internal Server Error",
        json: async () => {
          throw new Error("corps vide");
        },
      }),
    ).toBe("500 Internal Server Error");
  });

  it("une réponse en échec fait échouer l'appel avec le message décodé", async () => {
    const { fetch } = createMemoryFetch(() => ({ status: 403, body: { error: "Carte déjà traitée" } }));
    const port = createHostPort(fetch);
    await expect(port.listAttentionCards(COMPANY)).rejects.toThrow("Carte déjà traitée");
  });
});

describe("host port : adapter de production", () => {
  it("appelle le `fetch` même origine, avec les cookies de session", async () => {
    const calls: Array<{ path: string; init: RequestInit }> = [];
    const original = globalThis.fetch;
    globalThis.fetch = (async (path: string, init: RequestInit) => {
      calls.push({ path, init });
      return { ok: true, status: 204, statusText: "No Content", json: async () => null } as Response;
    }) as typeof fetch;
    try {
      await productionHostPort.snoozeCard(COMPANY, CARD, new Date("2026-11-25T08:00:00.000Z"));
    } finally {
      globalThis.fetch = original;
    }
    expect(calls[0].path).toBe("/api/companies/company-1/decision-triage/issue_thread_interaction/q1");
    expect(calls[0].init).toMatchObject({ method: "PUT", credentials: "include" });
  });
});
