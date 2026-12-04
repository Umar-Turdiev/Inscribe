#!/usr/bin/env bash
# One-time Google Cloud setup for the retrieval function. Safe to re-run: each step skips or
# repeats harmlessly what already exists. See README.md › Deploying for what each step is for.
#
#   PROJECT_ID=my-project REGION=us-west1 deploy/setup.sh
#
# Needs gcloud logged in with rights to manage the project, and the project added to Firebase
# (for Auth and the Firestore rules deploy).
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PROJECT_ID:?Set PROJECT_ID}"
: "${REGION:?Set REGION, for example us-west1}"
BUCKET="${BUCKET:-$PROJECT_ID-retrieval}"
SECRET="${SECRET:-gemini-api-key}"
SA_NAME="${SA_NAME:-retrieval-fn}"
SA="$SA_NAME@$PROJECT_ID.iam.gserviceaccount.com"

g() { gcloud --project="$PROJECT_ID" "$@"; }

# A call to the Cloud Storage JSON API with the gcloud login. Used for the bucket writes because
# `gcloud storage` 508 crashes or hangs in its parallel workers ('Lock' object has no attribute
# 'is_fork_ctx') and can still exit 0, which would let a failed step pass unnoticed.
storage_api() {
  curl -sS --fail-with-body -H "Authorization: Bearer $(gcloud auth print-access-token)" \
    -H 'Content-Type: application/json' "$@"
}

# A new service account can take a few seconds to become visible to IAM.
retry() {
  for attempt in 1 2 3 4 5; do
    "$@" && return 0
    echo "  retrying in 5 s ($attempt/5)"
    sleep 5
  done
  return 1
}

echo "1/8 Enabling APIs"
g services enable cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com firestore.googleapis.com storage.googleapis.com \
  secretmanager.googleapis.com identitytoolkit.googleapis.com iam.googleapis.com

echo "2/8 Firestore database"
if ! g firestore databases describe --database='(default)' >/dev/null 2>&1; then
  g firestore databases create --location="$REGION"
fi

echo "3/8 Expiry of session sources (Firestore TTL on expiresAt)"
TTL_STATE="$(g firestore fields ttls list --collection-group=sources --format='value(ttlConfig.state)' 2>/dev/null | head -1)"
if [ "$TTL_STATE" = "ACTIVE" ] || [ "$TTL_STATE" = "CREATING" ]; then
  echo "  already $TTL_STATE"
else
  # Takes several minutes on Google's side, and nothing below needs it finished.
  g firestore fields ttls update expiresAt --collection-group=sources --enable-ttl --async
fi

echo "4/8 Snapshot bucket, with session snapshots deleted after 2 days"
if ! g storage buckets describe "gs://$BUCKET" >/dev/null 2>&1; then
  storage_api -X POST "https://storage.googleapis.com/storage/v1/b?project=$PROJECT_ID" \
    -d "{\"name\":\"$BUCKET\",\"location\":\"$REGION\",\"iamConfiguration\":{\"uniformBucketLevelAccess\":{\"enabled\":true}}}" \
    >/dev/null
fi
storage_api -X PATCH "https://storage.googleapis.com/storage/v1/b/$BUCKET?fields=lifecycle" \
  --data @deploy/lifecycle.json >/dev/null

echo "5/8 Gemini API key in Secret Manager"
if ! g secrets describe "$SECRET" >/dev/null 2>&1; then
  g secrets create "$SECRET" --replication-policy=automatic
fi
# gcloud warns that the filter key is missing while the secret has no versions; that is expected.
if [ -z "$(g secrets versions list "$SECRET" --filter=state:ENABLED --format='value(name)' --limit=1 2>/dev/null)" ]; then
  # Read from the terminal straight into gcloud; the key is never echoed or written to disk.
  read -rsp "  Gemini API key (input hidden): " GEMINI_KEY
  echo
  printf '%s' "$GEMINI_KEY" | g secrets versions add "$SECRET" --data-file=-
  unset GEMINI_KEY
fi

echo "6/8 Service account $SA"
if ! g iam service-accounts describe "$SA" >/dev/null 2>&1; then
  g iam service-accounts create "$SA_NAME" --display-name="Inscribe retrieval function"
fi
retry g projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:$SA" \
  --role=roles/datastore.user --condition=None >/dev/null
retry g storage buckets add-iam-policy-binding "gs://$BUCKET" --member="serviceAccount:$SA" \
  --role=roles/storage.objectAdmin >/dev/null
retry g secrets add-iam-policy-binding "$SECRET" --member="serviceAccount:$SA" \
  --role=roles/secretmanager.secretAccessor >/dev/null

echo "7/8 Firestore rules: no direct client access to retrieval data"
if ! npx -y firebase-tools@15 projects:list >/dev/null 2>&1; then
  echo "  The Firebase CLI login has expired. Run: npx firebase-tools@15 login --reauth" >&2
  echo "  then run this script again; the steps already done finish in seconds." >&2
  exit 1
fi
npx -y firebase-tools@15 deploy --only firestore:rules --project "$PROJECT_ID"

echo "8/8 Anonymous sign-in"
echo "  Enable it once in the Firebase console: Authentication › Sign-in method › Anonymous."
echo
echo "Setup done. Next: PROJECT_ID=$PROJECT_ID REGION=$REGION deploy/deploy.sh"
