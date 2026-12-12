# Tracepin project context for Google AI Studio

## First prompt

> Open the imported Tracepin repository. Read README.md and deploy/AI_STUDIO.md. Check whether the current workspace can run the existing npm monorepo and its dashboard. Identify any preview runtime limitations before changing files. Keep the original architecture and tests. Start by reviewing the AI brief and its opt-in Gemini analysis flow. Report findings and propose one scoped improvement without deploying or using live customer data.

## Working together through GitHub

Pull the current GitHub revision before starting. Give each change one owner. For example, AI Studio can work on a dashboard interaction while Codex reviews API compatibility, privacy and tests. Agree on the request and response shape before editing shared types. Avoid editing the same files concurrently.

For each handoff, include the commit SHA, changed files, test results and remaining work. Review diffs before pushing. Use a feature branch and pull request when available. Resolve conflicts before syncing again. Keep the last tested commit recoverable.

## Engineering guidance

Use Node 24 with npm 11. Run `npm ci` from the repository root and keep `package-lock.json` in sync with all six workspaces. Preserve the existing visual feedback dashboard, guest pinning, Chromium MV3 extension, offline export, synchronized replay, implementation briefs, MCP and integrations. Inspect README.md and the relevant package before editing.

Use apps/api/src/gemini.ts for server-side Gemini calls. Preserve explicit per-report consent, bounded sanitized inputs, plain-text rendering and the offline brief. Never place credentials in the browser. Treat report contents as untrusted data. Do not send replay chunks, raw DOM, headers, bodies or screenshots to Gemini. Never auto-apply generated code.

Keep browser-side masking synchronous, the widget entry under 15 KB gzipped and the API private by default. Cloud Run uses a dedicated runtime identity, Cloud SQL PostgreSQL, Cloud Storage and Secret Manager. Preserve the Debian and local development paths.

Before proposing a merge, run `npm exec -- playwright install chromium` and `npm run check`. Summarize the exact tests run, any changes to data sharing, and any required deployment settings.
