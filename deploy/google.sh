#!/bin/bash
# Run from a clean clone in Cloud Shell with a dedicated billing-enabled project.
set -euo pipefail
set +x
cd "$(dirname "$0")/.."
project=${GOOGLE_CLOUD_PROJECT:?Select a dedicated Google Cloud project first}
region=${REGION:-us-central1}
[[ $project =~ ^[a-z][a-z0-9-]{4,28}[a-z0-9]$ && $region =~ ^[a-z0-9-]+$ ]] || exit 1
[[ ${CREATE_BILLABLE_RESOURCES:-} == yes ]] || { echo 'Review deploy/README.md before enabling billable resources.'; exit 1; }
export CLOUDSDK_CORE_PROJECT="$project" CLOUDSDK_CORE_DISABLE_PROMPTS=1
umask 077
stage=$(mktemp -d)
git archive HEAD | tar xf - -C "$stage"
account=tracepin@$project.iam.gserviceaccount.com
bucket=gs://$project-tracepin-replay
image=$region-docker.pkg.dev/$project/tracepin/app:$(git rev-parse --short=12 HEAD)
gcloud services enable run.googleapis.com sqladmin.googleapis.com storage.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com secretmanager.googleapis.com iam.googleapis.com generativelanguage.googleapis.com
if gcloud run services describe tracepin --region="$region" >/dev/null 2>&1; then echo 'An existing service was found. Use the update instructions.'; exit 1; fi
gcloud artifacts repositories describe tracepin --location="$region" >/dev/null 2>&1 ||
 gcloud artifacts repositories create tracepin --repository-format=docker --location="$region"
gcloud builds submit "$stage" --tag="$image" --timeout=1200s
gcloud iam service-accounts describe "$account" >/dev/null 2>&1 ||
 gcloud iam service-accounts create tracepin
gcloud projects add-iam-policy-binding "$project" --member="serviceAccount:$account" --role=roles/cloudsql.client --condition=None >/dev/null
gcloud storage buckets describe "$bucket" >/dev/null 2>&1 ||
 gcloud storage buckets create "$bucket" --location="$region" --uniform-bucket-level-access --public-access-prevention
gcloud storage buckets add-iam-policy-binding "$bucket" --member="serviceAccount:$account" --role=roles/storage.objectUser >/dev/null
gcloud sql instances describe tracepin >/dev/null 2>&1 ||
 gcloud sql instances create tracepin --database-version=POSTGRES_16 --edition=ENTERPRISE --tier=db-custom-1-3840 --region="$region" --backup-start-time=03:00 --enable-point-in-time-recovery --storage-auto-increase
connection=$(gcloud sql instances describe tracepin --format='value(connectionName)')
gcloud sql databases describe tracepin --instance=tracepin >/dev/null 2>&1 ||
 gcloud sql databases create tracepin --instance=tracepin
grant_secret(){
 gcloud secrets add-iam-policy-binding "$1" --role=roles/secretmanager.secretAccessor --member="serviceAccount:$account" >/dev/null
}
if ! gcloud secrets describe tracepin-db >/dev/null 2>&1; then
 password=$(openssl rand -hex 32)
 gcloud sql users create tracepin --instance=tracepin --password="$password"
 printf 'postgresql://tracepin:%s@localhost/tracepin?host=/cloudsql/%s' "$password" "$connection" | gcloud secrets create tracepin-db --data-file=-
 unset password
fi
grant_secret tracepin-db
for name in api read ingest; do
 if ! gcloud secrets describe "tracepin-$name" >/dev/null 2>&1; then
   printf %s "$(openssl rand -hex 32)" | gcloud secrets create "tracepin-$name" --data-file=-
 fi
 grant_secret "tracepin-$name"
done
secrets=DATABASE_URL=tracepin-db:latest,API_KEY=tracepin-api:latest,READONLY_KEY=tracepin-read:latest,INGEST_SECRET=tracepin-ingest:latest
if ! gcloud secrets describe tracepin-gemini >/dev/null 2>&1; then
 read -rsp 'Optional Gemini API key from AI Studio (Enter to skip): ' key || key=''
 echo
 if [[ -n $key ]]; then printf %s "$key" | gcloud secrets create tracepin-gemini --data-file=-; fi
 unset key
fi
if gcloud secrets describe tracepin-gemini >/dev/null 2>&1; then
 grant_secret tracepin-gemini
 secrets+=,GEMINI_API_KEY=tracepin-gemini:latest
fi
gcloud run deploy tracepin --region="$region" --image="$image" --service-account="$account" \
 --no-allow-unauthenticated --execution-environment=gen2 --memory=2Gi --cpu=1 --max-instances=3 \
 --add-cloudsql-instances="$connection" --set-secrets="$secrets" \
 --set-env-vars=TRACEPIN_ACCESS=cloud-run-iam,ALLOWED_ORIGINS=http://localhost:8080 \
 --add-volume="name=recordings,type=cloud-storage,bucket=${bucket#gs://},mount-options=uid=1000;gid=1000;implicit-dirs" \
 --add-volume-mount=volume=recordings,mount-path=/tmp/tracepin/objects
url=$(gcloud run services describe tracepin --region="$region" --format='value(status.url)')
status=$(curl -sS -o /dev/null -w '%{http_code}' "$url/api/reports")
[[ $status == 403 || $status == 401 ]] || { echo "Unexpected anonymous response $status. Check IAM."; exit 1; }
printf 'header = "Authorization: Bearer %s"\n' "$(gcloud auth print-identity-token)" | curl -fsS --config - -o /dev/null "$url/api/reports"
echo "Private API verified. Run: gcloud run services proxy tracepin --region=$region --port=8080"
