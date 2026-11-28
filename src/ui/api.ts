import { attentionPath, type AttentionResponse, type HttpCall } from "../questions.js";
import { interactionsPath, type Interaction } from "../answers.js";

/**
 * Appels à l'API de l'hôte en même origine, avec la session du navigateur
 * (même convention que le client de Paperclip : cookies + JSON).
 */
export async function hostRequest<T>(call: HttpCall, signal?: AbortSignal): Promise<T | null> {
  const res = await fetch(call.path, {
    method: call.method,
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: call.body === undefined ? undefined : JSON.stringify(call.body),
    signal,
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const payload = (await res.json()) as { error?: unknown; message?: unknown; details?: unknown };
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
      // corps non JSON : on garde le statut
    }
    throw new Error(message);
  }
  if (res.status === 204) return null;
  return (await res.json()) as T;
}

export async function fetchAttention(companyId: string, signal?: AbortSignal): Promise<AttentionResponse> {
  const res = await fetch(attentionPath(companyId), { credentials: "include", signal });
  if (!res.ok) throw new Error(`Lecture des cartes impossible (${res.status})`);
  return (await res.json()) as AttentionResponse;
}

/** Interactions d'une tâche (payload complet des cartes). */
export async function fetchInteractions(issueId: string, signal?: AbortSignal): Promise<Interaction[]> {
  const res = await fetch(interactionsPath(issueId), { credentials: "include", signal });
  if (!res.ok) throw new Error(`Lecture de la carte impossible (${res.status})`);
  const data = (await res.json()) as Interaction[] | { items?: Interaction[] };
  return Array.isArray(data) ? data : (data.items ?? []);
}

export async function fetchDocumentBody(path: string, signal?: AbortSignal): Promise<{ title: string | null; body: string }> {
  const res = await fetch(path, { credentials: "include", signal });
  if (!res.ok) throw new Error(`Lecture du document impossible (${res.status})`);
  const doc = (await res.json()) as { title?: string | null; body?: string | null };
  return { title: doc.title ?? null, body: doc.body ?? "" };
}
