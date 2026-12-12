# Deploy Tracepin

This is a private, single-workspace installation. Use one target. Cloud Run and Debian do not synchronize their data.

## Google AI Studio

Keep GitHub as the source of truth. The [AI Studio key page](https://aistudio.google.com/apikey) lets you create a Gemini API key for your Google Cloud project. Restrict it to the Generative Language API, set quotas, and review the data terms before using real reports. Put it in the server's GEMINI_API_KEY secret. For local development use the ignored root .env file and restart the launcher. Never put credentials in chat, the extension, the widget, a browser variable or a build prompt.

In **AI brief**, **Analyze with Gemini** makes a single request. Tracepin sends the masked title, viewport dimensions and at most 20 selected event summaries. Free text can still contain sensitive business information. Network events contribute only their kind and status. The response is advisory plain text. It cannot update reports or execute code. Without the key the local implementation brief stays available. To choose a model available in your project, set GEMINI_MODEL to its bare model ID.

### Connect the existing repository

1. Open [Google AI Studio Build](https://aistudio.google.com/apps). In the prompt box choose **+ → Import from GitHub**. Authorize GitHub for **ahmedmaache/tracepin** and select [the existing repository](https://github.com/ahmedmaache/tracepin) and its main branch.
2. Use the [first prompt and project instructions](AI_STUDIO.md). Keep credentials out of the prompt.
3. Open **Settings → GitHub** and verify the linked repository. If the import is unlinked, link the existing repository. Pull before editing and push completed work for review. The Gemini API key only enables report analysis.

[Google's GitHub sync instructions](https://ai.google.dev/gemini-api/docs/aistudio-build-mode#github-integration) explain how to review conflicts. Sync is explicit. AI Studio and Codex do not share a live editor.

## Private Google Cloud deployment

Use a **new, dedicated billing-enabled project**. The provisioning script creates paid resources including an always-on PostgreSQL instance with backups, object storage, container builds and image storage. Cloud Run scales down when idle. Logs go to Cloud Logging. Gemini usage may incur charges. Set a budget alert first. The default region is us-central1. Choose the region before the first deployment.

Use [Cloud Shell](https://shell.cloud.google.com/) with permission to enable APIs, create the resources, manage IAM and invoke the service. The Cloud Build service account needs build and Artifact Registry upload rights. Run from the repository root.

```bash
export GOOGLE_CLOUD_PROJECT="$(gcloud config get-value project)"
echo "$GOOGLE_CLOUD_PROJECT"
CREATE_BILLABLE_RESOURCES=yes bash deploy/google.sh
```

Enter the optional AI Studio key at the hidden terminal prompt. Secret Manager stores it and the generated application and database credentials. The runtime service account receives Cloud SQL client, bucket object access and access to individual secrets. The container connects to PostgreSQL through the Cloud SQL socket and mounts a private Cloud Storage bucket for compressed objects. Only committed source is built.

After verification, run the proxy on your own computer with gcloud authenticated to the same project.

```bash
gcloud run services proxy tracepin --region=us-central1 --port=8080
```

Open http://localhost:8080. Keep the proxy on loopback. Every Cloud Run invoker has owner access. **Never grant public invocation** with TRACEPIN_ACCESS=cloud-run-iam. The private service also restricts guest shares and widgets. The internal MCP endpoint stays on loopback. A public multi-user product needs separate identity, authorization and abuse controls before opening these routes.

### Updates

From a clean reviewed checkout in the same project, use the original region and update only the image.

```bash
region=us-central1
image="$region-docker.pkg.dev/$GOOGLE_CLOUD_PROJECT/tracepin/app:$(git rev-parse --short=12 HEAD)"
stage=$(mktemp -d)
git archive HEAD | tar -xf - -C "$stage"
gcloud builds submit "$stage" --tag="$image" --timeout=1200s &&
gcloud run services update tracepin --region="$region" --image="$image"
```

Use Cloud Run revisions for rollback. Back up both the SQL instance and the object bucket before changing schema or deleting resources. Failed provisioning may leave billable resources. Check the project in Cloud Console even after a failed run. Removing Cloud Run alone leaves the database and storage billed.

## Private Debian 12 alternative

Run `bash deploy/debian.sh` as root on a fresh Debian 12 amd64 or arm64 VPS with systemd, sufficient memory to build Next.js and unused ports 3000 and 3100. It installs dependencies, builds the pinned source as a dedicated user, and starts a loopback-only service. It leaves SSH and firewall settings unchanged. It uses local PGlite and filesystem storage. Protect and back up /var/lib/tracepin/data while the service is stopped, plus /etc/tracepin.env. Add GEMINI_API_KEY to the latter with a private editor and restart tracepin if desired.

Use SSH local forwarding from your computer, replacing HOST with your server address.

```bash
ssh -N -L 3000:127.0.0.1:3000 root@HOST
```

Open http://localhost:3000. Use owner and the generated DASHBOARD_PASSWORD stored in /etc/tracepin.env. Check startup with `journalctl -u tracepin.service`. Do not paste credentials into support logs.
