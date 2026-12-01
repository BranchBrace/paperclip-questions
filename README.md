# Paperclip Questions

A [Paperclip](https://github.com/paperclipai/paperclip) plugin that adds a **Questions** page: only the cards waiting for a human answer, grouped by project, **answered inline** without opening the issue, and snoozable. A second **Blocked tasks** page lists the active company's blocked issues.

The interface is in French.

## What it shows

- **Shown**: pending interactions `ask_user_questions` (Question), `request_confirmation` / `request_checkbox_confirmation` (Confirmation, or Plan review when the card carries a plan) and `request_item_verdicts` (Verdicts).
- **Never shown on the Questions page**: blocked chains (`blocker_attention`), failed runs (`failed_run`), `recovery_action`, plain issues, and any other Inbox source. The filter lives in `src/questions.ts` (`toCard`) and is tested.
- **Blocked tasks**: a dedicated `/blocked` page, reachable from the "Blocked" button next to "Questions" in the top bar, lists the active company's `status=blocked` issues (`GET /api/companies/:id/issues?status=blocked`, paginated) and links each one to its Paperclip issue page.
- **Groups**: one group per project, with the project's colour and icon; cards without a project go last.
- **Card**: kind, title, the agent's summary (Markdown), source issue, author agent, age, and the answer form. A small "see the issue" link stays for context, never required to answer.

## Answering inline

Payloads come from `GET /api/issues/:issueId/interactions`.

- `ask_user_questions`: every question, Markdown text and help, single choice (radio) or multiple choice (checkboxes), free text when an option allows it; sent with `POST /api/issues/:issueId/interactions/:id/respond` `{answers:[{questionId, optionIds, otherText?}]}`.
- `request_confirmation` / `request_checkbox_confirmation`: prompt, Markdown details, target document (e.g. the plan) readable in place, `acceptLabel` / `rejectLabel` buttons; `POST .../accept` (`selectedOptionIds` for checkboxes, honouring `minSelected` / `maxSelected`) or `POST .../reject` `{reason}`, reason required when `rejectRequiresReason`.
- `request_item_verdicts`: one verdict per item among `payload.verdicts` (approve / reject / defer), reason required per `requireReasonOn`, "approve all" when `allowBulkApprove`; `POST .../verdicts` `{verdicts:[{id, verdict, reason?}]}`.
- After sending, the card disappears and a toast confirms. On an API error the message shows on the card and the input is kept.

## Snooze, sort, refresh

- **Snooze** (every card kind): 3 hours, tomorrow 9:00, Monday 9:00 or one week, through `PUT /api/companies/:id/decision-triage/issue_thread_interaction/:interactionId` (`snoozedUntil`), the same data as the native Decisions page. Snoozed cards sit in a collapsed section with a "wake up" action. A snooze set from the old Inbox (`inbox-dismissals`) is recognised too.
- **Sort**: oldest or newest first, remembered in the browser.
- **Refresh**: every 60 s and when the tab regains focus.

## Where it appears

- Pages: `/<COMPANY_PREFIX>/questions` and `/<COMPANY_PREFIX>/blocked`.
- A "Questions" button with a counter, and a "Blocked" button, both in Paperclip's top bar (`globalToolbarButton` slots), on every page.
- A `sidebar` slot is declared too; the simplified sidebar of Paperclip 2026.1117 does not render it.

## How it works

The UI reads the host API from the same origin (`GET /api/companies/:id/attention?...` for questions, `GET /api/companies/:id/issues?status=blocked` for the blocked list) with the browser session, through the single host port (`src/host-port.ts`). The worker only answers the health check: it cannot reach the local API (the SSRF filter of `ctx.http` blocks private addresses). The plugin follows the company currently selected in the UI.

The page, the top-bar button and the sidebar link all read the same question queue (`src/question-queue.ts`, a module-level singleton created once per plugin load): one visibility rule, one badge count, one refresh cadence shared by every surface — see `GLOSSARY.md`.

## Install

The package is published on GitHub Packages. GitHub Packages requires a token even for public packages, so the user running the Paperclip server needs this in `~/.npmrc` (token with `read:packages`):

```ini
@branchbrace:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=<token>
```

Then, in Paperclip: **Plugins → Install Plugin → `@branchbrace/paperclip-questions`**. Each merge on `rc` publishes a new version tagged `latest`; to update, uninstall and install again.

## Development

```bash
pnpm install
pnpm typecheck && pnpm test && pnpm build
paperclipai plugin install "$PWD"   # local install; Paperclip reloads dist/ after each build
```

`pnpm-workspace.yaml` allows `esbuild`'s install script (pnpm 11 blocks scripts by default). A new slot or capability needs an uninstall and a fresh install, because the manifest is recorded at install time.

See `AGENTS.md` for the delivery rules and `GLOSSARY.md` for the vocabulary.

## License

MIT
