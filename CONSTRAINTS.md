# Quality contract

Read before writing code. It never goes down to let a change pass: fix the code, or declare a dated exception below.

## Floor

- No new suppression comment (`eslint-disable`, `@ts-ignore`, `@ts-expect-error`, `nosemgrep`...) without a declared exception.
- No test deleted or marked skip / only.
- No stub left in production code (`TODO`, not-implemented throws).
- No secret in the repository or its history.

## Thresholds

| Dimension | Threshold | Command | Runs in |
|---|---|---|---|
| Types | 0 error | `pnpm typecheck` | CI |
| Tests | all green, count never decreases | `pnpm test` | CI |
| Build | succeeds | `pnpm build` | CI |
| Code security | 0 ERROR finding | `semgrep scan --config p/default --error` | CI |

## Measures without threshold

| Measure | Today | Direction |
|---|---|---|
| Tests | 86 | must not decrease |
| `src/ui/index.tsx` lines | 1017 | should decrease |

## Exceptions

| ID | Rule | Path | Reason | Owner | Due (YYYY-MM-DD) |
|---|---|---|---|---|---|
| MON-1075-01 | No test deleted | `tests/questions.spec.ts` ("extraits") | `cardExcerpt()` was dead code (computed, never rendered) removed in the same commit (fcb0168); the deleted test covered only that dead function, with no surviving behaviour left to assert | general-lead-dev | 2026-11-29 |
