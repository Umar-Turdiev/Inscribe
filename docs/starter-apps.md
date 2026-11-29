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
