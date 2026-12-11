import { createHmac } from "node:crypto";
import type { Hono } from "hono";
import type { State } from "@tracepin/capture-core";
import type { Store } from "./storage.js";
import { same } from "./ingest.js";

export const providers = ["github", "linear", "jira", "slack"] as const;
export type Provider = (typeof providers)[number];
type Action = { state?: State; comment?: string; pr?: string };
type Issue = { id: string; title: string; description: string; state: State };
type Link = { external: string; provider: Provider };
const env = process.env;
export function configured(p: Provider) {
  const required = {
    github: ["GITHUB_TOKEN", "GITHUB_REPO"],
    linear: [
      "LINEAR_TOKEN",
      "LINEAR_TEAM",
      "LINEAR_OPEN",
      "LINEAR_IN_PROGRESS",
      "LINEAR_RESOLVED",
    ],
    jira: [
      "JIRA_URL",
      "JIRA_EMAIL",
      "JIRA_TOKEN",
      "JIRA_PROJECT",
      "JIRA_OPEN",
      "JIRA_IN_PROGRESS",
      "JIRA_RESOLVED",
    ],
    slack: ["SLACK_TOKEN", "SLACK_CHANNEL"],
  };
  return required[p].every((k) => !!env[k]);
}
async function send(
  provider: Provider,
  issue: Issue,
  external?: string,
  change?: Action,
): Promise<string> {
  if (!configured(provider)) throw Error("Integration is not configured");
  async function call(
    url: string,
    auth: string,
    data: unknown,
    method = "POST",
  ) {
    const response = await fetch(url, {
      method,
      headers: { Authorization: auth, "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw Error("Provider rejected request");
    const result = await response.json().catch(() => ({}));
    if (result.errors || result.ok === false)
      throw Error("Provider rejected operation");
    return result;
  }
  const title = "[" + issue.id + "] " + issue.title;
  const comment = change?.comment ?? change?.pr;
  const key = issue.state.toUpperCase();
  switch (provider) {
    case "github": {
      const url = "https://api.github.com/repos/" + env.GITHUB_REPO + "/issues";
      const auth = "Bearer " + env.GITHUB_TOKEN;
      if (!external)
        return String(
          (await call(url, auth, { title, body: issue.description })).number,
        );
      if (comment)
        await call(url + "/" + external + "/comments", auth, { body: comment });
      else
        await call(
          url + "/" + external,
          auth,
          { state: issue.state === "resolved" ? "closed" : "open" },
          "PATCH",
        );
      break;
    }
    case "linear": {
      const api = (query: string, variables: unknown) =>
        call("https://api.linear.app/graphql", env.LINEAR_TOKEN!, {
          query,
          variables,
        });
      const stateId = env["LINEAR_" + key];
      if (!external)
        return (
          await api(
            "mutation($input:IssueCreateInput!){issueCreate(input:$input){issue{id}}}",
            {
              input: {
                title,
                teamId: env.LINEAR_TEAM,
                description: issue.description,
                stateId,
              },
            },
          )
        ).data.issueCreate.issue.id;
      if (comment)
        await api(
          "mutation($input:CommentCreateInput!){commentCreate(input:$input){success}}",
          { input: { issueId: external, body: comment } },
        );
      else
        await api(
          "mutation($id:String!,$input:IssueUpdateInput!){issueUpdate(id:$id,input:$input){success}}",
          { id: external, input: { stateId } },
        );
      break;
    }
    case "jira": {
      const url = env.JIRA_URL + "/rest/api/3/issue";
      const auth =
        "Basic " +
        Buffer.from(env.JIRA_EMAIL + ":" + env.JIRA_TOKEN).toString("base64");
      const doc = (text: string) => ({
        type: "doc",
        version: 1,
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      });
      if (!external)
        return (
          await call(url, auth, {
            fields: {
              project: { key: env.JIRA_PROJECT },
              summary: title,
              description: doc(issue.description || title),
              issuetype: { name: "Bug" },
            },
          })
        ).key;
      if (comment)
        await call(url + "/" + external + "/comment", auth, {
          body: doc(comment),
        });
      else
        await call(url + "/" + external + "/transitions", auth, {
          transition: { id: env["JIRA_" + key] },
        });
      break;
    }
    case "slack": {
      const result = await call(
        "https://slack.com/api/chat.postMessage",
        "Bearer " + env.SLACK_TOKEN,
        {
          channel: env.SLACK_CHANNEL,
          thread_ts: external,
          text: comment ?? title + " · " + issue.state,
          mrkdwn: false,
          unfurl_links: false,
        },
      );
      return external ?? result.ts;
    }
  }
  return external;
}
export function integrations(app: Hono, store: Store) {
  const links = (id: string) =>
    store.sql<Link>("SELECT * FROM links WHERE issue=$1", [id]);
  async function sync(id: string, provider: Provider) {
    const issue = await store.report(id);
    if (!issue) throw Error("Missing issue");
    const existing = (await links(id)).find((l) => l.provider === provider);
    const ref = await send(provider, issue, existing?.external);
    if (!ref || ref === "undefined") throw Error("No issue id");
    await store.sql(
      "INSERT INTO links(provider,external,issue) VALUES($1,$2,$3) ON CONFLICT DO NOTHING",
      [provider, ref, id],
    );
    return ref;
  }
  async function change(id: string, action: Action, source?: Provider) {
    const issue = await store.change(id, action);
    if (!issue) return;
    const failed: Provider[] = [];
    await Promise.all(
      (await links(id))
        .filter((l) => l.provider !== source)
        .map(async (l) => {
          try {
            await send(l.provider, issue, l.external, action);
          } catch {
            failed.push(l.provider);
          }
        }),
    );
    return { id, state: issue.state, syncFailures: failed };
  }
  app.post("/hooks/:provider", async (c) => {
    const provider = c.req.param("provider") as Provider;
    if (!providers.includes(provider)) return c.notFound();
    const secret = env[provider.toUpperCase() + "_WEBHOOK_SECRET"];
    const raw = await c.req.text();
    if (!secret) return c.notFound();
    const mac = (s: string) =>
      createHmac("sha256", secret).update(s).digest("hex");
    const header = (key: string) => c.req.header(key) ?? "";
    const stamp = header("x-slack-request-timestamp");
    const verified =
      provider === "github"
        ? same(header("x-hub-signature-256"), "sha256=" + mac(raw))
        : provider === "linear"
          ? same(header("linear-signature"), mac(raw))
          : provider === "slack"
            ? Math.abs(Date.now() / 1000 - Number(stamp)) < 300 &&
              same(
                header("x-slack-signature"),
                "v0=" + mac("v0:" + stamp + ":" + raw),
              )
            : same(header("x-tracepin-secret"), secret);
    if (!verified) return c.json({ error: "Invalid webhook signature" }, 401);
    const body = JSON.parse(raw);
    if (provider === "slack" && body.challenge)
      return c.json({ challenge: body.challenge });
    let ref: string | undefined, state: State | undefined;
    if (
      provider === "github" &&
      body.repository?.full_name === env.GITHUB_REPO
    ) {
      ref = String(body.issue?.number);
      if (["closed", "reopened"].includes(body.action))
        state = body.action === "closed" ? "resolved" : "open";
    }
    if (provider === "linear") {
      ref = body.data?.id;
      state = (["open", "in_progress", "resolved"] as const).find(
        (s) =>
          env["LINEAR_" + s.toUpperCase()] &&
          env["LINEAR_" + s.toUpperCase()] === body.data?.stateId,
      );
    }
    if (provider === "jira") {
      ref = body.issue?.key;
      const category = body.issue?.fields?.status?.statusCategory?.key;
      if (category)
        state =
          category === "done"
            ? "resolved"
            : category === "indeterminate"
              ? "in_progress"
              : "open";
    }
    if (
      provider === "slack" &&
      !body.event?.bot_id &&
      body.event?.channel === env.SLACK_CHANNEL
    ) {
      ref = body.event?.thread_ts;
      const text = body.event?.text?.trim().toLowerCase();
      if (["open", "in_progress", "resolved"].includes(text)) state = text;
    }
    if (ref && state) {
      const [match] = await store.sql<{ issue: string; state: State }>(
        "SELECT issue,state FROM links JOIN reports ON issue=id WHERE provider=$1 AND external=$2",
        [provider, ref],
      );
      if (match && match.state !== state)
        await change(match.issue, { state }, provider);
    }
    return c.json({ ok: true });
  });
  return { sync, change, links };
}
export type Integrations = ReturnType<typeof integrations>;
