import type { QueueStorage } from "../question-queue.js";

/** Browser adapter: `window.localStorage`, tolerant of privacy modes that block it. */
export const browserStorage: QueueStorage = {
  getItem(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem(key, value) {
    try {
      window.localStorage.setItem(key, value);
    } catch {
      // storage unavailable: sort order just won't be remembered
    }
  },
};
