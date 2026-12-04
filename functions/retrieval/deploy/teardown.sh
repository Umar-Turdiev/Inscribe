#!/usr/bin/env bash
# Deletes what setup.sh and deploy.sh created, for after a demo. Asks for the project id first.
#
#   PROJECT_ID=my-project REGION=us-west1 deploy/teardown.sh
#
# Left in place: enabled APIs, the Firestore database itself (only retrieval data is deleted),
# and Firebase settings. For a project used only for this demo, deleting the whole project
# (gcloud projects delete) removes everything at once.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${PROJECT_ID:?Set PROJECT_ID}"
: "${REGION:?Set REGION}"
BUCKET="${BUCKET:-$PROJECT_ID-retrieval}"
SECRET="${SECRET:-gemini-api-key}"
SA="${SA_NAME:-retrieval-fn}@$PROJECT_ID.iam.gserviceaccount.com"
FUNCTION="${FUNCTION:-retrieval}"

g() { gcloud --project="$PROJECT_ID" "$@"; }

# Empties and deletes the bucket through the Cloud Storage JSON API, since `gcloud storage` 508
# crashes or hangs in its parallel workers (see setup.sh).
delete_bucket() {
  local api="https://storage.googleapis.com/storage/v1/b/$BUCKET"
  local auth="Authorization: Bearer $(gcloud auth print-access-token)"
  local names
  while :; do
    names="$(curl -sS --fail-with-body -H "$auth" "$api/o?fields=items(name)&maxResults=1000" |
      node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{for(const o of JSON.parse(s).items||[])console.log(encodeURIComponent(o.name))})")"
    [ -z "$names" ] && break
    while read -r name; do
      curl -sS --fail-with-body -X DELETE -H "$auth" "$api/o/$name" >/dev/null
    done <<<"$names"
  done
  curl -sS --fail-with-body -X DELETE -H "$auth" "$api"
}

# Runs one deletion and carries on if it fails, for example because it was already gone.
step() {
  echo "$1"
  shift
  "$@" || echo "  (skipped: failed or already gone)"
}

echo "This deletes from project $PROJECT_ID:"
echo "  the function $FUNCTION in $REGION and its container images (repository gcf-artifacts)"
echo "  the bucket gs://$BUCKET with every snapshot in it"
echo "  all retrieval data in Firestore (retrievalTenants)"
echo "  the secret $SECRET and the service account $SA"
read -rp "Type the project id to confirm: " CONFIRM
if [ "$CONFIRM" != "$PROJECT_ID" ]; then
  echo "Cancelled."
  exit 1
fi

step "Deleting the function" g functions delete "$FUNCTION" --gen2 --region="$REGION" --quiet
# gcf-artifacts holds the images of every function in this region; in a project shared with
# other functions, delete only this function's images instead.
step "Deleting container images" g artifacts repositories delete gcf-artifacts --location="$REGION" --quiet
step "Deleting the bucket" delete_bucket
step "Deleting retrieval data in Firestore" \
  npx -y firebase-tools@15 firestore:delete retrievalTenants --recursive --force --project "$PROJECT_ID"
step "Deleting the secret" g secrets delete "$SECRET" --quiet
step "Deleting the service account" g iam service-accounts delete "$SA" --quiet
echo "Teardown done."
