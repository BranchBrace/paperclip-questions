import type { QueueClock } from "../../src/question-queue.js";

export interface FakeClock extends QueueClock {
  /** Advances the clock by `ms`, firing every interval due in between, in order. */
  advance(ms: number): void;
  /** Simulates the tab regaining focus. */
  visible(): void;
}

interface Timer {
  ms: number;
  callback: () => void;
  due: number;
}

/**
 * Deterministic clock for the question queue's tests: no real timers, no
 * real `document.visibilitychange` — the test drives time and tab focus by
 * hand. This is the clock half of the queue's injected-dependency seam
 * (src/question-queue.ts); the browser adapter is src/ui/clock.ts.
 */
export function createFakeClock(startAt = 0): FakeClock {
  let now = startAt;
  let nextId = 1;
  const timers = new Map<number, Timer>();
  const visibleListeners = new Set<() => void>();

  return {
    now: () => now,
    setInterval(callback, ms) {
      const id = nextId++;
      timers.set(id, { ms, callback, due: now + ms });
      return id;
    },
    clearInterval(id) {
      timers.delete(id);
    },
    onVisible(callback) {
      visibleListeners.add(callback);
      return () => visibleListeners.delete(callback);
    },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let dueId: number | null = null;
        let dueTimer: Timer | null = null;
        for (const [id, timer] of timers) {
          if (timer.due <= target && (!dueTimer || timer.due < dueTimer.due)) {
            dueId = id;
            dueTimer = timer;
          }
        }
        if (!dueTimer || dueId === null) break;
        now = dueTimer.due;
        dueTimer.due += dueTimer.ms;
        dueTimer.callback();
      }
      now = target;
    },
    visible() {
      for (const listener of visibleListeners) listener();
    },
  };
}
