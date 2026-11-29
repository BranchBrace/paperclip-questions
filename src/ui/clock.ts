import type { QueueClock } from "../question-queue.js";

/** Browser adapter: real timers and the `visibilitychange` event. */
export const browserClock: QueueClock = {
  now: () => Date.now(),
  setInterval: (callback, ms) => window.setInterval(callback, ms),
  clearInterval: (id) => window.clearInterval(id),
  onVisible(callback) {
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") callback();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  },
};
