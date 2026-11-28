# Delivery rules

- One branch per change, PR to `rc`, green checks, merge **without squash** (merge commit). `main` = stable, `rc` = prerelease.
- Read `CONSTRAINTS.md` before writing code; never lower it to make a change pass.
- Conventional Commits drive semantic-release (`feat` minor, `fix` patch, `!` major). Each release publishes `@branchbrace/paperclip-questions` to GitHub Packages; `rc` versions are also tagged `latest`.
- If GitHub Actions cannot run, merge on local evidence only: paste the output of `pnpm typecheck && pnpm test && pnpm build` in the PR.
- No CI artifacts (no Playwright reports, traces or screenshots).
- Tests run in node, without a DOM: put behaviour in framework-free modules and test them through their interface. React components only render.
- Use the vocabulary of `GLOSSARY.md`; add a term there when you name a new concept.
- Public repository: no personal data, instance URLs, internal agent names, absolute paths or secrets in code, commits or issues.
