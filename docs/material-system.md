# Shell materials and widget geometry

The three bottom shell controls use plain CSS surfaces with our custom top/bottom highlights. Side controls and the composer share `--faux-glass-bg: rgb(65 65 65 / 24%)`. Inscribe retains its own dark background and build orb. A shared vertical darkening gradient and 14px masked blur sit behind the floating dock. The full chat workspace supplies its own blur, so the composer adds no nested blur.

## Shared glass-like controls

`src/app/design/faux-glass.ts` owns the current button material: 12px native backdrop blur, a 6% white tint on dark surfaces, or a 56% black tint with white text on light surfaces. Both use our top/bottom edge highlights; dark mode adds a continuous 24% white outline and stronger 62% top/42% bottom highlights. There is no specular lighting, refraction, canvas or frame-by-frame capture.

The controls gallery uses the real `UI.Button` variants `glass` and `glass-dark`, including disabled, pressed, saving and circular `size="icon"` states. An optional `tint` CSS color (including `var(--inscribe-accent)`) gives normal glass a 55% colored translucent fill, increasing to 59% when pressed. Bright normal-glass fills choose dark labels for contrast; darkened glass retains white labels. Gallery accents are blue `#1a5bdf`, rose `#ff0000`, teal `#5efbf4`, orange `#ff7700` and violet `#8100ff`. Dark glass blends a restrained color tint with a dark translucent base to keep white text readable over light surfaces. Blur, highlights and native interaction states remain the same. Existing solid `primary`, default and `ghost` variants remain available, so existing app designs do not silently change. The SDK widget host paints the same material behind native widget controls across the iframe boundary and disables redundant button filters inside the frame. Text fields retain native editing and 44px targets.

`@ybouane/liquidglass` and its retired shader scene/CPU blur code are removed. The `html-to-image` dependency remains necessary for builder screenshot inspection.

## Geometry and highlights

`materials.ts` owns Lisse smoothing, radii and edge geometry. `surface.directive.ts` manages the composer's lightweight tinted layer. `glass-renderer.ts` draws two clipped SVG strokes with vertical opacity gradients on the same Lisse path as the clip. It does not start a renderer or animation loop. The CSS button equivalent is:

```css
box-shadow: inset 0 1.2px 0 rgba(181,185,202,.34),
            inset 0 -.9px 0 rgba(150,154,173,.42);
```

Foreground text and icons remain live DOM. No backdrop textures are needed for these controls, so navigation cannot display a stale glass sample.

## Widgets

Every outer widget uses a 60px Lisse squircle with smoothing 0.65, controlled by `SquircleDirective`. Its ambient colored rim follows that same curve; it is a non-glass surface. The grid stays in two staggered columns. Explicit `width:100%` prevents minimum height and aspect ratio from forcing a wider card than its column. Content starts 24px from the top with standard 16px side insets; the small centered name button occupies the bottom, opening the app with a 44px target. There is no top title or chevron. Only widgets that need wider controls may opt into an 8px inset with `--widget-content-inset:8px` on `.home-widget`. This does not reduce padding across the rest of the grid, and builder checks use the chosen inset. Single actions have intrinsic width and a 44px hit area with a smaller visible pill. The amount field and circular add button flex together inside the safe area.

`palette.ts` is the single source for the exact approved pairs:

| Theme | Base | Edge |
| --- | --- | --- |
| Workout | `rgb(11,65,63)` | `#57cfa4` |
| Focus | `rgb(19,25,45)` | `#3e4b83` |
| Budget | `rgb(231,143,53)` | `#f7ecdd` |
| Reminders | `rgb(23,21,27)` | `#964b66` |

These four original pairs are protected, including user-edited versions of the original apps. Budget text is explicitly white. Other text uses derived light/dark contrast. The widget content layer stays transparent. `suggestPalette` chooses a saturated colored center and luminous related edge from a varied family, avoiding occupied neighboring pairs when possible. It does not map every habit/health app to workout teal or default to orange/brown. Explicit user colors and named references win. A one-time CSS-only retrofit updates the installed custom widgets, with compact replaceable overrides and their original source, app CSS and records intact. Later edits and builds are not automatically recolored.

## Scrolling and alignment

The workspace owns page scrolling. Code-app frames have no inner scrollbar, report their actual root content height (not a viewport-sized body height) and use a block layout. Root flow layout contains margins, and zero body padding avoids viewport-height resize feedback. Wheel/trackpad deltas and single-finger vertical drags cross the opaque iframe through a validated, frame-bound message port. Native chaining is prevented for forwarded gestures to avoid double scrolling. Bounded lists and textareas consume gestures while they can scroll; their boundaries pass scrolling to the page. Zoom, horizontal gestures, app-handled events and slider/game touch gestures stay local. Widgets do not install this interceptor, and an inert workspace ignores scroll messages. Frame size messages permit 20,000px documents. The unsupported CSP `navigate-to` directive is removed; the existing sandbox, network and form restrictions remain.

The app host, iframe canvas and outer App wrapper are transparent. The app document uses a normal canvas color scheme to avoid a browser-imposed dark iframe fill; native fields can still use dark controls. Inner surfaces, such as budget summary cards or game playfields, can still have color. Builder instructions use normal-flow pages without a second viewport-height scroller or a full-page background.

`--shell-gutter` owns the shared horizontal inset. Shell measures any native scrollbar gutters and positions the controls/composer against the same content rectangle. Frame/root extra horizontal padding is removed. Home scroll position is retained when leaving Home; new app routes start at the top. The visible outer scrollbar is thin, and horizontal page overflow is suppressed.

Run `npm test -- --watch=false`, `npm run test:starters` and `npm run build`. Live checks cover transparent computed backgrounds, shared shader configuration, wheel propagation over the frame, app/control edge coordinates, widget widths and the compact footer.
