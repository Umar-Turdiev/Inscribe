# Inscribe

Inscribe is a personal micro-app maker for turning personal intent into useful apps that are tailored to one's self.

Instead of starting with a blank spreadsheet, dashboard template, or sequence of forms, a person describes what they want to accomplish. Inscribe clarifies the request, uses the relevant context, generates a small purpose-built application, and keeps that application alive as the person works.

## Run locally

The app, RAG backend and cloud-function source are included in this repository. The local setup runs without Firebase setup, a deployed Cloud Function or service-account credentials. You need your own Gemini API key for chat and app generation.

Use **Node.js 22.13 or newer in the Node 22 release line, or Node.js 24**, with npm. Run the following commands from the repository root:

```sh
npm ci
npm --prefix functions/retrieval ci
cp src/environments/environment.example.ts src/environments/environment.ts
```

If you already have `environment.ts`, keep it instead of copying over it. In that local file:

1. Set `gemini.apiKey` to your own Gemini API key.
2. Replace `gemini.models.chat` and `gemini.models.builder` with valid text-generation model IDs available to your account. The `your-chat-model` and `your-builder-model` strings in the example are placeholders.
3. Replace the `retrieval` object with the local configuration below. Keep `production: false`.

```ts
retrieval: {
  functionUrl: 'http://127.0.0.1:8080',
  localTenantId: 'local-dev',
},
```

Then start Inscribe:

```sh
npm start
```

Open **http://localhost:4201/**. This command prepares the app runtime, starts local RAG on `127.0.0.1:8080` when needed, and starts the Angular frontend. It reuses an existing service on port 8080. Keep the terminal running; Ctrl+C stops processes this command started.

**Adding only the Gemini key does not enable RAG.** The example leaves `retrieval.functionUrl` empty, which disables file reading until you apply the local configuration above.

### Local RAG and optional semantic search

Local RAG works with BM25 keyword search without a backend API key. The Gemini key in `environment.ts` powers the frontend's chat and builder; the backend does not automatically read it.

To also enable semantic search, provide a Gemini key through the backend's process environment before starting:

```sh
export GEMINI_API_KEY='YOUR_GEMINI_API_KEY'
npm start
```

Replace the placeholder with your own key. If local RAG is already running, restart that backend for the new setting to take effect. The local launcher does not automatically load `.env` files. Embedding requests use the supplied key; without it, keyword search remains available. Small sources that fit the evidence budget can be returned whole without a query embedding.

To try file reading, open the assistant, choose **@ → Add file**, attach a small text, Markdown, CSV, JSON or readable PDF file, and wait for reading to finish. Ask about a specific fact in the file; grounded answers can show source references and excerpts. Scanned PDFs need OCR first. See [retrieval integration](docs/retrieval-integration.md) for supported formats, ownership scopes and limits.

The local RAG server stores sources **in memory**. Restarting it removes uploaded sources, including files marked My library. Generated apps and their saved records remain in the same browser's IndexedDB. Persistent cloud source storage is a separate configuration described in the [cloud-function README](functions/retrieval/README.md).

The demo's app storage is separately locked to `appStorage.mode: 'indexeddb'`. An optional `'cloud'` mode saves React app bundles to Cloud Storage and app metadata/records to Firestore through the authenticated backend. Enabling RAG alone does not enable cloud app storage. See [cloud app persistence](docs/cloud-app-storage.md) for setup, local validation and limitations; live cloud deployment still requires project-specific verification.

### Private configuration and troubleshooting

`src/environments/environment.ts`, other real environment variants, local `.env` files and private credential files are ignored by Git. The repository tracks only the blank environment example. Supply your own settings locally; no private project configuration is needed from the original author. Do not force-add your configured environment file or credentials.

If you see **Could not load your saved sources**, check that the backend terminal reports `Retrieval ready at http://127.0.0.1:8080`, that both dependency sets were installed, and that the local `retrieval` settings match the example above. An unrelated process on port 8080 will be reused by the launcher, so free that port before retrying. You can start RAG separately with `npm run retrieval:local`.

## Product vision

Most software asks people to adapt their work to a pre-built product. Inscribe reverses that relationship. The user supplies an outcome, and the system creates the narrow interface, data model, and interactions needed to support it.

The long-term vision has four principles:

- **Intent first.** Conversation is the entry point. The assistant identifies the user’s goal, entities, actions, fields, and useful presentation before a UI is created.
- **Apps are generated but bounded.** New apps use React and TypeScript inside a sandboxed frame. Inscribe owns storage and validates every SDK request. Existing JSON apps still use the legacy runtime.
- **Personal context is useful only when it is controlled.** A user’s files, preferences, history, and connected sources should inform answers and generated apps only when they are relevant, permitted, and inspectable.
- **Everything remains editable.** A user can ask to revise an app in plain language. The model updates the app specification while preserving the parts that already work.

Inscribe is therefore both an application builder and a personal context layer. The builder provides an immediate interface for a task; the context layer eventually lets that interface understand the user’s own information without making the user repeatedly explain it.

## What works today

The repository contains the client-side MVP of that system:

- An Angular 21 single-page application with a mobile-first home, assistant, and micro-app routes.
- Gemini intake user intents and asks at most one essential follow-up question, produces a structured intent summary, and can trigger a build.
- A React/TypeScript code builder with manifest validation, local type checking, startup checks, bounded repairs, and versioned artifacts.
- Build activity and checked previews on the app's normal route; the build continues while chat is closed and the browser page stays loaded.
- A sandboxed `srcdoc` runtime with a per-instance SDK bridge and app-scoped IndexedDB records.
- Natural-language updates for new code apps, retaining the previous working version if an update fails.
- The previous JSON runtime and its state/action/derivation model remain available for existing apps.

Configured retrieval now reads supported attachments and provides scoped, cited evidence to chat and code-app builds/edits. Files can belong to a conversation, an app, or a persistent personal library. See [retrieval integration](docs/retrieval-integration.md) for local setup, cloud configuration, behavior and current limits. Automatic app-record indexing and generated-app runtime retrieval remain follow-up work.

Working starter apps include Workout tracker, Smart reminders, Monthly budget, Focus timer, F1 countdown, Market math, Daily fuel and Quick reflex. They have persistent local records and interactive widgets, and remain editable through chat. Presentation examples and a prepared parking build are also included. See [starter apps](docs/starter-apps.md) for behavior, packaging, reminder delivery limits and testing.

## Architecture

```mermaid
flowchart TD
  user["User conversation + attachments (files, images, websites, audio, etc.)"] --> intake["Intent intake and route selection"]
  intake --> chat["Conversational answer"]
  intake --> summary["Intent summary"]
  intake --> edit["App-edit request"]
  summary --> builder["App builder / edit agent"]
  edit --> builder
  builder --> artifact["Validated manifest + React/TypeScript artifact"]
  artifact --> frame["Sandboxed local app frame"]
  frame --> bridge["Validated Inscribe SDK bridge"]
  bridge --> storage["Host-owned, app-scoped IndexedDB records"]
  edit --> legacy["Legacy UINode editor for older apps"]
```

### Application shell

`src/app/components/shell` owns the frame around routed content: sidebar, dock, and main view. Routes are deliberately small:

- `/` is the intent/lobby experience.
- `/app/:id` hosts a saved micro-app.
- `/controls` opens a full-width gallery of the sixteen shared React components. Open it from Controls in the home heading. It has its own desktop layout, independent of the mobile shell bounds.
- `/indicators?status=1` is a standalone presentation embed: `1` connecting, `2` working, `3` solving, `4` searching. Missing or invalid statuses default to `1`. It uses the existing app animations, centered in a 280×280 iframe with a 200px canvas and comfortable padding, without the mobile shell or controls. Query parameter changes update the indicator in place.
- `/widgets` is a standalone, static nine-widget presentation artboard with no app shell, chat, navigation or live data. It uses the shared 60px Lisse shape and glass-like controls, arranged in staggered columns. Add `?export=1` for a transparent PNG download at four times the rendered resolution; the export control is excluded from the image.
- `/runtime-lab` tests the legacy runtime. `/code-runtime-lab` is available in development for code-app checks.
- Matching parking-timer requests can use the prepared build rehearsal on this presentation branch. Preview it or disable it in `/code-runtime-lab`; see [prepared build notes](docs/starter-apps.md#prepared-parking-build-rehearsal).

The gallery renders through `codeAppDocument` using the actual `UI.*` components and shared styles in `src/app/services/core/code-app-frame.ts` and `code-app-controls.ts`. Refine those implementations to update both the gallery and generated apps. Showcase content and layout live in `src/app/components/controls-gallery/gallery-content.ts`. Gallery interactions are temporary and have no access to saved app records. Phone preview is the default and is restored by Reset. The gallery scrolls natively inside its iframe, independently of host-owned app scrolling. The toolbar changes accent and preview width or resets the examples; each component's Code button reveals its usage snippet. The gallery includes buttons, inputs, textareas, dropdowns, pill sliders, checkboxes, radios, switches, tabs, progress bars, single-goal progress rings, bar/line/donut charts, and the four layout components. Controls expose keyboard, disabled, and validation states where applicable. Bar, line, and donut charts each have a visible preview and a direct navigation link, with no chart-type tabs. Charts resize with their container and provide keyboard inspection and a data table. Interface text is unselectable; form text, usage snippets, and data tables remain selectable. The vertical navigation on the left stores the selected component in the page URL, such as `/controls#slider`, and restores it after refresh. Clicks and browser history changes jump instantly without recreating the preview sandbox. The sticky toolbar uses a light backdrop blur with an opaque fallback. Controls use restrained color feedback and clear focus outlines, with reduced-motion support.

The home reads the app registry, opens apps, supports ordering, and removes apps. Each record declares its runtime kind. Legacy layouts and new code artifacts are stored separately.

### Conversation and orchestration

`Sidebar` is the product’s orchestration boundary. It passes the latest user turn, chat history, current route, and—when editing—current app JSON to Gemini. A routing prompt selects one of four outcomes:

1. ordinary conversation;
2. a single intake follow-up;
3. a structured intent summary; or
4. an update to the current app.

The intake summary becomes a `ContextService` intent item. `AppBuilderService` uses the latest summary and budgeted source evidence to request a structured code package. It validates the manifest, type-checks and compiles TSX locally, starts the app in a disposable sandbox, and uses diagnostics for bounded repairs under a ten-request limit. Only a checked candidate becomes the active version. Reading failures are visible in attachment cards and build activity; filenames alone are never presented as file contents.

The generated frame has no direct access to the parent DOM or host storage. Records flow through Inscribe's validated bridge. Startup checks do not yet automatically exercise every generated control; the builder is an early vertical slice, not a full self-testing platform.

### Legacy declarative UI runtime

Earlier apps are `UINode` trees. New builds use the code runtime described above. A legacy root may also declare `initialState` and ordered `derivations`.

```text
layout (read-only app definition) --> renderer
state  (user-editable data)       --> bindings and actions
vars   (derived values)           --> bindings only
```

- **Layout** describes the visual tree and supported props.
- **State** holds input values and user-created records.
- **Vars** holds deterministic computed values, recalculated from state in derivation order.

Textbox events write to `state`. Button actions run a small command DSL (`set`, `append`, `removeAt`, `delete`, and `derive`); commands can be piped left-to-right. The runtime recomputes derivations after state changes and once per second so countdowns and other time-based values stay current. See [the runtime specification](docs/ui-runtime.md) for the complete contract and [the builder prompt](docs/ui-runtime-llm-prompt.md) for the generation constraints.

The legacy JSON runtime rejects unsupported nodes. New generated code runs in an opaque-origin sandbox with host-owned SDK checks; the iframe is not a guaranteed CPU quota or a complete security boundary for sensitive data.

### Persistence

Legacy apps use `localStorage` through `UiRuntimeStorageService`:

- `Inscribe.micro-apps.index` stores the app registry.
- `Inscribe.ui-runtime.<runtimeId>.layout` stores each layout.
- `Inscribe.ui-runtime.<runtimeId>.state` stores each app’s mutable data.

By default, new code apps keep versioned artifacts and app-scoped records in IndexedDB, with a lightweight app index in `localStorage`. Optional cloud mode uses Cloud Storage for app bundles and Firestore for metadata/records; the local demo remains explicitly locked to IndexedDB. Cloud mode restores the authenticated user's remote catalog and preserves a separate browser cache. It has no automatic migration, offline write queue or account-recovery UI. See [cloud app persistence](docs/cloud-app-storage.md).

See [the micro-app platform plan](docs/micro-app-platform-plan.md) for the implemented slice, open security questions, and phased roadmap.
See [generated-app design rules](docs/generated-app-design.md) for the builder's visual direction, shared UI kit, and limited design checks.

## Personal context and knowledge base

Personal context should be a product capability, not a hidden prompt dump. Inscribe should give the user a durable, searchable library of information they choose to bring in: documents, notes, structured records, prior app data, preferences, and authorized connected sources.

The system should distinguish three scopes of context:

| Scope | Purpose | Lifetime | Example |
| --- | --- | --- | --- |
| Session context | Helps with the current conversation or build | Until removed/end of session | An attached itinerary PDF |
| App context | Supports one generated app | While the app exists or is connected | A budget app’s transaction export |
| Personal knowledge base | Reusable, user-owned information | Until the user deletes or changes access | Notes, recurring preferences, reference documents |

Each source needs visible provenance, ownership, permissions, and lifecycle controls. A user should be able to see which sources informed an answer, exclude a source from a task, refresh a connected source, delete all derived data for a file, and choose whether a source is session-only, app-only, or reusable personal knowledge.

### RAG: retrieval pipeline

RAG (retrieval-augmented generation) supplies a small, attributable evidence set to model calls. Hybrid keyword and semantic search, fusion, reranking and deduplication select passages under a default 1,600 estimated-token budget. When all permitted content fits, it is returned in full. The cloud backend persists indexed content and isolates users; the local development server keeps temporary data in memory.

```text
Ingest source
  -> extract content and metadata
  -> normalize, segment, and enrich chunks
  -> embed/index with access controls

User request + active app + permitted scopes
  -> understand task and retrieval filters
  -> hybrid search (semantic + keyword + metadata)
  -> rerank, deduplicate, and enforce a context budget
  -> attach cited evidence to the model request
  -> answer/build/update with source references
```

### Context-aware app behavior

RAG should support two distinct patterns:

- **Build-time context:** evidence informs the first version of a micro-app—its fields, seed data, recommendations, and labels.
- **Run-time context:** an app can ask for refreshed, scoped information through explicit, user-visible data capabilities. For instance, a reading tracker may retrieve passages from its designated library, or a planning app may query only its attached project documents.

The current runtime’s `fetch` action is intentionally a placeholder. A production version should replace it with typed capability calls, explicit source scopes, loading/error states, result schemas, audit logs, rate limits, and consent. It should never become a generic “model can read everything” command.

## Development

Follow [Run locally](#run-locally) for dependencies, private configuration and startup. To validate the frontend, starter apps and RAG backend without calling live Gemini services:

```bash
npm run build
npm test -- --watch=false
npm run test:starters
npm --prefix functions/retrieval test
npm --prefix functions/retrieval run typecheck
npm --prefix functions/retrieval run build
```

Backend tests use deterministic embeddings and memory storage. Firestore/Storage emulator tests and a deployed Firebase/Gemini smoke test are separate; passing local checks does not certify a cloud deployment. See [retrieval validation and rollout](docs/retrieval-integration.md#validation-and-rollout).

`npm start` and `npm run build` generate the pinned React runtime and browser TypeScript compiler in ignored `public/micro-app-toolchain/`. The compiler loads only during new code-app builds. New app records stay in this browser's IndexedDB; use `/code-runtime-lab` in development to install a disposable reference app for manual create/edit/delete checks.

Build progress and checked previews appear in the app's normal `/app/:id` screen. Closing the chat does not stop a build as long as the browser page stays open. During an update, the saved version remains available until a checked candidate is ready; preview interactions use temporary copies of the app's records. After a successful save, the screen switches to the installed version and its real data. Visual redesign requests use bounded CSS overrides and preserve the app code and records; other edits try exact code replacements before a full regeneration. Reloading or closing the browser page still interrupts an in-progress build.

Gemini configuration is read from `src/environments/environment.ts`. Keep API keys out of committed source for any shared or production deployment; use a backend proxy or secure environment configuration instead.
