/** Shared CSS material for gallery/UI.Button and the host-painted widget controls. */
export const FAUX_GLASS = {
  blur: '12px',
  normal: 'rgb(255 255 255 / 6%)',
  dark: 'rgb(0 0 0 / 56%)',
  tint: 55,
  tintPressed: 59,
  darkTint: 14,
  darkTintBase: 70,
  edge: 'inset 0 1.2px 0 rgba(181,185,202,.34),inset 0 -.9px 0 rgba(150,154,173,.42)',
  darkEdge: 'inset 0 0 0 1px rgb(255 255 255 / 24%),inset 0 1.2px 0 rgb(255 255 255 / 62%),inset 0 -.9px 0 rgb(255 255 255 / 42%)',
} as const;

/** Choose readable text for a colored glass fill over the standard dark surface. */
export function glassTintInk(color: string, amount: number): string {
  if (color.trim() === 'var(--inscribe-accent)') return 'var(--inscribe-glass-accent-ink,#fff)';
  let hex = color.trim();
  if (/^#[\da-f]{3}$/i.test(hex)) hex = '#' + hex.slice(1).split('').map(char => char + char).join('');
  if (!/^#[\da-f]{6}$/i.test(hex)) return '#fff';
  const channels = [1,3,5].map(index => (parseInt(hex.slice(index,index+2),16)*amount/100 + 26*(1-amount/100))/255)
    .map(value => value <= .04045 ? value/12.92 : ((value+.055)/1.055)**2.4);
  const light = channels[0]*.2126 + channels[1]*.7152 + channels[2]*.0722;
  return 1.05/(light+.05) >= 4.5 ? '#fff' : '#101115';
}

export const GLASS_BUTTON_STYLE = `
.inscribe-button:is([data-variant=glass],[data-variant=glass-dark]){--button-bg:${FAUX_GLASS.normal};color:#fff;box-shadow:${FAUX_GLASS.edge};backdrop-filter:blur(${FAUX_GLASS.blur});-webkit-backdrop-filter:blur(${FAUX_GLASS.blur})}
.inscribe-button[data-variant=glass-dark]{--button-bg:${FAUX_GLASS.dark};box-shadow:${FAUX_GLASS.darkEdge}}
.inscribe-button[data-variant=glass][aria-pressed=true]{--button-bg:rgb(255 255 255 / 12%)}
.inscribe-button[data-variant=glass-dark][aria-pressed=true]{--button-bg:rgb(0 0 0 / 66%)}
.inscribe-button[data-variant=glass][data-glass-tinted=true]{--button-bg:color-mix(in srgb,var(--glass-tint) ${FAUX_GLASS.tint}%,transparent);color:var(--glass-tint-ink,#fff)}
.inscribe-button[data-variant=glass][data-glass-tinted=true][aria-pressed=true]{--button-bg:color-mix(in srgb,var(--glass-tint) ${FAUX_GLASS.tintPressed}%,transparent)}
.inscribe-button[data-variant=glass-dark][data-glass-tinted=true]{--button-bg:color-mix(in srgb,var(--glass-tint) ${FAUX_GLASS.darkTint}%,rgb(0 0 0 / ${FAUX_GLASS.darkTintBase}%))}
.inscribe-button[data-variant=glass-dark][data-glass-tinted=true][aria-pressed=true]{--button-bg:color-mix(in srgb,var(--glass-tint) ${FAUX_GLASS.darkTint}%,rgb(0 0 0 / 78%))}
@media(hover:hover) and (pointer:fine){.inscribe-button[data-variant=glass][data-glass-tinted=true][aria-pressed=true]:enabled:hover:not(:active){background:var(--button-bg)}}
.inscribe-button:is([data-variant=glass],[data-variant=glass-dark])[data-size=icon]{width:44px;height:44px;padding:0;flex-shrink:0;font-size:22px;font-weight:400}
`;
