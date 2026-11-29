import { afterEach, describe, expect, it } from "vitest";
import { createQuestionQueue, SORT_STORAGE_KEY, type QuestionQueue } from "../src/question-queue.js";
import { createFakeClock, type FakeClock } from "./support/fake-clock.js";
import { createFakeHostPort, type FakeHostPort } from "./support/fake-host-port.js";
import { createFakeStorage } from "./support/fake-storage.js";
import type { AttentionItem } from "../src/questions.js";
import type { Interaction } from "../src/answers.js";

const NOW = Date.parse("2026-11-29T10:00:00.000Z");

function card(id: string, issueId: string, overrides: Partial<AttentionItem> = {}): AttentionItem {
  return {
    sourceKind: "issue_thread_interaction",
    subject: {
      kind: "interaction",
      id,
      title: `Carte ${id}`,
      status: "pending",
      metadata: { kind: "ask_user_questions", issueId },
    },
    relatedIssue: { id: issueId, identifier: "MON-1", title: "Tâche", href: "/MON/issues/MON-1" },
    project: null,
    detail: { kind: "questions", questionCount: 1, firstQuestionText: "Ok ?" },
    createdAt: "2026-11-24T16:00:00.000Z",
    activityAt: "2026-11-24T16:00:00.000Z",
    ...overrides,
  };
}

function interaction(id: string, issueId: string, overrides: Partial<Interaction> = {}): Interaction {
  return { id, issueId, kind: "ask_user_questions", status: "pending", payload: {}, ...overrides };
}

/** Lets every already-scheduled microtask (fake port calls, state updates) settle. */
async function flush(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

function onlyCard(queue: QuestionQueue) {
  const group = queue.getSnapshot().groups[0];
  if (!group) throw new Error("no visible card");
  const found = group.cards[0];
  if (!found) throw new Error("no visible card");
  return found;
}

interface Setup {
  hostPort: FakeHostPort;
  clock: FakeClock;
  storage: ReturnType<typeof createFakeStorage>;
  queue: QuestionQueue;
}

function setup(startAt = NOW): Setup {
  const hostPort = createFakeHostPort();
  const clock = createFakeClock(startAt);
  const storage = createFakeStorage();
  const queue = createQuestionQueue({ hostPort, clock, storage });
  return { hostPort, clock, storage, queue };
}

describe("file de questions : chargement et cadence", () => {
  let current: Setup | null = null;
  afterEach(() => {
    current?.queue.dispose();
    current = null;
  });

  it("charge les cartes au démarrage", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    expect(s.hostPort.listCalls).toBe(1);
    expect(s.queue.getSnapshot().total).toBe(1);
    expect(s.queue.getSnapshot().loaded).toBe(true);
  });

  it("une seconde company déjà active ne redéclenche pas de chargement", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    s.queue.start("company-1");
    await flush();
    expect(s.hostPort.listCalls).toBe(1);
  });

  it("rafraîchit toutes les 60 s", async () => {
    const s = setup();
    current = s;
    s.queue.start("company-1");
    await flush();
    s.clock.advance(60_000);
    await flush();
    s.clock.advance(60_000);
    await flush();
    expect(s.hostPort.listCalls).toBe(3);
  });

  it("rafraîchit au retour sur l'onglet", async () => {
    const s = setup();
    current = s;
    s.queue.start("company-1");
    await flush();
    s.clock.visible();
    await flush();
    expect(s.hostPort.listCalls).toBe(2);
  });

  it("rafraîchissement manuel", async () => {
    const s = setup();
    current = s;
    s.queue.start("company-1");
    await flush();
    s.queue.refresh();
    await flush();
    expect(s.hostPort.listCalls).toBe(2);
  });
});

describe("file de questions : détails chargés seulement si l'ensemble d'issues change", () => {
  let current: Setup | null = null;
  afterEach(() => {
    current?.queue.dispose();
    current = null;
  });

  it("ne refetch pas les détails si les mêmes tâches reviennent", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.hostPort.interactionsByIssue["issue-1"] = [interaction("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    expect(s.hostPort.readCalls).toEqual(["issue-1"]);

    s.queue.refresh();
    await flush();
    expect(s.hostPort.readCalls).toEqual(["issue-1"]);
  });

  it("refetch quand l'ensemble des tâches change", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.hostPort.interactionsByIssue["issue-1"] = [interaction("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();

    s.hostPort.items = [card("q1", "issue-1"), card("q2", "issue-2")];
    s.hostPort.interactionsByIssue["issue-2"] = [interaction("q2", "issue-2")];
    s.queue.refresh();
    await flush();
    expect(s.hostPort.readCalls).toEqual(["issue-1", "issue-1", "issue-2"]);
  });
});

describe("file de questions : règle de visibilité unique", () => {
  let current: Setup | null = null;
  afterEach(() => {
    current?.queue.dispose();
    current = null;
  });

  it("masque une carte dès l'envoi de sa réponse", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    expect(s.queue.getSnapshot().total).toBe(1);

    const c = onlyCard(s.queue);
    await s.queue.answer(c, async () => {});
    await flush();
    expect(s.queue.getSnapshot().total).toBe(0);
  });

  it("masque une carte résolue ailleurs (interaction non-pending)", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.hostPort.interactionsByIssue["issue-1"] = [interaction("q1", "issue-1", { status: "answered" })];
    s.queue.start("company-1");
    await flush();
    expect(s.queue.getSnapshot().total).toBe(0);
  });

  it("le total ignore les cartes en pause", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [
      card("q1", "issue-1"),
      card("q2", "issue-2", { snoozedUntil: "2026-12-01T00:00:00.000Z" }),
    ];
    s.queue.start("company-1");
    await flush();
    expect(s.queue.getSnapshot().total).toBe(1);
    expect(s.queue.getSnapshot().snoozed).toHaveLength(1);
  });
});

describe("file de questions : effets d'une pause et d'un réveil", () => {
  let current: Setup | null = null;
  afterEach(() => {
    current?.queue.dispose();
    current = null;
  });

  it("occupé pendant la mise en pause, puis rafraîchit", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    const c = onlyCard(s.queue);

    const pending = s.queue.snooze(c, new Date("2026-12-01T09:00:00.000Z"));
    expect(s.queue.getSnapshot().busy[c.id]).toBe(true);
    await pending;
    await flush();
    expect(s.queue.getSnapshot().busy[c.id]).toBeFalsy();
    expect(s.hostPort.snoozeCalls).toHaveLength(1);
    expect(s.hostPort.listCalls).toBe(2);
  });

  it("réveille une carte en pause", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    const c = onlyCard(s.queue);

    await s.queue.wake(c);
    await flush();
    expect(s.hostPort.wakeCalls).toHaveLength(1);
    expect(s.hostPort.listCalls).toBe(2);
  });
});

describe("file de questions : erreurs par carte, jamais sur la file", () => {
  let current: Setup | null = null;
  afterEach(() => {
    current?.queue.dispose();
    current = null;
  });

  it("une pause refusée affiche l'erreur sur la carte seulement", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.hostPort.failSnooze = "Carte déjà traitée";
    s.queue.start("company-1");
    await flush();
    const c = onlyCard(s.queue);

    await expect(s.queue.snooze(c, new Date())).rejects.toThrow("Carte déjà traitée");
    expect(s.queue.getSnapshot().cardErrors[c.id]).toBe("Carte déjà traitée");
    expect(s.queue.getSnapshot().busy[c.id]).toBeFalsy();
    expect(s.queue.getSnapshot().loadError).toBeNull();
  });

  it("une réponse refusée affiche l'erreur sur la carte seulement", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.queue.start("company-1");
    await flush();
    const c = onlyCard(s.queue);

    await expect(s.queue.answer(c, () => Promise.reject(new Error("Refusé")))).rejects.toThrow("Refusé");
    expect(s.queue.getSnapshot().cardErrors[c.id]).toBe("Refusé");
    expect(s.queue.getSnapshot().total).toBe(1); // pas masquée : l'envoi a échoué
    expect(s.queue.getSnapshot().loadError).toBeNull();
  });

  it("une erreur de lecture de détail vise la tâche concernée, pas la file", async () => {
    const s = setup();
    current = s;
    s.hostPort.items = [card("q1", "issue-1")];
    s.hostPort.readInteractions = async (issueId: string) => {
      throw new Error(`lecture refusée pour ${issueId}`);
    };
    s.queue.start("company-1");
    await flush();
    expect(s.queue.getSnapshot().interactionErrors["issue-1"]).toBe("lecture refusée pour issue-1");
    expect(s.queue.getSnapshot().loadError).toBeNull();
  });
});

describe("file de questions : tri mémorisé via le stockage injecté", () => {
  it("part de l'ordre stocké et persiste un changement", () => {
    const storage = createFakeStorage();
    storage.setItem(SORT_STORAGE_KEY, "newest");
    const q1 = createQuestionQueue({ hostPort: createFakeHostPort(), clock: createFakeClock(NOW), storage });
    expect(q1.getSnapshot().order).toBe("newest");
    q1.setOrder("oldest");
    expect(storage.getItem(SORT_STORAGE_KEY)).toBe("oldest");
    expect(q1.getSnapshot().order).toBe("oldest");
    q1.dispose();
  });

  it("l'ordre par défaut est « oldest » si rien n'est stocké", () => {
    const q1 = createQuestionQueue({
      hostPort: createFakeHostPort(),
      clock: createFakeClock(NOW),
      storage: createFakeStorage(),
    });
    expect(q1.getSnapshot().order).toBe("oldest");
    q1.dispose();
  });
});
