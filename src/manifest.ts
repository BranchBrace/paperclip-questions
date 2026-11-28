import type { PaperclipPluginManifestV1 } from "@paperclipai/plugin-sdk";
import pkg from "../package.json" with { type: "json" };

export const PAGE_ROUTE = "questions";

const manifest: PaperclipPluginManifestV1 = {
  id: "branchbrace.paperclip-questions",
  apiVersion: 1,
  version: pkg.version,
  displayName: "Questions",
  description:
    "Page Questions : uniquement les cartes destinées à l'humain (questions, confirmations, verdicts), groupées par projet, réponse en ligne sans ouvrir la tâche, et mise en pause.",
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
    ],
  },
};

export default manifest;
