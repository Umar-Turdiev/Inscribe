#!/usr/bin/env bash
# Runs the tests, then deploys the function. Cloud Build compiles the TypeScript through the
# gcp-build script, so nothing needs building locally.
#
#   PROJECT_ID=my-project REGION=us-west1 CORS_ORIGINS=https://app.example deploy/deploy.sh
#
# Run deploy/setup.sh once first. SKIP_TESTS=1 skips the test run.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PROJECT_ID:?Set PROJECT_ID}"
: "${REGION:?Set REGION}"
BUCKET="${BUCKET:-$PROJECT_ID-retrieval}"
SECRET="${SECRET:-gemini-api-key}"
SA="${SA_NAME:-retrieval-fn}@$PROJECT_ID.iam.gserviceaccount.com"
FUNCTION="${FUNCTION:-retrieval}"
CORS_ORIGINS="${CORS_ORIGINS:-*}"
SESSION_TTL_HOURS="${SESSION_TTL_HOURS:-24}"
# Caps what a burst of traffic, or abuse of the public URL, can cost in compute.
MAX_INSTANCES="${MAX_INSTANCES:-2}"

if [ "${SKIP_TESTS:-}" != "1" ]; then
  npm test
fi

# ^@^ switches gcloud's list separator to @, so CORS_ORIGINS may hold commas.
gcloud functions deploy "$FUNCTION" --project="$PROJECT_ID" --gen2 --region="$REGION" \
  --runtime=nodejs22 --source=. --entry-point=retrieval --trigger-http --allow-unauthenticated \
  --service-account="$SA" \
  --set-secrets="GEMINI_API_KEY=$SECRET:latest" \
  --set-env-vars="^@^RETRIEVAL_BUCKET=$BUCKET@CORS_ORIGINS=$CORS_ORIGINS@SESSION_TTL_HOURS=$SESSION_TTL_HOURS" \
  --memory=1Gi --timeout=120s --max-instances="$MAX_INSTANCES"

URL="$(gcloud functions describe "$FUNCTION" --project="$PROJECT_ID" --gen2 --region="$REGION" \
  --format='value(serviceConfig.uri)')"
echo
echo "Deployed: $URL"
echo "Smoke test: FUNCTION_URL=$URL FIREBASE_WEB_API_KEY=<web API key> deploy/smoke-test.sh"
