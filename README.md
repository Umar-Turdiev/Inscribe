# Inscribe

Inscribe is a personal micro-app maker for turning personal intent into useful apps that are tailored to one's self.

Instead of starting with a blank spreadsheet, dashboard template, or sequence of forms, a person describes what they want to accomplish. Inscribe clarifies the request, uses the relevant context, generates a small purpose-built application, and keeps that application alive as the person works.

## Product vision

Most software asks people to adapt their work to a pre-built product. Inscribe reverses that relationship. The user supplies an outcome, and the system creates the narrow interface, data model, and interactions needed to support it.

The long-term vision has four principles:

- **Intent first.** Conversation is the entry point. The assistant identifies the user’s goal, entities, actions, fields, and useful presentation before a UI is created.
- **Apps are generated but bounded.** The model creates a declarative UI specification rather than arbitrary code. A trusted runtime decides what can render and what can be mutated.
- **Personal context is useful only when it is controlled.** A user’s files, preferences, history, and connected sources should inform answers and generated apps only when they are relevant, permitted, and inspectable.
- **Everything remains editable.** A user can ask to revise an app in plain language. The model updates the app specification while preserving the parts that already work.

Inscribe is therefore both an application builder and a personal context layer. The builder provides an immediate interface for a task; the context layer eventually lets that interface understand the user’s own information without making the user repeatedly explain it.

## What works today

The repository contains the client-side MVP of that system:

- An Angular 21 single-page application with a lobby, chat sidebar, app dock, and micro-app routes.
- Gemini intake user intents and asks at most one essential follow-up question, produces a structured intent summary, and can trigger a build.
- A constrained UI runtime that renders JSON layouts using `stack`, `card`, `label`, `textbox`, and `button` primitives.
- A small state/action/derivation model for interactive generated apps, including dynamic lists, computed KPIs, and time-driven values.
- Natural-language updates to an open micro-app: the edit agent receives the current layout and returns a complete revised layout when the requested change is supported.
- Browser-local persistence for the app index, each generated layout, and each app’s mutable state.

The current attachment flow accepts files and presents them as context in the interface. At present, the builder receives file names and detected file types—not extracted file contents, semantic search results, or a persistent knowledge base. The RAG design below describes the intended next layer, not a capability that is already implemented.

## Architecture

```mermaid
flowchart TD
  user["User conversation + attachments (files, images, websites, audio, etc.)"] --> intake["Intent intake and route selection"]
  intake --> chat["Conversational answer"]
  intake --> summary["Intent summary"]
  intake --> edit["App-edit request"]
  summary --> builder["App builder / edit agent"]
  edit --> builder
  builder --> layout["Validated declarative UINode JSON"]
  layout --> runtime["UI runtime + action/event loop"]
  runtime --> storage["Local app layouts and mutable app state"]
```

### Application shell

`src/app/components/shell` owns the frame around routed content: sidebar, dock, and main view. Routes are deliberately small:

- `/` is the intent/lobby experience.
- `/app/:id` hosts a saved micro-app.
- `/runtime-lab` is a runtime test surface.

The dock reads the app registry, opens an app, supports ordering, and removes apps. A micro-app record is intentionally lightweight—ID, title, and creation time—while the full layout is stored separately.

### Conversation and orchestration

`Sidebar` is the product’s orchestration boundary. It passes the latest user turn, chat history, current route, and—when editing—current app JSON to Gemini. A routing prompt selects one of four outcomes:

1. ordinary conversation;
2. a single intake follow-up;
3. a structured intent summary; or
4. an update to the current app.

The intake summary becomes a `ContextService` intent item. `AppBuilderService` uses the latest summary and available attachment metadata to prompt the builder model. It requests JSON only, strips accidental code fences, parses the result, validates every node against the runtime allowlist, normalizes bindings, and retries once on invalid output. It then creates a title, saves the layout, and navigates to the generated app.

This separation matters: the conversational model helps understand the request; the builder model emits an executable—but tightly constrained—artifact; the runtime remains responsible for execution.

### Declarative UI runtime

Generated apps are `UINode` trees, not generated Angular or JavaScript source. The root may also declare `initialState` and ordered `derivations`.

```text
layout (read-only app definition) --> renderer
state  (user-editable data)       --> bindings and actions
vars   (derived values)           --> bindings only
```

- **Layout** describes the visual tree and supported props.
- **State** holds input values and user-created records.
- **Vars** holds deterministic computed values, recalculated from state in derivation order.

Textbox events write to `state`. Button actions run a small command DSL (`set`, `append`, `removeAt`, `delete`, and `derive`); commands can be piped left-to-right. The runtime recomputes derivations after state changes and once per second so countdowns and other time-based values stay current. See [the runtime specification](/Users/ut/Repo/GitHub/Inscribe/docs/ui-runtime.md) for the complete contract and [the builder prompt](/Users/ut/Repo/GitHub/Inscribe/docs/ui-runtime-llm-prompt.md) for the generation constraints.

The important safety property is that a model cannot invent a new widget, execute arbitrary JavaScript, add arbitrary CSS, or access data through the UI JSON. Unsupported output is rejected rather than interpreted.

### Persistence

The MVP uses `localStorage` through `UiRuntimeStorageService`:

- `Inscribe.micro-apps.index` stores the app registry.
- `Inscribe.ui-runtime.<runtimeId>.layout` stores each layout.
- `Inscribe.ui-runtime.<runtimeId>.state` stores each app’s mutable data.

This makes the prototype simple and private to one browser profile, but it is not multi-device sync, a durable server-side store, or a knowledge base. Production persistence should replace this port without changing the runtime’s public model.

## Personal context and knowledge base

Personal context should be a product capability, not a hidden prompt dump. Inscribe should give the user a durable, searchable library of information they choose to bring in: documents, notes, structured records, prior app data, preferences, and authorized connected sources.

The system should distinguish three scopes of context:

| Scope | Purpose | Lifetime | Example |
| --- | --- | --- | --- |
| Session context | Helps with the current conversation or build | Until removed/end of session | An attached itinerary PDF |
| App context | Supports one generated app | While the app exists or is connected | A budget app’s transaction export |
| Personal knowledge base | Reusable, user-owned information | Until the user deletes or changes access | Notes, recurring preferences, reference documents |

Each source needs visible provenance, ownership, permissions, and lifecycle controls. A user should be able to see which sources informed an answer, exclude a source from a task, refresh a connected source, delete all derived data for a file, and choose whether a source is session-only, app-only, or reusable personal knowledge.

### RAG: how retrieval should work

RAG (retrieval-augmented generation) should supply a small, relevant, attributable evidence set to a model call. It should not send the entire knowledge base to every prompt.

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

Install dependencies and run the development server. For a fresh checkout,
copy `src/environments/environment.example.ts` to
`src/environments/environment.ts` and set your own Gemini API key and models.
The local `environment.ts` file is ignored by Git.

```bash
npm install
npm start
```

Open `http://localhost:4201/`. Other useful commands:

```bash
npm run build
npm test
```

Gemini configuration is read from `src/environments/environment.ts`. Keep API keys out of committed source for any shared or production deployment; use a backend proxy or secure environment configuration instead.
