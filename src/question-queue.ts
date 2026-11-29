/**
 * Question queue: the single module behind the Questions page, the global
 * toolbar button and the sidebar link (GLOSSARY.md, "File de questions").
 * No React, no network — a module-level state machine driven by an
 * injected host port, clock and storage, so it can be unit tested through
 * its interface alone (tests/question-queue.spec.ts).
 *
 * It owns everything that used to be split across the page's three pieces
 * of state (`useCards`, `useInteractionDetails`, the `answered` set) and the
 * two ad-hoc action paths (`useSubmit` for answers, `run` for snooze/wake):
 * loading and its 60 s / tab-focus cadence, fetching an issue's interaction
 * details only when the set of issues actually changes, the one rule for
 * whether a card is still visible, the effect of answering / snoozing /
 * waking a card (hide it, mark it busy, surface its error — always on the
 * card, never as a page banner), the sort order and its persistence, the
 * project grouping, and the count (= number of visible cards, the badge).
 *
 * Production wiring is a single singleton instance: src/ui/question-queue.ts
 * creates it once with the browser adapters (src/ui/clock.ts,
 * src/ui/storage.ts); `src/ui/use-question-queue.ts` is the thin React hook
 * that reads it with `useSyncExternalStore`. The host loads the UI module
 * once per plugin, so every surface that imports the singleton shares the
 * same instance and the same in-flight state.
 */

import { collectCards, groupByProject, type ProjectGroup, type QuestionCard, type SortOrder } from "./questions.js";
import type { HostPort } from "./host-port.js";
import type { Interaction } from "./answers.js";

export const SORT_STORAGE_KEY = "paperclip-questions:sort";
const REFRESH_MS = 60_000;

// --- Injected dependencies ---------------------------------------------------

export interface QueueClock {
  now(): number;
  setInterval(callback: () => void, ms: number): number;
  clearInterval(id: number): void;
  /** Fires `callback` when the tab regains focus/visibility. Returns an unsubscribe function. */
  onVisible(callback: () => void): () => void;
}

export interface QueueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface QuestionQueueDeps {
  hostPort: HostPort;
  clock: QueueClock;
  storage: QueueStorage;
}

// --- Snapshot ----------------------------------------------------------------

export interface QuestionQueueSnapshot {
  /** True once the first `listAttentionCards` call has settled (success or failure). */
  loaded: boolean;
  loading: boolean;
  /** Set only when the cards list itself failed to load; never set by a per-card action. */
  loadError: string | null;
  order: SortOrder;
  groups: ProjectGroup[];
  snoozed: QuestionCard[];
  /** Number of visible cards across all groups — the one badge count. */
  total: number;
  /** Interaction details by interaction (card) id. */
  interactions: Record<string, Interaction>;
  /** Detail fetch errors, by issue id. */
  interactionErrors: Record<string, string>;
  /** True while a card's answer/snooze/wake call is in flight. */
  busy: Record<string, boolean>;
  /** Error of a card's last answer/snooze/wake call, if it failed. */
  cardErrors: Record<string, string>;
}

export interface QuestionQueue {
  subscribe(listener: () => void): () => void;
  getSnapshot(): QuestionQueueSnapshot;
  /** Idempotent for the same company; starts polling once and loads immediately. */
  start(companyId: string): void;
  refresh(): void;
  setOrder(order: SortOrder): void;
  snooze(card: QuestionCard, until: Date): Promise<void>;
  wake(card: QuestionCard): Promise<void>;
  /** Runs `send`; on success hides `card` and reloads, on failure records the error on the card. */
  answer(card: QuestionCard, send: () => Promise<void>): Promise<void>;
  /** Stops polling and visibility listening. Production never calls this; tests do, for cleanup. */
  dispose(): void;
}

function message(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

function sameIssueIds(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

export function createQuestionQueue(deps: QuestionQueueDeps): QuestionQueue {
  const { hostPort, clock, storage } = deps;

  let companyId: string | null = null;
  let timerId: number | null = null;
  let unsubscribeVisible: (() => void) | null = null;
  let generation = 0;

  let loaded = false;
  let loading = false;
  let loadError: string | null = null;
  let activeCards: QuestionCard[] = [];
  let snoozedCards: QuestionCard[] = [];
  let fetchedIssueIds: string[] = [];
  let order: SortOrder = storage.getItem(SORT_STORAGE_KEY) === "newest" ? "newest" : "oldest";

  const answered = new Set<string>();
  const interactions: Record<string, Interaction> = {};
  const interactionErrors: Record<string, string> = {};
  const busy: Record<string, boolean> = {};
  const cardErrors: Record<string, string> = {};
  const listeners = new Set<() => void>();

  let cached: QuestionQueueSnapshot | null = null;

  function invalidate(): void {
    cached = null;
    for (const listener of listeners) listener();
  }

  function visibleCards(): QuestionCard[] {
    return activeCards.filter((card) => {
      if (answered.has(card.id)) return false;
      const interaction = interactions[card.id];
      return !interaction || interaction.status === "pending";
    });
  }

  function computeSnapshot(): QuestionQueueSnapshot {
    const visible = visibleCards();
    return {
      loaded,
      loading,
      loadError,
      order,
      groups: groupByProject(visible, order),
      snoozed: snoozedCards,
      total: visible.length,
      interactions: { ...interactions },
      interactionErrors: { ...interactionErrors },
      busy: { ...busy },
      cardErrors: { ...cardErrors },
    };
  }

  function getSnapshot(): QuestionQueueSnapshot {
    if (!cached) cached = computeSnapshot();
    return cached;
  }

  async function loadDetailsIfNeeded(gen: number): Promise<void> {
    const ids = [...new Set(activeCards.map((c) => c.issue.id).filter((id): id is string => Boolean(id)))].sort();
    if (sameIssueIds(ids, fetchedIssueIds)) return;
    fetchedIssueIds = ids;
    if (ids.length === 0) return;

    const results = await Promise.all(
      ids.map((issueId) =>
        hostPort.readInteractions(issueId).then(
          (list) => ({ issueId, list, error: null as string | null }),
          (err: unknown) => ({ issueId, list: [] as Interaction[], error: message(err) }),
        ),
      ),
    );
    if (gen !== generation) return;

    for (const { issueId, list, error } of results) {
      if (error) interactionErrors[issueId] = error;
      else delete interactionErrors[issueId];
      for (const interaction of list) interactions[interaction.id] = interaction;
    }
    invalidate();
  }

  async function load(): Promise<void> {
    if (!companyId) return;
    const gen = ++generation;
    loading = true;
    invalidate();
    try {
      const items = await hostPort.listAttentionCards(companyId);
      if (gen !== generation) return;
      const split = collectCards(items, clock.now());
      activeCards = split.active;
      snoozedCards = split.snoozed;
      loadError = null;
      invalidate();
      await loadDetailsIfNeeded(gen);
    } catch (err) {
      if (gen !== generation) return;
      loadError = message(err);
    } finally {
      if (gen === generation) {
        loading = false;
        loaded = true;
        invalidate();
      }
    }
  }

  function ensureTimer(): void {
    if (timerId !== null) return;
    timerId = clock.setInterval(() => void load(), REFRESH_MS);
    unsubscribeVisible = clock.onVisible(() => void load());
  }

  function start(nextCompanyId: string): void {
    if (companyId === nextCompanyId) {
      ensureTimer();
      return;
    }
    companyId = nextCompanyId;
    loaded = false;
    loadError = null;
    activeCards = [];
    snoozedCards = [];
    fetchedIssueIds = [];
    answered.clear();
    for (const key of Object.keys(interactions)) delete interactions[key];
    for (const key of Object.keys(interactionErrors)) delete interactionErrors[key];
    invalidate();
    ensureTimer();
    void load();
  }

  function refresh(): void {
    void load();
  }

  function setOrder(next: SortOrder): void {
    order = next;
    storage.setItem(SORT_STORAGE_KEY, next);
    invalidate();
  }

  async function withCardAction(card: QuestionCard, action: () => Promise<void>, onSuccess: () => void): Promise<void> {
    busy[card.id] = true;
    delete cardErrors[card.id];
    invalidate();
    try {
      await action();
      delete busy[card.id];
      onSuccess();
      invalidate();
      void load();
    } catch (err) {
      cardErrors[card.id] = message(err);
      delete busy[card.id];
      invalidate();
      throw err;
    }
  }

  function snooze(card: QuestionCard, until: Date): Promise<void> {
    if (!companyId) return Promise.resolve();
    const cid = companyId;
    return withCardAction(card, () => hostPort.snoozeCard(cid, card, until), () => {});
  }

  function wake(card: QuestionCard): Promise<void> {
    if (!companyId) return Promise.resolve();
    const cid = companyId;
    return withCardAction(card, () => hostPort.wakeCard(cid, card), () => {});
  }

  function answer(card: QuestionCard, send: () => Promise<void>): Promise<void> {
    return withCardAction(card, send, () => answered.add(card.id));
  }

  function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  function dispose(): void {
    if (timerId !== null) clock.clearInterval(timerId);
    timerId = null;
    unsubscribeVisible?.();
    unsubscribeVisible = null;
    listeners.clear();
  }

  return { subscribe, getSnapshot, start, refresh, setOrder, snooze, wake, answer, dispose };
}
