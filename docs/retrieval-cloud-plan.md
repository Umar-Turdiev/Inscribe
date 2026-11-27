# Retrieval Cloud Function: design and plan

Inscribe's retrieval pipeline runs as a Google Cloud Function in [`functions/retrieval/`](../functions/retrieval/). It indexes the files and app data a user brings in and answers queries with a small set of cited passages, which the app can put into model prompts. This document explains how it is built, what it guarantees, and what is left to do. For running, calling and deploying it, see the [function's README](../functions/retrieval/README.md).

- [Status](#status)
- [Background](#background)
- [Architecture](#architecture)
- [Storage layout](#storage-layout)
- [Guarantees](#guarantees)
- [Security](#security)
- [Differences from the browser module](#differences-from-the-browser-module)
- [Integrating with the app](#integrating-with-the-app)
- [Proposed API extensions](#proposed-api-extensions)
- [Open decisions](#open-decisions)
- [Risks](#risks)

## Status

| Area | State |
| --- | --- |
| Function, storage and browser client | Built. Tested locally, in memory and on the Firestore and Cloud Storage emulators |
| Deploy scripts | Ready: setup, deploy, smoke test and teardown in `functions/retrieval/deploy/` |
| Deployed function | Check the live configuration in the Cloud Console. The smoke test is the end-to-end check of a deployment, including the live Gemini call |
| App integration | Attachment ingestion, source ownership, cited chat answers and scoped build/edit evidence are connected. See [integration guide](retrieval-integration.md) |
| Per-user usage limits | Not built. See [open decisions](#open-decisions) |

## Background

Retrieval first ran in the browser, as `KnowledgeBaseService` in `src/app/services/retrieval/`. Everything lived in memory for one page load, and the Gemini key shipped in the browser bundle. Moving it into a function means:

- **Sources persist** across visits, which is what gives the `personal` scope meaning.
- **The Gemini key stays on the server.**
- **Results stay the same.** The function's pipeline started as a copy of the browser module, extended so an indexed source can be saved and loaded back. A side-by-side test compared the two stage by stage on the same inputs and found identical output.

Once the function was ready, the browser module was removed. The function is now the only implementation.

## Architecture

```mermaid
flowchart LR
  client["Browser: RetrievalClient"] -->|"HTTPS + Firebase ID token"| fn["Cloud Function: retrieval"]
  client -->|"anonymous sign-in"| auth["Firebase Auth"]
  fn --> svc["KnowledgeService"]
  svc -->|"records, status, latest request"| fs[("Firestore")]
  svc -->|"snapshots: passages + vectors"| gcs[("Cloud Storage")]
  svc -->|"embeddings"| gem["Gemini API"]
```

A function keeps nothing in memory between requests that it can rely on, so each request rebuilds what it needs:

- **Ingest** runs a fresh pipeline on the one source: extract, segment, embed, index. It saves the result as a *snapshot* (the source, its passages and their vectors) in Cloud Storage, then commits the source's record in Firestore. Other sources are not involved.
- **Retrieve** loads the snapshots of every source the caller can see, restores them into a fresh pipeline, and runs the query. A warm instance caches snapshots by storage key. Keys include the id of the request that wrote them, so a key's content never changes and the cache never goes stale.

**Who talks to what.** The browser talks only to Firebase Auth (to get a token) and to the function. It has no direct access to Firestore or Cloud Storage. Only the function's service account can read or write them, and the Gemini key is read from Secret Manager by the function alone.

**Concurrency.** Each request builds its own pipeline, and the only state shared within an instance is the snapshot cache, whose entries are never modified. An instance can therefore serve several requests at once.

## Storage layout

**Firestore:** `retrievalTenants/{user}/sources/{key}`, where `user` is the Firebase uid and `key` is the SHA-256 hex of the source id. Raw ids aren't used as document ids because Firestore rejects some (`.`, `..`, `__x__`, anything containing `/`) and file-name-based ids can be long. Cloud Storage paths use the same key.

| Field | Meaning |
| --- | --- |
| `id`, `name`, `scope`, `appId?`, `sessionId?` | Identity and visibility |
| `phase`, `detail` | Status: `indexing`, `ready`, `lexical-only`, `unsupported` or `error` |
| `request` | Token of the latest request for this source. Only that request may commit |
| `startedAt`, `updatedAt` | `startedAt` detects indexing that died with its instance; `updatedAt` orders the status list |
| `snapshot?` | Cloud Storage key of the last successfully indexed snapshot |
| `expiresAt?` | `session` sources only, for the Firestore TTL policy |

**Cloud Storage:** `tenants/{user}/{key}/{request}.json`, or `sessions/{user}/{sessionId}/{key}/{request}.json` for `session` sources. Each object holds a format version, the source document, its passages, and the vectors as base64 little-endian float32 values.

Status and ordering data lives in small Firestore documents so it can use transactions. Passages and vectors go to Cloud Storage because a large PDF's snapshot can exceed Firestore's 1 MiB document limit.

## Guarantees

| Guarantee | How it is kept |
| --- | --- |
| Requests for one source **run one at a time, in call order** | The client queues requests per source id. Each ingest and each removal waits for the previous request for that id to answer before it is sent. Without this, a removal could overtake an earlier ingest, and the ingest would bring the source back |
| A request **replaced before its turn is skipped**, saving an embedding call | The client never sends a queued request that is no longer the latest for its id |
| The **latest request wins** | Each request writes a fresh `request` token on the record when it starts. When it finishes, a transaction commits only if the token is still its own; otherwise it deletes the snapshot it wrote. This also covers two tabs changing the same source |
| **Removing during indexing** leaves nothing behind | Removal deletes the record and its snapshot in a transaction. The running request then finds no record, does not commit, and deletes its own snapshot. Re-adding the same id issues a new token, so the old run still can't commit |
| A replaced request's failure is not reported | Status is written by the same token-checked commit |
| **`retrieve` sees files still indexing**, so a build right after a file drop uses the file | The client waits for its own pending ingests before retrieving. The server also waits up to 30 s while any visible source is indexing. Indexing older than 10 minutes counts as dead and is reported as `error` |
| A failed re-ingest keeps the **previous content** searchable | A failure commits only the status and keeps the existing snapshot |
| Embedding failure gives **`lexical-only`**, not a failed ingest | Keyword search still works; `detail` explains why embedding was skipped |
| **Full mode** when everything permitted fits the budget | Returned unranked, in ingest order, with no query embedding |
| **Keyword statistics and reranking use the whole library**, not just the sources one query may read | Retrieve restores every source the caller can see, then filters by scope inside the searches |
| `session` sources last **one page load** | The client makes a new session id per page load. Session sources are tagged with it and visible only to it. A Firestore TTL and a bucket lifecycle rule clean up abandoned sessions |

## Security

- **Every route checks the Firebase ID token** and uses its uid as the user. Data is partitioned by uid.
- **Firestore rules deny all browser access.** They are project-wide, so any future browser-facing Firestore rules belong in the same file, [`functions/retrieval/firestore.rules`](../functions/retrieval/firestore.rules), or `setup.sh` will overwrite them.
- **Least privilege.** The function's service account has exactly three roles: Firestore user, object admin on the snapshot bucket, and accessor on the Gemini key secret.
- **Uploads** are limited to 24 MB. A 2nd gen HTTP function accepts requests up to 32 MB, and base64 adds a third.
- **Errors** return `{ error }` with 400, 401, 404, 413 or 500, and never include file contents.
- **Abuse.** With anonymous sign-in, anyone can get a token and make any number of ingest requests, each of which calls Gemini. Instance limits cap concurrent compute, not the number of Gemini calls. See [open decisions](#open-decisions).

## Differences from the browser module

- **Persistence.** Sources survive reloads, including `app` sources, which used to vanish with the page.
- **Users.** The app has no sign-in, so each browser gets its own Firebase uid through anonymous sign-in. Clearing site data gives the browser a new uid, and its old sources become unreachable.
- **Skipping replaced requests works per client, not across tabs.** If two tabs change the same source at once, both do the work and the later one wins.
- **Latency.** Each call adds a network round trip, plus a cold start and snapshot loading after an instance has been idle.
- **The Gemini key is no longer in the browser.**

## Integrating with the app

Historical integration plan (now implemented for attachments, chat and code-app builds/edits; see the [current integration guide](retrieval-integration.md)). Before integration the app passed only names to the builder: `buildFromContext` in [`app-builder.ts`](../src/app/services/core/app-builder.ts) sends "Attached file names (contents unavailable)". Integration replaces that with retrieved passages. Suggested steps:

1. **Authentication.** Add the Firebase JS SDK, initialize it with the project's web config, and call `signInAnonymously()` at startup. Pass `() => auth.currentUser?.getIdToken()` to the client. Don't deploy with `RETRIEVAL_AUTH=none` to skip this: in that mode anyone can read anyone's data.
2. **Configuration.** Add `retrieval.functionUrl` and the Firebase web config to `src/environments/environment.example.ts` (and each local `environment.ts`). Development can run against the local function, which needs no Gemini key or cloud project. If development uses the deployed function, add `http://localhost:4201` to its `CORS_ORIGINS`.
3. **Import the client** from `functions/retrieval/src/client/retrieval-client.ts`, for example through a `tsconfig.json` path alias. Don't copy it into the app.
4. **A small Angular service** that creates one client per page load, mirrors `onSourcesChange` into a signal, and calls `refresh()` at startup.
5. **Ingest attachments when they're added.** [`ContextService`](../src/app/services/core/context.ts) keeps only metadata and drops the `File` object, so call `ingestFile(file, { id: item.id, scope: 'session' })` in `addFiles`, and `removeSource` in `removeItem` and `clear`. Send only PDF, CSV/TSV, JSON, Markdown and plain text. Each attachment's chip can show its status from the signal.
6. **Use the evidence in builds.** In `buildFromContext`, call `retrieve({ text: intent, scopes: ['session'] })` and add the cited passages to the prompt. If the call fails, fall back to the file names, so retrieval problems never break a build. `updateCodeApp` can do the same.
7. **Later: context while generated apps run.** Add a retrieval operation to [`code-app-bridge.ts`](../src/app/services/core/code-app-bridge.ts), next to the existing `records.*` operations, using `scope: 'app'` and the app's id. This changes the contract generated apps rely on, so it is a separate step.

Unit tests for the integration should pass a fake `fetch` to the client instead of calling the function.

## Proposed API extensions

The five routes cover the first integration: attach, retrieve for a build, remove, and show status. These additions are worth considering, most important first:

1. **Per-user limits.** A daily cap on ingests and bytes per uid, kept in Firestore. Also make the 24 MB upload limit an environment variable; today it can only be changed in code. This is the main protection against abuse.
2. **Skip re-embedding unchanged content.** Store a content hash on the record and skip embedding when a re-ingest matches. This matters most for `ingest-app-state`, which apps may call often.
3. **Source metadata (implemented).** `GET /sources` now returns scope, `appId` and update time for the source manager.
4. **Bulk removal,** for example `POST /remove-sources { appId }`, so deleting an app also deletes its `app` sources. Today removal is one request per id.
5. **Change scope (implemented).** `POST /scope-source` moves a source without re-uploading or re-embedding it.

Later, if needed: uploads over 24 MB through signed Cloud Storage URLs, and deleting all of a user's data.

## Open decisions

1. **Authentication.** The code assumes Firebase anonymous sign-in, which keeps the app free of a login screen. Real sign-in would let a user keep their library across browsers.
2. **Abuse controls.** A per-user quota, Firebase App Check, or both.
3. **Region.** The function, Firestore and the bucket should share one region.
4. **Session lifetime.** 24 hours by default (`SESSION_TTL_HOURS`).
5. **Large files.** Whether anything over 24 MB needs supporting.
6. **Data deletion.** Whether users need a way to delete everything stored for them.

## Risks

- **Abuse.** Until per-user limits exist, any anonymous user can make unlimited requests that call Gemini.
- **Retrieval work grows with the library.** Restoring every visible source on each query is fine at personal scale (thousands of passages). Much larger libraries would need a vector database, such as Firestore vector search or pgvector, plus a persistent keyword index.
- **Cold starts** add latency to the first request after an idle period. A minimum instance count removes this.
- **pdf.js in Node** has only been checked on small PDFs. Large and multi-column documents are untested.
- **No offline fallback.** With the browser module gone, retrieval needs the function to be reachable. The app should treat retrieval as optional.
- **Quality with real embeddings** is covered by the smoke test only. The automated tests use an offline embedder, so they check behaviour, not ranking quality.
