# Generated app design in Inscribe

This is Inscribe's own design direction for AI-generated micro-apps. It adapts the approach described in [Impeccable's design-system guide](https://impeccable.style/docs/design-system/) and [anti-pattern catalog](https://impeccable.style/slop/): retain product context, design for the user's job, then check the result. No Impeccable package, plugin, hook, or detector code is installed here.

## Product context

- Inscribe is a mobile-first shell with a near-black background, compact controls, and colorful home widgets.
- Generated apps are small tools inside that shell. They can have distinct visual character, but their navigation and controls should feel related to Inscribe.
- The app's main task should be clear immediately. One primary action gets the strongest emphasis.
- The home widget's `tone` can coordinate with the app's accent; it does not require a gradient inside the full app.

## Design direction

- Choose a specific concept for the job before composing a screen. A reading log, budget, timer, and arcade game should have different information hierarchies.
- Use spacing and typography to group content. A surface belongs around a meaningful section; nested cards and repeated equal-weight cards are discouraged.
- Keep app chrome calm. Use one accent with supporting neutrals. Decorative glow, glass, and gradients need a reason tied to the task.
- Keep UI borderless by default, including cards, sections, rows, buttons, and input surfaces. Avoid decorative outlines, separator lines, thin rings, and inset 1px shadows. Use spacing, typography, and surface contrast to separate content. Preserve accessible keyboard-focus indicators and strokes that are actual chart or game content. Decorative borders require an explicit user request.
- Keep text readable and controls comfortable on a phone. Use visible labels, at least 44px touch targets, keyboard focus, and layouts that tolerate long text and narrow widths.
- Motion should communicate feedback or game state. Generated app UI should work without hover.
- Account for empty, loading, error, and recovery states. Never invent data or extra features to fill space.

The builder receives this context from `generated-app-design.ts`. The local `UI.Page`, `UI.Section`, `UI.Card`, `UI.Button`, and `UI.Input` components expose shared spacing, colors, and focus behavior. Their CSS variables allow an app-specific accent without forcing the same composition on every app.

## Checks and repair

`reviewGeneratedAppDesign` detects a small set of patterns in generated TSX/CSS: stacked decorative effects, repeated shadows, hover selectors, nested cards, tiny text, repeated cards, a duplicated app title, and UTC-derived date-only values. The disposable startup frame also reports basic rendered facts: visible action labels and sizes, unlabeled fields, and horizontal overflow. These are prompts for review, not a visual-quality score.

When a working candidate has a high-confidence design finding, the builder can spend one remaining attempt on a targeted polish patch. Styling findings request CSS replacements only, preserving the checked TSX and compiled code. Other findings can request bounded TSX and CSS replacements. The manifest is immutable during a patch. A failed or unimproved polish keeps the first working app and does not trigger another full generation. Findings and the chosen result appear in the build activity log and are saved with the artifact.

Compiler and startup repairs also request exact section replacements. Compiler diagnostics select raw source excerpts around the reported lines; the model can request full source context if those excerpts are insufficient. Every replacement must match exactly once, and all changes are applied to a candidate before compilation and startup checks. During new-app creation, missing or invalid packages and rejected patches can use an explicit full-generation fallback within the same three-request budget.

Existing-app edits never automatically regenerate the app. They retry section patches within three requests and keep the saved app if the edit cannot be checked safely. Whole-file replacements are rejected. Renaming uses validated title/description metadata while preserving source, CSS and record schemas. Only an explicit whole-app redesign can use a broad CSS override. Local contrast fixes preserve the current light/dark theme, typography and layout. A short recent-conversation window resolves follow-ups such as “change that”; explanation questions are read-only even in Edit mode.

Explicit light/dark mode switches use a compact CSS-only override. A detached CSS parser rejects layout, typography, sizing, shape and animation declarations in that override. Edit requests use Gemini's low thinking level with 8,192 total completion tokens (including thinking), with 12,288 available on retry. Lowering the overall output cap does not itself constrain reasoning, so a small cap can truncate the edits before the final answer is complete. Full initial generation retains its separate settings.

The color-only guard applies only to requests limited to a theme switch. Explicit font or layout requests use section patches that allow those changes. Combined requests such as “make it white and change the font” also use that path, preserving only the aspects the user did not ask to change.

Build activity ends with input/output token totals for all builder calls, including targeted edits, CSS edits, failed responses with reported usage, and repairs. Output includes reported thinking tokens; cached input is identified separately. Cancelled or failed requests without returned usage are marked as partial, never assumed to cost zero. Metrics are also stored with successful app versions and included when copying the activity log. Chat routing/intake requests are outside these builder totals.

The borderless rule is shared by the initial builder, targeted edits, CSS restyling, and design-polish instructions. Review feedback must not suggest adding decorative dividers as a replacement for nested cards.

## Interactive home widgets

Generated sources can define `function Widget()` alongside `function App()`. The TypeScript compiler detects the top-level component, type-checks it with the app, and records `hasWidget` in the artifact. Both views share pure helpers and the same collection schema, but only the chosen component is mounted. Existing artifacts continue to open directly from their summary; their title menu offers Create widget.

The host puts the app name in a small centered button at the bottom of the widget, with no top header or chevron. Its 44px target opens the app; the name's context menu retains quick actions. Generated content starts 24px from the top, with 16px side insets and 62px reserved below it for the name and outer curve. The staggered grid and 60px Lisse geometry stay intact. Widget layout and CSS are otherwise free within that safe area. Widget CSS belongs under `.home-widget`; full-app CSS and theme overrides are excluded from widget frames. `--widget-background`, `--widget-foreground` and optional `--widget-edge` supply the card, text and rim colors. The host paints the rounded perimeter light; generated content stays transparent. New defaults use saturated jade, lagoon, berry, fern, cobalt and iris pairs with luminous edges. Generation receives neighboring background colors and prefers an unused pair instead of assigning every habit app the workout teal or defaulting to orange/brown. Explicit user colors take priority. A one-time CSS-only update refreshes installed custom widgets, preserves their previous versions, source and records, and excludes all four original starter IDs even when edited. Their exact approved pairs remain unchanged. Later user edits and new builds are not repeatedly recolored. Arrangement makes content inert so reordering cannot accidentally save data.

Widget behavior edits use a separate raw TSX/CSS response. TypeScript's syntax tree replaces only the top-level `Widget` declaration; the rest of the source remains byte-for-byte intact. Size, font, color and positioning edits instead request exact widget CSS replacements, retaining both App and Widget source and all record calculations. Both paths receive recent conversation context to resolve follow-ups. CSS validation accepts only widget-scoped selectors and widget-prefixed keyframes. Widget styling is kept in its own replaceable marker block, preserving existing full-app CSS. Combined app-and-widget edits still use normal section patches. The development-only runtime lab can copy an existing app's records into an isolated widget session for interaction testing without modifying the user's records.

Every outer card uses the shared 60px Lisse squircle (smoothing 0.65). Safe spacing and the bottom name button are host-owned; single actions should fit their label instead of filling the width. Generated content has no fixed internal template or font-size ceiling. Explicit user size/layout instructions override suggested art direction. Responsive typography must account for the iframe's own width: `vw` refers to the small widget viewport, not the phone. A request to make a metric bigger should update the rules that actually constrain its rendered size, including existing clamps and media queries, while fitting the safe area.

Widgets use the existing opaque-origin, network-disabled sandbox and host-bound collection permissions. `sdk.view` identifies the view. `sdk.openApp()` can only open the owning app. Background taps open it automatically, while buttons, fields, and custom `[data-widget-interactive]` regions retain their interaction. Widgets with no useful quick action should show a read-only summary. Runtime or integrity failure leaves a working Open app fallback.

`sdk.onRecordsChanged(listener)` returns an unsubscribe function. Subscribe in an effect and reload actual app records after changes. The host notifies only connected sessions belonging to that app after successful writes. Quick actions must use the same field semantics, record IDs, periods, validation and defaults as the full app, with busy/error feedback and no invented values. New builds and edits inspect Widget separately at 128 × 150 pixels, rejecting overflow or controls below 44 × 44 pixels before saving. Previous app versions and records remain intact if a widget fails its checks.

## Current limits

This does not reproduce Impeccable's full detector, live browser picker or mockup workflow. The screenshots are DOM renderings rather than operating-system screen captures; unsupported CSS, media, a tainted canvas or browser restrictions can prevent a faithful image. Capture failures are reported in activity and use rendered measurements instead. The visual reviewer is a limited quality signal, not an interaction test or security guarantee. Inscribe still lacks automatic gameplay and full-flow interaction testing for every generated app. Browser inspection and user feedback remain necessary.

## Rendered visual feedback

The inspection sandbox now reports PNG pixels plus text, font sizes, dimensions, headings and control bounds. It copies the app's current records into a disposable inspection identity; startup behavior and captures cannot mutate the user's records. Widget capture uses its actual card surface color. App images cover generated content up to 680 × 1,400 pixels; widget checks use the 128 × 150 content area. Host navigation/title chrome is excluded.

Capture runs locally using [html-to-image](https://github.com/bubkoo/html-to-image), bundled with the existing sandbox runtime. It serializes computed DOM/SVG styles, temporarily snapshots canvases in the disposable frame, and rasterizes without waiting for off-screen animation frames. No screenshot server or added frame permissions are needed. PNGs stay in memory for the build and are sent to the configured Gemini model using its [inline image input API](https://ai.google.dev/gemini-api/docs/generate-content/image-understanding). They are not persisted with app artifacts or copied into activity text.

For edits, the builder sends the relevant current app/widget screenshot and measured facts with the code request. After a working candidate renders, one separate visual review receives before/after images and measurements. New apps review both views when a widget exists. The review can pass or return up to six small exact CSS replacements; it cannot change TSX, schemas or metadata. Corrections are rechecked once without another model review loop. Widget corrections remain scoped to widget CSS, app-only corrections preserve widget CSS, and color-only requests retain their typography/layout guard. Review failures keep the checked candidate. Cancellation still stops before saving. Activity names capture/review/correction stages, counts all model requests, and includes review usage in token totals.

## Editing context across app and Home

The router receives the actual screen URL separately from the editing subject. The subject records an app ID and app/widget surface within the tab session. Opening a different app or explicitly selecting a widget changes that subject; returning Home or closing the chat preserves it. Starting a new build clears the previous subject. Deleted/unknown app IDs are not accepted for edits.

The router can select only known saved app IDs and app/widget/both targets. A short visual follow-up on Home continues a remembered widget subject even if the model defaults to the app target. Explicitly naming another app can switch targets. Edit mode also works with a remembered subject from Home. The composer displays the current app/surface, and widget follow-ups are passed to the widget-only edit path rather than being rejected for having no open app. Full conversation history is still in-memory; persisting the editing subject does not persist chat transcripts.

Build generation and repair now share a maximum of 10 builder requests, including section edits, widget repairs and visual work. The activity denominator uses the same limit. Builds still finish early on success, respect Stop and do not replace saved apps with unchecked candidates. The UI.Button SDK accepts ordinary React mouse-event handlers, including async click handlers, as well as callbacks that do not need the event.
