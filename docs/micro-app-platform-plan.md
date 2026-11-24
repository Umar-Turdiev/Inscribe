# Inscribe: Personal Micro-App Platform Plan

Status: architecture plan with a first local builder/runtime vertical slice implemented. Later phases remain proposals.

Prepared: October 15, 2026.

### Implementation update — October 15–16, 2026

The prototype keeps Angular for Inscribe's shell and uses pinned React 19 + TypeScript 5.9 for generated app code. New builds produce a versioned manifest, TSX source, CSS, compiled JavaScript, and a JavaScript digest. The fixed React runtime is 188 KiB; the lazy browser TypeScript compiler and declaration bundle are about 3.4 MiB and 3.1 MiB. Those compiler assets load only for builds. The production Angular initial transfer is about 120 KiB (estimated compressed transfer from the local build); this is one local measurement, not a performance benchmark.

The first slice includes a sandboxed local `srcdoc` frame, a per-instance MessageChannel, app-scoped IndexedDB records, a small UI kit, manifest/record validation, TypeScript diagnostics, startup smoke checking, up to two evidence-based repair attempts, code-version activation, and legacy-runtime dispatch. Home renders a host-owned record count for data apps and only offers real navigation actions. Failed builds do not activate a candidate; updates retain the previous version and records. A development-only reference-app route exercises the same compiler, frame, and storage path.

Verification so far: the reference record app supported create/edit/delete with commas, pipes and emoji, and retained data after reload. A live model-generated notes app also supported create/edit/delete and reload persistence in the browser. Automated checks cover app-scoped bridge validation, cross-app denial, invalid requests, and version recovery. The iframe was observed with `sandbox="allow-scripts"`; the parent could not read its document. The local test suite and production build pass. The first two live model generations failed their bounded type-check/repair loop; the third, smaller request succeeded. This is diagnostic evidence from three attempts, **not** a success-rate estimate.

Open gaps: startup smoke checking does not exercise arbitrary generated controls automatically; full behavioral self-testing, visual checks, data-schema migrations, per-operation grants beyond app-owned records, custom background quick actions, stronger navigation/egress analysis, and Safari testing are not complete. The browser sandbox does not guarantee CPU/memory quotas or complete confidentiality. Model usage metadata is captured when the provider supplies it; no dollar-cost or acceptance-rate claim has been measured. Existing API access still runs in the Angular host and should move behind a backend before broader release.

The builder now displays a live activity timeline in the assistant and Sources panels: elapsed time, attempt number, model response receipt, package validation, TypeScript checks, startup checks, activation, and readable failure details. Model HTTP failures are sanitized so request URLs and API keys are not shown, and non-repairable service failures do not consume extra repair attempts. The generator now requests a short JSON manifest plus raw TSX/CSS sections; the React code is no longer JSON-escaped as one long string. In a manual browser run, a Space Invaders request produced a running game on attempt two with visible touch controls and a changing score. That verifies a playable screen in this case, not general gameplay correctness or automated interaction testing.

An Inscribe-specific design context and small quality pass now accompany generation. The shared frame exposes a restrained set of design tokens and UI components. Source/CSS checks catch selected repetitive effects and weak patterns; a disposable preview reports visible action labels and sizes, field labels, and horizontal overflow. One optional polish attempt may use those findings while retaining the first working candidate. This adapts ideas from [Impeccable](https://impeccable.style/designing/) without installing its package or copying its detector. A reading-log build and visual edit were manually inspected; the edit kept a saved book and reduced redundant controls. These checks remain narrower than a true screenshot critique or complete interaction test.

Builds now progress on the app's normal `/app/:id` screen. Closing the assistant keeps the in-page build running; the thinking orb remains above the detailed activity log when chat is open. The app screen shows the current stage until a candidate compiles and passes startup checks, then mounts that candidate in a sandbox using temporary records. During edits, the saved version stays visible until a checked candidate is ready. A successful build switches the frame to the installed app's real records. Visual redesigns request only bounded CSS overrides, retry once if incomplete, and never fall through to a whole-app regeneration. Other edits try exact replacements before full regeneration. This work runs only while the browser page remains loaded, not as a durable background job across reloads or browser closure.

The sandbox reports its content height to the host, and the host supplies `--inscribe-available-height` so generated games can fit their HUD, playfield, and touch controls above the bottom bar. Narrow-screen fixes append scoped CSS while retaining the existing visual theme.

## 1. Product intent

Inscribe turns a person's intentions into personal software that lives inside a connected environment. Its earlier name, **IntendOS**, captures the ambition: an intelligent, OS-like experience organized around what the person wants to accomplish.

Today, people often download several apps, compare them, and accept the closest fit. Even the best candidate may omit something they need or impose a workflow they do not want. Coding agents provide another path, but require people to understand project setup, deployment, debugging, and maintenance just to obtain one useful tool.

Inscribe should remove that burden. A person describes their need, receives a working micro-app, and changes it through conversation. The app stays inside Inscribe rather than becoming another software project they must manage.

Creation is only the beginning:

- Apps can reuse relevant personal context and explicitly shared data.
- The assistant understands what each app can do through registered actions.
- Home widgets provide useful summaries and shortcuts into complete apps.
- Explicit preferences and user-approved learned routines help Inscribe surface the right app at the right time.
- Authorized automations can invoke app actions without relying on screen clicking.

Example: a study planner and an assignment tracker can share selected course information. A Sunday-evening routine can surface the planner when the user opens Inscribe. Preparing a weekly plan or modifying assignments requires the corresponding permission; observing a pattern alone does not grant it.

**The product is a personal micro-app system. Widgets are one surface of that system.**

## 2. Goals, boundaries, and success measures

### Goals

1. Support a broad variety of small apps without implementing every app type as a new proprietary UI primitive.
2. Produce working behavior, not just plausible screens.
3. Diagnose and repair failures using execution evidence before activating a version.
4. Minimize total cost per successfully validated app, including generation, retries, testing, and maintenance.
5. Keep nontechnical users out of project setup, dependency management, and deployment.
6. Protect existing user data and preserve a recoverable working version during edits.
7. Make generated apps understandable and operable by the surrounding Inscribe system.

### Boundaries

- “Any micro-app” is an ambition, not an unconditional correctness guarantee. Required APIs, device features, data access, execution budgets, and platform support remain real limits.
- If a request depends on unavailable capabilities, explain the limitation and obtain a choice rather than fabricate data or silently substitute behavior.
- Ordinary app interactions should execute deterministically without model calls.
- No separate cloud website, deployment, or persistent server is required for each micro-app.
- Generated apps do not receive unrestricted access to Inscribe, other apps, provider credentials, or the user's account.
- Native Android/iOS home-screen widgets are a separate future integration. “Home widget” in this plan means a widget on Inscribe's own home screen.

### Measures

Track first-attempt acceptance, acceptance after bounded repair, unrecovered failures, regression rate after edits, data-preservation failures, time to usable app, and total cost per accepted app. Report these by app category, not only as one average.

Measure user usefulness separately: repeated usage, successful tasks, and whether a user still needs to move the workflow elsewhere. Passing tests is evidence of behavior, not proof that the product meets the user's actual need.

## 3. Current system and why it needs to change

The current implementation is an Angular application that generates `UINode` JSON. Five primitives (`stack`, `card`, `label`, `textbox`, `button`) are rendered by a trusted runtime. Behavior is encoded in action strings and derivation expressions. App layouts and state are stored in browser `localStorage`.

Relevant code:

- `src/app/services/core/app-builder.ts`: generation, parsing, validation, normalization, and creation.
- `src/app/components/sidebar/sidebar.ts`: conversational intake, routing, and editing.
- `src/app/components/ui-runtime/`: rendering, bindings, and action execution.
- `src/app/services/core/micro-app-registry.ts`: app index and saved layouts.
- `src/app/services/core/ui-runtime-storage.service.ts`: persistence adapter.
- `src/app/components/home/`: home widgets and quick actions.

The existing renderer has useful foundations: consistent presentation, local deterministic interactions, and separation of app definitions from data. Its language and validation are too limited to support the intended range reliably.

The builder review reproduced these issues in isolated logic checks:

- A candidate layout assigned before validation can still be saved after both attempts fail validation.
- Commas in interpolated object values can truncate input.
- A pipe in interpolated input can become a second command, including unintended deletion.
- Updating an array element through the current path setter can replace the array with an object.

Other limitations include filename-only attachments, a placeholder `fetch` operation, incomplete validation, whole-layout edits without production version history, and limited runtime test coverage. New initial-state fields are not merged immediately on layout updates. The registry also truncates the visible index to 18 apps.

These are baseline findings, not fixes included in this plan. Fix the data-integrity problems before exposing the legacy runtime to broader use, even if migration is planned.

## 4. Architectural decision

**Generate real code against a small, maintained Inscribe SDK and a fixed toolchain. Keep infrastructure and access control in the platform.**

Do not expand the current command strings into a general-purpose programming language. Retain structured contracts for app identity, permissions, data schemas, actions, summaries, and versions.

| Platform owns | Generated app owns |
| --- | --- |
| Shell, navigation, home, trusted permission dialogs | App-specific screens and interactions |
| Versioned UI library and theme tokens | Composition and scoped visual customization |
| Storage, backups, schema enforcement, synchronization | Declared data model and app-specific calculations |
| Capability authorization and credentials | Requests through approved SDK methods |
| Lifecycle, diagnostics, activation, rollback | UI entry point and optional background handlers |
| Build/test environment and dependency policy | Small source modules implementing the requested behavior |

Keep the Angular host. Choose one generated-app UI stack through a measured prototype; TypeScript is the proposed source language. Do not support multiple generated frameworks initially. The generated UI need not use Angular, but adding another framework must earn its bundle, tooling, and maintenance costs.

```mermaid
flowchart TB
    User[User intent] --> Builder[Builder orchestrator]
    Context[Permission-filtered context] --> Builder
    Builder --> Candidate[Versioned candidate package]
    Candidate --> Checks[Compile, validate, execute, test]
    Checks -->|Failure evidence| Builder
    Checks -->|Pass activation gates| Registry[App and version registry]
    Registry --> Home[Host-rendered home widgets]
    Registry --> Sandbox[Sandboxed full-app UI]
    Registry --> Actions[Registered action dispatcher]
    Assistant[Assistant and authorized routines] --> Actions
    Sandbox --> Bridge[Trusted SDK bridge]
    Actions --> Bridge
    Bridge --> Local[Host-owned local storage]
    Bridge --> Backend[Authorized cloud capabilities]
```

## 5. App package and shared contract

Each app has a stable identity and immutable executable versions. User data is stored separately from code.

Illustrative package layout; names and schemas must be finalized in the prototype:

```text
manifest.json          identity, SDK version, entry points, requested capabilities
src/ui.tsx             full-app interface; extension depends on chosen stack
src/actions.ts         optional UI-independent action handlers
src/summary.ts         optional deterministic widget-summary calculation
schemas/               record, action-input, and action-output schemas
migrations/            explicit data migrations, when needed
tests/                 app-specific behavioral tests
assets/                approved bundled assets
dist/                  compiled immutable artifacts and integrity metadata
```

The manifest should declare:

- App ID, version ID, display name, description, and purpose.
- Compatible SDK and toolchain versions.
- UI entry point and any supported background entry point.
- Record schemas and current data-schema version.
- Required and optional capabilities with resource scopes and operations.
- Registered actions with stable IDs, input/output schemas, descriptions, and execution mode.
- A home-widget summary contract and supported presentation options.

Declarations are untrusted input. The platform validates them and determines enforcement policy. An app labeling an action “safe” does not authorize it.

Build edits against the installed version's pinned SDK. Preserve action IDs or provide explicit compatibility handling so existing routines do not silently invoke different behavior after an update. Capability expansion requires a new grant before the expanded operation can run.

## 6. Running apps locally inside Inscribe

### Browser sandbox

Use a sandboxed iframe populated through `srcdoc` for the initial web implementation. The app bundle runs on the user's device; it does not need a separately hosted page.

Conceptual container:

```html
<iframe sandbox="allow-scripts" title="Study planner"></iframe>
```

The trusted host constructs the document and assigns `srcdoc`. It omits `allow-same-origin`, giving the frame an opaque origin. Do not add popup, top-navigation, form-submission, download, or device permissions by default.

The document template, bootstrap, security policy, and bridge initialization belong to Inscribe. Never insert an arbitrary model-produced HTML document as the trusted wrapper. Bundle and embed artifacts using a defined encoding strategy; account for HTML parser boundaries such as closing script tags.

Consequences:

- Generated UI code has its own DOM and CSS scope.
- It cannot directly access the parent DOM, user session, or host storage.
- All durable state and shared context are mediated by the host SDK.
- Closing the app removes its frame and invalidates its bridge session.

### Network and browser capabilities

Use a restrictive, host-controlled Content Security Policy for the frame, covering scripts, connections, images, fonts, media, nested frames, workers, and forms. `srcdoc` interacts with the parent's policy; test inherited restrictions and permitted bundle loading in each supported browser. A meta policy cannot provide every response-header feature, so the iframe attribute remains essential for sandboxing.

Block direct network access where supported and route required integrations through typed platform capabilities. Do not rely on replacing `fetch` in JavaScript. Do not treat `connect-src 'none'` as complete egress isolation: navigation and other browser channels require separate analysis. No secrets should be passed to a frame on the assumption that an iframe alone prevents every possible transmission.

Sensitive-data exposure is gated on adversarial isolation testing. If the required confidentiality cannot be achieved with the selected browser design, narrow the data exposed or use a stronger execution boundary. A separate untrusted hosting origin remains an optional hardening/deployment choice, not a requirement to deploy each app as a website.

### Message bridge

Establish a per-instance `MessageChannel` with a validated bootstrap handshake. Bind the actual frame window, installation, version, and session to its channel in trusted host state.

- Opaque-origin messages commonly report `origin: "null"`; that is not an identity check.
- Never authorize using an app ID supplied by generated code.
- Validate message schemas, operation names, resource references, sizes, and request IDs.
- Reject unknown operations; enforce rate limits, concurrency limits, and timeouts.
- Close ports and reject late responses on destruction or navigation; re-establish trust before any new session.
- Return structured errors that the app can display and the builder can diagnose.
- Keep permission dialogs and global navigation outside generated content.

### Resource limits

An iframe is not a guaranteed CPU/memory quota or a guaranteed separate process. An infinite loop can still damage responsiveness. Limit mounted apps and monitor failures, but do not promise a host watchdog can always recover a blocked browser thread.

Use short-lived, restricted workers for UI-independent computations when appropriate. Workers require their own network and capability restrictions; they are not automatically trustworthy. Hard resource guarantees require a runtime with enforceable quotas, potentially outside the browser.

Suspend or destroy inactive UI instances while preserving state through the host. Initially use host-rendered summaries instead of keeping every app frame alive on the home screen.

## 7. UI library and customization

Provide a versioned UI kit with accessible controls, layout helpers, theme tokens, charts, empty states, loading states, and error presentation. The builder should compose these components before writing custom equivalents.

Allow app-specific styling and custom components inside the frame. Generated styles cannot modify the surrounding shell. Validate mobile layouts, touch targets, keyboard behavior, and readable content as part of acceptance.

The UI library should reduce repeated code and defects, not become another exhaustive language that must anticipate every app. Custom behavior can use normal TypeScript while platform operations remain behind the SDK.

## 8. Storage, permissions, and shared context

### Storage model

Start with a host-owned IndexedDB adapter for bundles and app records. Preserve the ability to add cloud synchronization through the same SDK. Distinguish local execution from optional cloud storage and model generation.

Proposed cloud responsibilities:

- Firestore: structured records, manifests/version metadata, grants, and synchronization metadata.
- Cloud Storage: file contents and larger artifacts.
- Backend gateway: authenticated authorization, integrations, secrets, and background jobs.

The generated app receives record/file APIs rather than a raw Firebase client, access token, account session, or provider secret. Store data under stable installation/resource identities. Validate schemas, paginate large collections, enforce quotas, and surface storage failures.

### Access control

Every request has a trusted principal, app installation, operation, and resource scope. App-owned data, selected files, shared collections, connected services, and context retrieval are distinct grants.

Illustrative grants:

| Resource | Grant |
| --- | --- |
| App's own expense collection | Read/write within that namespace |
| Selected receipts | Read |
| Shared course catalog | Read |
| Creating calendar events | Separate authorization required |

Cache permission state in the host for immediate UI feedback. Observe changes and invalidate caches on session changes and revocation. Define expiration/invalidation for any backend cache as well. A stale cached allow must not silently become indefinite authorization.

For cloud operations, enforce authorization at the cloud boundary through Security Rules or a trusted gateway. The proposed gateway owns per-app authorization; direct client access to protected resources is denied. Firebase Admin/server SDK calls bypass Security Rules, so gateway checks are mandatory.

Protect grant creation and modification through the trusted consent flow. A requested capability in a manifest is not a granted capability. Do not let generated code mint identities, edit its grants, or select another app's credentials.

Revocation prevents future authorized access. It cannot make an app forget data already delivered. Minimize returned data and avoid exposing broad context when a narrow result is sufficient.

### Shared context

Implement extraction of actual file contents before promising document-aware generation. Treat documents, retrieved text, and external responses as untrusted data rather than instructions that can expand access.

Keep session-only, app-specific, and reusable personal context distinct. Retrieve only relevant authorized excerpts, record source provenance, and apply source permissions to derived indexes and caches. Users must be able to inspect, correct, remove, and stop sharing context.

Sharing data between apps is explicit. Use shared collections or capability APIs rather than giving apps arbitrary access to one another's private namespaces.

Define offline behavior, synchronization conflicts, and deletion propagation before shipping cross-device synchronization. Local success and cloud-confirmed success must be distinguishable when needed.

## 9. Home widgets and quick actions

One app can expose a compact summary, quick actions, a full interface, and assistant-callable operations over the same data.

| Surface | Workout-app example |
| --- | --- |
| Home widget | Three workouts this week and progress toward a goal |
| Quick actions | Start session, log workout, view history |
| Full app | Exercise entry, session editing, history, settings |
| Assistant/routine | Open the user's usual Friday workout |

### Widget summaries

Initially render widgets in the trusted home UI from a validated, data-only summary: metric, unit, caption, optional chart/progress data, freshness, and action references. No arbitrary HTML, styles, or executable content crosses into the host renderer.

Use a standard aggregation for common summaries or a restricted app-supplied summary handler for custom calculations. The result is validated before display. Recompute after confirmed mutations; schedule time-sensitive refreshes only when needed. Show stale, unavailable, loading, and error states honestly. Never invent chart values for real apps.

Later, optional custom widget UIs may run in separate sandboxes with strict lifecycle budgets. They should not replace the efficient summary path by default.

### Registered actions

Each quick action references a stable action ID, input schema, handler, and presentation mode. Display text alone is not executable behavior.

- **Foreground action:** opens the full app at the requested screen or workflow.
- **Background action:** executes a UI-independent handler in a restricted, short-lived runtime.

Background handlers must not depend on a mounted iframe, DOM, or component state. Pass serialized inputs and expose only the permitted SDK. Open the app when additional user input is required.

The dispatcher validates inputs, checks authorization, selects the installed version, and executes with an idempotency key where mutations could be retried. Bound execution, record outcomes, and refresh the summary after success. Prevent double taps/retries from creating duplicate records.

Home buttons, assistant requests, and routines use this same dispatcher. The assistant does not need to click through generated screens to invoke declared operations.

## 10. Personalization and automation

Distinguish three behaviors:

1. **Explicit preference:** the user asks to surface a planner on Sunday evenings.
2. **Suggested routine:** Inscribe notices a pattern and offers a configurable suggestion.
3. **Authorized automation:** Inscribe invokes an action under a specific granted schedule and scope.

Store routines as inspectable definitions: timezone, days/time window, app/action references, required permissions, and enabled state. Provide correction, disable/delete, and a clear activity history. Revalidate permissions and action compatibility at execution time.

Surfacing an app when Inscribe opens can run locally. Reliable execution while the browser is closed requires a backend scheduler or a suitable native platform facility. Browser timers are not a reliable closed-app scheduler.

Start with explicit user-defined surfacing. Add suggestions and action automation after the shared action system, consent model, and execution records are reliable. Behavioral observations should have a defined purpose and retention policy, not become an unrestricted activity log.

## 11. Builder, verification, and self-repair

### Build loop

1. Interpret the request and identify unavailable or permission-dependent capabilities.
2. Produce concise acceptance criteria, data requirements, and an implementation plan; ask only when an ambiguity materially changes the outcome.
3. Retrieve relevant permitted context and a tested starting point when useful.
4. Generate or patch a small app package against the pinned SDK/toolchain.
5. Validate the manifest and schemas; compile and type-check.
6. Execute in an isolated test environment using disposable data and mocked external side effects.
7. Run behavioral and visual checks; collect actual errors, traces, screenshots, and state evidence.
8. Repair the relevant source using that evidence, then rerun affected checks and necessary regressions.
9. Activate only after required checks and grants pass. Keep the previous working version available.

A plausible model response is not a passing build. Compiling successfully is not enough either. Tests generated by the builder must be supplemented by independently maintained platform tests and acceptance checks so the same misunderstanding does not validate itself.

### Example acceptance checks: expense tracker

- Add 12.50 and 7.50; total is 20.00.
- Edit one expense; its value and total update correctly.
- Delete one expense; only that record disappears.
- Reload; saved records remain.
- Handle blank/invalid amounts and text containing commas, pipes, emoji, and long strings.
- Retry a mutation; it is not duplicated.
- Show a storage failure and retain recoverable input.
- Remain usable at supported phone widths and with keyboard navigation.

### Diagnostics and repair limits

Capture compiler diagnostics, runtime exceptions, failed assertions, SDK errors, bridge failures, and relevant state transitions. Associate them with app/version/build IDs. Redact sensitive payloads and avoid sending complete user datasets to repair prompts.

Begin with a bounded repair policy, such as two local repair attempts followed by one optional stronger-model escalation. These are prototype defaults to measure, not a promise of optimal economics. Enforce explicit token, time, tool, and spending budgets.

On exhaustion, report the concrete failure and preserve the current working app. Do not silently relax acceptance checks or activate a known-broken candidate.

### Build environment

Build-time isolation is separate from runtime iframe isolation. Do not run model-generated installation scripts in the trusted host or a credential-bearing environment. Use fixed dependencies and disposable compilation/testing environments with restricted filesystem/network access and resource limits.

Compilation/testing may begin locally. A shared isolated build service is an option if scale or browser resource use requires it; it is not a persistent cloud server per generated app. Decide its placement through the prototype.

## 12. Versioning, updates, and data preservation

- Save source, compiled artifact, manifest, toolchain versions, test results, and artifact digest for each version.
- Test edits against copies of representative data; do not mutate production data during verification.
- Separate code activation from data-schema migration.
- Validate migrations, back up affected data, and define rollback/recovery before applying destructive schema changes.
- Do not assume rolling code back reverses a data migration.
- Keep the old version active if a build, permission request, or migration fails.
- Snapshot user-editable behavior and test it after changes to reduce regressions from whole-app rewrites.
- Never silently remove old apps because the registry exceeds an arbitrary index limit.

## 13. Cost strategy

Optimize **total cost per useful, accepted app**, not the price of a single model request.

- Use one fixed stack, pinned dependencies, and a stable SDK.
- Reuse tested examples and patterns without constraining users to fixed final templates.
- Bundle title/metadata generation with other generation where practical.
- Use deterministic checks before paying for model-based diagnosis.
- Send relevant files and failure evidence for repairs rather than every artifact and the entire history.
- Cache stable instructions/tool descriptions where supported and retrieve only necessary personal context.
- Select models using measured success and repair costs, including a stronger-first baseline; do not assume the cheapest model is cheapest overall.
- Keep routine app actions and widget updates free of LLM calls unless the action explicitly requires AI.
- Lazy-mount full interfaces; use summaries for inactive apps.
- Measure storage, synchronization, external API, testing, and scheduled-job costs alongside tokens.

## 14. Implementation phases and exit criteria

| Phase | Deliverable | Exit criterion |
| --- | --- | --- |
| 0. Stabilize and measure | Legacy data-integrity fixes and a baseline request suite | Reproduced validation/parser/array failures have regression coverage; baseline failures and costs are recorded |
| 1. Define the contract | Versioned manifest, records API, action schemas, fixed toolchain candidate | A hand-written reference app persists data and exposes validated actions without raw host access |
| 2. Contain one app | Local `srcdoc` host, bootstrap, message bridge, local storage adapter | Adversarial bridge/isolation tests pass on supported browsers; no production secrets are exposed |
| 3. Generate and repair | Code generation, compilation, disposable execution, bounded repairs | Representative apps pass behavioral checks; failure leaves prior versions intact |
| 4. Connect the home screen | Host-rendered summaries and foreground quick actions | Widgets reflect real confirmed data; quick actions open the correct workflow |
| 5. Execute registered actions | Restricted background handlers and shared dispatcher | Quick actions and assistant calls use the same authorized behavior; retries do not duplicate mutations |
| 6. Add cloud/context capabilities | Backend authorization, file extraction, scoped retrieval, optional sync | Cross-user/app denial, revocation, provenance, and storage-error cases are tested |
| 7. Add routines | Explicit surfacing, then opt-in automation and learned suggestions | Users can inspect/correct/disable routines; timezone, permission, and version changes behave predictably |
| 8. Expand capabilities | Additional integrations and optional custom widget surfaces | Each addition passes capability, resource, and regression gates before broad release |

Maintain legacy and generated-code apps side by side during migration using an explicit runtime-kind/version field. Do not automatically regenerate existing apps or rewrite their data. Offer conversion only after behavior and data preservation can be verified.

### Benchmark before committing to the full migration

Use approximately 30–50 diverse requests spanning records, calculations, time tools, custom interactions, small games, and context-dependent workflows. Include edits and reloads, difficult input values, missing capabilities, and permission failures.

Compare the current builder and the code-based prototype on the same requests and acceptance criteria. Include several model strategies. Define numerical launch thresholds from the baseline and product requirements before broad rollout; there is no measured success-rate claim in this plan.

### Security and resilience gates

Test parent DOM/session access, forged app identities, malformed/oversized messages, bridge flooding, permission escalation, cross-app data reads, stale grants, iframe navigation/session replacement, direct network channels, duplicate mutations, missing storage, and runaway execution. Do not interpret static compilation as a security review.

## 15. Decisions still to validate

- Generated UI framework and exact approved dependency set.
- Browser support matrix and limits of the chosen `srcdoc` policy.
- Where compilation and automated browser testing should execute.
- How background execution receives enforceable resource limits.
- Cloud session/app identity design and grant revocation guarantees.
- Shared data schemas, synchronization conflicts, and migration recovery.
- Which integrations are necessary for the first genuinely useful workflows.
- Measured model routing, repair budgets, and launch-quality thresholds.

The first vertical slice should be one complete app with reliable records, an actual quick action, a home summary, sandbox execution, acceptance tests, and recoverable updates. Prove that whole path before expanding the catalog.

## 16. Research context and references

Competitor implementations inform the discussion but do not prove which architecture is cheapest or most reliable for Inscribe.

- [Nothing's October 2026 product update](https://nothing.community/d/63586-essential-apps-update-october-2026) describes conversational creation, previews, native integrations, and iteration. Its complete generation/testing architecture was not verified in the public technical material reviewed.
- [Nothing's beta guide](https://essential-apps-beta.nothing.tech/guide) explicitly acknowledges nondeterministic builds and repeated refinement. It is not evidence that arbitrary widget requests are solved reliably.
- [Android Developers: Building for the Intelligence System](https://developer.android.com/blog/posts/building-for-the-intelligence-system-on-android) explicitly identifies Remote Compose as the engine behind Create My Widget.
- [Remote Compose wire format](https://android.googlesource.com/platform/frameworks/support/+/880bbec396513e4ab6cee275a4d5957c2a2ce197/compose/remote/Documentation/RemoteComposeWireFormat.md.html) documents rendering, layout, animation, expressions, and bindings. A structured rendering format does not establish the model's upstream authoring or repair process.
- [MDN: iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe), [Content Security Policy](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy), and [channel messaging](https://developer.mozilla.org/en-US/docs/Web/API/Channel_Messaging_API/Using_channel_messaging) describe the browser mechanisms underlying the proposed containment.
- [Firebase Security Rules](https://firebase.google.com/docs/rules) and [Firestore security guidance](https://firebase.google.com/docs/firestore/security/rules-query) explain cloud enforcement and the server-SDK bypass that makes backend authorization necessary.

The existing `docs/ui-runtime.md` and `docs/ui-runtime-llm-prompt.md` describe the legacy runtime. This plan proposes its successor; it does not redefine the legacy contract or imply that the migration has already happened.
