/**
 * Petit lecteur Markdown sans dépendance ni HTML brut.
 *
 * Il couvre ce que les agents écrivent dans les cartes : titres, paragraphes,
 * listes, citations, blocs de code, gras, italique, code en ligne et liens.
 * Le rendu React (src/ui/markdown.tsx) ne fabrique que des éléments : aucun
 * `dangerouslySetInnerHTML`, donc rien d'injectable.
 */

export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; children: Inline[] }
  | { type: "em"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "link"; href: string; children: Inline[] }
  | { type: "br" };

export type Block =
  | { type: "heading"; level: number; children: Inline[] }
  | { type: "paragraph"; children: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "quote"; children: Inline[] }
  | { type: "code"; text: string }
  | { type: "hr" };

/** Liens admis : http(s), chemin absolu de l'hôte, ancre, mailto. */
export function safeHref(href: string): string | null {
  const value = href.trim();
  if (/^https?:\/\//i.test(value)) return value;
  if (value.startsWith("/") && !value.startsWith("//")) return value;
  if (value.startsWith("#")) return value;
  if (/^mailto:/i.test(value)) return value;
  return null;
}

const INLINE_RE = /(`[^`\n]+`)|(\*\*[^*\n]+?\*\*|__[^_\n]+?__)|(\[[^\]\n]+\]\([^)\s]+\))|(\*[^*\s][^*\n]*?\*|(?<![\w])_[^_\s][^_\n]*?_(?![\w]))|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/;

export function parseInline(source: string): Inline[] {
  const out: Inline[] = [];
  const pushText = (text: string) => {
    if (!text) return;
    const lines = text.split("\n");
    lines.forEach((line, index) => {
      if (index > 0) out.push({ type: "br" });
      if (!line) return;
      const last = out[out.length - 1];
      if (last && last.type === "text") last.text += line;
      else out.push({ type: "text", text: line });
    });
  };
  let rest = source;
  while (rest.length > 0) {
    const match = INLINE_RE.exec(rest);
    if (!match || match.index === undefined) {
      pushText(rest);
      break;
    }
    pushText(rest.slice(0, match.index));
    const token = match[0];
    if (match[1]) {
      out.push({ type: "code", text: token.slice(1, -1) });
    } else if (match[2]) {
      out.push({ type: "strong", children: parseInline(token.slice(2, -2)) });
    } else if (match[3]) {
      const linkMatch = /^\[([^\]]+)\]\(([^)\s]+)\)$/.exec(token);
      const href = linkMatch ? safeHref(linkMatch[2]) : null;
      if (linkMatch && href) out.push({ type: "link", href, children: parseInline(linkMatch[1]) });
      else pushText(linkMatch ? linkMatch[1] : token);
    } else if (match[4]) {
      out.push({ type: "em", children: parseInline(token.slice(1, -1)) });
    } else if (match[5]) {
      out.push({ type: "link", href: token, children: [{ type: "text", text: token }] });
    }
    rest = rest.slice(match.index + token.length);
  }
  return out;
}

const LIST_RE = /^\s{0,3}([-*+]|\d{1,3}[.)])\s+(.*)$/;

export function parseMarkdown(source: string | null | undefined): Block[] {
  if (!source) return [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const fence = /^\s{0,3}(```|~~~)/.exec(line);
    if (fence) {
      const body: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) {
        body.push(lines[i]);
        i += 1;
      }
      i += 1; // clôture
      blocks.push({ type: "code", text: body.join("\n") });
      continue;
    }
    const heading = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, children: parseInline(heading[2]) });
      i += 1;
      continue;
    }
    if (/^\s{0,3}([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blocks.push({ type: "hr" });
      i += 1;
      continue;
    }
    if (/^\s{0,3}>/.test(line)) {
      const body: string[] = [];
      while (i < lines.length && /^\s{0,3}>/.test(lines[i])) {
        body.push(lines[i].replace(/^\s{0,3}>\s?/, ""));
        i += 1;
      }
      blocks.push({ type: "quote", children: parseInline(body.join("\n")) });
      continue;
    }
    const listStart = LIST_RE.exec(line);
    if (listStart) {
      const ordered = /\d/.test(listStart[1]);
      const items: string[] = [];
      while (i < lines.length) {
        const current = lines[i];
        const item = LIST_RE.exec(current);
        if (item && /\d/.test(item[1]) === ordered) {
          items.push(item[2]);
        } else if (current.trim() && /^\s{2,}/.test(current) && items.length > 0) {
          items[items.length - 1] += `\n${current.trim()}`;
        } else {
          break;
        }
        i += 1;
      }
      blocks.push({ type: "list", ordered, items: items.map(parseInline) });
      continue;
    }
    const body: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s{0,3}(#{1,6}\s|```|~~~|>)/.test(lines[i]) &&
      !LIST_RE.test(lines[i])
    ) {
      body.push(lines[i]);
      i += 1;
    }
    blocks.push({ type: "paragraph", children: parseInline(body.join("\n")) });
  }
  return blocks;
}
