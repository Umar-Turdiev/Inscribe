# Optional cloud app persistence

React micro-apps support two storage modes. The demo explicitly uses IndexedDB; cloud persistence requires an authenticated backend deployment. Legacy JSON apps remain local.

## Demo lock

The ignored `src/environments/environment.ts` and blank example select:

```ts
appStorage: { mode: 'indexeddb' as 'indexeddb' | 'cloud' },
```

In this mode app storage makes no backend requests. Enabling RAG does not change the selected app-storage mode. Existing local apps and records stay in their original IndexedDB/localStorage paths.

## Enable cloud storage

1. Set up and redeploy the current function using [the backend deployment instructions](../functions/retrieval/README.md#deploying). Enable Firebase anonymous authentication and configure Firestore, a Cloud Storage bucket, the function's service account and the frontend CORS origin. The existing service-account roles cover app storage as well as retrieval. Older deployed functions must be updated to include `/app-storage`.
2. Configure `retrieval.functionUrl` and public `retrieval.firebase` settings in your private environment file. App storage shares the same endpoint and verified Firebase identity. Do not use `localTenantId` for cloud deployment or put service-account credentials in the browser.
3. Set `appStorage.mode` to `'cloud'`, then restart/rebuild the frontend.

Cloud mode restores the remote app catalog before starter installation. Saving a checked app uploads its artifact to Cloud Storage and commits version/active-app metadata in Firestore. Record CRUD, version selection, renaming and deletion use the authenticated function. The browser's cloud catalog cache has a separate localStorage key.

Existing local apps and records are not automatically migrated. Switch back to IndexedDB to reopen them. Temporary build previews and runtime checks always keep disposable records locally, including copies made from cloud apps.

## Data and permissions

The function derives ownership from the verified Firebase ID token, never from a request body's tenant field. Only its service account accesses Firestore and Cloud Storage; direct browser access remains denied.

- App metadata: `appStorageTenants/{SHA256(uid)}/apps/{SHA256(appId)}` in Firestore.
- Version pointers and app records: that document's `versions` and `records` subcollections.
- Code bundles: `apps/{SHA256(uid)}/{SHA256(appId)}/{random-id}.json` in Cloud Storage.

Artifacts contain TSX, CSS, compiled JavaScript, manifest and digest. The backend validates identifier/manifest/record shapes and the JavaScript SHA-256 digest. An interrupted Firestore artifact commit cleans up its new upload and keeps the previous version readable. The app storage paths do not use the RAG session-expiry prefix.

## Verification

Local tests cover the HTTP contract, identity/tenant isolation, code integrity, schema rejection, version/record CRUD and deletion. Firestore/Cloud Storage API doubles cover restoring through a fresh adapter, code/metadata separation and failed-commit cleanup. Frontend tests cover the IndexedDB default, cloud routing, remote catalog restoration, failed writes and local-only previews.

These tests do not certify a live Firebase deployment. The loopback development server forces memory storage: using the app-storage HTTP path there does not create durable cloud storage.

After deployment, run from `functions/retrieval`:

```sh
FUNCTION_URL='https://YOUR_FUNCTION_URL' FIREBASE_WEB_API_KEY='YOUR_PUBLIC_FIREBASE_WEB_KEY' npm run smoke:apps
```

The check signs in anonymously (or accepts `ID_TOKEN`), requires a backend reporting `cloud`, saves and loads code, exercises records and version selection, and deletes its disposable app. It makes no Gemini calls. It has not been run against a live project during this implementation.

## Current limits

This is single-user persistence, with no account/recovery UI, automatic local-to-cloud migration, offline cloud-write queue, conflict-resolution UI or per-user storage quota. Anonymous identity belongs to the browser; clearing it loses access to its remote apps. Dashboard order remains a local preference. Cloud errors surface instead of silently falling back to IndexedDB. Artifacts are limited to 5 MB and records to 16,384 serialized characters. Deleting an app is separate from removing its attached RAG sources.
