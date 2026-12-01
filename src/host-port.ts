/**
 * Host port: the only module that knows the Paperclip host API — paths,
 * verbs, request/response shapes, error decoding, the "array or `{items}`"
 * response normalisation. Callers (questions.ts, answers.ts, the UI) speak
 * in card terms: list attention cards, read an issue's interactions, snooze
 * or wake a card, send an answer, read a confirmation's target document.
 *
 * `createHostPort` is the single implementation, parametrised only by the
 * fetch-shaped function it is given. Two adapters supply that function:
 * same-origin `fetch` in production (src/ui/host-port.ts) and an in-memory
 * fake in tests (tests/support/memory-fetch.ts) — this is the seam that
 * lets the contract suite (tests/host-port.spec.ts) run without a network.
 */

import type { AttentionItem, QuestionCard } from "./questions.js";
import type { Interaction } from "./answers.js";

// --- Card-shaped inputs ------------------------------------------------------

export type SnoozeTarget = Pick<QuestionCard, "sourceKind" | "id">;
export type WakeTarget = Pick<QuestionCard, "sourceKind" | "id" | "snoozeSource" | "dismissalKey">;

export interface DocumentTarget {
  issueId: string;
  key: string;
}

/** Raw shape of one `/issues?status=blocked` item ; normalised to `BlockedIssue` in questions.ts. */
export interface BlockedIssueWire {
  id: string;
  identifier?: string | null;
  title?: string | null;
  status?: string | null;
}

export type AnswerVerdictValue = "approve" | "reject" | "defer";

/** What to send for one card's answer; built by answers.ts, serialised only here. */
export type AnswerAction =
  | {
      kind: "respond";
      issueId: string;
      interactionId: string;
      answers: Array<{ questionId: string; optionIds: string[]; otherText?: string }>;
    }
  | { kind: "accept"; issueId: string; interactionId: string; selectedOptionIds?: string[] }
  | { kind: "reject"; issueId: string; interactionId: string; reason?: string }
  | {
      kind: "verdicts";
      issueId: string;
      interactionId: string;
      verdicts: Array<{ id: string; verdict: AnswerVerdictValue; reason?: string }>;
    };

// --- Port interface ----------------------------------------------------------

export interface HostPort {
  listAttentionCards(companyId: string, signal?: AbortSignal): Promise<AttentionItem[]>;
  listBlockedIssues(companyId: string, signal?: AbortSignal): Promise<BlockedIssueWire[]>;
  readInteractions(issueId: string, signal?: AbortSignal): Promise<Interaction[]>;
  snoozeCard(companyId: string, card: SnoozeTarget, until: Date, signal?: AbortSignal): Promise<void>;
  wakeCard(companyId: string, card: WakeTarget, signal?: AbortSignal): Promise<void>;
  sendAnswer(action: AnswerAction, signal?: AbortSignal): Promise<void>;
  readTargetDocument(target: DocumentTarget, signal?: AbortSignal): Promise<{ title: string | null; body: string }>;
}

/** The underlying transport an adapter supplies; a same-origin `fetch` satisfies it directly. */
export type HostFetch = (path: string, init: RequestInit) => Promise<Response>;

// --- Wire shape (paths, verbs, bodies) : the only place that knows them -----

type Method = "GET" | "PUT" | "POST" | "DELETE";
interface WireRequest {
  method: Method;
  path: string;
  body?: unknown;
}

function enc(value: string): string {
  return encodeURIComponent(value);
}

function attentionRequest(companyId: string): WireRequest {
  return { method: "GET", path: `/api/companies/${enc(companyId)}/attention?all=true&includeDismissed=true` };
}

const BLOCKED_ISSUES_PAGE_SIZE = 200;

function blockedIssuesRequest(companyId: string, offset: number): WireRequest {
  return {
    method: "GET",
    path: `/api/companies/${enc(companyId)}/issues?status=blocked&limit=${BLOCKED_ISSUES_PAGE_SIZE}&offset=${offset}`,
  };
}

function interactionsRequest(issueId: string): WireRequest {
  return { method: "GET", path: `/api/issues/${enc(issueId)}/interactions` };
}

function decisionTriagePath(companyId: string, card: SnoozeTarget): string {
  return `/api/companies/${enc(companyId)}/decision-triage/${enc(card.sourceKind)}/${enc(card.id)}`;
}

function snoozeRequest(companyId: string, card: SnoozeTarget, until: Date): WireRequest {
  return { method: "PUT", path: decisionTriagePath(companyId, card), body: { snoozedUntil: until.toISOString() } };
}

/** Un réveil supprime l'ancienne pause Inbox si elle est la source, sinon efface la pause decision-triage. */
function wakeRequest(companyId: string, card: WakeTarget): WireRequest {
  if (card.snoozeSource === "inbox" && card.dismissalKey) {
    return { method: "DELETE", path: `/api/companies/${enc(companyId)}/inbox-dismissals/${enc(card.dismissalKey)}` };
  }
  return { method: "PUT", path: decisionTriagePath(companyId, card), body: { snoozedUntil: null } };
}

function interactionActionPath(issueId: string, interactionId: string, action: string): string {
  return `/api/issues/${enc(issueId)}/interactions/${enc(interactionId)}/${action}`;
}

function answerRequest(action: AnswerAction): WireRequest {
  switch (action.kind) {
    case "respond":
      return {
        method: "POST",
        path: interactionActionPath(action.issueId, action.interactionId, "respond"),
        body: { answers: action.answers },
      };
    case "accept": {
      const body: Record<string, unknown> = {};
      if (action.selectedOptionIds) body.selectedOptionIds = action.selectedOptionIds;
      return { method: "POST", path: interactionActionPath(action.issueId, action.interactionId, "accept"), body };
    }
    case "reject":
      return {
        method: "POST",
        path: interactionActionPath(action.issueId, action.interactionId, "reject"),
        body: action.reason ? { reason: action.reason } : {},
      };
    case "verdicts":
      return {
        method: "POST",
        path: interactionActionPath(action.issueId, action.interactionId, "verdicts"),
        body: { verdicts: action.verdicts },
      };
  }
}

function documentRequest(target: DocumentTarget): WireRequest {
  return { method: "GET", path: `/api/issues/${enc(target.issueId)}/documents/${enc(target.key)}` };
}

// --- Response shaping --------------------------------------------------------

/** Tolère un tableau ou `{ items }` : seule forme de normalisation du port, appliquée à toutes les listes. */
export function asList<T>(data: T[] | { items?: T[] } | null | undefined): T[] {
  if (Array.isArray(data)) return data;
  return data?.items ?? [];
}

interface ErrorBody {
  error?: unknown;
  message?: unknown;
  details?: unknown;
}

/** Seule façon de décoder une erreur HTTP en message lisible pour l'humain. */
export async function decodeError(res: Pick<Response, "status" | "statusText" | "json">): Promise<string> {
  let message = `${res.status} ${res.statusText}`;
  try {
    const payload = (await res.json()) as ErrorBody;
    if (typeof payload?.error === "string") message = payload.error;
    else if (typeof payload?.message === "string") message = payload.message;
    if (Array.isArray(payload?.details)) {
      const detail = payload.details
        .map((d) => (d && typeof d === "object" && "message" in d ? String((d as { message: unknown }).message) : ""))
        .filter(Boolean)
        .join(" ; ");
      if (detail) message = `${message} (${detail})`;
    }
  } catch {
    // corps vide, non JSON ou invalide : on garde le statut
  }
  return message;
}

// --- Port implementation ------------------------------------------------------

/** Construit le port à partir d'un fetch-like : seule différence entre les deux adapters. */
export function createHostPort(fetchLike: HostFetch): HostPort {
  async function send<T>(req: WireRequest, signal?: AbortSignal): Promise<T | null> {
    const res = await fetchLike(req.path, {
      method: req.method,
      credentials: "include",
      headers: req.body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: req.body === undefined ? undefined : JSON.stringify(req.body),
      signal,
    });
    if (!res.ok) throw new Error(await decodeError(res));
    if (res.status === 204) return null;
    return (await res.json()) as T;
  }

  return {
    async listAttentionCards(companyId, signal) {
      const data = await send<AttentionItem[] | { items?: AttentionItem[] }>(attentionRequest(companyId), signal);
      return asList(data);
    },
    async listBlockedIssues(companyId, signal) {
      const all: BlockedIssueWire[] = [];
      for (let offset = 0; ; offset += BLOCKED_ISSUES_PAGE_SIZE) {
        const data = await send<BlockedIssueWire[] | { items?: BlockedIssueWire[] }>(
          blockedIssuesRequest(companyId, offset),
          signal,
        );
        const page = asList(data);
        all.push(...page);
        if (page.length < BLOCKED_ISSUES_PAGE_SIZE) return all;
      }
    },
    async readInteractions(issueId, signal) {
      const data = await send<Interaction[] | { items?: Interaction[] }>(interactionsRequest(issueId), signal);
      return asList(data);
    },
    async snoozeCard(companyId, card, until, signal) {
      await send(snoozeRequest(companyId, card, until), signal);
    },
    async wakeCard(companyId, card, signal) {
      await send(wakeRequest(companyId, card), signal);
    },
    async sendAnswer(action, signal) {
      await send(answerRequest(action), signal);
    },
    async readTargetDocument(target, signal) {
      const doc = await send<{ title?: string | null; body?: string | null }>(documentRequest(target), signal);
      return { title: doc?.title ?? null, body: doc?.body ?? "" };
    },
  };
}
