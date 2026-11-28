/** No color fill and no blur. The highlight is drawn on the same smooth path as the clip. */
export const MATERIAL_STYLE=`
.material-surface{isolation:isolate;background:transparent!important;box-shadow:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important}
.material-backdrop{position:absolute;inset:0;pointer-events:none;z-index:-1;background:transparent;box-shadow:none}
.material-refraction{display:block;width:100%;height:100%;pointer-events:none}
.material-surface[data-glass-fresh=false]>.material-backdrop{backdrop-filter:blur(.7px) brightness(1.035);-webkit-backdrop-filter:blur(.7px) brightness(1.035)}
.material-surface[data-glass-fresh=false] .material-refraction{opacity:0!important}
.material-surface>.material-highlight{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:0;stroke:none;overflow:visible}
.material-surface:focus-visible{outline:2px solid currentColor;outline-offset:-3px}
`;
