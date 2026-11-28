import { describe, expect, it } from "vitest";
import { documentTarget } from "../src/answers.js";

const ISSUE = "issue-1";

describe("documentTarget : cible document d'une confirmation ou d'un verdict", () => {
  it("résout une cible de type issue_document", () => {
    expect(documentTarget(ISSUE, { type: "issue_document", key: "plan", revisionId: "r" })).toEqual({
      issueId: ISSUE,
      key: "plan",
    });
  });

  it("ignore toute autre cible, ou une cible absente", () => {
    expect(documentTarget(ISSUE, { type: "custom", key: "k" })).toBeNull();
    expect(documentTarget(ISSUE, null)).toBeNull();
    expect(documentTarget(ISSUE, undefined)).toBeNull();
    expect(documentTarget(ISSUE, { type: "issue_document" })).toBeNull();
  });

  it("une cible peut pointer vers un autre issue que celui de la carte", () => {
    expect(documentTarget(ISSUE, { type: "issue_document", key: "plan", issueId: "other-issue" })).toEqual({
      issueId: "other-issue",
      key: "plan",
    });
  });
});
