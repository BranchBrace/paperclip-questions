import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, safeHref } from "../src/markdown.js";

describe("markdown", () => {
  it("blocs : titres, listes, citations, code, paragraphes", () => {
    const blocks = parseMarkdown("# Titre\n\nTexte **gras**\nsuite\n\n- a\n- b\n\n1. un\n2. deux\n\n> cité\n\n```\ncode\n```");
    expect(blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "list", "list", "quote", "code"]);
    expect(blocks[2]).toMatchObject({ type: "list", ordered: false });
    expect(blocks[3]).toMatchObject({ type: "list", ordered: true });
  });

  it("en ligne : gras, italique, code, liens sûrs seulement", () => {
    expect(parseInline("a **b** _c_ `d` [e](/api/x) [f](javascript:void0)")).toEqual([
      { type: "text", text: "a " },
      { type: "strong", children: [{ type: "text", text: "b" }] },
      { type: "text", text: " " },
      { type: "em", children: [{ type: "text", text: "c" }] },
      { type: "text", text: " " },
      { type: "code", text: "d" },
      { type: "text", text: " " },
      { type: "link", href: "/api/x", children: [{ type: "text", text: "e" }] },
      { type: "text", text: " f" },
    ]);
    expect(safeHref("//evil.example")).toBeNull();
    expect(safeHref("https://ok.example")).toBe("https://ok.example");
  });

  it("garde les mots avec tiret bas intacts", () => {
    expect(parseInline("required_status_checks")).toEqual([{ type: "text", text: "required_status_checks" }]);
  });
});
