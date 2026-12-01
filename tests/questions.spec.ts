import { describe, expect, it } from "vitest";
import manifest from "../src/manifest.js";
import {
  CARD_TYPES,
  cardTypeLabel,
  cardTypeTone,
  collectBlockedIssues,
  collectCards,
  detectCardType,
  groupByProject,
  NO_PROJECT_LABEL,
  snoozePresets,
  toCard,
  formatAge,
  type AttentionItem,
} from "../src/questions.js";

const NOW = Date.parse("2026-11-24T18:00:00.000Z");

const harness = { id: "p-harness", name: "harness-link", urlKey: "harness-link", color: "#06b6d4", icon: "puzzle" };
const linkedin = { id: "p-linkedin", name: "LinkedIn", urlKey: "linkedin", color: "#ec4899", icon: "mail" };

function interaction(
  id: string,
  kind: string,
  overrides: Partial<AttentionItem> = {},
  detail: Record<string, unknown> = { kind: "questions", questionCount: 1, firstQuestionText: "Quelle option ?" },
): AttentionItem {
  return {
    sourceKind: "issue_thread_interaction",
    subject: {
      kind: "interaction",
      id,
      title: `Carte ${id}`,
      status: "pending",
      href: `/MON/issues/MON-1#interaction-${id}`,
      metadata: { kind, issueId: "issue-1", createdByAgentId: "agent-1" },
    },
    relatedIssue: { id: "issue-1", identifier: "MON-1", title: "Tâche source", href: "/MON/issues/MON-1" },
    project: harness,
    detail,
    createdAt: "2026-11-24T16:00:00.000Z",
    activityAt: "2026-11-24T16:00:00.000Z",
    originAgentName: "Kōsuke",
    dismissalKey: `attention:interaction:${id}`,
    dismissal: null,
    snoozedUntil: null,
    archivedAt: null,
    ...overrides,
  };
}

const blocker: AttentionItem = {
  sourceKind: "blocker_attention",
  subject: { kind: "issue", id: "issue-9", title: "Blocks 2 tasks and needs human attention", status: "blocked" },
  project: harness,
};
const failedRun: AttentionItem = { sourceKind: "failed_run", subject: { kind: "run", id: "run-1", title: "Run échoué" } };
const recovery: AttentionItem = { sourceKind: "recovery_action", subject: { kind: "issue", id: "issue-8", title: "Reprise" } };

describe("manifest", () => {
  it("déclare une page /questions et un lien de barre latérale", () => {
    const slots = manifest.ui?.slots ?? [];
    expect(slots.find((s) => s.type === "page")?.routePath).toBe("questions");
    expect(slots.some((s) => s.type === "sidebar")).toBe(true);
    expect(slots.some((s) => s.type === "globalToolbarButton")).toBe(true);
    expect(slots.find((s) => s.id === "blocked-issues-page")?.routePath).toBe("blocked");
    expect(slots.find((s) => s.id === "blocked-issues-toolbar-button")?.order).toBe(11);
    expect(manifest.capabilities).toEqual(
      expect.arrayContaining(["ui.page.register", "ui.sidebar.register", "ui.action.register"]),
    );
  });
});

describe("tâches bloquées : normalisation", () => {
  it("ne garde que les issues bloquées et évite les doublons", () => {
    expect(
      collectBlockedIssues([
        { id: "b1", identifier: "MON-2", title: "Attente", status: "blocked" },
        { id: "t1", identifier: "MON-3", title: "En cours", status: "in_progress" },
        { id: "b1", identifier: "MON-2", title: "Attente", status: "blocked" },
      ]),
    ).toEqual([{ id: "b1", identifier: "MON-2", title: "Attente" }]);
  });

  it("retombe sur l'identifiant ou l'id quand le titre est vide", () => {
    expect(collectBlockedIssues([{ id: "b1", identifier: "MON-2", title: "  ", status: "blocked" }])).toEqual([
      { id: "b1", identifier: "MON-2", title: "MON-2" },
    ]);
    expect(collectBlockedIssues([{ id: "b1", identifier: null, title: "", status: "blocked" }])).toEqual([
      { id: "b1", identifier: null, title: "b1" },
    ]);
  });
});

describe("filtre des cartes", () => {
  it("ne garde que les interactions visées, jamais blocages, runs, reprises ni tâches", () => {
    const items = [
      blocker,
      failedRun,
      recovery,
      interaction("q1", "ask_user_questions"),
      interaction("c1", "request_confirmation", {}, { kind: "confirmation", promptExcerpt: "Publier ?" }),
      interaction("v1", "request_item_verdicts", {}, { kind: "item_verdicts", itemCount: 3, promptExcerpt: "Posts" }),
      interaction("s1", "suggest_tasks"),
      interaction("k1", "connection_intent"),
    ];
    const { active, snoozed } = collectCards(items, NOW);
    expect(active.map((c) => c.id).sort()).toEqual(["c1", "q1", "v1"]);
    expect(snoozed).toEqual([]);
    expect(active.find((c) => c.id === "c1")?.type).toBe("confirmation");
    expect(active.find((c) => c.id === "v1")?.type).toBe("verdicts");
  });

  it("écarte les cartes résolues, archivées ou écartées par l'utilisateur", () => {
    const now = NOW;
    expect(toCard(interaction("a", "ask_user_questions", { archivedAt: "2026-11-20T00:00:00Z" }), now)).toBeNull();
    const resolved = interaction("b", "ask_user_questions");
    resolved.subject.status = "answered";
    expect(toCard(resolved, now)).toBeNull();
    const dismissed = interaction("c", "ask_user_questions", {
      dismissal: { kind: "dismiss", isActive: true, dismissedAt: "2026-11-24T17:00:00Z" },
    });
    expect(toCard(dismissed, now)).toBeNull();
  });

  it("classe une validation de plan à part", () => {
    const card = toCard(
      interaction("p", "request_confirmation", {}, { kind: "plan_approval", planTitle: "Plan", summaryExcerpt: "Résumé" }),
      NOW,
    );
    expect(card?.type).toBe("plan");
  });

  it("donne la tâche source, le projet et l'agent", () => {
    const card = toCard(interaction("q1", "ask_user_questions"), NOW)!;
    expect(card.issue).toEqual({ id: "issue-1", identifier: "MON-1", title: "Tâche source", href: "/MON/issues/MON-1" });
    expect(card.project?.name).toBe("harness-link");
    expect(card.agentName).toBe("Kōsuke");
    expect(card.href).toBe("/MON/issues/MON-1#interaction-q1");
  });
});

describe("pause", () => {
  it("range en pause une carte mise en pause par decision-triage tant que la date n'est pas passée", () => {
    const items = [
      interaction("future", "ask_user_questions", { snoozedUntil: "2026-11-25T08:00:00.000Z" }),
      interaction("past", "ask_user_questions", { snoozedUntil: "2026-11-24T10:00:00.000Z" }),
    ];
    const { active, snoozed } = collectCards(items, NOW);
    expect(snoozed.map((c) => [c.id, c.snoozeSource])).toEqual([["future", "triage"]]);
    expect(active.map((c) => c.id)).toEqual(["past"]);
  });

  it("reconnaît une pause posée par l'ancienne Inbox, avec de quoi la réveiller", () => {
    const card = toCard(
      interaction("old", "request_confirmation", {
        dismissal: { kind: "snooze", isActive: true, snoozedUntil: "2026-11-30T08:00:00.000Z" },
      }),
      NOW,
    )!;
    expect(card.snoozeSource).toBe("inbox");
    expect(card.dismissalKey).toBe("attention:interaction:old");
  });

  it("une pause expirée de l'ancienne Inbox laisse la carte active", () => {
    const card = toCard(
      interaction("expired", "ask_user_questions", {
        dismissal: { kind: "snooze", isActive: false, snoozedUntil: "2026-11-21T07:04:51.468Z" },
      }),
      NOW,
    )!;
    expect(card.snoozedUntil).toBeNull();
  });

  it("le registre des types de carte couvre les 4 familles, chacune avec un libellé et une teinte", () => {
    expect([...CARD_TYPES].sort()).toEqual(["confirmation", "plan", "question", "verdicts"]);
    for (const type of CARD_TYPES) {
      expect(cardTypeLabel(type).length).toBeGreaterThan(0);
      expect(cardTypeTone(type)).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  it("détecte le type de carte sur la même clé que toCard : le type d'interaction, affiné par le plan", () => {
    expect(detectCardType("ask_user_questions", undefined)).toBe("question");
    expect(detectCardType("request_confirmation", undefined)).toBe("confirmation");
    expect(detectCardType("request_checkbox_confirmation", undefined)).toBe("confirmation");
    expect(detectCardType("request_item_verdicts", undefined)).toBe("verdicts");
    expect(detectCardType("request_confirmation", "plan_approval")).toBe("plan");
  });

  it("une pause s'applique à toutes les familles : confirmation, verdicts, question et plan", () => {
    const items = [
      interaction("conf", "request_confirmation", { snoozedUntil: "2026-11-25T08:00:00.000Z" }),
      interaction("verd", "request_item_verdicts", {
        dismissal: { kind: "snooze", isActive: true, snoozedUntil: "2026-11-30T08:00:00.000Z" },
      }),
      interaction("q", "ask_user_questions", { snoozedUntil: "2026-11-25T08:00:00.000Z" }),
      interaction(
        "plan",
        "request_confirmation",
        { snoozedUntil: "2026-11-25T08:00:00.000Z" },
        { kind: "plan_approval", planTitle: "Plan" },
      ),
    ];
    const { active, snoozed } = collectCards(items, NOW);
    expect(active).toEqual([]);
    expect(snoozed.map((c) => [c.id, c.snoozeSource])).toEqual([
      ["conf", "triage"],
      ["q", "triage"],
      ["plan", "triage"],
      ["verd", "inbox"],
    ]);
  });

  it("propose des durées toutes dans le futur, à 9 h locale pour demain et lundi", () => {
    const now = new Date(2026, 10, 24, 18, 0, 0); // mardi 24/11, 18 h locale
    const presets = snoozePresets(now);
    expect(presets.map((p) => p.key)).toEqual(["3h", "tomorrow", "monday", "week"]);
    for (const p of presets) expect(p.until.getTime()).toBeGreaterThan(now.getTime());
    const tomorrow = presets[1].until;
    expect([tomorrow.getDate(), tomorrow.getHours()]).toEqual([25, 9]);
    const monday = presets[2].until;
    expect([monday.getDay(), monday.getDate(), monday.getHours()]).toEqual([1, 30, 9]);
  });

  it("un lundi, « Lundi 9 h » vise le lundi suivant", () => {
    const monday = new Date(2026, 10, 30, 8, 0, 0);
    expect(snoozePresets(monday)[2].until.getDate()).toBe(7);
  });
});

describe("groupement par projet", () => {
  const items = [
    interaction("a", "ask_user_questions", { createdAt: "2026-11-24T10:00:00Z" }),
    interaction("b", "request_confirmation", { project: linkedin, createdAt: "2026-11-20T10:00:00Z" }),
    interaction("c", "ask_user_questions", { project: null, createdAt: "2026-11-01T10:00:00Z" }),
    interaction("d", "ask_user_questions", { createdAt: "2026-11-22T10:00:00Z" }),
  ];

  it("plus anciennes d'abord, « Sans projet » toujours en dernier", () => {
    const groups = groupByProject(collectCards(items, NOW).active, "oldest");
    expect(groups.map((g) => g.name)).toEqual(["LinkedIn", "harness-link", NO_PROJECT_LABEL]);
    expect(groups[1].cards.map((c) => c.id)).toEqual(["d", "a"]);
    expect(groups[0]).toMatchObject({ color: "#ec4899", icon: "mail" });
    expect(groups[2]).toMatchObject({ color: null, icon: null });
  });

  it("plus récentes d'abord", () => {
    const groups = groupByProject(collectCards(items, NOW).active, "newest");
    expect(groups.map((g) => g.name)).toEqual(["harness-link", "LinkedIn", NO_PROJECT_LABEL]);
    expect(groups[0].cards.map((c) => c.id)).toEqual(["a", "d"]);
  });
});

describe("formats", () => {
  it("ancienneté", () => {
    expect(formatAge("2026-11-24T17:59:40Z", NOW)).toBe("à l'instant");
    expect(formatAge("2026-11-24T17:30:00Z", NOW)).toBe("il y a 30 min");
    expect(formatAge("2026-11-24T15:00:00Z", NOW)).toBe("il y a 3 h");
    expect(formatAge("2026-11-21T18:00:00Z", NOW)).toBe("il y a 3 j");
  });
});
