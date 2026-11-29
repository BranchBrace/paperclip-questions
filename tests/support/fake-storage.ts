import type { QueueStorage } from "../../src/question-queue.js";

/** In-memory `QueueStorage`: the storage half of the queue's injected-dependency seam. */
export function createFakeStorage(): QueueStorage {
  const data = new Map<string, string>();
  return {
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
  };
}
