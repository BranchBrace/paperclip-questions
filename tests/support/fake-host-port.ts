import type { AnswerAction, BlockedIssueWire, HostPort, SnoozeTarget, WakeTarget } from "../../src/host-port.js";
import type { Interaction } from "../../src/answers.js";
import type { AttentionItem } from "../../src/questions.js";

export interface FakeHostPort extends HostPort {
  /** Scripted response for the next (and subsequent) `listAttentionCards` call. */
  items: AttentionItem[];
  /** Scripted response for `listBlockedIssues`. */
  blockedIssues: BlockedIssueWire[];
  /** Scripted response for `readInteractions`, by issue id. */
  interactionsByIssue: Record<string, Interaction[]>;
  listCalls: number;
  listBlockedCalls: number;
  /** Issue ids passed to `readInteractions`, in call order. */
  readCalls: string[];
  snoozeCalls: Array<{ companyId: string; card: SnoozeTarget; until: Date }>;
  wakeCalls: Array<{ companyId: string; card: WakeTarget }>;
  answerCalls: AnswerAction[];
  /** Set to make the matching call reject with this message. */
  failList: string | null;
  failListBlocked: string | null;
  failSnooze: string | null;
  failWake: string | null;
  failAnswer: string | null;
}

/**
 * In-memory `HostPort`: the port half of the queue's injected-dependency
 * seam (src/question-queue.ts). Unlike `createMemoryFetch`, this scripts
 * card-shaped responses directly, since the queue's tests never touch the
 * wire format (that is `tests/host-port.spec.ts`'s job).
 */
export function createFakeHostPort(): FakeHostPort {
  const fake: FakeHostPort = {
    items: [],
    blockedIssues: [],
    interactionsByIssue: {},
    listCalls: 0,
    listBlockedCalls: 0,
    readCalls: [],
    snoozeCalls: [],
    wakeCalls: [],
    answerCalls: [],
    failList: null,
    failListBlocked: null,
    failSnooze: null,
    failWake: null,
    failAnswer: null,
    async listAttentionCards() {
      fake.listCalls += 1;
      if (fake.failList) throw new Error(fake.failList);
      return fake.items;
    },
    async listBlockedIssues() {
      fake.listBlockedCalls += 1;
      if (fake.failListBlocked) throw new Error(fake.failListBlocked);
      return fake.blockedIssues;
    },
    async readInteractions(issueId) {
      fake.readCalls.push(issueId);
      return fake.interactionsByIssue[issueId] ?? [];
    },
    async snoozeCard(companyId, card, until) {
      fake.snoozeCalls.push({ companyId, card, until });
      if (fake.failSnooze) throw new Error(fake.failSnooze);
    },
    async wakeCard(companyId, card) {
      fake.wakeCalls.push({ companyId, card });
      if (fake.failWake) throw new Error(fake.failWake);
    },
    async sendAnswer(action) {
      fake.answerCalls.push(action);
      if (fake.failAnswer) throw new Error(fake.failAnswer);
    },
    async readTargetDocument() {
      return { title: null, body: "" };
    },
  };
  return fake;
}
