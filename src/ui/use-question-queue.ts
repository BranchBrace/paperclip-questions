import { useEffect, useSyncExternalStore } from "react";
import { questionQueue } from "./question-queue.js";
import type { QuestionQueueSnapshot } from "../question-queue.js";

/** Thin React binding: starts the shared queue for this company, renders its snapshot. */
export function useQuestionQueue(companyId: string | null | undefined): QuestionQueueSnapshot {
  useEffect(() => {
    if (companyId) questionQueue.start(companyId);
  }, [companyId]);
  return useSyncExternalStore(questionQueue.subscribe, questionQueue.getSnapshot);
}
