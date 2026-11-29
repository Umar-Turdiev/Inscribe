/** Home and the isolated builder check share the smallest supported two-column card. */
export const WIDGET_GEOMETRY = {
  minViewport: 360, gutter: 18, gap: 12, minCardHeight: 254,
  top: 24, side: 16, bottom: 62,
} as const;
export function widgetSafeAreaFor(side: 8 | 16 = WIDGET_GEOMETRY.side) {
  return {
    width: (WIDGET_GEOMETRY.minViewport - WIDGET_GEOMETRY.gutter * 2 - WIDGET_GEOMETRY.gap) / 2 - side * 2,
    height: WIDGET_GEOMETRY.minCardHeight - WIDGET_GEOMETRY.top - WIDGET_GEOMETRY.bottom,
  };
}
export const WIDGET_SAFE_AREA = widgetSafeAreaFor();
