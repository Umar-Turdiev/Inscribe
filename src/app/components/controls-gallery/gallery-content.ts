import { CodeAppManifest } from '../../models/code-app';
import { CODE_APP_ACCENTS } from '../../services/core/code-app-frame';
import { scrollToGalleryComponent } from './gallery-navigation';

export const GALLERY_COMPONENTS = [
  { id: 'button', name: 'Button', code: '<UI.Button variant="glass" tint="var(--inscribe-accent)" loading={saving} onClick={save}>{saving ? "Saving…" : "Save changes"}</UI.Button>\n<UI.Button variant="glass-dark" tint="#8ddbd1" onClick={save}>On a light surface</UI.Button>\n<UI.Button variant="glass" tint="#e9a6b5" size="icon" aria-label="Add item" onClick={add}>+</UI.Button>' },
  { id: 'input', name: 'Input', code: '<label>Email<UI.Input type="email" value={email} onChange={e => setEmail(e.target.value)} aria-invalid={invalid} aria-describedby="email-error" /></label>' },
  { id: 'textarea', name: 'Textarea', code: '<label>Notes<UI.Textarea value={notes} onChange={e => setNotes(e.target.value)} /></label>' },
  { id: 'select', name: 'Dropdown', code: '<label>Workspace<UI.Select value={workspace} options={options} onChange={e => setWorkspace(e.target.value)} /></label>' },
  { id: 'slider', name: 'Slider', code: '<UI.Slider aria-label="Volume" min={0} max={100} value={volume} onChange={e => setVolume(Number(e.target.value))} />' },
  { id: 'checkbox', name: 'Checkbox', code: '<UI.Checkbox label="Show completed" checked={completed} onChange={e => setCompleted(e.target.checked)} />' },
  { id: 'radio', name: 'Radio', code: '<UI.Radio label="Private" name="visibility" value="private" checked={visibility === "private"} onChange={e => setVisibility(e.target.value)} />' },
  { id: 'switch', name: 'Switch', code: '<UI.Switch label="Notifications" checked={notifications} onChange={e => setNotifications(e.target.checked)} />' },
  { id: 'tabs', name: 'Tabs', code: '<UI.Tabs aria-label="Workspace" value={tab} onChange={setTab} items={[{value:"overview",label:"Overview",content:<p>Overview</p>},{value:"activity",label:"Activity",content:<p>Activity</p>}]} />' },
  { id: 'progress', name: 'Progress', code: '<UI.Progress label="Upload" value={progress} max={100} />' },
  { id: 'ring', name: 'Progress ring', code: '<UI.ProgressRing label="Water intake" value={water} max={2} unit="L" />' },
  { id: 'chart', name: 'Bar chart', code: '<UI.Chart type="bar" label="Weekly activity" data={[{label:"Mon",value:24},{label:"Tue",value:38}]} />' },
  { id: 'line-chart', name: 'Line chart', code: '<UI.Chart type="line" label="Weekly activity" data={[{label:"Mon",value:24},{label:"Tue",value:38}]} />' },
  { id: 'donut-chart', name: 'Donut chart', code: '<UI.Chart type="donut" label="Weekly activity" data={[{label:"Mon",value:24},{label:"Tue",value:38}]} />' },
  { id: 'card', name: 'Card', code: '<UI.Card title="Workspace details"><p>Personal workspace</p></UI.Card>' },
  { id: 'stack', name: 'Stack', code: '<UI.Stack gap={16}><UI.Input placeholder="Name" /><UI.Button variant="glass">Save</UI.Button></UI.Stack>' },
  { id: 'section', name: 'Section', code: '<UI.Section title="Workspace"><p>Personal workspace</p></UI.Section>' },
  { id: 'page', name: 'Page', code: '<UI.Page><UI.Section title="Settings">Your content</UI.Section></UI.Page>' },
] as const;

export const GALLERY_MANIFEST: CodeAppManifest = {
  schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1',
  title: 'Controls', description: 'Shared AI builder controls.',
  collections: [], widget: { caption: 'Controls', tone: 'neutral', surface: 'solid' },
  actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }],
};

// Previews use the actual UI.* implementations and styles from code-app-frame.ts.
export const GALLERY_SOURCE = String.raw`
const entries = ${JSON.stringify(GALLERY_COMPONENTS)};
const tones = ${JSON.stringify(Object.keys(CODE_APP_ACCENTS))};

function Specimen({ entry, children }: { entry: typeof entries[number]; children?: any }) {
  const [code, setCode] = React.useState(false);
  return <section className="specimen" id={entry.id} aria-labelledby={entry.id + '-heading'}>
    <header className="specimen-heading">
      <h2 id={entry.id + '-heading'} tabIndex={-1}>{entry.name}</h2>
      <button type="button" className="code-toggle" aria-expanded={code} aria-controls={entry.id + '-code'} onClick={() => setCode(!code)}>Code</button>
    </header>
    <div className="stage"><div className="stage-inner">{children}</div></div>
    {code && <pre id={entry.id + '-code'} tabIndex={0}><code>{entry.code}</code></pre>}
  </section>;
}

function ButtonPreview() {
  const [clicks, setClicks] = React.useState(0);
  const [pinned, setPinned] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const timer = React.useRef<number | null>(null);
  React.useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  function savePreview() {
    setSaving(true);
    setSaved(false);
    timer.current = window.setTimeout(() => { setSaving(false); setSaved(true); timer.current = null; }, 1200);
  }
  return <div className="button-preview">
    <div className="button-row">
      <UI.Button variant="glass" tint="var(--inscribe-accent)" onClick={() => setClicks(clicks + 1)}>Continue</UI.Button>
      <UI.Button variant="glass" tint="${CODE_APP_ACCENTS.rose}" onClick={() => setClicks(clicks + 1)}>Rose</UI.Button>
      <UI.Button variant="glass" tint="var(--inscribe-accent)" size="icon" aria-label="Add item" onClick={() => setClicks(clicks + 1)}>+</UI.Button>
    </div>
    <div className="button-row">
      <UI.Button variant="glass" disabled>Disabled</UI.Button>
      <UI.Button variant="glass" tint="var(--inscribe-accent)" aria-pressed={pinned} onClick={() => setPinned(!pinned)}>{pinned ? 'Pinned' : 'Pin'}</UI.Button>
      <UI.Button variant="glass" tint="var(--inscribe-accent)" loading={saving} onClick={savePreview}>{saving ? 'Saving…' : saved ? 'Saved' : 'Save'}</UI.Button>
    </div>
    <div className="glass-light-preview"><UI.Button variant="glass-dark" tint="var(--inscribe-accent)" onClick={() => setClicks(clicks + 1)}>Darkened glass</UI.Button><UI.Button variant="glass-dark" tint="var(--inscribe-accent)" size="icon" aria-label="Add on light background" onClick={() => setClicks(clicks + 1)}>+</UI.Button></div>
    <output className="interaction" role="status">{clicks ? clicks + (clicks === 1 ? ' click' : ' clicks') : ''}</output>
  </div>;
}

function InputPreview() {
  const [name, setName] = React.useState('Personal workspace');
  const [email, setEmail] = React.useState('');
  const [touched, setTouched] = React.useState(false);
  const [invalid, setInvalid] = React.useState(false);
  return <div className="field-grid">
    <label className="field">Name<UI.Input value={name} onChange={(e: any) => setName(e.target.value)}/></label>
    <label className="field">Email<UI.Input type="email" aria-label="Email" placeholder="you@example.com" value={email} aria-invalid={invalid} aria-describedby={invalid ? 'email-error' : undefined}
      onChange={(e: any) => { setEmail(e.target.value); if (touched) setInvalid(!e.target.validity.valid); }}
      onBlur={(e: any) => { setTouched(true); setInvalid(!e.target.validity.valid); }}/>
      {invalid && <span id="email-error" className="field-error" role="alert">Enter a valid email address.</span>}
    </label>
    <label className="field">Read-only<UI.Input value="Managed" readOnly/></label>
    <label className="field">Disabled<UI.Input value="Unavailable" disabled/></label>
  </div>;
}

function CardPreview() {
  const [name, setName] = React.useState('Personal workspace');
  const [draft, setDraft] = React.useState(name);
  const [editing, setEditing] = React.useState(false);
  return <div className="card-grid">
    <UI.Card title="Workspace details"><UI.Stack gap={16}>
      {editing ? <label className="field">Name<UI.Input value={draft} onChange={(e: any) => setDraft(e.target.value)}/></label> : <div className="detail-row"><span className="muted">Name</span><span>{name}</span></div>}
      <div className="detail-row"><span className="muted">Status</span><span>Active</span></div>
      <UI.Button variant="glass" disabled={editing && !draft.trim()} onClick={() => { if (editing) setName(draft.trim()); else setDraft(name); setEditing(!editing); }}>{editing ? 'Save' : 'Edit'}</UI.Button>
    </UI.Stack></UI.Card>
    <UI.Card><UI.Stack gap={16}><span>Personal workspace</span><span className="muted">Active</span></UI.Stack></UI.Card>
  </div>;
}

function TextareaPreview() {
  const [notes, setNotes] = React.useState('');
  return <div className="field-grid">
    <label className="field">Notes<UI.Textarea value={notes} placeholder="Add notes" onChange={(e: any) => setNotes(e.target.value)}/></label>
    <label className="field">Disabled<UI.Textarea value="Unavailable" disabled/></label>
  </div>;
}

const workspaceOptions = [{value: 'personal', label: 'Personal'}, {value: 'team', label: 'Team'}, {value: 'archived', label: 'Archived', disabled: true}];
function SelectPreview() {
  const [workspace, setWorkspace] = React.useState('personal');
  return <div className="field-grid">
    <label className="field">Workspace<UI.Select value={workspace} options={workspaceOptions} onChange={(e: any) => setWorkspace(e.target.value)}/></label>
    <label className="field">Disabled<UI.Select value="personal" options={workspaceOptions} disabled/></label>
  </div>;
}

function SliderPreview() {
  const [volume, setVolume] = React.useState(40);
  return <div className="field-grid">
    <label className="field"><span className="detail-row">Volume<output>{volume}%</output></span><UI.Slider aria-label="Volume" value={volume} step={5} onChange={(e: any) => setVolume(Number(e.target.value))}/></label>
    <label className="field">Disabled<UI.Slider aria-label="Disabled volume" value={70} disabled/></label>
  </div>;
}

function CheckboxPreview() {
  const [completed, setCompleted] = React.useState(true);
  const [archived, setArchived] = React.useState(false);
  return <div className="choice-grid">
    <UI.Checkbox label="Show completed" checked={completed} onChange={(e: any) => setCompleted(e.target.checked)}/>
    <UI.Checkbox label="Include archived" checked={archived} onChange={(e: any) => setArchived(e.target.checked)}/>
    <UI.Checkbox label="Disabled" checked={false} disabled/>
    <UI.Checkbox label="Disabled selected" checked disabled/>
  </div>;
}

function RadioPreview() {
  const [visibility, setVisibility] = React.useState('private');
  return <fieldset className="radio-group" aria-label="Visibility">
    <UI.Radio label="Private" name="gallery-visibility" value="private" checked={visibility === 'private'} onChange={(e: any) => setVisibility(e.target.value)}/>
    <UI.Radio label="Team" name="gallery-visibility" value="team" checked={visibility === 'team'} onChange={(e: any) => setVisibility(e.target.value)}/>
    <UI.Radio label="Public" name="gallery-visibility" value="public" checked={false} disabled/>
  </fieldset>;
}

function SwitchPreview() {
  const [email, setEmail] = React.useState(true);
  const [push, setPush] = React.useState(false);
  return <div className="choice-grid">
    <UI.Switch label="Email notifications" checked={email} onChange={(e: any) => setEmail(e.target.checked)}/>
    <UI.Switch label="Push notifications" checked={push} onChange={(e: any) => setPush(e.target.checked)}/>
    <UI.Switch label="Disabled" checked={false} disabled/>
  </div>;
}

function TabsPreview() {
  const [tab, setTab] = React.useState('overview');
  return <UI.Tabs aria-label="Workspace views" value={tab} onChange={setTab} items={[
    {value: 'overview', label: 'Overview', content: <p>Personal workspace</p>},
    {value: 'activity', label: 'Activity', content: <p>No recent activity</p>},
    {value: 'archived', label: 'Archived', disabled: true},
  ]}/>;
}

function ProgressPreview() {
  const [progress, setProgress] = React.useState(48);
  return <UI.Stack gap={20}>
    <label className="field"><span className="detail-row">Upload<output>{progress}%</output></span><UI.Progress label="Upload" value={progress}/></label>
    <UI.Slider aria-label="Upload progress" value={progress} onChange={(e: any) => setProgress(Number(e.target.value))}/>
  </UI.Stack>;
}

function ProgressRingPreview() {
  const [battery, setBattery] = React.useState(65);
  const [water, setWater] = React.useState(1.5);
  return <div className="ring-grid">
    <div className="ring-example">
      <UI.ProgressRing label="Battery" value={battery}/>
      <label className="field">Battery<UI.Slider aria-label="Battery level" value={battery} onChange={(e: any) => setBattery(Number(e.target.value))}/></label>
    </div>
    <div className="ring-example">
      <UI.ProgressRing label="Water intake" value={water} max={2} unit="L"/>
      <label className="field">Water · 2 L goal<UI.Slider aria-label="Water intake" min={0} max={2} step={0.1} value={water} onChange={(e: any) => setWater(Number(e.target.value))}/></label>
    </div>
  </div>;
}

const activityData = [{label: 'Mon', value: 24}, {label: 'Tue', value: 38}, {label: 'Wed', value: 31}, {label: 'Thu', value: 56}, {label: 'Fri', value: 42}];
function ChartPreview({ type }: { type: 'bar' | 'line' | 'donut' }) {
  const [empty, setEmpty] = React.useState(false);
  return <UI.Stack gap={16}>
    <UI.Chart type={type} label="Weekly activity" data={empty ? [] : activityData}/>
    <UI.Button variant="glass" onClick={() => setEmpty(!empty)}>{empty ? 'Restore data' : 'Empty data'}</UI.Button>
  </UI.Stack>;
}

function StackPreview() {
  const [gap, setGap] = React.useState(12);
  return <div className="stack-preview">
    <UI.Stack gap={gap}>{['First', 'Second', 'Third'].map(text => <div className="stack-item" key={text}>{text}</div>)}</UI.Stack>
    <label className="gap-control"><span>Gap <output>{gap}px</output></span><UI.Slider aria-label="Stack gap" min={0} max={32} step={4} value={gap} onChange={(e: any) => setGap(Number(e.target.value))}/></label>
  </div>;
}

function SectionPreview() {
  return <div className="section-preview">
    <UI.Section title="Workspace"><p>Personal workspace</p></UI.Section>
    <UI.Section title="Access"><p>Private</p></UI.Section>
  </div>;
}

function PagePreview() {
  return <UI.Page><UI.Section title="Settings"><label className="field">Workspace name<UI.Input value="Personal workspace" readOnly/></label></UI.Section><UI.Card title="Access">Private</UI.Card></UI.Page>;
}

const scrollToComponent: (id: string) => void = ${scrollToGalleryComponent.toString()};
const previews: Record<string, () => any> = {
  button: ButtonPreview, input: InputPreview, textarea: TextareaPreview, select: SelectPreview,
  slider: SliderPreview, checkbox: CheckboxPreview, radio: RadioPreview, switch: SwitchPreview,
  tabs: TabsPreview, progress: ProgressPreview, ring: ProgressRingPreview,
  chart: () => <ChartPreview type="bar"/>,
  'line-chart': () => <ChartPreview type="line"/>,
  'donut-chart': () => <ChartPreview type="donut"/>,
  card: CardPreview, stack: StackPreview, section: SectionPreview, page: PagePreview,
};

function App() {
  const [tone, setTone] = React.useState('neutral');
  const [width, setWidth] = React.useState('phone');
  const [revision, setRevision] = React.useState(0);
  React.useEffect(() => { document.documentElement.dataset.tone = tone; }, [tone]);
  React.useEffect(() => {
    const onSection = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data?.kind !== 'inscribe:gallery-section') return;
      if (entries.some(entry => entry.id === event.data.id)) scrollToComponent(event.data.id);
    };
    window.addEventListener('message', onSection);
    window.parent.postMessage({kind: 'inscribe:gallery-ready'}, '*');
    return () => window.removeEventListener('message', onSection);
  }, []);
  return <main className={'gallery ' + (width === 'phone' ? 'phone-width' : '')}>
    <div className="toolbar">
      <div className="toolbar-tools">
        <label className="tone-picker">Accent<UI.Select value={tone} onChange={(e: any) => setTone(e.target.value)} options={tones.map(name => ({value: name, label: name[0].toUpperCase() + name.slice(1)}))}/></label>
        <div className="width-switch" role="group" aria-label="Preview width"><button type="button" aria-pressed={width === 'roomy'} onClick={() => setWidth('roomy')}>Wide</button><button type="button" aria-pressed={width === 'phone'} onClick={() => setWidth('phone')}>Phone</button></div>
        <button type="button" className="reset" onClick={() => { setRevision(revision + 1); setTone('neutral'); setWidth('phone'); }}>Reset</button>
      </div>
    </div>
    <div key={revision}>
      {entries.map(entry => <Specimen key={entry.id} entry={entry}>{React.createElement(previews[entry.id])}</Specimen>)}
    </div>
  </main>;
}
`;

export const GALLERY_CSS = String.raw`
html{scroll-padding-top:80px;scroll-behavior:auto;scrollbar-width:thin;scrollbar-color:#737577 transparent}
body{padding:0;background:#101113;font-size:14px}
button,input,select,a{-webkit-tap-highlight-color:transparent}
button,select{cursor:pointer}button:disabled{cursor:not-allowed}
a{color:inherit;text-decoration:none}
.gallery{padding:0 32px 32px;color:var(--inscribe-text);-webkit-user-select:none;user-select:none}
.gallery input,.gallery textarea,.gallery pre,.gallery pre code,.gallery table{-webkit-user-select:text;user-select:text}
.toolbar{position:sticky;top:0;z-index:10;display:flex;justify-content:flex-end;align-items:center;gap:20px;min-height:64px;background:#101113}
.toolbar-tools{display:flex;align-items:center;justify-content:flex-end;flex-wrap:wrap;gap:12px;min-width:0}
.tone-picker{display:flex;align-items:center;gap:8px;font-size:12px;color:#b1b2bb}
.tone-picker .inscribe-select{width:auto;min-width:104px}
.width-switch{display:flex;gap:2px;padding:3px;border-radius:999px;background:#1b1d20}
.width-switch button,.reset,.code-toggle{min-height:44px;border:0;border-radius:999px;padding:0 14px;background:transparent;color:#b1b2bb;font:inherit;font-size:12px}
.width-switch button[aria-pressed=true],.code-toggle[aria-expanded=true]{background:#303136;color:var(--inscribe-text)}
.specimen{padding:24px 0;scroll-margin-top:4px}
.specimen-heading{display:flex;align-items:center;justify-content:space-between;margin-bottom:12px}
h2{margin:0;font-size:16px;font-weight:550;letter-spacing:-.02em}
.stage{padding:32px;background:#15171a;border-radius:24px;min-width:0}
.stage-inner{width:100%;max-width:1000px;margin:0 auto;min-width:0}
.phone-width .stage-inner{max-width:360px}
.field-grid,.card-grid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px}
.phone-width .field-grid,.phone-width .card-grid{grid-template-columns:1fr}
.choice-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px}
.phone-width .choice-grid{grid-template-columns:1fr}
.ring-grid{display:grid;grid-template-columns:1fr 1fr;gap:40px}
.ring-example{display:flex;flex-direction:column;align-items:center;gap:24px;width:100%;max-width:320px;margin:0 auto}
.ring-example .field{width:100%}
.phone-width .ring-grid{grid-template-columns:1fr}
.radio-group{display:flex;flex-wrap:wrap;gap:12px 24px;padding:0;margin:0;border:0}
.button-preview{display:grid;gap:20px}
.button-row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.glass-light-preview{display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:24px;border-radius:24px;background:rgb(231,143,53)}
.interaction{font-size:12px;color:var(--inscribe-muted)}.interaction:empty{display:none}
.field{display:flex;flex-direction:column;gap:8px;font-size:13px;color:var(--inscribe-text)}
.field-error{font-size:12px;color:#ee9aa9}
.muted{color:var(--inscribe-muted)}
.detail-row{display:flex;justify-content:space-between;gap:16px;font-size:13px;overflow-wrap:anywhere}
.stack-preview{display:grid;grid-template-columns:minmax(0,1fr) 160px;gap:32px;align-items:center}
.stack-item{padding:14px 16px;background:#222327;border-radius:14px;font-size:13px}
.gap-control{display:flex;flex-direction:column;gap:12px;font-size:13px;color:var(--inscribe-muted)}
.gap-control>span{display:flex;justify-content:space-between}
.gap-control input{width:100%;min-height:44px;accent-color:var(--inscribe-accent);margin:0}
.section-preview p{margin:0;font-size:14px;color:var(--inscribe-muted)}
.section-preview .inscribe-section:last-child{margin-bottom:0}
pre{margin:12px 0 0;padding:20px;border-radius:16px;background:#1c1d20;white-space:pre-wrap;overflow-wrap:anywhere;color:var(--inscribe-text);font-size:12px;line-height:1.7}
.width-switch button,.reset,.code-toggle{transition:background 120ms ease,color 120ms ease,transform 240ms cubic-bezier(.2,.8,.25,1.12)}
@media(hover:hover) and (pointer:fine){.width-switch button:hover,.reset:hover,.code-toggle:hover{background:#ffffff09;color:var(--inscribe-text)}}
.width-switch button:active,.reset:active,.code-toggle:active{transform:scale(.985,.96);transition-duration:60ms,60ms,90ms}
@supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.toolbar{background:#101113ed;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}}
@media(max-width:1000px){.toolbar{padding:8px 0}.toolbar-tools{width:100%}}
@media(max-width:650px){.gallery{padding:0 16px 24px}.stage{padding:24px 20px}.field-grid,.card-grid,.ring-grid{grid-template-columns:1fr}.stack-preview{grid-template-columns:1fr;gap:20px}.gap-control{max-width:220px}.toolbar-tools{gap:8px}.tone-picker{gap:6px}.reset{margin-left:auto}select{padding:0 8px}.width-switch button{padding:0 12px}}
@media(prefers-reduced-motion:reduce){.width-switch button:active,.reset:active,.code-toggle:active{transform:none}}
`;
