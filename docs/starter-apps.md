# Built-in starter apps

The four home placeholders are now regular, editable React micro-app artifacts with live widgets:

- Workout tracker: log/edit/remove workouts, a persistent timed session, weekly goals, daily totals and history. The widget shows the real week and can explicitly log a 30-minute workout.
- Smart reminders replaces the Reading log placeholder. Its stacked blue-grey/orange memory card, dotted waveform, read-aloud pill and small glass statistics follow the supplied reminder reference. It supports quick natural-language dates with a confirmation form, manual dates, notes, daily/weekly recurrence, search, today/upcoming/done filters, snooze, completion and reopening. The widget shows the next pending reminder and can mark it done.
- Monthly budget: monthly limits, exact integer-cent amounts, expense creation/editing/removal, categories, month selection and history. Its widget shows the remaining amount and can save a quick expense as Other.
- Focus timer: duration presets/custom duration, pause/resume/reset, a daily goal and completed-session history. The widget and app use the same saved end timestamp, so leaving the view or refreshing does not restart the timer. Expired sessions are reconciled on return; deterministic record IDs prevent duplicate history when both views reconcile.

Starter apps begin with empty activity histories. The initial settings are three workouts per week, an $800 monthly budget, and a 25-minute focus session with a 60-minute daily goal. These are adjustable defaults, not fabricated completed activity.

## Packaging and lifecycle

Editable source templates and metadata live in `src/app/starter-apps/`. `scripts/build-starter-apps.mjs` type-checks every app against the platform SDK, compiles App/Widget, computes integrity hashes and writes ignored `public/micro-app-toolchain/starter-apps.json`. It runs from the existing prestart/prebuild toolchain step. No model call or browser compiler download is needed to install a starter app.

`StarterAppsService` installs missing apps once using the normal registry and IndexedDB store. It preserves existing apps and order. Installed markers retain deletions; deleting a starter does not make it reappear on reload. A changed bundled source/style updates only an untouched `starter-*` version through the normal version installer. A user/AI-edited active version is retained exactly, with all records kept. An installation failure exposes Retry.

All app and widget interactions use the existing SDK and collection grants. These apps can subsequently be edited through the normal app/widget chat routes. The generated source has no network or browser-storage access.

## Reminder browser capabilities

Only manifests declaring `capabilities: ['reminders']` may call the host's typed `sdk.reminders` methods: status, enableNotifications, speak and stopSpeaking. Editing an existing app cannot expand or remove its capability grant. Text sent to read-aloud is bounded to 2,000 characters, and stopping/unmounting a frame releases its playback.

No permission is requested on startup. The reminder screen offers an explicit Enable browser alerts action. Where supported and allowed, the host checks due reminders while Inscribe is open, sends a browser notification and stores the due timestamp that was notified. Completed reminders and already-delivered occurrences are excluded. Notification clicks open the owning app. Background tabs can delay browser timers. This is not closed-app push delivery, a service worker, or an operating-system alarm. The UI explains this limitation and offers in-app reminders when browser notifications are unavailable or denied. Read-aloud uses browser speech synthesis, not a recording or microphone access.

## Widget art direction

Home-widget buttons and text fields use adaptive 12px-blur surfaces: normal light tint on dark cards, or dark tint on light cards. Dark glass uses white text and a stronger continuous outline. Their labels, focus, disabled state and click handlers stay in the original opaque iframe; a bounded geometry message positions noninteractive blur surfaces underneath that iframe. No WebGL renderer or background capture is used for this treatment. Compact single-action pills retain their 44px touch target and 34px visual surface, and the budget add button remains circular. Cards, the staggered grid, full app UIs and saved records are unchanged. The bottom navigation stays CSS-only with its shared gradient blur. A button can opt out with data-glass-ignore when a different material is explicitly requested.

The staggered grid stays in place. Outer widgets use a shared 60px Lisse squircle, a small centered app-name button at the bottom, and compact single-action pills. Removing the top title/arrow frees space for the actual content. The host adds ambient edge light along the same curve. Each widget can set `--widget-background`, `--widget-foreground` and optional `--widget-edge` on `.home-widget`. The four starters keep the user's exact original pairs: teal/mint workout, navy focus, orange/cream budget with white text, and dark plum/rose reminders. They are excluded from the custom-widget palette retrofit. Exact palette definitions and transparent shell controls are documented in [material system](material-system.md). Existing widget content and saved records are not regenerated by the surface change.

Simple metric widgets use a flexible centered primary region above their action: the focus timer and remaining budget are centered rather than stacked in the upper-left. The money widget uses a dark amount field with white entered text and placeholder. The sandbox applies the same contrast treatment to text fields on all light widget palettes, including existing edited widgets. Charts and multi-part summaries can retain a deliberate side anchor.

## Verification

- `npm test -- --watch=false`: Angular integration, installation, capability isolation and widget-contract tests.
- `npm run test:starters`: compiles all four templates, then runs real React interaction tests against a record SDK harness. Covers CRUD/shared widget updates, failed-write input retention, exact cents, timer pause/resume/reconciliation and repeating reminders.
- `npm run build`: verifies packaged assets and the production bundle.
- The development runtime lab's Inspect saved widget action now validates overflow and accessible controls at the platform's 128×150 minimum before reporting success. Live checks covered all four widgets, reminder persistence/read-aloud/completion, budget synchronization and timer transitions between widget and full app.

## Four personal apps added in December 2026

These are handwritten bundled artifacts, with no builder-model calls used to create or test them. They install alongside existing apps, once, through the same verified package lifecycle. Existing app records, custom versions, original widget palettes and staggered layout are preserved.

- **F1 countdown**: dark red / F1-red widget, next-race countdown, location/circuit, automatic device-local time, track/UTC switch, current/next-season calendar. The `f1-calendar` capability grants only `sdk.calendar.f1()`, not arbitrary network access. The host asks `GET /f1-calendar` on the configured retrieval backend; that endpoint contains public schedule data and does not require tenant credentials. The server fetches only fixed Formula1.com calendar paths and their year-specific race hubs, with bounded response sizes, timeouts, six-worker concurrency and shared six-hour cache. It parses JSON transport data without executing website scripts. Date-only calendar cards cover race hubs not yet published. Explicit `sessionStatus: TBC` overrides placeholder timestamps. The host stores the last successful calendar for offline use and marks stale data. Both seasons are chosen from the current UTC year on every cache refresh, so annual rollover requires no app rebuild. Refresh happens while Inscribe is open; this is not a closed-app background daemon. Official upstream markup changes can still require a parser update. Source: [Formula 1 official calendar](https://www.formula1.com/en/racing/2026).
- **Market math**: bidirectional pounds/grams, live USD subtotal/tax/total, saved price-per-pound and user-entered tax rate, saved plate calculations, and a widget with pounds input and immediate taxed price/grams. No location or guessed tax rate. Uses the exact conversion 1 lb = 453.59237 g; subtotal and tax are each rounded to cents.
- **Daily fuel**: meal calorie logs, workout logs with duration/activity and estimated calorie burn, per-day intake and exercise summaries, editable weight/food goal, up to twelve saved shortcuts with up to two pinned to the widget. Both widget and full app write to the same real collections. No fabricated meals or workouts. General activity estimates use `MET × 3.5 × kg / 200 × minutes`; they are approximate gross exercise energy, not resting-energy-adjusted or personalized nutrition advice. Reference categories: strength training 3.5 MET, walking 3.5, running 8, cycling 6.8. Reference: [Adult Compendium of Physical Activities](https://pacompendium.com/wp-content/uploads/2024/03/1_2024-adult-compendium_1_2024.pdf). Shortcuts retain the calorie estimate at creation, as explained in the app.
- **Quick reflex**: real 3-2-1 ready countdown, five-second round, moving 52px targets, hits and average reaction timing, durable personal scores/top five, and a widget that shows the best score and opens the game. An absolute deadline stops late hits; target positions change every hit or 650ms. Hidden/unmounted rounds cancel rather than saving a misleading result. Failed score writes offer an idempotent retry.

The four apps share translucent tinted blur controls with white text and edge highlights; each has its own deliberate layout and palette. Widget cards remain regular luminous-edge cards, not glass. Home title positioning, default 16px widget safe padding and 60px outer squircles remain owned by the host. Price and workout defaults are configuration, not user history. SDK record limits and device-local storage remain the same as other micro apps.

### App-wide order

The default leading order is F1 countdown, Market math, Daily fuel, Quick reflex. A versioned one-time migration applies it to existing installs too, preserving the relative order of all remaining apps and retaining intentional deletions. Later manual rearrangements are respected. The registry observes same-origin `storage` updates so already-open tabs receive app index/order changes. This is browser-local synchronization, not account/cloud synchronization across devices or unrelated browser profiles; each running deployment applies the same default on startup.

### Daily Mood refresh

The handwritten replacement for the existing Daily Check-in app is kept in `src/app/app-refreshes/daily-mood.tsx` and `daily-mood.css`, with its unchanged record schema in `daily-mood.manifest.json`. It uses a berry/rose widget palette, expressive face controls, an optional note, a real seven-day history and editable previous check-ins. Existing `checkins` records (`date`, `rating`, `note`) are retained. No new app is installed or fake history generated. Its source is combined with `starter-apps/common.tsx` for the shared SDK data hook.

The development runtime lab can load a local source/style draft, type-check it, run app/widget startup and safe-area checks against isolated records, and install it through the normal version registry. It rejects saving if the active version changed while the draft was open. The manifest's collections and permissions remain locked; only the app description can be updated alongside code and styles. This workflow makes no model requests and retains rollback versions.
