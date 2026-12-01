import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";
import pkg from "../package.json" with { type: "json" };

export const PAGE_ROUTE = "questions";
export const BLOCKED_ISSUES_ROUTE = "blocked";

const manifest: PaperclipPluginManifestV1 = {
  id: "branchbrace.paperclip-questions",
  apiVersion: 1,
  version: pkg.version,
  displayName: "Questions",
  description:
    "Pages Questions (cartes destinées à l'humain) et Tâches bloquées, accessibles depuis la barre supérieure Paperclip.",
  author: "BranchBrace",
  categories: ["ui"],
  capabilities: ["ui.page.register", "ui.sidebar.register", "ui.action.register"],
  entrypoints: {
    worker: "./dist/worker.js",
    ui: "./dist/ui",
  },
  ui: {
    slots: [
      {
        type: "page",
        id: "questions-page",
        displayName: "Questions",
        exportName: "QuestionsPage",
        routePath: PAGE_ROUTE,
      },
      {
        type: "page",
        id: "blocked-issues-page",
        displayName: "Tâches bloquées",
        exportName: "BlockedIssuesPage",
        routePath: BLOCKED_ISSUES_ROUTE,
      },
      {
        type: "sidebar",
        id: "questions-sidebar-link",
        displayName: "Questions",
        exportName: "QuestionsSidebarLink",
        order: 10,
      },
      {
        // La barre latérale simplifiée de Paperclip n'affiche pas le slot
        // `sidebar` : ce bouton de la barre du haut reste visible partout.
        type: "globalToolbarButton",
        id: "questions-toolbar-button",
        displayName: "Questions",
        exportName: "QuestionsToolbarButton",
        order: 10,
      },
      {
        type: "globalToolbarButton",
        id: "blocked-issues-toolbar-button",
        displayName: "Tâches bloquées",
        exportName: "BlockedIssuesToolbarButton",
        order: 11,
      },
    ],
  },
};

export default manifest;
