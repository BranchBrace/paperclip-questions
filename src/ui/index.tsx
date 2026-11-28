import { Component, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  useHostLocation,
  useHostNavigation,
  type PluginHostContext,
  type PluginPageProps,
  type PluginSidebarProps,
} from "@paperclipai/plugin-sdk/ui";
import {
  AlarmClock,
  ArrowDownUp,
  BellRing,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileText,
  MessageCircleQuestion,
  RefreshCw,
  Send,
  X,
} from "lucide-react";
import {
  CARD_TYPE_LABELS,
  collectCards,
  formatAge,
  formatUntil,
  groupByProject,
  isSnoozable,
  snoozePresets,
  type ProjectGroup,
  type QuestionCard,
  type SortOrder,
  type SplitCards,
} from "../questions.js";
import {
  acceptLabel,
  allowsOther,
  buildAcceptAction,
  buildRejectAction,
  buildRespondAction,
  buildVerdictsAction,
  checkboxSelectionError,
  choiceOptions,
  documentTarget,
  initialCheckboxSelection,
  initialDraft,
  isTextQuestion,
  missingRequired,
  otherLabel,
  pendingVerdictItems,
  reasonRequiredFor,
  rejectLabel,
  rejectReasonMode,
  toggleOption,
  toggleOther,
  VERDICT_LABELS,
  verdictChoices,
  verdictProblems,
  type AskPayload,
  type ConfirmationPayload,
  type Interaction,
  type QuestionDrafts,
  type VerdictDrafts,
  type VerdictsPayload,
  type VerdictValue,
} from "../answers.js";
import { hostPort } from "./host-port.js";
import { projectIcon } from "./icons.js";
import { Markdown } from "./markdown.js";

const REFRESH_MS = 60_000;
const SIDEBAR_REFRESH_MS = 120_000;
const SORT_STORAGE_KEY = "paperclip-questions:sort";
const NEUTRAL = "var(--muted-foreground, #737373)";
const TOAST_MS = 4_000;

// --- Données ---------------------------------------------------------------

interface CardsState {
  data: SplitCards | null;
  loading: boolean;
  error: string | null;
  refresh: () => void;
}

function useCards(companyId: string | null, intervalMs: number): CardsState {
  const [data, setData] = useState<SplitCards | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    if (!companyId) return;
    const controller = new AbortController();
    setLoading(true);
    hostPort
      .listAttentionCards(companyId, controller.signal)
      .then((items) => {
        setData(collectCards(items, Date.now()));
        setError(null);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [companyId, tick]);

  useEffect(() => {
    const timer = window.setInterval(refresh, intervalMs);
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh, intervalMs]);

  return { data, loading, error, refresh };
}

interface DetailsState {
  byId: Record<string, Interaction>;
  errors: Record<string, string>;
}

/** Payload complet de chaque carte active, lu tâche par tâche. */
function useInteractionDetails(cards: QuestionCard[]): DetailsState {
  const [state, setState] = useState<DetailsState>({ byId: {}, errors: {} });
  const issueIds = useMemo(
    () => [...new Set(cards.map((card) => card.issue.id).filter((id): id is string => Boolean(id)))],
    [cards],
  );

  useEffect(() => {
    if (issueIds.length === 0) return;
    const controller = new AbortController();
    Promise.all(
      issueIds.map((issueId) =>
        hostPort.readInteractions(issueId, controller.signal).then(
          (list) => ({ issueId, list, error: null as string | null }),
          (err: unknown) => ({ issueId, list: [] as Interaction[], error: err instanceof Error ? err.message : String(err) }),
        ),
      ),
    ).then((results) => {
      if (controller.signal.aborted) return;
      setState((prev) => {
        const byId = { ...prev.byId };
        const errors: Record<string, string> = {};
        for (const { issueId, list, error } of results) {
          if (error) errors[issueId] = error;
          for (const interaction of list) byId[interaction.id] = interaction;
        }
        return { byId, errors };
      });
    });
    return () => controller.abort();
  }, [issueIds]);

  return state;
}

// --- Styles ----------------------------------------------------------------

const CSS = `
.pq-page{max-width:960px;margin:0 auto;padding:20px 16px 64px;color:var(--foreground);font-size:14px;line-height:1.5}
.pq-head{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin-bottom:6px}
.pq-head h1{font-size:20px;font-weight:600;margin:0;display:flex;align-items:center;gap:8px}
.pq-count{display:inline-flex;min-width:22px;height:22px;padding:0 7px;align-items:center;justify-content:center;border-radius:999px;background:var(--foreground);color:var(--background);font-size:12px;font-weight:600}
.pq-tools{margin-left:auto;display:flex;gap:8px;flex-wrap:wrap}
.pq-sub{color:var(--muted-foreground);font-size:13px;margin:0 0 20px}
.pq-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:32px;padding:4px 12px;border-radius:calc(var(--radius,8px) - 2px);border:1px solid var(--border);background:var(--background);color:var(--foreground);font-size:13px;font-weight:500;cursor:pointer;text-decoration:none;text-align:center;line-height:1.3}
.pq-btn:hover:not(:disabled){background:var(--accent)}
.pq-btn:disabled{opacity:.5;cursor:not-allowed}
.pq-btn-primary{background:var(--foreground);color:var(--background);border-color:var(--foreground)}
.pq-btn-primary:hover:not(:disabled){background:var(--foreground);opacity:.88}
.pq-btn-danger{color:var(--destructive,#dc2626);border-color:color-mix(in oklab,var(--destructive,#dc2626) 45%,var(--border))}
.pq-btn-danger:hover:not(:disabled){background:color-mix(in oklab,var(--destructive,#dc2626) 10%,transparent)}
.pq-btn-ghost{border-color:transparent;color:var(--muted-foreground)}
.pq-group{margin:0 0 28px}
.pq-group-head{display:flex;align-items:center;gap:8px;margin:0 0 10px;font-weight:600;font-size:15px}
.pq-group-icon{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:6px}
.pq-group-head a{color:inherit;text-decoration:none}
.pq-group-head a:hover{text-decoration:underline}
.pq-group-n{color:var(--muted-foreground);font-weight:500;font-size:13px}
.pq-list{display:grid;gap:14px}
.pq-card{--pq-tone:#64748b;position:relative;border:1px solid color-mix(in oklab,var(--pq-tone) 30%,var(--border));border-left:4px solid var(--pq-tone);border-radius:var(--radius,8px);background:linear-gradient(135deg,color-mix(in oklab,var(--pq-tone) 20%,var(--card)) 0%,color-mix(in oklab,var(--pq-tone) 10%,var(--card)) 50%,color-mix(in oklab,var(--pq-tone) 5%,var(--card)) 100%);color:var(--card-foreground,var(--foreground));padding:14px 16px;transition:box-shadow .15s ease,border-color .15s ease}
.pq-card:hover{border-color:color-mix(in oklab,var(--pq-tone) 50%,var(--border));border-left-color:var(--pq-tone);box-shadow:0 4px 18px -6px color-mix(in oklab,var(--pq-tone) 40%,transparent)}
.pq-card .pq-btn:not(.pq-btn-primary):not(.pq-btn-danger){background:color-mix(in oklab,var(--pq-tone) 7%,var(--background));border-color:color-mix(in oklab,var(--pq-tone) 28%,var(--border))}
.pq-card .pq-btn:not(.pq-btn-primary):not(.pq-btn-danger):hover:not(:disabled){background:color-mix(in oklab,var(--pq-tone) 18%,var(--background))}
.pq-card .pq-btn-ghost{background:transparent!important;border-color:transparent!important}
.pq-card-top{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:4px}
.pq-card-toggle{all:unset;display:block;width:100%;cursor:pointer;box-sizing:border-box}
.pq-card-toggle:focus-visible{outline:2px solid currentColor;outline-offset:2px;border-radius:6px}
.pq-card-collapsed .pq-title{margin-bottom:2px}
.pq-card-body[hidden]{display:none}
.pq-btn-primary-soft{font-weight:600}
.pq-type{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:11.5px;font-weight:600;letter-spacing:.01em}
.pq-age{color:var(--muted-foreground);font-size:12px}
.pq-title{font-size:16px;font-weight:600;margin:2px 0 6px;overflow-wrap:anywhere}
.pq-meta{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:12.5px;color:var(--muted-foreground);margin-bottom:10px}
.pq-meta b{font-weight:600;color:var(--foreground)}
.pq-link{color:var(--muted-foreground);text-decoration:none;display:inline-flex;align-items:center;gap:4px}
.pq-link:hover{color:var(--foreground);text-decoration:underline}
.pq-summary{background:color-mix(in oklab,var(--pq-tone,#64748b) 10%,transparent);border-left:3px solid color-mix(in oklab,var(--pq-tone,#64748b) 55%,transparent);border-radius:calc(var(--radius,8px) - 2px);padding:10px 12px;margin:0 0 12px;font-size:13.5px}
.pq-md{overflow-wrap:anywhere}
.pq-md>*:first-child{margin-top:0}
.pq-md>*:last-child{margin-bottom:0}
.pq-md p,.pq-md ul,.pq-md ol,.pq-md blockquote,.pq-md pre{margin:0 0 8px}
.pq-md ul,.pq-md ol{padding-left:22px}
.pq-md ul{list-style:disc}
.pq-md ol{list-style:decimal}
.pq-md li{margin:2px 0}
.pq-md h3,.pq-md h4,.pq-md h5,.pq-md h6{font-size:14px;font-weight:600;margin:12px 0 6px}
.pq-md h3{font-size:15px}
.pq-md a{color:inherit;text-decoration:underline;text-underline-offset:2px}
.pq-md code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em;background:color-mix(in oklab,var(--foreground) 8%,transparent);padding:1px 4px;border-radius:4px}
.pq-md pre{background:color-mix(in oklab,var(--foreground) 6%,transparent);padding:8px 10px;border-radius:6px;overflow:auto}
.pq-md pre code{background:none;padding:0}
.pq-md blockquote{border-left:3px solid var(--border);padding-left:10px;color:var(--muted-foreground)}
.pq-md hr{border:0;border-top:1px solid var(--border);margin:10px 0}
.pq-form{display:grid;gap:14px}
.pq-q{border:1px solid color-mix(in oklab,var(--pq-tone,#64748b) 22%,var(--border));border-radius:calc(var(--radius,8px) - 2px);padding:12px;background:color-mix(in oklab,var(--pq-tone,#64748b) 4%,var(--background))}
.pq-q-head{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;margin-bottom:4px}
.pq-eyebrow{font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:.05em;color:color-mix(in oklab,var(--pq-tone,#64748b) 60%,var(--foreground))}
.pq-chip{font-size:11px;padding:1px 7px;border-radius:999px;border:1px solid var(--border);color:var(--muted-foreground)}
.pq-chip-req{color:var(--foreground);border-color:color-mix(in oklab,var(--foreground) 35%,transparent)}
.pq-prompt{font-weight:600;font-size:14.5px;margin:2px 0 4px}
.pq-help{color:var(--muted-foreground);font-size:13px;margin:0 0 8px}
.pq-options{display:grid;gap:8px;margin-top:8px}
.pq-opt{display:flex;align-items:flex-start;gap:10px;padding:9px 11px;border:1px solid color-mix(in oklab,var(--pq-tone,#2563eb) 18%,var(--border));border-radius:calc(var(--radius,8px) - 2px);cursor:pointer;background:color-mix(in oklab,var(--pq-tone,#2563eb) 5%,var(--card));transition:background .12s ease,border-color .12s ease}
.pq-opt:hover{background:color-mix(in oklab,var(--pq-tone,#2563eb) 12%,var(--card))}
.pq-opt input{margin:3px 0 0;flex:none;width:16px;height:16px;accent-color:var(--pq-tone,#2563eb)}
.pq-opt-on{border-color:var(--pq-tone,#2563eb);background:color-mix(in oklab,var(--pq-tone,#2563eb) 18%,var(--card))}
.pq-opt-on:hover{background:color-mix(in oklab,var(--pq-tone,#2563eb) 22%,var(--card))}
.pq-opt-text{display:block;min-width:0}
.pq-opt-label{display:block;font-weight:500;overflow-wrap:anywhere}
.pq-opt-desc{display:block;color:var(--muted-foreground);font-size:12.5px;margin-top:2px;overflow-wrap:anywhere}
.pq-textarea{width:100%;box-sizing:border-box;min-height:76px;padding:8px 10px;border:1px solid var(--border);border-radius:calc(var(--radius,8px) - 2px);background:var(--background);color:var(--foreground);font:inherit;font-size:13.5px;resize:vertical}
.pq-textarea:focus,.pq-opt:focus-within{outline:2px solid color-mix(in oklab,var(--pq-tone,#2563eb) 60%,transparent);outline-offset:1px}
.pq-field-label{display:block;font-size:12.5px;font-weight:500;margin:8px 0 4px}
.pq-submit{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;justify-content:flex-end}
.pq-hint{font-size:12.5px;color:var(--muted-foreground);margin-right:auto}
.pq-card-error{border:1px solid color-mix(in oklab,var(--destructive,#dc2626) 50%,transparent);background:color-mix(in oklab,var(--destructive,#dc2626) 8%,transparent);color:var(--destructive,#dc2626);border-radius:calc(var(--radius,8px) - 2px);padding:8px 10px;font-size:13px}
.pq-foot{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:12px;padding-top:10px;border-top:1px dashed color-mix(in oklab,var(--pq-tone,#64748b) 30%,var(--border))}
.pq-presets{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.pq-presets span{font-size:12px;color:var(--muted-foreground)}
.pq-confirm-actions{display:flex;flex-wrap:wrap;gap:8px}
.pq-item{border:1px solid color-mix(in oklab,var(--pq-tone,#64748b) 22%,var(--border));border-radius:calc(var(--radius,8px) - 2px);padding:12px;background:color-mix(in oklab,var(--pq-tone,#64748b) 4%,var(--background))}
.pq-item-label{font-weight:600;overflow-wrap:anywhere}
.pq-preview{max-height:280px;overflow:auto;margin:8px 0;padding:8px 10px;border-radius:6px;background:color-mix(in oklab,var(--pq-tone,#64748b) 7%,var(--background));font-size:13px}
.pq-seg{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.pq-seg label{display:inline-flex;align-items:center;gap:6px;min-height:32px;padding:4px 12px;border:1px solid var(--border);border-radius:999px;cursor:pointer;font-size:13px;font-weight:500;background:var(--card)}
.pq-seg input{position:absolute;opacity:0;width:1px;height:1px}
.pq-seg label:focus-within{outline:2px solid color-mix(in oklab,var(--pq-tone,#2563eb) 60%,transparent);outline-offset:1px}
.pq-seg .on-approve{border-color:#16a34a;background:color-mix(in oklab,#16a34a 14%,var(--card));color:color-mix(in oklab,#16a34a 80%,var(--foreground))}
.pq-seg .on-reject{border-color:#dc2626;background:color-mix(in oklab,#dc2626 12%,var(--card));color:color-mix(in oklab,#dc2626 80%,var(--foreground))}
.pq-seg .on-defer{border-color:#d97706;background:color-mix(in oklab,#d97706 13%,var(--card));color:color-mix(in oklab,#d97706 80%,var(--foreground))}
.pq-doc{margin:0 0 12px}
.pq-doc summary{cursor:pointer;font-size:13px;font-weight:500;display:inline-flex;align-items:center;gap:6px}
.pq-doc[open] summary{margin-bottom:8px}
.pq-doc .pq-preview{max-height:420px}
.pq-empty{border:1px dashed var(--border);border-radius:var(--radius,8px);padding:28px;text-align:center;color:var(--muted-foreground)}
.pq-error{border:1px solid color-mix(in oklab,var(--destructive,#dc2626) 50%,transparent);color:var(--destructive,#dc2626);border-radius:var(--radius,8px);padding:10px 12px;margin-bottom:14px}
.pq-snoozed{margin-top:30px;border-top:1px solid var(--border);padding-top:14px}
.pq-snoozed summary{cursor:pointer;font-weight:600;display:flex;align-items:center;gap:8px;list-style:none}
.pq-snoozed summary::-webkit-details-marker{display:none}
.pq-snoozed[open] summary{margin-bottom:12px}
.pq-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 0;border-bottom:1px solid var(--border)}
.pq-row:last-child{border-bottom:0}
.pq-row-title{flex:1 1 280px;min-width:0;overflow-wrap:anywhere}
.pq-dot{display:inline-block;width:8px;height:8px;border-radius:999px;flex:none}
.pq-toast{position:fixed;left:50%;bottom:20px;transform:translateX(-50%);z-index:60;display:flex;align-items:center;gap:8px;max-width:min(92vw,520px);padding:10px 14px;border-radius:var(--radius,8px);background:var(--foreground);color:var(--background);font-size:13.5px;box-shadow:0 8px 24px rgba(0,0,0,.18)}
@media (max-width:640px){
.pq-page{padding:14px 10px 64px}
.pq-tools{margin-left:0;width:100%}
.pq-card{padding:12px}
.pq-q,.pq-item{padding:10px}
.pq-submit{justify-content:stretch}
.pq-submit .pq-btn,.pq-confirm-actions .pq-btn{flex:1 1 100%}
.pq-hint{flex:1 1 100%}
.pq-toast{bottom:84px}
}
`;

const TYPE_TONES: Record<QuestionCard["type"], string> = {
  question: "#2563eb",
  confirmation: "#d97706",
  verdicts: "#7c3aed",
  plan: "#64748b",
};

function typeBadgeStyle(type: QuestionCard["type"]): CSSProperties {
  const tone = TYPE_TONES[type];
  return {
    color: `color-mix(in oklab, ${tone} 72%, var(--foreground))`,
    background: `color-mix(in oklab, ${tone} 20%, transparent)`,
    border: `1px solid color-mix(in oklab, ${tone} 45%, transparent)`,
  };
}

/** Teinte de la carte : couleur du projet, sinon celle du type (jamais grise). */
function cardTone(card: QuestionCard, projectColor: string | null | undefined): string {
  return projectColor ?? TYPE_TONES[card.type];
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// --- Envoi d'une réponse ---------------------------------------------------

type Submit = (action: () => Promise<void>, doneMessage: string) => Promise<void>;

/** Envoie l'action ; garde l'erreur sur la carte sans toucher à la saisie. */
function useSubmit(card: QuestionCard, onAnswered: (card: QuestionCard, message: string) => void) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit: Submit = async (action, doneMessage) => {
    setSending(true);
    setError(null);
    try {
      await action();
      onAnswered(card, doneMessage);
    } catch (err) {
      setError(errorMessage(err));
      setSending(false);
    }
  };
  return { sending, error, submit };
}

function CardError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="pq-card-error" role="alert">
      Envoi refusé : {message}
    </div>
  );
}

// --- Questions ---------------------------------------------------------------

function QuestionForm({
  card,
  interaction,
  onAnswered,
}: {
  card: QuestionCard;
  interaction: Interaction;
  onAnswered: (card: QuestionCard, message: string) => void;
}) {
  const payload = interaction.payload as AskPayload;
  const questions = payload.questions ?? [];
  const [drafts, setDrafts] = useState<QuestionDrafts>(() =>
    Object.fromEntries(questions.map((q) => [q.id, initialDraft(q)])),
  );
  const { sending, error, submit } = useSubmit(card, onAnswered);
  const missing = missingRequired(payload, drafts);
  const total = questions.length;
  const set = (id: string, update: (d: QuestionDrafts[string]) => QuestionDrafts[string]) =>
    setDrafts((prev) => ({ ...prev, [id]: update(prev[id] ?? initialDraft(questions.find((q) => q.id === id)!)) }));

  return (
    <form
      className="pq-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (missing.length > 0 || sending) return;
        void submit(
          () => hostPort.sendAnswer(buildRespondAction(interaction.issueId, interaction.id, payload, drafts)),
          "Réponse envoyée",
        );
      }}
    >
      {questions.map((question, index) => {
        const draft = drafts[question.id] ?? initialDraft(question);
        const name = `pq-${interaction.id}-${question.id}`;
        const multi = question.selectionMode === "multi";
        const textOnly = isTextQuestion(question);
        return (
          <div
            className="pq-q"
            key={question.id}
            role="group"
            aria-labelledby={`${name}-prompt`}
            data-question-id={question.id}
          >
            <div className="pq-q-head">
              <span className="pq-eyebrow">{total > 1 ? `Question ${index + 1} / ${total}` : "Question"}</span>
              {!textOnly ? <span className="pq-chip">{multi ? "Plusieurs choix possibles" : "Un seul choix"}</span> : null}
              <span className={question.required ? "pq-chip pq-chip-req" : "pq-chip"}>
                {question.required ? "Obligatoire" : "Facultative"}
              </span>
            </div>
            <div id={`${name}-prompt`}>
              <Markdown source={question.prompt} className="pq-prompt" />
            </div>
            <Markdown source={question.helpText} className="pq-help" />
            {textOnly ? (
              <textarea
                className="pq-textarea"
                aria-label={`Réponse à : ${question.prompt}`}
                placeholder="Ta réponse"
                value={draft.otherText}
                onChange={(e) => {
                  const value = e.target.value;
                  set(question.id, (d) => ({ ...d, otherOpen: true, otherText: value }));
                }}
              />
            ) : (
              <div className="pq-options" role={multi ? "group" : "radiogroup"}>
                {choiceOptions(question).map((option) => {
                  const on = draft.selected.includes(option.id);
                  return (
                    <label className={on ? "pq-opt pq-opt-on" : "pq-opt"} key={option.id} data-option-id={option.id}>
                      <input
                        type={multi ? "checkbox" : "radio"}
                        name={name}
                        value={option.id}
                        checked={on}
                        onChange={() => set(question.id, (d) => toggleOption(question, d, option.id))}
                      />
                      <span className="pq-opt-text">
                        <span className="pq-opt-label">{option.label}</span>
                        {option.description ? <Markdown source={option.description} className="pq-opt-desc" /> : null}
                      </span>
                    </label>
                  );
                })}
                {allowsOther(question) ? (
                  <label className={draft.otherOpen ? "pq-opt pq-opt-on" : "pq-opt"} data-option-id="__other__">
                    <input
                      type={multi ? "checkbox" : "radio"}
                      name={name}
                      value="__other__"
                      checked={draft.otherOpen}
                      onChange={() => set(question.id, (d) => toggleOther(question, d))}
                    />
                    <span className="pq-opt-text">
                      <span className="pq-opt-label">{otherLabel(question)}</span>
                      <span className="pq-opt-desc">Réponse libre</span>
                    </span>
                  </label>
                ) : null}
                {draft.otherOpen ? (
                  <textarea
                    className="pq-textarea"
                    aria-label={`Réponse libre à : ${question.prompt}`}
                    placeholder="Écris ta réponse"
                    autoFocus
                    value={draft.otherText}
                    onChange={(e) => {
                      const value = e.target.value;
                      set(question.id, (d) => ({ ...d, otherText: value }));
                    }}
                  />
                ) : null}
              </div>
            )}
          </div>
        );
      })}
      <CardError message={error} />
      <div className="pq-submit">
        <span className="pq-hint">
          {missing.length > 0
            ? `Encore ${missing.length} question${missing.length > 1 ? "s" : ""} obligatoire${missing.length > 1 ? "s" : ""} sans réponse`
            : "Prêt à envoyer"}
        </span>
        <button type="submit" className="pq-btn pq-btn-primary" disabled={missing.length > 0 || sending}>
          <Send size={14} aria-hidden="true" />
          {sending ? "Envoi…" : payload.submitLabel?.trim() || "Envoyer mes réponses"}
        </button>
      </div>
    </form>
  );
}

// --- Confirmations -----------------------------------------------------------

function TargetDocument({ interaction, payload }: { interaction: Interaction; payload: { target?: ConfirmationPayload["target"] } }) {
  const target = documentTarget(interaction.issueId, payload.target);
  const targetKey = target ? `${target.issueId}:${target.key}` : null;
  const [doc, setDoc] = useState<{ title: string | null; body: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open || !target || doc) return;
    const controller = new AbortController();
    hostPort.readTargetDocument(target, controller.signal).then(setDoc, (err: unknown) => {
      if (!controller.signal.aborted) setError(errorMessage(err));
    });
    return () => controller.abort();
  }, [open, targetKey, doc]);
  if (!target) return null;
  const key = payload.target?.key ?? "document";
  return (
    <details className="pq-doc" onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        <FileText size={14} aria-hidden="true" /> Lire le document « {payload.target?.label ?? key} »
      </summary>
      {error ? <div className="pq-card-error">{error}</div> : null}
      {!doc && !error ? <div className="pq-age">Chargement…</div> : null}
      {doc ? (
        <div className="pq-preview">
          <Markdown source={doc.body} />
        </div>
      ) : null}
    </details>
  );
}

function ConfirmationForm({
  card,
  interaction,
  onAnswered,
}: {
  card: QuestionCard;
  interaction: Interaction;
  onAnswered: (card: QuestionCard, message: string) => void;
}) {
  const payload = interaction.payload as ConfirmationPayload;
  const [selected, setSelected] = useState<string[]>(() => initialCheckboxSelection(payload));
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const { sending, error, submit } = useSubmit(card, onAnswered);
  const reasonMode = rejectReasonMode(payload);
  const selectionError = checkboxSelectionError(payload, selected);
  const reasonMissing = reasonMode === "required" && !reason.trim();

  return (
    <div className="pq-form">
      <div className="pq-q">
        <Markdown source={payload.prompt} className="pq-prompt" />
        <Markdown source={payload.detailsMarkdown} />
      </div>
      <TargetDocument interaction={interaction} payload={payload} />
      {payload.options?.length ? (
        <div className="pq-options" role="group" aria-label="Options à confirmer">
          {payload.options.map((option) => {
            const on = selected.includes(option.id);
            return (
              <label className={on ? "pq-opt pq-opt-on" : "pq-opt"} key={option.id}>
                <input
                  type="checkbox"
                  checked={on}
                  onChange={() =>
                    setSelected((prev) => (on ? prev.filter((id) => id !== option.id) : [...prev, option.id]))
                  }
                />
                <span>
                  <span className="pq-opt-label">{option.label}</span>
                  {option.description ? <span className="pq-opt-desc">{option.description}</span> : null}
                </span>
              </label>
            );
          })}
        </div>
      ) : null}
      <CardError message={error} />
      {rejecting && reasonMode !== "none" ? (
        <div>
          <label className="pq-field-label" htmlFor={`pq-reason-${interaction.id}`}>
            {payload.rejectReasonLabel?.trim() || "Raison du refus"}
            {reasonMode === "required" ? " (obligatoire)" : " (facultative)"}
          </label>
          <textarea
            id={`pq-reason-${interaction.id}`}
            className="pq-textarea"
            placeholder={payload.declineReasonPlaceholder?.trim() || "Explique ce qui doit changer"}
            autoFocus
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="pq-submit" style={{ marginTop: 8 }}>
            <button type="button" className="pq-btn pq-btn-ghost" disabled={sending} onClick={() => setRejecting(false)}>
              Annuler
            </button>
            <button
              type="button"
              className="pq-btn pq-btn-danger"
              disabled={sending || reasonMissing}
              onClick={() =>
                void submit(
                  () => hostPort.sendAnswer(buildRejectAction(interaction.issueId, interaction.id, reason)),
                  "Refus envoyé",
                )
              }
            >
              <X size={14} aria-hidden="true" />
              {sending ? "Envoi…" : `Envoyer : ${rejectLabel(payload)}`}
            </button>
          </div>
        </div>
      ) : (
        <div className="pq-confirm-actions">
          <button
            type="button"
            className="pq-btn pq-btn-primary"
            disabled={sending || Boolean(selectionError)}
            title={selectionError ?? undefined}
            onClick={() =>
              void submit(
                () => hostPort.sendAnswer(buildAcceptAction(interaction.issueId, interaction.id, payload, selected)),
                "Confirmation envoyée",
              )
            }
          >
            <Check size={14} aria-hidden="true" />
            {sending ? "Envoi…" : acceptLabel(payload)}
          </button>
          <button
            type="button"
            className="pq-btn pq-btn-danger"
            disabled={sending}
            onClick={() => {
              if (reasonMode === "none") {
                void submit(
                  () => hostPort.sendAnswer(buildRejectAction(interaction.issueId, interaction.id, "")),
                  "Refus envoyé",
                );
              } else setRejecting(true);
            }}
          >
            <X size={14} aria-hidden="true" />
            {rejectLabel(payload)}
          </button>
          {selectionError ? <span className="pq-hint">{selectionError}</span> : null}
        </div>
      )}
    </div>
  );
}

// --- Verdicts ----------------------------------------------------------------

function VerdictsForm({
  card,
  interaction,
  onAnswered,
}: {
  card: QuestionCard;
  interaction: Interaction;
  onAnswered: (card: QuestionCard, message: string) => void;
}) {
  const payload = interaction.payload as VerdictsPayload;
  const items = pendingVerdictItems(payload, interaction.result);
  const choices = verdictChoices(payload);
  const [drafts, setDrafts] = useState<VerdictDrafts>({});
  const { sending, error, submit } = useSubmit(card, onAnswered);
  const { missing, needReason } = verdictProblems(payload, items, drafts);
  const blocked = missing.length > 0 || needReason.length > 0;
  const setVerdict = (id: string, verdict: VerdictValue) =>
    setDrafts((prev) => ({ ...prev, [id]: { reason: prev[id]?.reason ?? "", verdict } }));

  return (
    <div className="pq-form">
      <div className="pq-q">
        <Markdown source={payload.prompt} className="pq-prompt" />
        <Markdown source={payload.detailsMarkdown} />
      </div>
      <TargetDocument interaction={interaction} payload={payload} />
      {payload.allowBulkApprove !== false && items.length > 1 ? (
        <div>
          <button
            type="button"
            className="pq-btn"
            disabled={sending}
            onClick={() =>
              setDrafts((prev) =>
                Object.fromEntries(items.map((item) => [item.id, { reason: prev[item.id]?.reason ?? "", verdict: "approve" }])),
              )
            }
          >
            <CheckCheck size={14} aria-hidden="true" /> Tout approuver
          </button>
        </div>
      ) : null}
      {items.map((item) => {
        const draft = drafts[item.id];
        const needsReason = reasonRequiredFor(payload, draft?.verdict);
        return (
          <div className="pq-item" key={item.id} data-item-id={item.id}>
            <div className="pq-item-label">{item.label}</div>
            {item.description ? <div className="pq-opt-desc">{item.description}</div> : null}
            {item.previewMarkdown ? (
              <div className="pq-preview">
                <Markdown source={item.previewMarkdown} />
              </div>
            ) : null}
            {item.href ? (
              <a className="pq-link" href={item.href} target="_blank" rel="noreferrer noopener" style={{ fontSize: 12.5 }}>
                <ExternalLink size={13} aria-hidden="true" /> Ouvrir la pièce
              </a>
            ) : null}
            <div className="pq-seg" role="radiogroup" aria-label={`Verdict pour ${item.label}`}>
              {choices.map((verdict) => {
                const on = draft?.verdict === verdict;
                return (
                  <label key={verdict} className={on ? `on-${verdict}` : undefined} data-verdict={verdict}>
                    <input
                      type="radio"
                      name={`pq-${interaction.id}-${item.id}`}
                      value={verdict}
                      checked={on}
                      onChange={() => setVerdict(item.id, verdict)}
                    />
                    {VERDICT_LABELS[verdict]}
                  </label>
                );
              })}
            </div>
            {draft?.verdict ? (
              <>
                <label className="pq-field-label" htmlFor={`pq-vr-${interaction.id}-${item.id}`}>
                  {payload.reasonLabel?.trim() || "Raison"} {needsReason ? "(obligatoire)" : "(facultative)"}
                </label>
                <textarea
                  id={`pq-vr-${interaction.id}-${item.id}`}
                  className="pq-textarea"
                  style={{ minHeight: 56 }}
                  value={draft.reason}
                  onChange={(e) => {
                    const value = e.target.value;
                    setDrafts((prev) => ({ ...prev, [item.id]: { ...prev[item.id], reason: value } }));
                  }}
                />
              </>
            ) : null}
          </div>
        );
      })}
      <CardError message={error} />
      <div className="pq-submit">
        <span className="pq-hint">
          {missing.length > 0
            ? `${missing.length} élément${missing.length > 1 ? "s" : ""} sans verdict`
            : needReason.length > 0
              ? `Raison manquante pour ${needReason.length} élément${needReason.length > 1 ? "s" : ""}`
              : "Prêt à envoyer"}
        </span>
        <button
          type="button"
          className="pq-btn pq-btn-primary"
          disabled={blocked || sending}
          onClick={() =>
            void submit(
              () => hostPort.sendAnswer(buildVerdictsAction(interaction.issueId, interaction.id, items, drafts)),
              "Verdicts envoyés",
            )
          }
        >
          <Send size={14} aria-hidden="true" />
          {sending ? "Envoi…" : "Envoyer les verdicts"}
        </button>
      </div>
    </div>
  );
}

// --- Carte : isolation d'un plantage de formulaire --------------------------

interface CardBoundaryState {
  error: Error | null;
}

/** Une carte cassée (payload inattendu) s'efface seule ; le reste de la page reste utilisable. */
class CardBoundary extends Component<{ children: ReactNode }, CardBoundaryState> {
  state: CardBoundaryState = { error: null };

  static getDerivedStateFromError(error: unknown): CardBoundaryState {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  render() {
    if (this.state.error) {
      return (
        <div className="pq-card-error" role="alert">
          Cette carte n'a pas pu s'afficher : {this.state.error.message}
        </div>
      );
    }
    return this.props.children;
  }
}

// --- Carte -------------------------------------------------------------------

interface CardProps {
  card: QuestionCard;
  interaction: Interaction | null;
  detailError: string | null;
  color: string;
  now: number;
  busy: boolean;
  onSnooze: (card: QuestionCard, until: Date) => void;
  onAnswered: (card: QuestionCard, message: string) => void;
}

function CardBody({ card, interaction, detailError, onAnswered }: Omit<CardProps, "color" | "now" | "busy" | "onSnooze">) {
  if (!interaction) {
    if (detailError) return <div className="pq-card-error">Formulaire indisponible : {detailError}</div>;
    return <div className="pq-age">Chargement du formulaire…</div>;
  }
  switch (interaction.kind) {
    case "ask_user_questions":
      return <QuestionForm card={card} interaction={interaction} onAnswered={onAnswered} />;
    case "request_confirmation":
    case "request_checkbox_confirmation":
      return <ConfirmationForm card={card} interaction={interaction} onAnswered={onAnswered} />;
    case "request_item_verdicts":
      return <VerdictsForm card={card} interaction={interaction} onAnswered={onAnswered} />;
    default:
      return <div className="pq-age">Type de carte non pris en charge : {interaction.kind}</div>;
  }
}

function Card({ card, interaction, detailError, color, now, busy, onSnooze, onAnswered }: CardProps) {
  const nav = useHostNavigation();
  const [choosing, setChoosing] = useState(false);
  const presets = useMemo(() => snoozePresets(new Date()), [choosing]);
  const taskHref = card.issue.href ?? card.href;
  const [open, setOpen] = useState(false);
  return (
    <article
      className={open ? "pq-card" : "pq-card pq-card-collapsed"}
      style={{ "--pq-tone": color } as CSSProperties}
      data-card-id={card.id}
      data-kind={card.interactionKind}
      data-open={open ? "true" : "false"}
    >
      <div
        role="button"
        tabIndex={0}
        className="pq-card-toggle"
        aria-expanded={open}
        title={open ? "Réduire" : "Ouvrir pour répondre"}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            setOpen((v) => !v);
          }
        }}
      >
      <div className="pq-card-top">
        {open ? <ChevronDown size={15} aria-hidden="true" /> : <ChevronRight size={15} aria-hidden="true" />}
        <span className="pq-type" style={typeBadgeStyle(card.type)}>
          {CARD_TYPE_LABELS[card.type]}
        </span>
        <span className="pq-age" title={new Date(card.createdAt).toLocaleString("fr-FR")}>
          {formatAge(card.createdAt, now)}
        </span>
      </div>
      <h3 className="pq-title">{card.title}</h3>
      <div className="pq-meta">
        {card.agentName ? (
          <span>
            Posée par <b>{card.agentName}</b>
          </span>
        ) : null}
        {card.issue.identifier ? (
          <span>
            Tâche <b>{card.issue.identifier}</b>
            {card.issue.title ? ` · ${card.issue.title}` : ""}
          </span>
        ) : null}
      </div>
      </div>
      {/* Réduit : le formulaire reste monté (hidden) pour garder la saisie en cours. */}
      <div className="pq-card-body" hidden={!open}>
        {interaction?.summary ? <Markdown source={interaction.summary} className="pq-summary" /> : null}
        <CardBody card={card} interaction={interaction} detailError={detailError} onAnswered={onAnswered} />
      </div>
      <div className="pq-foot">
        {!open ? (
          <button type="button" className="pq-btn pq-btn-primary-soft" onClick={() => setOpen(true)}>
            <ChevronRight size={14} aria-hidden="true" /> Répondre
          </button>
        ) : null}
        {isSnoozable(card) ? (
          choosing ? (
            <div className="pq-presets" role="group" aria-label="Mettre en pause jusqu'à">
              <span>Pause :</span>
              {presets.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  className="pq-btn"
                  disabled={busy}
                  title={preset.until.toLocaleString("fr-FR")}
                  onClick={() => {
                    setChoosing(false);
                    onSnooze(card, preset.until);
                  }}
                >
                  {preset.label}
                </button>
              ))}
              <button type="button" className="pq-btn pq-btn-ghost" onClick={() => setChoosing(false)}>
                Annuler
              </button>
            </div>
          ) : (
            <button type="button" className="pq-btn" disabled={busy} onClick={() => setChoosing(true)}>
              <AlarmClock size={14} aria-hidden="true" /> Snooze
            </button>
          )
        ) : null}
        {taskHref ? (
          <a className="pq-link" style={{ marginLeft: "auto", fontSize: 12.5 }} {...nav.linkProps(taskHref)}>
            <ExternalLink size={13} aria-hidden="true" /> Voir la tâche{card.issue.identifier ? ` ${card.issue.identifier}` : ""}
          </a>
        ) : null}
      </div>
    </article>
  );
}

function GroupHeader({ group, count }: { group: ProjectGroup; count: number }) {
  const nav = useHostNavigation();
  const Icon = projectIcon(group.icon);
  const color = group.color ?? NEUTRAL;
  return (
    <h2 className="pq-group-head">
      <span
        className="pq-group-icon"
        style={{ color, background: `color-mix(in oklab, ${color} 16%, transparent)` }}
        aria-hidden="true"
      >
        <Icon size={15} />
      </span>
      {group.urlKey ? <a {...nav.linkProps(`/projects/${group.urlKey}`)}>{group.name}</a> : <span>{group.name}</span>}
      <span className="pq-group-n">{count}</span>
    </h2>
  );
}

function SnoozedSection({
  cards,
  now,
  busy,
  onWake,
}: {
  cards: QuestionCard[];
  now: number;
  busy: Record<string, boolean>;
  onWake: (card: QuestionCard) => void;
}) {
  if (cards.length === 0) return null;
  return (
    <details className="pq-snoozed">
      <summary>
        <AlarmClock size={15} aria-hidden="true" /> En pause <span className="pq-group-n">{cards.length}</span>
      </summary>
      {cards.map((card) => (
        <div className="pq-row" key={card.id} data-card-id={card.id}>
          <span className="pq-dot" style={{ background: card.project?.color ?? NEUTRAL }} aria-hidden="true" />
          <span className="pq-type" style={typeBadgeStyle(card.type)}>
            {CARD_TYPE_LABELS[card.type]}
          </span>
          <span className="pq-row-title">
            {card.title}
            <span className="pq-age">
              {" "}
              · {card.project?.name ?? "Sans projet"}
              {card.issue.identifier ? ` · ${card.issue.identifier}` : ""}
            </span>
          </span>
          <span className="pq-age">jusqu'à {formatUntil(card.snoozedUntil!, now)}</span>
          <button type="button" className="pq-btn" disabled={busy[card.id]} onClick={() => onWake(card)}>
            <BellRing size={14} aria-hidden="true" /> Réveiller
          </button>
        </div>
      ))}
    </details>
  );
}

function readSort(): SortOrder {
  try {
    return window.localStorage.getItem(SORT_STORAGE_KEY) === "newest" ? "newest" : "oldest";
  } catch {
    return "oldest";
  }
}

function Toast({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="pq-toast" role="status" aria-live="polite" data-testid="pq-toast">
      <Check size={15} aria-hidden="true" /> {message}
    </div>
  );
}

export function QuestionsPage({ context }: PluginPageProps) {
  const companyId = context.companyId;
  const { data, loading, error, refresh } = useCards(companyId, REFRESH_MS);
  const [order, setOrder] = useState<SortOrder>(readSort);
  const [busy, setBusy] = useState<Record<string, boolean>>({});
  const [actionError, setActionError] = useState<string | null>(null);
  const [answered, setAnswered] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const now = Date.now();

  const activeCards = useMemo(() => data?.active ?? [], [data]);
  const details = useInteractionDetails(activeCards);
  // Cachée dès l'envoi, ou si l'interaction n'est plus en attente (résolue ailleurs).
  const visible = useMemo(
    () =>
      activeCards.filter((card) => {
        if (answered.has(card.id)) return false;
        const detail = details.byId[card.id];
        return !detail || detail.status === "pending";
      }),
    [activeCards, answered, details],
  );
  const groups = useMemo(() => groupByProject(visible, order), [visible, order]);
  const total = visible.length;

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const showToast = (message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), TOAST_MS);
  };

  const toggleOrder = () => {
    const next: SortOrder = order === "oldest" ? "newest" : "oldest";
    setOrder(next);
    try {
      window.localStorage.setItem(SORT_STORAGE_KEY, next);
    } catch {
      // stockage indisponible : tri non mémorisé
    }
  };

  const run = async (card: QuestionCard, action: () => Promise<void>) => {
    setBusy((b) => ({ ...b, [card.id]: true }));
    setActionError(null);
    try {
      await action();
      refresh();
    } catch (err) {
      setActionError(errorMessage(err));
    } finally {
      setBusy((b) => ({ ...b, [card.id]: false }));
    }
  };

  const onAnswered = (card: QuestionCard, message: string) => {
    setAnswered((prev) => new Set(prev).add(card.id));
    showToast(`${message} : ${card.title}`);
    refresh();
  };

  if (!companyId) {
    return <div className="pq-page">Aucune company active.</div>;
  }

  return (
    <div className="pq-page" data-testid="paperclip-questions-page">
      <style>{CSS}</style>
      <div className="pq-head">
        <h1>
          <MessageCircleQuestion size={20} aria-hidden="true" /> Questions
          <span className="pq-count" aria-label={`${total} cartes en attente`}>
            {total}
          </span>
        </h1>
        <div className="pq-tools">
          <button type="button" className="pq-btn" onClick={toggleOrder} title="Changer l'ordre">
            <ArrowDownUp size={14} aria-hidden="true" />
            {order === "oldest" ? "Plus anciennes d'abord" : "Plus récentes d'abord"}
          </button>
          <button type="button" className="pq-btn" onClick={refresh} disabled={loading}>
            <RefreshCw size={14} aria-hidden="true" /> Actualiser
          </button>
        </div>
      </div>
      <p className="pq-sub">
        Réponds ici, sans ouvrir la tâche : questions, confirmations et verdicts qui t'attendent. Ni tâches, ni chaînes
        bloquées, ni runs en échec.
      </p>
      {error ? <div className="pq-error">Lecture impossible : {error}</div> : null}
      {actionError ? <div className="pq-error">Action refusée : {actionError}</div> : null}
      {!data && loading ? <div className="pq-empty">Chargement…</div> : null}
      {data && total === 0 ? <div className="pq-empty">Aucune question en attente.</div> : null}
      {groups.map((group) => (
        <section className="pq-group" key={group.key} data-project={group.name}>
          <GroupHeader group={group} count={group.cards.length} />
          <div className="pq-list">
            {group.cards.map((card) => (
              <CardBoundary key={card.id}>
                <Card
                  card={card}
                  interaction={details.byId[card.id] ?? null}
                  detailError={card.issue.id ? (details.errors[card.issue.id] ?? null) : "tâche inconnue"}
                  color={cardTone(card, group.color)}
                  now={now}
                  busy={Boolean(busy[card.id])}
                  onSnooze={(c, until) => void run(c, () => hostPort.snoozeCard(companyId, c, until))}
                  onAnswered={onAnswered}
                />
              </CardBoundary>
            ))}
          </div>
        </section>
      ))}
      <SnoozedSection
        cards={data?.snoozed ?? []}
        now={now}
        busy={busy}
        onWake={(c) => void run(c, () => hostPort.wakeCard(companyId, c))}
      />
      <Toast message={toast} />
    </div>
  );
}

// --- Lien de barre latérale ------------------------------------------------

export function QuestionsSidebarLink({ context }: PluginSidebarProps) {
  const nav = useHostNavigation();
  const location = useHostLocation();
  const { data } = useCards(context.companyId, SIDEBAR_REFRESH_MS);
  const count = data?.active.length ?? 0;
  const active = /\/questions\/?$/.test(location.pathname);
  return (
    <a
      {...nav.linkProps("/questions")}
      aria-label={count > 0 ? `Questions, ${count} en attente` : "Questions"}
      className={
        "flex items-center gap-2.5 mx-2 rounded-lg px-2 py-1.5 pointer-coarse:py-1 text-(length:--text-compact) font-medium transition-colors " +
        (active ? "bg-accent text-foreground" : "text-foreground/80 hover:bg-accent/50 hover:text-foreground")
      }
    >
      <span className="relative shrink-0">
        <MessageCircleQuestion className="h-4 w-4" aria-hidden="true" />
      </span>
      <span className="min-w-0 flex-1 truncate">Questions</span>
      {count > 0 ? (
        <span
          style={{
            marginLeft: "auto",
            minWidth: 18,
            height: 18,
            padding: "0 6px",
            borderRadius: 999,
            fontSize: 11,
            fontWeight: 600,
            lineHeight: "18px",
            textAlign: "center",
            background: "var(--foreground)",
            color: "var(--background)",
          }}
        >
          {count}
        </span>
      ) : null}
    </a>
  );
}

// --- Bouton de la barre du haut --------------------------------------------

const TOOLBAR_CSS = `
.pq-tb{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 9px;border-radius:8px;border:1px solid var(--border);background:var(--background);color:var(--foreground);font-size:13px;font-weight:500;text-decoration:none;white-space:nowrap}
.pq-tb:hover{background:var(--accent)}
.pq-tb[aria-current="page"]{background:var(--accent)}
.pq-tb-n{min-width:18px;height:18px;padding:0 5px;border-radius:999px;font-size:11px;font-weight:600;line-height:18px;text-align:center;background:var(--foreground);color:var(--background)}
@media (max-width:640px){.pq-tb-label{display:none}}
`;

export function QuestionsToolbarButton({ context }: { context: PluginHostContext }) {
  const nav = useHostNavigation();
  const location = useHostLocation();
  const { data } = useCards(context.companyId, SIDEBAR_REFRESH_MS);
  const count = data?.active.length ?? 0;
  const active = /\/questions\/?$/.test(location.pathname);
  return (
    <>
      <style>{TOOLBAR_CSS}</style>
      <a
        {...nav.linkProps("/questions")}
        className="pq-tb"
        aria-current={active ? "page" : undefined}
        aria-label={count > 0 ? `Questions, ${count} en attente` : "Questions"}
        title="Questions qui t'attendent"
      >
        <MessageCircleQuestion size={15} aria-hidden="true" />
        <span className="pq-tb-label">Questions</span>
        {count > 0 ? <span className="pq-tb-n">{count}</span> : null}
      </a>
    </>
  );
}

