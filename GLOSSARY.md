# Glossary

Domain vocabulary of the plugin. Code, issues and reviews use these words.

**Card**: one pending interaction waiting for the human, as shown on the Questions page (`QuestionCard`). _Avoid_: item, notification.

**Card kind**: what a card asks for: Question (`ask_user_questions`), Confirmation (`request_confirmation`, `request_checkbox_confirmation`; shown as Plan review when it carries a plan) or Verdicts (`request_item_verdicts`). Each kind has a label, a tone and an answer form.

**Answer form**: the module that owns one card kind's answer: it normalises the payload, holds the drafts and their transitions, tells whether the answer can be sent and what blocks it, and produces the outgoing answer. React only renders it.

**Question queue**: the single module behind the page, the toolbar button and the sidebar link: it loads and refreshes the cards, decides which ones are visible, applies answers, snoozes and wake-ups, sorts, groups by project and counts. The badge count equals the number of visible cards.

**Snooze**: hiding a card until a date through the host's decision triage (`snoozedUntil`). _Wake up_ clears it.

**Host port**: the only module that knows the Paperclip host API (paths, verbs, payload shapes, error decoding). Callers speak in card terms (snooze this card, send these answers, read the target document). Two adapters: same-origin fetch in production, in-memory in tests.

**Target document**: the document a confirmation is about (for example a plan), readable in place on the card.
