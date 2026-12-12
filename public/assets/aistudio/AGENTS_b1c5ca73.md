# Agent workflow

## Start here

- Read this file and any `AGENTS.md` in the directory you're changing.
- Check `git status --short` and inspect the relevant code and tests before editing. Preserve existing user changes.
- Trace the behavior from its entry point to the failing boundary before choosing a fix. Keep changes scoped to the root cause.
- For Next.js work under `apps/web`, follow `apps/web/AGENTS.md` and consult the installed Next.js docs under `apps/web/node_modules/next/dist/docs/` for the APIs involved.

## Repository map

- `packages/pii-masking`: client-side privacy masking and sanitization.
- `packages/capture-core`: recording buffers and telemetry normalization.
- `apps/widget`, `apps/extension`: capture clients.
- `apps/api`: ingest, storage, integrations, MCP and AI brief services.
- `apps/web`: dashboard, replay and report UI.
- `e2e`: end-to-end flows; `playwright.config.ts` configures Playwright.

When data crosses package or app boundaries, check both the producer and consumer, including types and existing fixtures.

## Debug and verify

1. Turn the reported behavior into a minimal, deterministic reproduction. Prefer a focused existing test or fixture; do not start with a broad refactor.
2. Run the narrowest relevant check, then add or update a regression test that fails before the fix where practical.
3. After the change, rerun the focused test and relevant typecheck or build. Run `pnpm test:e2e` for user flows that cross app boundaries; use `pnpm check` for broad or release-level verification, not as the default first step.
4. Report the observed cause, files changed, exact checks run and their outcomes. Clearly distinguish verified behavior from assumptions or checks that could not be run.

Useful commands:

| Area | Focused checks |
| --- | --- |
| Privacy masking | `pnpm --filter @tracepin/pii-masking test` and `pnpm --filter @tracepin/pii-masking test:browser` |
| Capture core | `pnpm --filter @tracepin/capture-core test` |
| API | `pnpm --filter @tracepin/api test` |
| TypeScript | `pnpm --filter <workspace-name> typecheck` |
| Browser end-to-end | `pnpm test:e2e` |
| Full verification | `pnpm check` |

Use the workspace's scripts in `package.json` as the source of truth if a command changes.

## Safety and scope

- Never read, print, commit or include `.env` files, `.data/`, credentials, raw recordings or unredacted user telemetry in prompts, logs or test output. Use synthetic fixtures and sanitized excerpts.
- Keep Gemini server-side and opt-in. Do not send raw recordings to external services.
- Do not change generated output under `dist/` or `.next/` by hand. Avoid dependency or lockfile changes unless the task requires them.
- Do not claim a bug is fixed or tests passed without running the relevant check; surface failures and limitations.