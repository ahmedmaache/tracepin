# Tracepin

Tracepin is a single-workspace visual bug tracker. Pin an element or rewind a session, review the recording alongside the logs, and give a coding agent an implementation brief and a Playwright draft.

## Run locally

Use Node 24 with npm 11. Run workspace commands from the repository root.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. **TP-128** includes a real recording of the demo storefront and simulated diagnostics. The other examples demonstrate triage without playback. Click a timeline row to inspect its payload and seek to the corresponding frame. Choose **AI brief** for reproduction steps, element context, stack, HAR and a regression draft. **New report** lets you pin a dashboard element. The overflow menu opens discussion, pull requests and issue sync. Drag issues between columns on the **Board** or choose a status directly.

For production builds run `npm run build` followed by `npm start`. The launcher runs Next.js on port 3000 and Hono on 3100. Copy `.env.example` to `.env` for overrides. Local data lives under `.data/`. The launcher generates independent random write, read-only and ingest keys in `.data/local.env` with mode 0600. Keep that file private.

## Guest widget

Add the exact site origin to `ALLOWED_ORIGINS` and the project slug to `PROJECTS`. Both take comma-separated values. Place this script on a page you control after obtaining recording consent.

```html
<script
  defer
  src="http://localhost:3100/widget.js"
  data-project="demo"
></script>
```

The build checks the entry script against a 15,000-byte gzip limit. The heavier `recorder.js` bundle loads separately. Set `data-record="false"` for lightweight visual pinning and element context alone. The web app also proxies `/widget.js`. A site's CSP must allow the script and API origin. Use HTTPS outside local development.

## Chromium extension

1. Build the project or unpack the extension archive. In `chrome://extensions`, enable developer mode and choose **Load unpacked**. Select `apps/extension/dist` or the extracted folder containing `manifest.json`.
2. Open a normal web page, click Tracepin and choose **Start instant replay**. Click the affected element. Reopen the popup to add a masked screenshot, send a report, or export HTML. The default API is `http://localhost:3100`. Change the URL and project under **Project settings** if needed.
3. **Stop and discard** releases the session. Start again after full navigation. The buffer is scoped to one document. It retains up to 120 seconds and 5,000 diagnostic entries per source. Playback begins at the first complete checkpoint within the window.

The extension uses the debugger for console, exception, network and screenshot events. It switches to an injected page probe when attachment fails. Reduced-mode screenshots show masked layout boxes. The exported HTML includes the player and a JSON index in `#ai-manifest` with pointers into `#capture`. External media and fonts can be missing offline.

## Privacy boundary

`packages/pii-masking` runs synchronously in the browser. The recorder masks rrweb inputs and marked text, then sweeps attributes, input events and URLs before buffering. Structured data goes through sensitive-key, IP and header rules, cycle detection and a ten-level depth cap. Text scanning covers common credentials, identifiers, encoded substrings, stack messages and Luhn-checked payment cards.

- Mark names and other arbitrary private text with `.rr-mask`, `data-private` or `data-pii`. Use `.rr-block` for sensitive regions such as identity uploads. Inputs, editable text and selected attributes are masked automatically.
- Debugger screenshots cover text runs, controls, media and sensitive regions before storage. Changing layouts use a schematic fallback. Test your own pages before collecting live feedback. Unmarked free text, custom controls, CSS-generated content and unusual rendering can require additional protection.
- Network entries retain timing, URL, status and available sanitized response headers. The recorder inspects GraphQL JSON locally and retains sanitized errors. It avoids recording complete response bodies, request bodies, WebSocket frames and SSE payloads. Silent-failure heuristics include prolonged busy indicators and HTTP failures without corresponding console errors or exceptions.
- The application does not persist client IP metadata. IP-based hosts become `redacted.invalid`. Configure reverse proxy and infrastructure logs separately. Ingest expects clients to mask telemetry before upload. Treat report content as untrusted. No automatic scanner guarantees complete de-identification or regulatory compliance.

## Storage and build integration

Local development uses embedded PostgreSQL via PGlite and filesystem object storage. Set `DATABASE_URL` for PostgreSQL and `S3_BUCKET`, `AWS_REGION` and AWS SDK credentials for S3. `S3_ENDPOINT` selects a compatible path-style endpoint. Keep the bucket private. Use `SEED_DEMO=false` for real projects. Tables are created at startup. The object store holds content-addressed, gzipped rrweb chunks and extracted stylesheets. Duplicate fingerprints update the latest recording, increment the occurrence count and reopen resolved issues while retaining comments and links.

`POST /v1/token` issues a project- and origin-bound HMAC token valid for 60 seconds. `POST /v1/ingest` accepts a Bearer token and `application/gzip` JSON capture. The compressed and expanded limits are 16 and 48 MiB. Guest signing is intentionally accessible to guests. Configure quotas and rate limiting before public deployment.

Upload a source map from CI before recording the corresponding release.

```sh
curl --fail -X POST "$API_BASE_URL/v1/maps/$PROJECT/$DEBUG_ID" \
  -H "Authorization: Bearer $API_KEY" \
  -H "Content-Type: application/json" \
  --data-binary @dist/app.js.map
```

Use the same Debug ID in `data-debug-id` on the widget script or `<meta name="tracepin-debug-id" content="BUILD_ID">` for the extension. The API accepts one map per project and Debug ID, drops embedded source contents and resolves frames on ingest. Review generated drafts, replace fixture values and add application-specific assertions before committing them to CI.

## MCP and unlisted reports

Point a Streamable HTTP client at `http://127.0.0.1:3100/mcp` with `Authorization: Bearer <API_KEY>`. Use `READONLY_KEY` or `/mcp/readonly` for read-only clients. The transport accepts stateless POST requests and returns JSON.

| Tool                             | Inputs                                                      |
| -------------------------------- | ----------------------------------------------------------- |
| `list_reports`, `search_reports` | Optional `project`, `status`, `route`, `errorType`, `query` |
| `fetch_bug_telemetry`            | `issue_id`                                                  |
| `update_issue_status`            | `id`, `state` as `open`, `in_progress` or `resolved`        |
| `post_comment`                   | `id`, `body`                                                |
| `link_pull_request`              | `id`, `pr_url`                                              |

OAuth uses an external OAuth 2.1 authorization server. Set `OAUTH_ISSUER`, `OAUTH_JWKS_URL` and the canonical `API_BASE_URL`. Use authorization code with PKCE at the provider. Protected resource metadata lives under `/.well-known/oauth-protected-resource/mcp` and its `/readonly` variant. The API verifies signed JWTs, issuer, exact endpoint audience, expiry, subject and `reports:read`. Writes also require `reports:write`.

Choose **Share → Create share link**. The web route `/share/<token>` works without a workspace login. Append `.md` or `.json` for the agent brief. The API's unsuffixed route returns recording data. Holders can see future updates and comments. Only the token hash is stored. **Revoke all links** invalidates existing links to the issue. A local or owner-only preview still requires network access to that host.

## Integrations

Configure the API environment and select **Report details → Integrations → Sync** to create a linked issue or Slack thread. Status changes, comments and PR links propagate to linked providers. Inbound webhooks update status. Sync is best effort.

| Provider and endpoint         | Environment settings                                                                                                            | Inbound behavior                                                                                                                                           |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GitHub Issues `/hooks/github` | `GITHUB_TOKEN`, `GITHUB_REPO` as `owner/repo`, `GITHUB_WEBHOOK_SECRET`                                                          | Signed issue close and reopen events. In-progress issues map to open in GitHub.                                                                            |
| Linear `/hooks/linear`        | `LINEAR_TOKEN`, `LINEAR_TEAM`, `LINEAR_OPEN`, `LINEAR_IN_PROGRESS`, `LINEAR_RESOLVED`, `LINEAR_WEBHOOK_SECRET`                  | Signed issue events using workflow state IDs                                                                                                               |
| Jira `/hooks/jira`            | `JIRA_URL`, `JIRA_EMAIL`, `JIRA_TOKEN`, `JIRA_PROJECT`, `JIRA_OPEN`, `JIRA_IN_PROGRESS`, `JIRA_RESOLVED`, `JIRA_WEBHOOK_SECRET` | Use transition IDs for outbound updates. Configure an automation rule or relay with `X-Tracepin-Secret` and the issue status category for inbound updates. |
| Slack `/hooks/slack`          | `SLACK_TOKEN`, `SLACK_CHANNEL`, `SLACK_WEBHOOK_SECRET` as the signing secret                                                    | Signed thread replies containing `open`, `in_progress` or `resolved`                                                                                       |

Before publishing, set `DASHBOARD_PASSWORD` for the web API proxy's Basic authentication (username `owner`), serve over HTTPS and protect the owner interface. Preserve access to the intended share and widget routes. Configure provider credentials, secret rotation, retention and abuse controls for the deployment. Multi-tenant membership, billing and durable webhook retries are outside this MVP.

## Verification

```sh
npm exec -- playwright install chromium
npm run check
```

On Linux, add `--with-deps` before `chromium` to install missing system libraries. If Node runs out of memory while starting the embedded test databases, try setting `NODE_OPTIONS` to `--v8-pool-size=1 --max-semi-space-size=4` for the check only.

The check builds and type-checks all six workspaces, runs the Next.js proxy tests and Vitest unit, fuzz and real-browser tests, and starts an isolated API, dashboard and deterministic fixture on ports 3210, 3200 and 3215 for Playwright. Tests use Playwright's full Chromium for the unpacked extension. The test server disables live Gemini calls. Provider tests use mocked responses and a local OAuth signing fixture. The GitHub Actions workflow runs the same checks.

The demo uses a [sofa photo from Unsplash](https://images.unsplash.com/photo-1567016432779-094069958ea5?w=750&q=85&fit=crop). To regenerate the sample recording after building the widget, run `node seeds/record.mjs` from `apps/api`.

## Google AI Studio and deployment

[Set up Gemini, Google Cloud Run or a private Debian installation](deploy/README.md). Gemini is optional. The AI brief works locally without a key. With a key configured, choose **AI brief → Analyze with Gemini** to send a limited summary for a suggested diagnosis.
