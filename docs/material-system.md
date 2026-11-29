# Shell materials and widget geometry

The three bottom shell controls use plain CSS surfaces with the custom top/bottom inset highlights. The side controls and composer share --faux-glass-bg: rgb(65 65 65 / 24%). The central Inscribe button retains its separate dark background, including its close state. A shared vertical darkening gradient and 14px masked backdrop blur sit behind the floating dock and fade out while the full chat background is blurred. These buttons do not attach SurfaceDirective, create a WebGL context, capture a backdrop or depend on cached textures. Their press motion and the center dot animation remain CSS animations.

The chat composer remains a lightweight semi-transparent CSS surface with matching Lisse top/bottom highlights and no LiquidGlass refraction. Widget cards remain non-glass surfaces. Widget buttons and text fields use two native 12px-blur treatments: a 6% white tint on dark cards and a 56% black tint on light cards. The darkened mode always has white text, placeholders and currency symbols, with a continuous 1px 24% white inset outline and stronger 62% top/42% bottom highlights. Normal mode keeps its softer existing edge. Neither uses refraction or a brightness filter. Bounded button geometry positions aria-hidden, pointer-transparent host blur surfaces underneath the original iframe, preserving native input editing, labels, 44px targets and storage actions. They do not attach SurfaceDirective, create a WebGL context or capture backdrop images. Full micro-app UIs and records are unchanged by this visual comparison. The LiquidGlass implementation below remains available for future opt-in controls, but the dock, composer and current widget buttons do not activate it.

## One geometry and highlight definition

`src/app/design/materials.ts` owns smoothing, corner radii, refraction, blur, brightness and highlight values. `surface.directive.ts` supplies Angular lifecycle management. `glass-renderer.ts` draws matching Lisse edge paths; `glass-scene.ts` runs the actual pinned LiquidGlass WebGL shader on every browser. The old SVG `backdrop-filter: url(...)` implementation is removed because accepting that CSS syntax did not guarantee Safari rendered its distortion.

When opted into, one library instance/context is shared by the active glass controls in that root. Its public renderer is driven on demand, without starting the library's full-page capture loop. Host DOM paint is cached on content/layout changes. Opaque sandbox frames provide bounded PNG textures through their existing frame-bound message port, only on request and only when they intersect a glass surface. These images stay in memory for local rendering; they are not persisted, sent to AI or sent to a server. Scrolling composites cached paints and runs the shader; it does not rasterize DOM every scroll frame. Geometry-only updates do not recapture the page. During the Inscribe open/close transition, the existing canvas follows the CSS size animation when its background is still current and all shader/capture work is deferred until 340ms after the latest transition starts. Side-control surfaces remain mounted while they fade, so toggling chat does not tear down and recreate their materials. Presentation waits for both the host paint and any overlapping sandbox textures. Navigation starts, host menu/content mutations and sandbox invalidation immediately hide the old raster and activate a native transparent backdrop (0.7px blur, matching brightness) so the current background color shows through with no frozen black or gray sample. A host revision and per-frame revision reject captures or image decodes that finish after a newer change. Sandbox dirty notifications are immediate and microtask-coalesced; expensive replacement captures remain debounced. Floating host menus marked data-glass-overlay are captured separately and composited at their current viewport position. Startup also uses this live backdrop instead of a black placeholder. Each completed image is copied into a spare off-DOM canvas and swapped in only after drawing; the presented canvas is never resized or cleared. Context restoration invalidates the scene; destroying the last control releases the instance, observers and textures.

The centralized controls use refraction 0.25, blur 0.07 and brightness +0.035. The composer disables refraction through SurfaceDirective and uses the shared --faux-glass-bg behind its content, with no added backdrop blur. Specular lighting, Fresnel shine, chromatic aberration, tint, shadow and the library's edge highlight stay zero. Our highlight uses the requested equivalents:

```css
box-shadow: inset 0 1.2px 0 rgba(181,185,202,.34),
            inset 0 -.9px 0 rgba(150,154,173,.42);
```

It is implemented as two clipped SVG strokes with vertical opacity gradients on the exact same Lisse path as the surface clip. Straight side edges have zero highlight. This avoids the cutouts/side artifacts from combining an arc-shaped CSS shadow with a continuous-corner clip, or subtracting antialiased shadow masks. Geometry uses float layout dimensions instead of rounded DOM sizes.

The controls have no imposed background color or specularity. Their shader applies only the requested subtle blur, refraction and brightness to the actual backdrop texture. Foreground icons and input text remain live DOM. The shell dock uses its restored shared gradient blur; the drawer has no additional footer blur. When chat is open, the workspace is blurred by 16px and darkened with brightness(0.35), with a lighter composer placeholder for contrast. The blur is applied to the actual workspace, not nested backdrop filters behind an opaque panel. Each button's sampled source receives the matching 16px softening through a cached three-pass pixel blur, independent of Canvas2D.filter support. Only the button-sized source rectangle plus a 32px falloff halo is read and blurred; the full viewport is never processed by the CPU blur. This keeps the central close button consistent with the softened workspace on Safari as well. This keeps the composer transparent over the real app.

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

Run `npm test -- --watch=false`, `npm run test:starters` and `npm run build`. Live checks cover transparent computed backgrounds, shared shader configuration, wheel propagation over the frame, app/control edge coordinates, widget widths and the compact footer.
