# Tracepin · resume here

GitHub `ahmedmaache/tracepin` main is canonical. Check `git status -sb` and recent commits before editing. Read only task-relevant files and applicable AGENTS.md. Keep this handoff short and update it when status changes.

**Next** — Confirm Google AI Studio Build imported this repo and Settings → GitHub links it. Pull before editing. If unlinked, use + → Import from GitHub in [Build](https://aistudio.google.com/apps). See deploy/AI_STUDIO.md for the first prompt. Coordinate through GitHub commits. Suggested first task: verify the existing dashboard preview and opt-in Gemini flow in Studio. Preserve the monorepo.

**Status at e5b766b** — All five MVP phases built. Single workspace. 120 tests passed locally with simulated providers. Docker startup and owner authentication tested. Live Gemini, AI Studio sync, Google Cloud deployment and VPS installation unverified. No public deployment confirmed. Billing and multi-tenant access remain future work.

**Map** — packages/pii-masking and capture-core sanitize before upload and record rrweb. apps/widget and extension capture feedback. apps/api handles Hono, storage, MCP, integrations and gemini.ts. apps/web/src/dashboard.tsx renders the Next.js AI brief. Keep Gemini server-only and opt-in. Never send raw recordings.

**Run** — Node 24, pnpm 11.25.0. Run `pnpm install --frozen-lockfile`, then `pnpm dev` on localhost:3000. For full verification run `pnpm --filter @tracepin/pii-masking exec playwright install --with-deps chromium` then `pnpm check`.

**Deploy** — See deploy/README.md only when needed. Google Cloud is preferred. Keep Cloud Run private. Provisioning costs money. Use fresh secrets in Secret Manager or ignored .env. Local demo data regenerates.
