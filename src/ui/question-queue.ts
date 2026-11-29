import { createQuestionQueue } from "../question-queue.js";
import { hostPort } from "./host-port.js";
import { browserClock } from "./clock.js";
import { browserStorage } from "./storage.js";

/**
 * Singleton shared by the Questions page, the global toolbar button and the
 * sidebar link: the host loads this UI module once per plugin, so every
 * surface importing this instance reads and drives the exact same queue.
 * `src/ui/use-question-queue.ts` is the only way React is meant to touch it.
 */
export const questionQueue = createQuestionQueue({ hostPort, clock: browserClock, storage: browserStorage });
