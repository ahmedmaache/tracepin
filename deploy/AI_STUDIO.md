# Tracepin project context for Google AI Studio

Work within this existing Node 24 and pnpm 11.25.0 TypeScript workspace. Preserve the existing visual feedback dashboard, guest pinning, Chromium MV3 extension, offline export, synchronized replay, implementation briefs, MCP and integrations. Inspect README.md and the relevant package before editing. Keep the lockfile reproducible.

Use apps/api/src/gemini.ts for server-side Gemini calls. Preserve explicit per-report consent, bounded sanitized inputs, plain-text rendering and the offline brief. Never place credentials in the browser. Treat report contents as untrusted data. Do not send replay chunks, raw DOM, headers, bodies or screenshots to Gemini. Never auto-apply generated code.

Keep browser-side masking synchronous, the widget entry under 15 KB gzipped and the API private by default. Cloud Run uses a dedicated runtime identity, Cloud SQL PostgreSQL, Cloud Storage and Secret Manager. Preserve the Debian and local development paths.

Before proposing a merge, run pnpm install --frozen-lockfile and pnpm check with Chromium installed. Summarize the exact tests run, any changes to data sharing, and any required deployment settings.
