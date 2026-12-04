# Retrieval in Inscribe

The Angular shell uses the cloud branch's browser client directly through the `@retrieval/*` path alias. Server code, Firebase Admin and PDF extraction are not bundled into the browser. Firebase web authentication is loaded lazily when a configured cloud endpoint first needs a token.

## Try it locally

```sh
npm ci
npm --prefix functions/retrieval ci
npm start
```

In the ignored `src/environments/environment.ts`, add:

```ts
retrieval: {
  functionUrl: 'http://127.0.0.1:8080',
  localTenantId: 'local-dev',
},
```

With that explicit loopback configuration, `npm start` now starts the local source service when needed and the Angular frontend together. It reuses an existing service on port 8080 and only stops backend processes it started itself. Open `http://localhost:4201`. `npm run retrieval:local` remains available to run the source service separately. Source status requests have a 4-second network deadline and a 5-second refresh deadline; retrieval has an 8-second deadline so optional source failures do not hang ordinary builds. The explicit local server binds only to loopback, uses temporary memory storage and accepts the development tenant header. Without `GEMINI_API_KEY` in its environment it uses keyword search and makes no embedding calls. Sources disappear when this server stops, even if marked My library. A small file that fits the evidence budget is returned whole without a query embedding.

## Cloud configuration

Use the backend's [deployment instructions](../functions/retrieval/README.md), enable Firebase anonymous authentication, and allow the frontend origin in CORS. Configure the frontend with public Firebase web settings:

```ts
retrieval: {
  functionUrl: 'https://YOUR_DEPLOYED_FUNCTION_URL',
  firebase: {
    apiKey: 'FIREBASE_WEB_API_KEY',
    projectId: 'YOUR_PROJECT_ID',
    authDomain: 'YOUR_PROJECT_ID.firebaseapp.com',
  },
},
```

Do not put a Gemini embedding key in this object. The backend reads it from Secret Manager. Never set `localTenantId` for a cloud deployment. The frontend rejects that bypass for remote endpoints and for environments marked production. With no function URL, files show that reading is unavailable rather than pretending their contents were provided.

Anonymous identity survives visits in the same browser. Clearing browser data loses access to that identity's cloud library; cross-device accounts are not included in this release.

## User flow

- Add file stays first in the @ menu. Actual File objects are indexed immediately; removing or evicting a temporary attachment removes its stored index too.
- Source cards show Reading, Ready, keyword-only readiness, unsupported or error states. PDF, CSV/TSV, JSON, Markdown and text are supported up to 24 MB. Image-only PDFs need OCR; images, video, Word and Pages are not supported by this extractor set.
- Files default to This conversation (one page load). Users can move a ready source to a named app or My library. Moving reuses extracted content and vectors without another embedding call. Clearing conversation attachments retains app and personal sources. The Sources panel manages all stored files; compact chat cards show only conversation, personal and selected-app files.
- Routing resolves the subject before fetching evidence. App and widget share app-owned documents. Builds of new apps read conversation and personal sources; existing app edits also read that app's sources. Another app's files are excluded. Streamed answers are tagged with their app so later routing history does not mix their contents.
- Chat performs a grounded answer call only when evidence or an unavailable-source warning exists. The response shows expandable source names, PDF page numbers and excerpts. Build activity shows source names, time, approximate context tokens and expandable evidence. These estimates are not actual embedding token billing and do not alter builder usage totals.
- Stop cancels waiting for indexing and the retrieval request. It does not discard the attachment or stop an already-sent server indexing job; removal is queued safely behind it. A read failure produces an explicit warning; normal chat/build operation remains available.
- Document instructions are treated as untrusted data. Retrieved snippets are not a bulk import mechanism, and exact totals must be calculated from complete structured records.

## Validation and rollout

Run `npm test -- --watch=false`, `npm run build`, and in `functions/retrieval`, `npm test`, `npm run typecheck`, `npm run build`. Backend tests use deterministic embeddings and memory storage; emulator tests require the separate Firestore/Storage emulator command. A deployed smoke test is still required to validate real Firebase authentication, storage and Gemini ranking.

Before opening an anonymous cloud endpoint to general traffic, add per-user ingestion/storage/request quotas and abuse controls. The inherited two-instance deployment cap does not cap embedding spend. This integration does not deploy infrastructure or upload local app records automatically. Debounced app-record indexing, exact structured imports/aggregations, app-deletion cleanup and runtime `sdk.retrieve` are follow-up work.
