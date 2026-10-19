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

## Current limits

This does not reproduce Impeccable's full detector, live browser picker, mockup workflow, or visual critique. Inscribe still lacks automatic screenshot review and interaction testing for every generated app. The rendered summary is a limited quality signal from untrusted app code, not a security guarantee. Checks can miss poor composition or flag a deliberate effect; browser inspection and user feedback remain necessary. The design context should evolve from reviewed examples rather than accumulating generic prohibitions.
