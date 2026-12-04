# Retrieval Cloud Function

Inscribe's retrieval pipeline runs here, as one HTTP Google Cloud Function (2nd gen, Node.js 22). It indexes the files and app data a user brings in, then answers queries with a small set of cited passages found by hybrid keyword (BM25) and embedding search. The app does not run retrieval itself any more; it calls this function through the browser client in [`src/client/retrieval-client.ts`](src/client/retrieval-client.ts).

How it works, and why it is built this way, is in [docs/retrieval-cloud-plan.md](../../docs/retrieval-cloud-plan.md). This page covers running, calling, configuring and deploying it.

- [At a glance](#at-a-glance)
- [Run it locally](#run-it-locally)
- [Use it from the app](#use-it-from-the-app)
- [HTTP API](#http-api)
- [Configuration](#configuration)
- [Limits](#limits)
- [Deploying](#deploying)
- [Tests](#tests)
- [Code layout](#code-layout)
- [Conventions and gotchas](#conventions-and-gotchas)

The Angular attachment, chat and builder integration is described in [retrieval integration](../../docs/retrieval-integration.md).

This function also provides optional [cloud app persistence](../../docs/cloud-app-storage.md). React app bundles live in Cloud Storage; app metadata and records live in Firestore, isolated by the same verified Firebase identity. The frontend's default/demo setting remains `appStorage.mode: 'indexeddb'`.

## At a glance

| | |
| --- | --- |
| Function | `retrieval`, one URL, routed by path |
| Callers | Identified by a Firebase ID token. The app uses anonymous sign-in, so nobody has to log in |
| Storage | Source records in Firestore, indexed passages and vectors in a Cloud Storage bucket |
| Embeddings | Gemini (`gemini-embedding-2`, 768 dimensions), called only by the function. The key lives in Secret Manager and never reaches the browser |
| Browser client | `src/client/retrieval-client.ts`, which keeps requests for the same source in order |

## Run it locally

A local run needs no Google Cloud project: storage stays in memory and, without a Gemini key, nothing is sent to Gemini. To use it from the app during development, point the app's function URL at `http://localhost:8080`.

```sh
cd functions/retrieval
npx npm@11 install          # npm 10 crashes resolving this dependency tree; npm ci works on either
npm run start:local  # binds only to 127.0.0.1:8080, memory store and local auth
```

Without `GEMINI_API_KEY`, sources index as `lexical-only`: keyword search works and embedding search is skipped. `RETRIEVAL_AUTH=none` takes the user from an `X-Tenant-Id` header instead of a token. Use it only locally, since any caller can claim any user.

Try it:

```sh
H=(-H 'X-Tenant-Id: me' -H 'X-Session-Id: s1' -H 'Content-Type: application/json')
curl -s -X POST localhost:8080/ingest-file "${H[@]}" \
  -d "{\"id\":\"n1\",\"name\":\"note.md\",\"scope\":\"session\",\"content\":\"$(printf 'Hotel Aurora, confirmation QX7-4410.' | base64)\"}"
curl -s -X POST localhost:8080/retrieve "${H[@]}" -d '{"query":{"text":"hotel confirmation","scopes":["session"]}}'
```

## Use it from the app

Always go through the client rather than calling routes directly. It sends requests for one source in call order and skips requests that a newer one has replaced, which the server relies on.

```ts
import { RetrievalClient } from '<path to functions/retrieval>/src/client/retrieval-client';

const retrieval = new RetrievalClient({
  baseUrl: environment.retrieval.functionUrl,
  getIdToken: () => auth.currentUser?.getIdToken() ?? Promise.resolve(null),
  onSourcesChange: (sources) => this.sources.set(sources), // mirror into a signal
});

await retrieval.refresh(); // loads sources kept from earlier visits
retrieval.ingestFile(file, { id: item.id, scope: 'session' });
const evidence = await retrieval.retrieve({ text: intent, scopes: ['session'] });
```

The Angular app imports this client through the `@retrieval/*` path alias in `tsconfig.json`. `RetrievalService` connects attachment ingestion, source ownership, cited chat answers and scoped build/edit evidence. The client imports only types from the rest of this package, so no server code ends up in the browser bundle. See the [integration guide](../../docs/retrieval-integration.md) for configuration and remaining rollout work.

Integration behavior and remaining work:

- **Create one client per page load.** Each client makes its own session id, and `session` sources are visible only to that session.
- **`retrieve` waits for pending ingests** from the same client, so a build started right after a file drop still sees the file.
- **Of several requests for the same id made back to back, only the last is sent.** This is deliberate: it saves embedding calls.
- **Automatic app-state indexing remains follow-up work.** The endpoint exists, but the Angular app does not automatically call it. A future integration should debounce `ingestAppState`, since each call re-embeds the app's whole state.
- **Only send file types the function can read.** It reads PDF, CSV/TSV, JSON, Markdown and plain text. The Angular integration rejects unsupported types before uploading; other clients receive `unsupported` for unreadable formats such as images, video, `.docx` or `.pages`.

**Scopes** decide who can retrieve a source. A query reads only the scopes it lists in `scopes`, and only the user's own sources:

| Scope | Read by | Kept |
| --- | --- | --- |
| `session` | Queries from the same client (page load) | 24 hours, then cleaned up |
| `app` | Queries that also pass the same `appId` | Until removed |
| `personal` | Any query from the same user | Until removed |

**Source status** (`phase`), as returned by ingests and `GET /sources`:

| Phase | Meaning |
| --- | --- |
| `indexing` | Still being processed |
| `ready` | Searchable by keyword and embedding |
| `lexical-only` | Embedding failed or no key is set. Keyword search still works; `detail` says why |
| `unsupported` | The file type can't be read |
| `error` | Indexing failed; `detail` has the message. Any earlier version of the source stays searchable |

## HTTP API

Every request needs `Authorization: Bearer <Firebase ID token>`. `X-Session-Id` is needed to add or see `session` sources. The client sets both.

| Route | Body | Returns |
| --- | --- | --- |
| `POST /ingest-file` | `{ id, name, type?, scope, appId?, content }`, with `content` as base64 | `{ status }`. `status` is `null` if a newer request for the same id took over |
| `POST /ingest-app-state` | `{ appId, title, state }`, with `state` a JSON object | `{ status }`. Stored as source `app-state:<appId>` with scope `app`; sending it again replaces it |
| `POST /remove-source` | `{ id }` | 204. Does nothing for an unknown id |
| `POST /retrieve` | `{ query: { text, scopes, appId?, sourceIds?, budgetTokens? } }` | An `EvidencePack` |
| `POST /scope-source` | `{ id, scope, appId? }` | `{ status }`. Moves an indexed source without re-embedding |
| `GET /sources` | none | `{ sources: [{ id, name, phase, detail, scope, appId?, updatedAt }] }` |
| `POST /app-storage` | `{ operation, appId?, ... }` | App persistence result; operations and setup are described in [cloud app persistence](../../docs/cloud-app-storage.md) |

An `EvidencePack` has a `mode` (`full` when everything permitted fits the budget, `retrieved` when passages were ranked and selected, `empty` when nothing qualified), the `items` (each with `ref`, `sourceId`, `sourceName`, its location such as page or section, `text`, `rank`, `relevance` and which search found it), a `tokenEstimate` and `diagnostics`. The types are in [`src/models/retrieval.ts`](src/models/retrieval.ts).

Errors return `{ error }` with 400 (invalid request), 401 (missing or invalid token), 404 (unknown route), 413 (file too large) or 500. Messages never include file contents.

## Configuration

Environment variables of the function:

| Variable | Default | Purpose |
| --- | --- | --- |
| `RETRIEVAL_STORE` | `cloud` | `cloud` uses Firestore and Cloud Storage. `memory` keeps everything in the process |
| `RETRIEVAL_BUCKET` | none | Snapshot bucket. Required for `cloud` |
| `RETRIEVAL_AUTH` | `firebase` | `none` takes the user from `X-Tenant-Id`. Local runs only |
| `GEMINI_API_KEY` | none | Comes from Secret Manager when deployed |
| `GEMINI_API_BASE_URL` | `https://generativelanguage.googleapis.com/v1beta` | |
| `RETRIEVAL_CONFIG` | none | JSON overrides of the pipeline defaults in [`retrieval-config.ts`](src/services/retrieval/retrieval-config.ts) |
| `CORS_ORIGINS` | `*` | Comma-separated origins allowed to call the function from a browser |
| `SESSION_TTL_HOURS` | 24 | How long `session` sources are kept |

## Limits

**Live values.** What is actually deployed is shown in the Cloud Console (Cloud Run › `retrieval` › Revisions), or by this metadata-only command, which does not invoke the function:

```sh
gcloud functions describe retrieval --gen2 --region=REGION --project=PROJECT_ID --format="yaml(serviceConfig)"
```

**Set at deploy time** in [`deploy/deploy.sh`](deploy/deploy.sh), each overridable with the variable shown:

| Limit | Value |
| --- | --- |
| Max instances | 2 (`MAX_INSTANCES`) |
| Memory | 1 GiB; CPU follows memory |
| Request timeout | 120 s |
| Requests per instance | Not set, so the platform default applies. The function is safe with more than one |
| `session` source lifetime | 24 h (`SESSION_TTL_HOURS`) |
| Allowed origins | `*` (`CORS_ORIGINS`) |

**Fixed in code:**

| Limit | Value | Where |
| --- | --- | --- |
| Upload size | 24 MB, since the platform caps requests at 32 MB and base64 adds a third | [`src/handler.ts`](src/handler.ts) |
| `retrieve` waiting for sources still indexing | Up to 30 s | [`src/knowledge-service.ts`](src/knowledge-service.ts) |
| Indexing treated as failed | After 10 min | [`src/knowledge-service.ts`](src/knowledge-service.ts) |
| Snapshot cache per instance | 256 sources | [`src/knowledge-service.ts`](src/knowledge-service.ts) |
| Embedding batches | 64 passages per Gemini call | [`src/gemini-embedding.ts`](src/gemini-embedding.ts) |
| Default answer size | 1600 tokens, at most 8 passages | [`src/services/retrieval/retrieval-config.ts`](src/services/retrieval/retrieval-config.ts) |

**Storage cleanup.** `session` snapshots are deleted from the bucket after 2 days ([`deploy/lifecycle.json`](deploy/lifecycle.json)), and their Firestore records expire through a TTL on `expiresAt`.

**Gemini calls.** Each ingest makes one embedding call per 64 passages of the source. Each `retrieve` makes one call to embed the query, except in `full` mode, which makes none. The Gemini key's own rate limits apply on top.

**Not limited:** how much one user can ingest. With anonymous sign-in anyone can get a token, so until a per-user quota exists (see the [proposed extensions](../../docs/retrieval-cloud-plan.md#proposed-api-extensions)), only the Gemini key's rate limits bound the number of embedding calls.

## Deploying

Prerequisites:

- The `gcloud` CLI, logged in with rights to manage the project.
- A Google Cloud project added to Firebase.
- Anonymous sign-in enabled in the Firebase console (Authentication › Sign-in method).

```sh
# Once per project. Asks for the Gemini API key, without echoing it, if the secret has none yet.
PROJECT_ID=my-project REGION=us-west1 deploy/setup.sh

# Each release. Runs the tests, deploys, then prints the function's URL.
PROJECT_ID=my-project REGION=us-west1 CORS_ORIGINS=https://app.example deploy/deploy.sh

# Once after a deploy: signs in anonymously and checks the function end to end, live Gemini call included.
FUNCTION_URL=https://... FIREBASE_WEB_API_KEY=... deploy/smoke-test.sh

# Removes everything the setup created. Asks for the project id before deleting anything.
PROJECT_ID=my-project REGION=us-west1 deploy/teardown.sh
```

`setup.sh`:

- Enables the required APIs.
- Creates the Firestore database and the TTL policy on `expiresAt`.
- Creates the bucket `<project>-retrieval`, with the rule that deletes `session` snapshots after 2 days.
- Creates the `gemini-api-key` secret.
- Creates the service account `retrieval-fn` with exactly three roles: Firestore user, object admin on the bucket, and accessor on the secret.
- Deploys [firestore.rules](firestore.rules), which deny browsers direct access to retrieval data.

> **Firestore rules are project-wide.** `setup.sh` deploys this folder's `firestore.rules`, which leaves every collection closed to browsers. If the app starts using Firestore directly, add its rules to this file instead of a separate one, or re-running `setup.sh` will overwrite them.

The function is deployed with `--allow-unauthenticated` so browsers can reach it; every route checks the Firebase ID token itself. For local development against the deployed function, add `http://localhost:4201` (the app's dev server) to `CORS_ORIGINS`.

## Tests

```sh
npm test                 # unit, HTTP and client tests, in-memory storage
npm run test:emulators   # the same, plus the Firestore and Cloud Storage emulators (needs Java)
npm run typecheck
```

None of them touch the deployed function or Gemini: embeddings come from a deterministic offline embedder. To test app code that uses the client, pass a fake `fetch` through the client's `fetch` option. The tests cover the pipeline stages, snapshot round trips, request ordering (latest request wins, removal during indexing, re-adding), session visibility, every route and error code, CORS, token checks, a real PDF through pdf.js, and the client end to end against a local function.

## Code layout

| Path | What it is |
| --- | --- |
| `src/index.ts`, `src/app.ts` | Entry point and wiring |
| `src/handler.ts` | Routing, request validation, CORS, error mapping |
| `src/auth.ts` | Turns a request into a user id (Firebase ID token) |
| `src/settings.ts` | Environment variables |
| `src/knowledge-service.ts` | Ingest, remove, retrieve and status, with the ordering guarantees |
| `src/repository.ts`, `src/cloud-repository.ts`, `src/memory-repository.ts` | Storage interface; Firestore plus Cloud Storage, or process memory |
| `src/snapshot-codec.ts` | Indexed source ⇄ JSON, with vectors packed as float32 |
| `src/gemini-embedding.ts` | Gemini embedding provider |
| `src/services/retrieval/`, `src/models/` | The retrieval pipeline: extraction, segmentation, BM25 and vector indexes, rank fusion, reranking, evidence assembly |
| `src/client/retrieval-client.ts` | Browser client |
| `src/testing/` | Fixtures, test server, emulator backends |
| `deploy/` | Setup, deploy, smoke test and teardown scripts |

## Conventions and gotchas

- **Code style:** a one-line `if` body goes on the next line, indented, without braces, and a function's final `return` follows a blank line. Prettier would undo this, so don't run `prettier --write` over this folder.
- **npm 11** for installing or updating dependencies; npm 10 crashes resolving the tree. `npm ci` from the lockfile works on npm 10, which is what Cloud Build uses.
- **pdf.js logs** `Ensure that the standardFontDataUrl API parameter is provided` for some PDFs. Text extraction is unaffected.
- **Vitest warns** about the engine on odd-numbered Node releases such as 23. It runs fine, and the deployed runtime is Node 22.
- **Emulator tests run one file at a time** (`--no-file-parallelism`), because two spec files share the same database and bucket.
