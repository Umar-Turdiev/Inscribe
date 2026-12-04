/** Trusted React controls shared by generated apps and the gallery sandbox. */
export const EXTENDED_CONTROLS_BOOTSTRAP = String.raw`
const extendedUI = (() => {
  const h = React.createElement;
  const number = (value, fallback) => Number.isFinite(Number(value)) ? Number(value) : fallback;
  const displayNumber = value => Number(value.toPrecision(6));
  function ProgressRing({ value = 0, max = 100, label = 'Progress', unit = '', valueText, size = 160, strokeWidth = 10, className }) {
    const requestedMax = number(max, 100);
    const goal = requestedMax > 0 ? requestedMax : 100;
    const amount = Math.max(0, number(value, 0));
    const current = Math.min(goal, amount);
    const diameter = Math.max(48, Math.min(400, number(size, 160)));
    const stroke = Math.max(2, Math.min(diameter / 4, number(strokeWidth, 10))) / diameter * 100;
    const radius = (100 - stroke) / 2 - 1;
    const circumference = 2 * Math.PI * radius;
    const percentage = Math.round(current / goal * 100);
    const suffix = unit ? (unit === '%' ? '%' : ' ' + unit) : '';
    const display = valueText ?? (unit ? displayNumber(amount) + suffix : percentage + '%');
    return h('div', { className: 'inscribe-progress-ring ' + (className || ''), role: 'progressbar',
      'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': goal, 'aria-valuenow': current,
      'aria-valuetext': unit ? amount + ' of ' + goal + suffix : percentage + '%',
      style: { width: diameter, maxWidth: '100%', aspectRatio: '1', '--ring-text-size': Math.max(12, Math.min(28, diameter * .17)) + 'px' } },
      h('svg', { viewBox: '0 0 100 100', 'aria-hidden': true, focusable: 'false' },
        h('circle', { cx: 50, cy: 50, r: radius, fill: 'none', stroke: 'var(--inscribe-surface-2)', strokeWidth: stroke }),
        h('circle', { cx: 50, cy: 50, r: radius, fill: 'none', stroke: 'var(--inscribe-accent)', strokeWidth: stroke,
          strokeLinecap: 'round', strokeDasharray: circumference, strokeDashoffset: circumference * (1 - current / goal),
          transform: 'rotate(-90 50 50)', opacity: current > 0 ? 1 : 0 })),
      h('span', { className: 'inscribe-ring-value', 'aria-hidden': true }, display));
  }
  function Choice({ kind, label, className, ...props }) {
    const radio = kind === 'radio';
    const toggle = kind === 'switch';
    return h('label', { className: 'inscribe-choice ' + (className || ''), 'data-kind': kind, 'data-disabled': Boolean(props.disabled) },
      h('span', { className: 'inscribe-choice-control' },
        h('input', { ...props, type: radio ? 'radio' : 'checkbox', role: toggle ? 'switch' : undefined, className: 'inscribe-choice-input' }),
        h('span', { className: 'inscribe-choice-mark', 'aria-hidden': true },
          toggle ? h('span', { className: 'inscribe-switch-thumb' }) : radio ? h('span', { className: 'inscribe-radio-dot' }) :
          h('svg', { viewBox: '0 0 16 16', fill: 'none' }, h('path', { d: 'm3.5 8 3 3 6-6', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' })))),
      h('span', null, label));
  }
  function Tabs({ items = [], value, onChange, disabled, className, 'aria-label': label = 'Tabs' }) {
    const prefix = React.useId();
    const available = items.map((item, index) => !disabled && !item.disabled ? index : -1).filter(index => index >= 0);
    const requested = items.findIndex(item => item.value === value);
    const active = available.includes(requested) ? requested : available[0];
    function keydown(event, index) {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key) || !available.length) return;
      event.preventDefault();
      const position = available.indexOf(index);
      const next = event.key === 'Home' ? available[0] : event.key === 'End' ? available[available.length - 1] :
        available[(position + (event.key === 'ArrowRight' ? 1 : -1) + available.length) % available.length];
      onChange?.(items[next].value);
      event.currentTarget.parentElement.children[next]?.focus();
    }
    return h('div', { className: 'inscribe-tabs ' + (className || '') },
      h('div', { role: 'tablist', 'aria-label': label, className: 'inscribe-tablist' }, items.map((item, index) =>
        h('button', { key: item.value, type: 'button', role: 'tab', id: prefix + '-tab-' + index,
          'aria-controls': prefix + '-panel-' + index, 'aria-selected': index === active,
          disabled: disabled || item.disabled, tabIndex: index === active ? 0 : -1,
          onClick: () => onChange?.(item.value), onKeyDown: event => keydown(event, index) }, item.label))),
      items.map((item, index) => h('div', { key: item.value, role: 'tabpanel', id: prefix + '-panel-' + index,
        'aria-labelledby': prefix + '-tab-' + index, hidden: index !== active, tabIndex: 0, className: 'inscribe-tabpanel' }, item.content)));
  }
  function Chart({ data = [], type = 'bar', label = 'Chart', height = 240, unit = '', onSelect, className }) {
    const host = React.useRef(null);
    const [width, setWidth] = React.useState(600);
    const [active, setActive] = React.useState(null);
    React.useEffect(() => {
      const element = host.current;
      if (!element) return;
      const measure = () => { const next = element.getBoundingClientRect().width; if (next > 0) setWidth(Math.max(240, Math.round(next))); };
      measure();
      if (typeof ResizeObserver === 'function') { const observer = new ResizeObserver(measure); observer.observe(element); return () => observer.disconnect(); }
      window.addEventListener('resize', measure);
      return () => window.removeEventListener('resize', measure);
    }, []);
    React.useEffect(() => setActive(null), [data, type]);
    const rows = Array.isArray(data) ? data.filter(item => item && typeof item.label === 'string' && Number.isFinite(item.value) && (type !== 'donut' || item.value > 0)) : [];
    const selected = active === null ? null : rows[active];
    const chartHeight = Math.max(160, Math.min(600, number(height, 240)));
    const describe = item => item.label + ': ' + item.value + unit;
    const choose = index => { setActive(index); onSelect?.(rows[index]); };
    const pointProps = index => ({ key: index, role: 'button', tabIndex: 0, 'aria-label': describe(rows[index]),
      'aria-pressed': active === index, className: 'inscribe-chart-point',
      onClick: () => choose(index), onFocus: () => setActive(index),
      onKeyDown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); choose(index); } } });
    let marks = [];
    if (rows.length && type === 'donut') {
      const total = rows.reduce((sum, item) => sum + item.value, 0);
      const radius = Math.min(chartHeight, width) * .31;
      const circumference = 2 * Math.PI * radius;
      let offset = 0;
      marks = rows.map((item, index) => {
        const length = item.value / total * circumference;
        const mark = h('circle', { ...pointProps(index), cx: width / 2, cy: chartHeight / 2, r: radius,
          fill: 'none', stroke: 'var(--inscribe-accent)', strokeWidth: radius * .25,
          strokeOpacity: active === null || active === index ? Math.max(.3, 1 - index * .12) : .2,
          strokeDasharray: Math.max(0, length - (rows.length > 1 ? 3 : 0)) + ' ' + (circumference - Math.max(0, length - (rows.length > 1 ? 3 : 0))),
          strokeDashoffset: -offset, transform: 'rotate(-90 ' + width / 2 + ' ' + chartHeight / 2 + ')' }, h('title', null, describe(item)));
        offset += length;
        return mark;
      });
      marks.push(h('text', { key: 'total', x: width / 2, y: chartHeight / 2, textAnchor: 'middle', dominantBaseline: 'middle', className: 'inscribe-chart-total' }, displayNumber(total) + unit));
    } else if (rows.length) {
      const left = 42, right = width - 12, top = 16, bottom = chartHeight - 36;
      const low = Math.min(0, ...rows.map(item => item.value));
      const high = Math.max(0, ...rows.map(item => item.value));
      const range = high - low || 1;
      const y = value => bottom - (value - low) / range * (bottom - top);
      const x = index => type === 'line' ? rows.length === 1 ? (left + right) / 2 : left + index / (rows.length - 1) * (right - left) : left + (index + .5) / rows.length * (right - left);
      [low, low + range / 2, low + range].forEach((tick, index) => {
        marks.push(h('line', { key: 'grid-' + index, x1: left, x2: right, y1: y(tick), y2: y(tick), className: 'inscribe-chart-grid' }));
        marks.push(h('text', { key: 'tick-' + index, x: left - 8, y: y(tick) + 4, textAnchor: 'end', className: 'inscribe-chart-label' }, Number(tick.toPrecision(3))));
      });
      if (type === 'line') marks.push(h('polyline', { key: 'line', points: rows.map((item, index) => x(index) + ',' + y(item.value)).join(' '), fill: 'none', stroke: 'var(--inscribe-accent)', strokeWidth: 2.5, strokeLinejoin: 'round', strokeLinecap: 'round' }));
      rows.forEach((item, index) => {
        const barWidth = Math.max(1, (right - left) / rows.length * .58);
        marks.push(h('g', pointProps(index), h('title', null, describe(item)),
          h('rect', { x: x(index) - Math.max(barWidth, 32) / 2, y: top, width: Math.max(barWidth, 32), height: bottom - top, fill: 'transparent' }),
          type === 'line' ? h('circle', { cx: x(index), cy: y(item.value), r: active === index ? 5 : 3.5, fill: 'var(--inscribe-accent)' }) :
          h('rect', { x: x(index) - barWidth / 2, y: Math.min(y(0), y(item.value)), width: barWidth, height: Math.max(1, Math.abs(y(item.value) - y(0))), rx: 4, fill: 'var(--inscribe-accent)', opacity: active === null || active === index ? .85 : .3 })));
        if (index % Math.ceil(rows.length / Math.max(2, Math.floor(width / 70))) === 0 || index === rows.length - 1)
          marks.push(h('text', { key: 'label-' + index, x: x(index), y: chartHeight - 12, textAnchor: index === 0 ? 'start' : index === rows.length - 1 ? 'end' : 'middle', className: 'inscribe-chart-label' }, item.label.length > 12 ? item.label.slice(0, 11) + '…' : item.label));
      });
    }
    return h('div', { ref: host, className: 'inscribe-chart ' + (className || '') },
      rows.length ? h('svg', { viewBox: '0 0 ' + width + ' ' + chartHeight, width: '100%', height: chartHeight, role: 'group', 'aria-label': label },
        h('title', null, label), marks) : h('p', { role: 'status', className: 'inscribe-chart-empty' }, 'No data'),
      h('output', { className: 'inscribe-chart-value', 'aria-live': 'polite' }, selected ? describe(selected) : ''),
      rows.length ? h('details', { className: 'inscribe-chart-data' }, h('summary', null, 'Data'),
        h('table', null, h('caption', null, label), h('thead', null, h('tr', null, h('th', { scope: 'col' }, 'Label'), h('th', { scope: 'col' }, 'Value'))),
          h('tbody', null, rows.map((item, index) => h('tr', { key: index }, h('th', { scope: 'row' }, item.label), h('td', null, item.value + unit)))))) : null);
  }
  return {
    Textarea: ({ className, rows = 3, ...props }) => h('textarea', { ...props, rows, className: 'inscribe-input inscribe-textarea ' + (className || ''), 'aria-label': props['aria-label'] || props.placeholder || undefined }),
    Select: ({ options = [], placeholder, className, ...props }) => h('select', { ...props, className: 'inscribe-input inscribe-select ' + (className || '') },
      placeholder ? h('option', { value: '', disabled: true }, placeholder) : null,
      options.map(option => h('option', { key: option.value, value: option.value, disabled: option.disabled }, option.label))),
    Slider: ({ min = 0, max = 100, step = 1, value, className, style, ...props }) => {
      const start = number(min, 0), end = Math.max(start + .0001, number(max, 100));
      const current = Math.min(end, Math.max(start, number(value, start)));
      return h('input', { ...props, type: 'range', min: start, max: end, step, value: current,
        className: 'inscribe-slider ' + (className || ''), style: { '--slider-progress': (current - start) / (end - start) * 100 + '%', ...style } });
    },
    Checkbox: props => h(Choice, { ...props, kind: 'checkbox' }),
    Radio: props => h(Choice, { ...props, kind: 'radio' }),
    Switch: props => h(Choice, { ...props, kind: 'switch' }),
    Tabs,
    Progress: ({ value, max = 100, label = 'Progress', className }) => {
      const end = Math.max(.0001, number(max, 100));
      return h('progress', { max: end, value: value === undefined ? undefined : Math.max(0, Math.min(end, number(value, 0))), 'aria-label': label, className: 'inscribe-progress ' + (className || '') });
    },
    ProgressRing,
    Chart,
  };
})();`;

export const EXTENDED_CONTROLS_TYPES = `
  Textarea: (props: { id?: string; value?: string; onChange?: (event: any) => void; onBlur?: (event: any) => void; rows?: number; placeholder?: string; required?: boolean; disabled?: boolean; readOnly?: boolean; className?: string; 'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => any;
  Select: (props: { id?: string; options: Array<{ value: string; label: string; disabled?: boolean }>; value?: string; onChange?: (event: any) => void; onBlur?: (event: any) => void; placeholder?: string; required?: boolean; disabled?: boolean; className?: string; 'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => any;
  Slider: (props: { min?: number; max?: number; step?: number; value: number; onChange?: (event: any) => void; disabled?: boolean; className?: string; style?: Record<string, any>; 'aria-label'?: string; 'aria-valuetext'?: string }) => any;
  Checkbox: (props: { label: string; checked?: boolean; defaultChecked?: boolean; onChange?: (event: any) => void; disabled?: boolean; required?: boolean; name?: string; value?: string; className?: string }) => any;
  Radio: (props: { label: string; name: string; value: string; checked?: boolean; onChange?: (event: any) => void; disabled?: boolean; required?: boolean; className?: string }) => any;
  Switch: (props: { label: string; checked?: boolean; onChange?: (event: any) => void; disabled?: boolean; className?: string }) => any;
  Tabs: (props: { items: Array<{ value: string; label: string; content?: any; disabled?: boolean }>; value: string; onChange: (value: string) => void; disabled?: boolean; className?: string; 'aria-label'?: string }) => any;
  Progress: (props: { value?: number; max?: number; label?: string; className?: string }) => any;
  ProgressRing: (props: { value: number; max?: number; label: string; unit?: string; valueText?: string; size?: number; strokeWidth?: number; className?: string }) => any;
  Chart: (props: { data: Array<{ label: string; value: number }>; type?: 'bar' | 'line' | 'donut'; label: string; height?: number; unit?: string; onSelect?: (item: { label: string; value: number }) => void; className?: string }) => any;
`;

export const EXTENDED_CONTROLS_STYLE = String.raw`
.inscribe-textarea{display:block;resize:vertical;min-height:96px;font:inherit;line-height:1.5}
.inscribe-select{appearance:auto;cursor:pointer;font:inherit;padding-right:16px}
.inscribe-select:disabled{cursor:not-allowed}
.inscribe-slider{appearance:none;-webkit-appearance:none;display:block;width:100%;height:44px;margin:0;background:transparent;cursor:pointer;border:0;border-radius:999px}
.inscribe-slider::-webkit-slider-runnable-track{height:32px;border-radius:999px;background:linear-gradient(to right,color-mix(in srgb,var(--inscribe-accent) 22%,var(--inscribe-surface-2)) var(--slider-progress),var(--inscribe-surface-2) var(--slider-progress))}
.inscribe-slider::-moz-range-track{height:32px;border-radius:999px;background:linear-gradient(to right,color-mix(in srgb,var(--inscribe-accent) 22%,var(--inscribe-surface-2)) var(--slider-progress),var(--inscribe-surface-2) var(--slider-progress))}
.inscribe-slider::-webkit-slider-thumb{appearance:none;-webkit-appearance:none;height:28px;width:28px;border:0;border-radius:999px;margin-top:2px;background:var(--inscribe-accent)}
.inscribe-slider::-moz-range-thumb{height:28px;width:28px;border:0;border-radius:999px;background:var(--inscribe-accent)}
.inscribe-slider:disabled{opacity:.42;cursor:not-allowed}
.inscribe-choice{display:inline-flex;align-items:center;gap:6px;min-height:44px;cursor:pointer;font-size:14px;line-height:1.4;width:fit-content}
.inscribe-choice-control{display:grid;place-items:center;position:relative;width:44px;height:44px;flex-shrink:0}
.inscribe-choice-input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:inherit}
.inscribe-choice-mark{display:grid;place-items:center;width:22px;height:22px;border-radius:7px;background:#34353b;color:#101115;pointer-events:none;transition:background 120ms ease,transform 240ms cubic-bezier(.2,.8,.25,1.12)}
.inscribe-choice-mark svg{width:16px;height:16px}
.inscribe-choice-input:checked + .inscribe-choice-mark{background:var(--inscribe-accent)}
.inscribe-choice-input:not(:checked) + .inscribe-choice-mark svg,.inscribe-choice-input:not(:checked) + .inscribe-choice-mark .inscribe-radio-dot{visibility:hidden}
.inscribe-choice-input:focus-visible + .inscribe-choice-mark{outline:2px solid var(--inscribe-accent);outline-offset:3px}
.inscribe-choice[data-kind=radio] .inscribe-choice-mark{border-radius:50%}
.inscribe-radio-dot{width:8px;height:8px;border-radius:50%;background:#101115}
.inscribe-choice[data-kind=switch] .inscribe-choice-mark{position:relative;display:block;place-items:normal;width:40px;height:24px;border-radius:999px;padding:0}
.inscribe-switch-thumb{position:absolute;left:3px;top:3px;display:block;width:18px;height:18px;border-radius:50%;background:#c9cbd2;transition:transform 160ms ease,background 120ms ease}
.inscribe-choice-input:checked + .inscribe-choice-mark .inscribe-switch-thumb{transform:translateX(16px);background:#101115}
.inscribe-choice[data-disabled=true]{opacity:.42;cursor:not-allowed}
.inscribe-choice:not([data-disabled=true]):active .inscribe-choice-mark{transform:scale(.96);transition-duration:90ms}
.inscribe-tablist{display:flex;gap:4px;overflow-x:auto;min-width:0}
.inscribe-tablist button{flex-shrink:0;min-height:44px;border:0;border-radius:999px;padding:10px 16px;background:transparent;color:var(--inscribe-muted);cursor:pointer;transition:background 120ms ease,transform 240ms cubic-bezier(.2,.8,.25,1.12)}
.inscribe-tablist button[aria-selected=true]{background:var(--inscribe-surface-2);color:var(--inscribe-text)}
.inscribe-tablist button:disabled{opacity:.42;cursor:not-allowed}
.inscribe-tablist button:enabled:active{transform:scale(.985,.96);transition-duration:90ms}
.inscribe-tabpanel{padding-top:20px;min-width:0}.inscribe-tabpanel[hidden]{display:none}
.inscribe-progress{appearance:none;-webkit-appearance:none;display:block;width:100%;height:8px;border:0;border-radius:999px;overflow:hidden;background:var(--inscribe-surface-2);accent-color:var(--inscribe-accent)}
.inscribe-progress::-webkit-progress-bar{background:var(--inscribe-surface-2);border-radius:999px}
.inscribe-progress::-webkit-progress-value{background:var(--inscribe-accent);border-radius:999px}
.inscribe-progress::-moz-progress-bar{background:var(--inscribe-accent);border-radius:999px}
.inscribe-progress-ring{position:relative;display:grid;place-items:center;flex-shrink:0}
.inscribe-progress-ring svg{position:absolute;inset:0;display:block;width:100%;height:100%}
.inscribe-ring-value{position:relative;max-width:70%;font-size:var(--ring-text-size);font-weight:550;line-height:1.1;text-align:center;overflow-wrap:anywhere}
.inscribe-chart{width:100%;min-width:0}.inscribe-chart svg{display:block;overflow:visible}
.inscribe-chart-grid{stroke:#ffffff0c;stroke-width:1}.inscribe-chart-label{fill:var(--inscribe-muted);font:12px system-ui,sans-serif}
.inscribe-chart-total{fill:var(--inscribe-text);font:550 26px system-ui,sans-serif}
.inscribe-chart-point{cursor:pointer}.inscribe-chart-point:focus-visible{outline:2px solid var(--inscribe-accent);outline-offset:4px}
.inscribe-chart-empty{color:var(--inscribe-muted);padding:32px 0;margin:0}
.inscribe-chart-value{display:block;min-height:24px;font-size:13px;color:var(--inscribe-muted);overflow-wrap:anywhere}
.inscribe-chart-data summary{cursor:pointer;width:fit-content;min-height:44px;display:flex;align-items:center;font-size:13px;color:var(--inscribe-muted)}
.inscribe-chart-data table{width:100%;table-layout:fixed;border-collapse:collapse;font-size:13px;text-align:left}.inscribe-chart-data caption{text-align:left;margin-bottom:12px}
.inscribe-chart-data th,.inscribe-chart-data td{padding:8px 12px 8px 0;font-weight:400;overflow-wrap:anywhere}.inscribe-chart-data thead{color:var(--inscribe-muted)}
@media(hover:hover) and (pointer:fine){.inscribe-tablist button:enabled:hover{background:var(--inscribe-surface-2)}.inscribe-choice:not([data-disabled=true]):hover .inscribe-choice-mark{filter:brightness(1.08)}}
@media(prefers-reduced-motion:reduce){.inscribe-choice:not([data-disabled=true]):active .inscribe-choice-mark,.inscribe-tablist button:enabled:active{transform:none}}
`;
