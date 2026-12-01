/**
 * Logique pure de la page Questions : filtre, mise en pause, groupement.
 * La réponse en ligne (formulaires et requêtes) vit dans answers.ts.
 *
 * Aucune dépendance React ni réseau, pour être testée seule. La source est
 * `GET /api/companies/:companyId/attention?all=true&includeDismissed=true` :
 * on y garde uniquement les cartes d'interaction en attente destinées à
 * l'humain. Chaînes bloquées, runs en échec, recovery_action et tâches n'y
 * passent jamais.
 */

import type { BlockedIssueWire } from "./host-port.js";

/** Seule source d'attention admise sur la page. */
export const CARD_SOURCE_KIND = "issue_thread_interaction";

/** Types d'interaction affichés, et leur famille de carte par défaut. */
const INTERACTION_KIND_TO_TYPE = {
  ask_user_questions: "question",
  request_confirmation: "confirmation",
  request_checkbox_confirmation: "confirmation",
  request_item_verdicts: "verdicts",
} as const;

export type InteractionKind = keyof typeof INTERACTION_KIND_TO_TYPE;
export type CardType = (typeof INTERACTION_KIND_TO_TYPE)[InteractionKind] | "plan";

/**
 * Registre des familles de carte : une entrée par `CardType`, chacune avec
 * son libellé et sa teinte (`Record<CardType, …>` force toute nouvelle
 * famille à y être déclarée, sinon le type ne compile pas). Le formulaire
 * par famille est déclaré au même endroit côté UI (`CARD_FORMS` dans
 * `src/ui/index.tsx`), gardé hors de ce module pur car il dépend de React.
 */
interface CardTypeDefinition {
  readonly label: string;
  readonly tone: string;
}

const CARD_TYPE_REGISTRY: Record<CardType, CardTypeDefinition> = {
  question: { label: "Question", tone: "#2563eb" },
  confirmation: { label: "Confirmation", tone: "#d97706" },
  verdicts: { label: "Verdicts", tone: "#7c3aed" },
  plan: { label: "Validation de plan", tone: "#64748b" },
};

export const CARD_TYPES: readonly CardType[] = Object.keys(CARD_TYPE_REGISTRY) as CardType[];

export function cardTypeLabel(type: CardType): string {
  return CARD_TYPE_REGISTRY[type].label;
}

export function cardTypeTone(type: CardType): string {
  return CARD_TYPE_REGISTRY[type].tone;
}

/**
 * Détecte la famille de carte à partir de la même clé que `toCard` : le
 * type d'interaction, affiné par `detail.kind` quand il porte un plan (une
 * validation de plan reste une `request_confirmation` côté interaction).
 */
export function detectCardType(interactionKind: InteractionKind, detailKind: string | undefined): CardType {
  return detailKind === "plan_approval" ? "plan" : INTERACTION_KIND_TO_TYPE[interactionKind];
}

export const NO_PROJECT_KEY = "__sans-projet__";
export const NO_PROJECT_LABEL = "Sans projet";

// --- Forme (partielle) d'un élément de /attention -------------------------

export interface AttentionRef {
  id?: string;
  title?: string | null;
  identifier?: string | null;
  status?: string | null;
  href?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface AttentionProject {
  id: string;
  name: string;
  urlKey?: string | null;
  color?: string | null;
  icon?: string | null;
}

export interface AttentionDismissal {
  kind: string;
  dismissedAt?: string | null;
  snoozedUntil?: string | null;
  isActive: boolean;
}

export interface AttentionItem {
  sourceKind: string;
  subject: AttentionRef & { kind?: string; id: string };
  relatedIssue?: AttentionRef | null;
  project?: AttentionProject | null;
  detail?: Record<string, unknown> | null;
  activityAt?: string | null;
  createdAt?: string | null;
  originAgentName?: string | null;
  dismissalKey?: string | null;
  dismissal?: AttentionDismissal | null;
  snoozedUntil?: string | null;
  archivedAt?: string | null;
}

export interface AttentionResponse {
  items: AttentionItem[];
}

// --- Carte normalisée -----------------------------------------------------

export type SnoozeSource = "triage" | "inbox";

export interface QuestionCard {
  /** Identifiant de l'interaction (sourceId pour decision-triage). */
  id: string;
  sourceKind: typeof CARD_SOURCE_KIND;
  type: CardType;
  interactionKind: InteractionKind;
  title: string;
  href: string | null;
  issue: { id: string | null; identifier: string | null; title: string | null; href: string | null };
  project: AttentionProject | null;
  agentName: string | null;
  createdAt: string;
  dismissalKey: string | null;
  /** Fin de la pause si la carte est en pause, sinon null. */
  snoozedUntil: string | null;
  snoozeSource: SnoozeSource | null;
}

function str(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function time(value: string | null | undefined): number {
  if (!value) return 0;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : 0;
}

/**
 * Convertit un élément de /attention en carte, ou null s'il ne doit jamais
 * apparaître sur la page (autre source, interaction non visée, archivée,
 * résolue ou écartée par l'utilisateur).
 */
export function toCard(item: AttentionItem, now: number): QuestionCard | null {
  if (item.sourceKind !== CARD_SOURCE_KIND) return null;
  if (item.subject?.kind && item.subject.kind !== "interaction") return null;
  if (item.archivedAt) return null;
  const status = item.subject?.status;
  if (status && status !== "pending") return null;
  const interactionKind = item.subject?.metadata?.kind;
  if (typeof interactionKind !== "string" || !(interactionKind in INTERACTION_KIND_TO_TYPE)) return null;
  const kind = interactionKind as InteractionKind;

  let snoozedUntil: string | null = null;
  let snoozeSource: SnoozeSource | null = null;
  if (item.snoozedUntil && time(item.snoozedUntil) > now) {
    snoozedUntil = item.snoozedUntil;
    snoozeSource = "triage";
  }
  const dismissal = item.dismissal;
  if (dismissal?.isActive) {
    if (dismissal.kind !== "snooze") return null; // écartée par l'utilisateur
    if (!snoozedUntil && dismissal.snoozedUntil) {
      snoozedUntil = dismissal.snoozedUntil;
      snoozeSource = "inbox";
    }
  }

  const detailKind = item.detail?.kind;
  const type: CardType = detectCardType(kind, typeof detailKind === "string" ? detailKind : undefined);
  const issue = item.relatedIssue ?? null;
  const issueIdFromMeta = str(item.subject.metadata?.issueId);

  return {
    id: item.subject.id,
    sourceKind: CARD_SOURCE_KIND,
    type,
    interactionKind: kind,
    title: str(item.subject.title) ?? cardTypeLabel(type),
    href: str(item.subject.href) ?? str(issue?.href),
    issue: {
      id: str(issue?.id) ?? issueIdFromMeta,
      identifier: str(issue?.identifier),
      title: str(issue?.title),
      href: str(issue?.href),
    },
    project: item.project ?? null,
    agentName: str(item.originAgentName),
    createdAt: item.createdAt ?? item.activityAt ?? new Date(now).toISOString(),
    dismissalKey: str(item.dismissalKey),
    snoozedUntil,
    snoozeSource,
  };
}

export interface SplitCards {
  active: QuestionCard[];
  snoozed: QuestionCard[];
}

export function collectCards(items: AttentionItem[], now: number): SplitCards {
  const seen = new Set<string>();
  const active: QuestionCard[] = [];
  const snoozed: QuestionCard[] = [];
  for (const item of items) {
    const card = toCard(item, now);
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    (card.snoozedUntil ? snoozed : active).push(card);
  }
  snoozed.sort((a, b) => time(a.snoozedUntil) - time(b.snoozedUntil));
  return { active, snoozed };
}

export type SortOrder = "oldest" | "newest";

export interface ProjectGroup {
  key: string;
  name: string;
  color: string | null;
  icon: string | null;
  urlKey: string | null;
  cards: QuestionCard[];
}

/** Groupe par projet ; « Sans projet » toujours en dernier. */
export function groupByProject(cards: QuestionCard[], order: SortOrder): ProjectGroup[] {
  const dir = order === "oldest" ? 1 : -1;
  const byCreated = (a: QuestionCard, b: QuestionCard) =>
    dir * (time(a.createdAt) - time(b.createdAt)) || a.id.localeCompare(b.id);
  const groups = new Map<string, ProjectGroup>();
  for (const card of cards) {
    const key = card.project?.id ?? NO_PROJECT_KEY;
    let group = groups.get(key);
    if (!group) {
      group = {
        key,
        name: card.project?.name ?? NO_PROJECT_LABEL,
        color: card.project?.color ?? null,
        icon: card.project?.icon ?? null,
        urlKey: card.project?.urlKey ?? null,
        cards: [],
      };
      groups.set(key, group);
    }
    group.cards.push(card);
  }
  const list = [...groups.values()];
  for (const group of list) group.cards.sort(byCreated);
  list.sort((a, b) => {
    if (a.key === NO_PROJECT_KEY) return 1;
    if (b.key === NO_PROJECT_KEY) return -1;
    return byCreated(a.cards[0], b.cards[0]) || a.name.localeCompare(b.name, "fr");
  });
  return list;
}

// --- Pause ----------------------------------------------------------------

export interface SnoozePreset {
  key: string;
  label: string;
  until: Date;
}

/** Durées proposées, calculées en heure locale du navigateur. */
export function snoozePresets(now: Date): SnoozePreset[] {
  const inHours = new Date(now.getTime() + 3 * 3600_000);
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(9, 0, 0, 0);
  const monday = new Date(now);
  const daysToMonday = ((8 - monday.getDay()) % 7) || 7;
  monday.setDate(monday.getDate() + daysToMonday);
  monday.setHours(9, 0, 0, 0);
  const week = new Date(now.getTime() + 7 * 24 * 3600_000);
  return [
    { key: "3h", label: "3 heures", until: inHours },
    { key: "tomorrow", label: "Demain 9 h", until: tomorrow },
    { key: "monday", label: "Lundi 9 h", until: monday },
    { key: "week", label: "Une semaine", until: week },
  ];
}

// --- Formats --------------------------------------------------------------

export function formatAge(iso: string, now: number): string {
  const diff = Math.max(0, now - time(iso));
  const min = Math.floor(diff / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 14) return `il y a ${days} j`;
  return `il y a ${Math.floor(days / 7)} sem.`;
}

export function formatUntil(iso: string, now: number, locale = "fr-FR"): string {
  const date = new Date(iso);
  const timeLabel = date.toLocaleTimeString(locale, { hour: "2-digit", minute: "2-digit" });
  const today = new Date(now);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (sameDay(date, today)) return `aujourd'hui ${timeLabel}`;
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (sameDay(date, tomorrow)) return `demain ${timeLabel}`;
  const day = date.toLocaleDateString(locale, { weekday: "short", day: "numeric", month: "short" });
  return `${day} ${timeLabel}`;
}

// --- Tâches bloquées --------------------------------------------------------

export interface BlockedIssue {
  id: string;
  identifier: string | null;
  title: string;
}

/** Normalise la page `/issues?status=blocked` : ne garde que les issues bloquées, dédoublonnées. */
export function collectBlockedIssues(items: BlockedIssueWire[]): BlockedIssue[] {
  const seen = new Set<string>();
  const blocked: BlockedIssue[] = [];
  for (const issue of items) {
    if (!issue || issue.status !== "blocked" || typeof issue.id !== "string" || seen.has(issue.id)) continue;
    const identifier = typeof issue.identifier === "string" ? issue.identifier : null;
    const title = typeof issue.title === "string" && issue.title.trim() ? issue.title : (identifier ?? issue.id);
    seen.add(issue.id);
    blocked.push({ id: issue.id, identifier, title });
  }
  return blocked;
}
