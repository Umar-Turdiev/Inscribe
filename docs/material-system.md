# Shell materials and widget geometry

This pass applies transparent optics only to the central Inscribe control, its two side controls and the chat composer. Apps and widgets do not receive glass. The requested libraries are pinned: `@lisse/core` and `@ybouane/liquidglass`. `patch-package` is an install dependency because the LiquidGlass package invokes that binary during its postinstall; `npm rebuild @ybouane/liquidglass` is checked locally.

## One geometry and highlight definition

`src/app/design/materials.ts` owns smoothing, corner radii, refraction strength and highlight values. `surface.directive.ts` supplies Angular lifecycle management. `glass-renderer.ts` renders the live background through a native SVG displacement filter where supported. There are no full-page DOM captures, cloned foreground UI, WebGL instances or continuous JavaScript render loops. A small, geometry-only normal map is generated on size changes and cached by dimensions. Unsupported native reference filters retain a transparent surface and the same edge.

Specular lighting, Fresnel shine and the LiquidGlass library's edge highlight are zero. Our highlight uses the requested equivalents:

```css
box-shadow: inset 0 1.2px 0 rgba(181,185,202,.34),
            inset 0 -.9px 0 rgba(150,154,173,.42);
```

It is implemented as two clipped SVG strokes with vertical opacity gradients on the exact same Lisse path as the surface clip. Straight side edges have zero highlight. This avoids the cutouts/side artifacts from combining an arc-shaped CSS shadow with a continuous-corner clip, or subtracting antialiased shadow masks. Geometry uses float layout dimensions instead of rounded DOM sizes.

The controls and composer have no imposed background color, extra blur, specularity or copied text. The old bottom blur strip and drawer footer blur are removed. When chat is open, the existing background blur is applied to the actual workspace, not nested backdrop filters behind an opaque panel. This keeps the composer transparent over the real app.

## Widgets

Every outer widget uses a 60px Lisse squircle with smoothing 0.65, controlled by `SquircleDirective`. Its ambient colored rim follows that same curve; it is a non-glass surface. The grid stays in two staggered columns. Explicit `width:100%` prevents minimum height and aspect ratio from forcing a wider card than its column. Header spacing and footer insets leave at least the existing 150px content height. Single actions have intrinsic width and a 44px hit area with a smaller visible pill. The amount field and circular add button flex together inside the footer.

`palette.ts` is the single source for the exact approved pairs:

| Theme | Base | Edge |
| --- | --- | --- |
| Workout | `rgb(11,65,63)` | `#57cfa4` |
| Focus | `rgb(19,25,45)` | `#3e4b83` |
| Budget | `rgb(231,143,53)` | `#f7ecdd` |
| Reminders | `rgb(23,21,27)` | `#964b66` |

Budget text is explicitly white. Other text uses derived light/dark contrast. The widget content layer stays transparent. `suggestPalette` uses approved intent families and deterministic related base/brighter-edge pairs for other themes. New builds receive a suggested pair; explicit user colors and named references win. Existing app edits are not automatically recolored by this suggestion.

## Scrolling and alignment

The workspace owns page scrolling. Code-app frames have no inner scrollbar, report their actual root content height (not a viewport-sized body height) and use a block layout. Root flow layout contains margins, and zero body padding avoids viewport-height resize feedback. Wheel/trackpad deltas and single-finger vertical drags cross the opaque iframe through a validated, frame-bound message port. Native chaining is prevented for forwarded gestures to avoid double scrolling. Bounded lists and textareas consume gestures while they can scroll; their boundaries pass scrolling to the page. Zoom, horizontal gestures, app-handled events and slider/game touch gestures stay local. Widgets do not install this interceptor, and an inert workspace ignores scroll messages. Frame size messages permit 20,000px documents. The unsupported CSP `navigate-to` directive is removed; the existing sandbox, network and form restrictions remain.

The app host, iframe canvas and outer App wrapper are transparent. The app document uses a normal canvas color scheme to avoid a browser-imposed dark iframe fill; native fields can still use dark controls. Inner surfaces, such as budget summary cards or game playfields, can still have color. Builder instructions use normal-flow pages without a second viewport-height scroller or a full-page background.

`--shell-gutter` owns the shared horizontal inset. Shell measures any native scrollbar gutters and positions the controls/composer against the same content rectangle. Frame/root extra horizontal padding is removed. Home scroll position is retained when leaving Home; new app routes start at the top. The visible outer scrollbar is thin, and horizontal page overflow is suppressed.

Run `npm test -- --watch=false`, `npm run test:starters` and `npm run build`. Live checks cover transparent computed backgrounds, native refraction configuration, wheel propagation over the frame, app/control edge coordinates, widget widths and the compact footer.
