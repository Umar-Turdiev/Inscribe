#!/usr/bin/env bash
# Exercises a deployed function the way the app will: signs in as a new anonymous Firebase user,
# ingests a small note, lists it, retrieves from it and removes it. Fails unless the note was
# embedded and found by both retrievers, which makes this the first check of the live Gemini call.
#
#   FUNCTION_URL=https://... FIREBASE_WEB_API_KEY=... deploy/smoke-test.sh
#
# The web API key is the public one in the Firebase console's project settings. ID_TOKEN, when
# set, is used instead of signing in, for example against a local function run without auth.
set -euo pipefail

: "${FUNCTION_URL:?Set FUNCTION_URL}"
URL="${FUNCTION_URL%/}"

# Prints a field of the JSON on stdin, given as a JavaScript expression over `it`.
field() {
  node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const it=JSON.parse(s);console.log($1)})"
}

TOKEN="${ID_TOKEN:-}"
if [ -z "$TOKEN" ]; then
  : "${FIREBASE_WEB_API_KEY:?Set FIREBASE_WEB_API_KEY, or ID_TOKEN}"
  echo "Signing in anonymously"
  TOKEN="$(curl -sS --fail-with-body -X POST \
    "https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=$FIREBASE_WEB_API_KEY" \
    -H 'Content-Type: application/json' -d '{"returnSecureToken":true}' | field 'it.idToken')"
fi
HEADERS=(-H "Authorization: Bearer $TOKEN" -H "X-Session-Id: smoke-$(date +%s)" \
  -H 'Content-Type: application/json')

# Two sections, so retrieval has to rank: the budget below fits one of them, not both.
NOTE='# Smoke test

## Hotel

We are staying at Hotel Aurora in Lisbon, in the Alfama district, for eight nights under
confirmation QX7-4410. Breakfast is included and the front desk is staffed around the clock.
The room has a small balcony facing the river and a safe for passports. Late checkout until
two in the afternoon was requested but is not guaranteed.

## Flights

The outbound flight is TP 1361, leaving San Jose on May 1 and landing the next morning. Seats
14A and 14B are confirmed and both checked bags are included in the fare. The return flight is
TP 1362 on May 9 at 08:15 and connects through Newark with a layover of under three hours.'
CONTENT="$(printf '%s' "$NOTE" | base64 | tr -d '\n')"

echo "Ingesting a note"
STATUS="$(curl -sS --fail-with-body -X POST "$URL/ingest-file" "${HEADERS[@]}" \
  -d "{\"id\":\"smoke-note\",\"name\":\"smoke.md\",\"scope\":\"session\",\"content\":\"$CONTENT\"}")"
echo "  $STATUS"
PHASE="$(printf '%s' "$STATUS" | field 'it.status && it.status.phase')"
if [ "$PHASE" != "ready" ]; then
  echo "Expected phase ready; lexical-only means the Gemini call failed (see detail above)." >&2
  exit 1
fi

echo "Listing sources"
curl -sS --fail-with-body "$URL/sources" "${HEADERS[@]}" | field 'JSON.stringify(it.sources)'

echo "Retrieving"
PACK="$(curl -sS --fail-with-body -X POST "$URL/retrieve" "${HEADERS[@]}" \
  -d '{"query":{"text":"Where are we staying in Lisbon?","scopes":["session"],"budgetTokens":130}}')"
printf '%s' "$PACK" | field '`  mode ${it.mode}; first item found by ${it.items[0] && it.items[0].retrievers}`'
RETRIEVERS="$(printf '%s' "$PACK" | field '(it.items[0] && it.items[0].retrievers || []).join(",")')"
if [ "$RETRIEVERS" != "lexical,dense" ]; then
  echo "Expected the hotel section, found by both retrievers; got: $PACK" >&2
  exit 1
fi

echo "Removing the note"
curl -sS --fail-with-body -X POST "$URL/remove-source" "${HEADERS[@]}" -d '{"id":"smoke-note"}'
echo "Smoke test passed."
