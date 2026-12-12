# Tracepin · resume here

GitHub `ahmedmaache/tracepin` main is canonical. Check `git status -sb` and recent commits before editing. Read only task-relevant files and applicable AGENTS.md. Keep this handoff short and update it when status changes.

**Next** — Check [PR #2](https://github.com/ahmedmaache/tracepin/pull/2) and pending Studio changes before syncing. Pull main before editing. Coordinate through GitHub issues and PRs. See deploy/AI_STUDIO.md. Verify the npm Docker build and owner login before deploying.

**Status** — All five MVP phases built for one workspace. Studio links to main. TP-128, the local brief and the opt-in control rendered in the preview. On `e1b2404`, `npm run check` built and type-checked all six workspaces and passed 122 tests on Windows with simulated providers and the README memory settings. Live Gemini, Cloud Run and VPS installation remain unverified. Billing and multi-tenant access remain future work.

**Map** — packages/pii-masking and capture-core sanitize before upload and record rrweb. apps/widget and extension capture feedback. apps/api handles Hono, storage, MCP, integrations and gemini.ts. apps/web/src/dashboard.tsx renders the Next.js AI brief. Keep Gemini server-only and opt-in. Never send raw recordings.

**Run** — Node 24 and npm 11. Run `npm ci`, then `npm run dev` on localhost:3000. For full verification run `npm exec -- playwright install chromium` then `npm run check`. Linux CI adds `--with-deps` before `chromium`.

**Deploy** — See deploy/README.md only when needed. Google Cloud is preferred. Keep Cloud Run private. Provisioning costs money. Use fresh secrets in Secret Manager or ignored .env. Local demo data regenerates.
