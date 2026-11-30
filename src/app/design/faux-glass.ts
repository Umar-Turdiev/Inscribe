/** Shared CSS material for gallery/UI.Button and the host-painted widget controls. */
export const FAUX_GLASS = {
  blur: '12px',
  normal: 'rgb(255 255 255 / 6%)',
  dark: 'rgb(0 0 0 / 56%)',
  edge: 'inset 0 1.2px 0 rgba(181,185,202,.34),inset 0 -.9px 0 rgba(150,154,173,.42)',
  darkEdge: 'inset 0 0 0 1px rgb(255 255 255 / 24%),inset 0 1.2px 0 rgb(255 255 255 / 62%),inset 0 -.9px 0 rgb(255 255 255 / 42%)',
} as const;

export const GLASS_BUTTON_STYLE = `
.inscribe-button:is([data-variant=glass],[data-variant=glass-dark]){--button-bg:${FAUX_GLASS.normal};color:#fff;box-shadow:${FAUX_GLASS.edge};backdrop-filter:blur(${FAUX_GLASS.blur});-webkit-backdrop-filter:blur(${FAUX_GLASS.blur})}
.inscribe-button[data-variant=glass-dark]{--button-bg:${FAUX_GLASS.dark};box-shadow:${FAUX_GLASS.darkEdge}}
.inscribe-button[data-variant=glass][aria-pressed=true]{--button-bg:rgb(255 255 255 / 12%)}
.inscribe-button[data-variant=glass-dark][aria-pressed=true]{--button-bg:rgb(0 0 0 / 66%)}
.inscribe-button:is([data-variant=glass],[data-variant=glass-dark])[data-size=icon]{width:44px;height:44px;padding:0;flex-shrink:0;font-size:22px;font-weight:400}
`;
