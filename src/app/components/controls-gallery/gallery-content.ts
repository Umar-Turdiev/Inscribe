import { CodeAppManifest } from '../../models/code-app';
import { CODE_APP_ACCENTS } from '../../services/core/code-app-frame';

export const GALLERY_MANIFEST: CodeAppManifest = {
  schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1',
  title: 'Control room', description: 'The shared controls available to the Inscribe AI builder.',
  collections: [], widget: { caption: 'Component workshop', tone: 'neutral', surface: 'solid' },
  actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }],
};

// Only the showcase lives here. UI.* implementations and their styling come from code-app-frame.ts.
export const GALLERY_SOURCE = String.raw`
const entries = [
    { id: 'button', name: 'Button', group: 'ACTION', description: 'Press and release. Tab to focus. Try a toggle or a save in progress: every state has its own feedback.', api: 'UI.Button', props: 'variant · disabled · loading · aria-pressed · onClick', code: '<UI.Button variant="primary" loading={saving} onClick={save}>{saving ? "Saving…" : "Save changes"}</UI.Button>' },
    { id: 'input', name: 'Input', group: 'FORM', description: 'Focus, edit, and leave the email field to check validation. Read-only and disabled fields have distinct treatments.', api: 'UI.Input', props: 'value · onChange · onBlur · disabled · readOnly · aria-invalid', code: '<label>Email<UI.Input type="email" value={email} onChange={e => setEmail(e.target.value)} aria-invalid={invalid} aria-describedby="email-help" /></label>' },
    { id: 'card', name: 'Card', group: 'SURFACE', description: 'Groups related content on a quiet surface. Available with or without a heading.', api: 'UI.Card', props: 'title · children · className · style', code: '<UI.Card title="Workspace details"><p>Personal workspace</p></UI.Card>' },
    { id: 'stack', name: 'Stack', group: 'LAYOUT', description: 'Vertical layout with adjustable spacing. Set the gap from 0 to 32px below.', api: 'UI.Stack', props: 'gap · children · className · style', code: '<UI.Stack gap={16}><UI.Input placeholder="Your idea" /><UI.Button>Continue</UI.Button></UI.Stack>' },
    { id: 'section', name: 'Section', group: 'STRUCTURE', description: 'A heading and content group, separated through spacing rather than a container.', api: 'UI.Section', props: 'title · children · className · style', code: '<UI.Section title="Your library"><p>Currently reading</p></UI.Section>' },
    { id: 'page', name: 'Page', group: 'CANVAS', description: 'Constrains app content to a readable width and provides consistent side padding.', api: 'UI.Page', props: 'children · className · style', code: '<UI.Page><UI.Section title="Settings">Your content</UI.Section></UI.Page>' },
];
const tones = ${JSON.stringify(Object.entries(CODE_APP_ACCENTS).map(([name, color]) => ({ name, color })))};
function Arrow() { return <span aria-hidden="true">↗</span>; }
function Specimen({ entry, children }: {
    entry: typeof entries[number];
    children?: any;
}) {
    const [code, setCode] = React.useState(false);
    return <section className="specimen" id={entry.id} aria-labelledby={entry.id + '-heading'}>
    <header className="specimen-heading">
      <div className="specimen-title"><span className="index">0{entries.indexOf(entry) + 1}</span><h2 id={entry.id + '-heading'}>{entry.name}</h2><span className="tag">{entry.group}</span></div>
      <code>{entry.api}</code>
    </header>
    <div className="specimen-body">
      <div className="stage"><div className="stage-inner">{children}</div><span className="stage-caption">LIVE PREVIEW <span aria-hidden="true">·</span> SHARED RUNTIME</span></div>
      <aside className="specimen-notes"><span className="eyebrow">THE DETAILS</span><p>{entry.description}</p><div className="props"><span>PROPS</span><code>{entry.props}</code></div><button type="button" className="code-toggle" aria-expanded={code} onClick={() => setCode(!code)}><span aria-hidden="true">{'</>'}</span> {code ? 'Hide usage' : 'View usage'} <span aria-hidden="true">{code ? '−' : '+'}</span></button>{code && <pre tabIndex={0}><code>{entry.code}</code></pre>}</aside>
    </div>
  </section>;
}
function ButtonPreview() {
    const [clicks, setClicks] = React.useState(0);
    const [label, setLabel] = React.useState('Save changes');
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
      <div className="sample-label">HIERARCHY</div>
      <div className="button-row">
        <UI.Button variant="primary" onClick={() => setClicks(clicks + 1)}>{label || 'Save changes'}</UI.Button>
        <UI.Button onClick={() => setClicks(clicks + 1)}>Secondary</UI.Button>
        <UI.Button variant="ghost" onClick={() => setClicks(clicks + 1)}>Ghost <Arrow /></UI.Button>
      </div>
      <div className="sample-label spaced">DISABLED / TOGGLE / LOADING</div>
      <div className="button-row">
        <UI.Button disabled>Unavailable</UI.Button>
        <UI.Button aria-pressed={pinned} onClick={() => setPinned(!pinned)}>{pinned ? '✓ Pinned' : 'Pin for later'}</UI.Button>
        <UI.Button loading={saving} onClick={savePreview}>{saving ? 'Saving…' : saved ? '✓ Saved · try again' : 'Try saving'}</UI.Button>
      </div>
      <p className="interaction" role="status">{saving ? 'Saving preview. Repeat presses are blocked.' : saved ? 'Preview saved. Ready for another press.' : clicks ? clicks + (clicks === 1 ? ' press registered' : ' presses registered') : 'Hold to press. Release to act. Tab to see keyboard focus.'}</p>
      <label className="edit-label">Primary label <input value={label} onChange={(e: any) => setLabel(e.target.value)}/></label>
    </div>;
}
function InputPreview() {
    const [name, setName] = React.useState('A little side project');
    const [email, setEmail] = React.useState('');
    const [emailTouched, setEmailTouched] = React.useState(false);
    const [emailInvalid, setEmailInvalid] = React.useState(false);
    return <div><div className="field-grid">
      <label className="field">Project name<UI.Input value={name} onChange={(e: any) => setName(e.target.value)}/><small>Click or Tab to see the focus ring.</small></label>
      <label className="field">Email address<UI.Input type="email" aria-label="Email address" placeholder="you@example.com" value={email} aria-invalid={emailInvalid} aria-describedby="preview-email-help" onChange={(e: any) => { setEmail(e.target.value); if (emailTouched) setEmailInvalid(!e.target.validity.valid); }} onBlur={(e: any) => { setEmailTouched(true); setEmailInvalid(!e.target.validity.valid); }}/><small id="preview-email-help" className={emailInvalid ? 'field-error' : ''} aria-live="polite">{emailInvalid ? 'Enter a valid email address.' : 'Try an incomplete email, then leave the field.'}</small></label>
      <label className="field">Read-only<UI.Input value="Managed by Inscribe" readOnly/><small>Focusable and selectable. Editing is locked.</small></label>
      <label className="field">Disabled<UI.Input value="Project archived" disabled/><small>Unavailable. Skipped during keyboard navigation.</small></label>
    </div><div className="input-foot"><span className="sample-label">CONTROLLED VALUE</span><output>{name || 'Nothing entered yet'}</output></div></div>;
}
function CardPreview() {
    const [name, setName] = React.useState('Personal workspace');
    const [draft, setDraft] = React.useState(name);
    const [editing, setEditing] = React.useState(false);
    return <div className="card-grid">
      <UI.Card title="Workspace details">
        <UI.Stack gap={16}>
          {editing ? <label className="field">Workspace name<UI.Input value={draft} onChange={(e: any) => setDraft(e.target.value)}/></label> : <div className="detail-row"><span className="muted">Name</span><span>{name}</span></div>}
          <div className="detail-row"><span className="muted">Status</span><span>Active</span></div>
          <UI.Button disabled={editing && !draft.trim()} onClick={() => { if (editing) setName(draft.trim()); else setDraft(name); setEditing(!editing); }}>{editing ? 'Save name' : 'Edit name'}</UI.Button>
        </UI.Stack>
      </UI.Card>
      <UI.Card><span className="sample-label">WITHOUT A HEADING</span><p className="plain-sample">Additional details</p><p className="muted">Use a card when content needs its own surface. Keep related actions within the same group.</p></UI.Card>
    </div>;
}
function StackPreview() {
    const [gap, setGap] = React.useState(12);
    return <div className="stack-preview"><div className="stack-demo"><UI.Stack gap={gap}>{['A place for the heading', 'A little supporting detail', 'And the next step'].map((text, i) => <div className="stack-item" key={text}><span className="index">0{i + 1}</span>{text}</div>)}</UI.Stack></div><label className="gap-control"><span className="sample-label">GAP <output>{gap}px</output></span><input aria-label="Stack gap" type="range" min="0" max="32" step="4" value={gap} onChange={(e: any) => setGap(Number(e.target.value))}/><small>Drag to find the right rhythm.</small></label></div>;
}
function SectionPreview() {
    return <div className="section-preview"><UI.Section title="Currently reading"><p className="muted">A few pages, whenever you find a moment.</p><div className="quiet-row"><span>The Creative Act</span><span className="muted">Chapter 04</span></div></UI.Section><UI.Section title="Up next"><div className="quiet-row"><span>A book you have been meaning to open.</span><Arrow /></div></UI.Section></div>;
}
function PagePreview() {
    return <div className="page-preview"><span className="ruler"><span>←</span> 680px maximum content width <span>→</span></span><UI.Page><UI.Section title="A canvas for your idea"><p className="muted">Comfortable margins. A readable measure. Everything starts here.</p></UI.Section><UI.Card><div className="page-lines" aria-hidden="true"><i /><i /><i /></div></UI.Card></UI.Page></div>;
}
function Composition() {
    const [idea, setIdea] = React.useState('');
    const [saved, setSaved] = React.useState<string[]>([]);
    return <section className="composition" id="composition"><header><span className="eyebrow">07 / IN GOOD COMPANY</span><h2>Components in context</h2><p>A working form composed from the six shared controls.</p><div className="component-pills">{entries.map(entry => <a key={entry.id} href={'#' + entry.id}>{entry.name}</a>)}</div></header><div className="composition-stage"><UI.Page><UI.Section title="Make a little room for ideas"><p className="muted">Catch a thought before it disappears.</p></UI.Section><UI.Card><form onSubmit={(e: any) => { e.preventDefault(); if (idea.trim()) {
        setSaved([...saved, idea.trim()]);
        setIdea('');
    } }}><UI.Stack gap={16}><label className="field">Your next idea<UI.Input value={idea} aria-label="Your next idea" placeholder="What is on your mind?" onChange={(e: any) => setIdea(e.target.value)}/></label><UI.Button type="submit" variant="primary" disabled={!idea.trim()}>Keep this thought <span aria-hidden="true">↗</span></UI.Button></UI.Stack></form></UI.Card><div aria-live="polite">{saved.length > 0 ? <div className="saved-ideas"><span className="sample-label">CAPTURED THIS SESSION · {saved.length}</span>{saved.map((text, i) => <div className="saved-idea" key={i}><span aria-hidden="true">↳</span>{text}<button type="button" aria-label={'Remove idea ' + (i + 1)} onClick={() => setSaved(saved.filter((_, index) => index !== i))}>×</button></div>)}</div> : <p className="session-note">Preview only. Your ideas stay in this session.</p>}</div></UI.Page></div></section>;
}
function App() {
    const [tone, setTone] = React.useState('neutral');
    const [width, setWidth] = React.useState('roomy');
    const [revision, setRevision] = React.useState(0);
    const [active, setActive] = React.useState('button');
    React.useEffect(() => { document.documentElement.dataset.tone = tone; }, [tone]);
    React.useEffect(() => {
        const observer = new IntersectionObserver(rows => {
            const visible = rows.filter(row => row.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
            if (visible[0])
                setActive(visible[0].target.id);
        }, { rootMargin: '-90px 0px -55% 0px' });
        document.querySelectorAll('.specimen, #composition, #foundations').forEach(element => observer.observe(element));
        return () => observer.disconnect();
    }, []);
    return <div className={'workshop ' + (width === 'phone' ? 'phone-width' : '')}>
    <a className="skip-link" href="#library">Skip to components</a>
    <aside className="rail"><a className="workshop-brand" href="#top"><span className="brand-icon" aria-hidden="true">i<span>·</span></span><span>Inscribe<small>THE WORKSHOP</small></span></a><div className="rail-label">COMPONENT LIBRARY <span>06</span></div><nav aria-label="Component navigation">{entries.map((entry, i) => <a key={entry.id} href={'#' + entry.id} aria-current={active === entry.id ? 'location' : undefined}><span className="index">0{i + 1}</span>{entry.name}<span className="nav-dot" aria-hidden="true"/></a>)}</nav><div className="rail-divider"/><nav aria-label="Library resources"><a href="#composition" aria-current={active === 'composition' ? 'location' : undefined}><span className="index">07</span>Composition</a><a href="#foundations" aria-current={active === 'foundations' ? 'location' : undefined}><span className="index">08</span>Foundations</a></nav><div className="rail-footer"><span className="live-dot"/> The real building blocks.<p>Every preview uses the same UI kit as your AI builder.</p><span className="version">REACT TSX / SDK 1</span></div></aside>
    <main className="main" id="top"><div className="topline"><span>YOUR DESIGN SPACE</span><span><span className="live-dot"/> Live components</span></div><header className="hero"><div><span className="eyebrow">INSCRIBE / CONTROL LIBRARY</span><h1>Component library</h1><p>Shared controls for the AI builder.<br />Inspect their appearance and behavior in one place.</p></div></header>
    <div className="toolbar"><span className="toolbar-label">THE CANVAS <span className="toolbar-count">6 components</span></span><div className="toolbar-tools"><label className="tone-picker">Accent <select value={tone} onChange={(e: any) => setTone(e.target.value)} aria-label="Preview accent">{tones.map(item => <option key={item.name} value={item.name}>{item.name[0].toUpperCase() + item.name.slice(1)}</option>)}</select></label><div className="width-switch" role="group" aria-label="Specimen width"><button type="button" aria-pressed={width === 'roomy'} onClick={() => setWidth('roomy')}>Roomy</button><button type="button" aria-pressed={width === 'phone'} onClick={() => setWidth('phone')}>Phone</button></div><button type="button" className="reset" onClick={() => { setRevision(revision + 1); setTone('neutral'); setWidth('roomy'); }}>Reset <span aria-hidden="true">↺</span></button></div></div>
    <div id="library" key={revision}><Specimen entry={entries[0]}><ButtonPreview /></Specimen><Specimen entry={entries[1]}><InputPreview /></Specimen><Specimen entry={entries[2]}><CardPreview /></Specimen><Specimen entry={entries[3]}><StackPreview /></Specimen><Specimen entry={entries[4]}><SectionPreview /></Specimen><Specimen entry={entries[5]}><PagePreview /></Specimen><Composition /></div>
    <section className="foundations" id="foundations"><div><span className="eyebrow">08 / FOUNDATIONS</span><h2>A shared visual language.</h2><p>Six accents. Quiet surfaces. Room for your app to have its own character.</p></div><div className="swatches" role="group" aria-label="Accent palette">{tones.map(item => <button key={item.name} type="button" className="swatch" aria-label={'Use ' + item.name + ' accent'} aria-pressed={tone === item.name} onClick={() => setTone(item.name)}><span style={{ background: item.color }}>{tone === item.name ? '✓' : ''}</span><span>{item.name}</span></button>)}</div><div className="token-grid">{[['--inscribe-bg', 'Canvas'], ['--inscribe-surface', 'Surface'], ['--inscribe-text', 'Text'], ['--inscribe-muted', 'Muted'], ['--inscribe-accent', 'Accent']].map(([token, name]) => <div className="token" key={token}><i style={{ background: 'var(' + token + ')' }}/><span>{name}<code>{token}</code></span></div>)}</div></section>
    <footer className="footer"><span>Inscribe <span className="muted">/ The workshop</span></span><span><a href="#top">Back to top ↑</a></span></footer></main>
  </div>;
}
`;

export const GALLERY_CSS = String.raw`
html{scroll-behavior:smooth;scroll-padding-top:96px}
body{padding:0;background:#101113;font-size:14px}
button,a,select,input{ -webkit-tap-highlight-color:transparent}
button,select{cursor:pointer}
a{color:inherit;text-decoration:none}
button:disabled{cursor:not-allowed}
.workshop{--line:#2b2d31;--quiet:#a0a2aa;--paper:#e9e9ec;--studio-accent:#d1e7a3;color:var(--paper)}
.eyebrow,.sample-label,.rail-label,.index,.stage-caption,.tag,.topline,.version,.toolbar-label{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:10px;letter-spacing:.1em}
.eyebrow{color:var(--quiet)}
.muted{color:var(--inscribe-muted);line-height:1.6}
.live-dot{display:inline-block;width:5px;height:5px;border-radius:50%;background:var(--studio-accent);margin-right:7px;vertical-align:middle}
.rail{width:226px;position:fixed;inset:0 auto 0 0;padding:37px 22px;display:flex;flex-direction:column;background:#121315}
.workshop-brand{display:flex;align-items:center;gap:12px;font-size:20px;font-weight:600;letter-spacing:-.04em;margin-bottom:55px}
.workshop-brand small{display:block;font:9px ui-monospace,monospace;letter-spacing:.15em;color:var(--quiet);margin-top:5px}
.brand-icon{border:0;background:#22261e;width:36px;height:36px;display:grid;place-content:center;color:var(--studio-accent);border-radius:10px;font-family:Georgia,serif;font-size:32px;font-style:italic;position:relative;line-height:1}
.brand-icon span{position:absolute;right:5px;bottom:1px;font-size:24px}
.rail-label{color:#898c94;font-size:9px;display:flex;justify-content:space-between;padding:0 10px;margin-bottom:12px}
.rail nav{display:flex;flex-direction:column;gap:3px}
.rail nav a{display:flex;align-items:center;gap:13px;min-height:44px;padding:0 11px;border-radius:14px;color:#a7a9b1;font-size:13px}
.index{color:#777b84}
.rail nav a[aria-current]{background:#23271f;color:var(--studio-accent)}
.rail nav a[aria-current] .index{color:#b3c790}
.nav-dot{margin-left:auto}
.rail nav a[aria-current] .nav-dot{width:4px;height:4px;border-radius:50%;background:var(--studio-accent)}
.rail-divider{height:1px;background:var(--line);margin:22px 10px}
.rail-footer{margin-top:auto;padding:28px 10px 0;font-size:11px;color:#c5c7cd;line-height:1.6}
.rail-footer p{color:#92959f;font-size:11px;margin:12px 0 22px}
.version{font-size:9px;color:#858892}
.main{margin-left:226px;padding:0 52px;max-width:1720px}
.topline{height:64px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);color:#999ca5;font-size:9px}
.topline>span:last-child{font-family:inherit;font-size:11px;letter-spacing:0}
.hero{display:flex;justify-content:space-between;align-items:center;padding:36px 0;gap:24px}
.hero h1{font-size:clamp(36px,4.3vw,56px);font-weight:550;letter-spacing:-.045em;line-height:1.08;margin:14px 0 17px}
.hero p{color:#a7a9b2;font-size:14px;line-height:1.7;margin:0}
.toolbar{position:sticky;top:0;z-index:10;display:flex;justify-content:space-between;align-items:center;gap:16px;min-height:76px;background:#101113}
.toolbar-label{color:#c3c5cc;font-size:9px}
.toolbar-count{font:11px system-ui,sans-serif;letter-spacing:0;color:#878b95;margin-left:12px}
.toolbar-tools{display:flex;align-items:center;gap:16px}
.tone-picker{display:flex;align-items:center;gap:9px;color:#9397a1;font-size:11px}
.tone-picker select{font:12px system-ui,sans-serif;color:#e3e4e9;background:#1b1d20;border:0;border-radius:14px;min-height:44px;padding:0 8px}
.width-switch{display:flex;gap:2px;background:#1b1d20;padding:3px;border-radius:999px}
.width-switch button{border:0;background:transparent;color:#979ba5;font-size:11px;min-height:44px;padding:0 15px;border-radius:999px}
.width-switch button[aria-pressed=true]{background:#36383c;color:#f0f1f3}
.reset{background:none;border:0;color:#a0a4ae;font-size:11px;min-height:44px;padding:0 3px}
.reset span{font-size:16px;margin-left:7px}
.specimen{padding:30px 0 34px;border-bottom:1px solid var(--line);scroll-margin-top:4px}
.specimen-heading{display:flex;justify-content:space-between;align-items:center;margin-bottom:18px;gap:10px}
.specimen-title{display:flex;align-items:center;gap:13px}
.specimen h2{font-size:19px;font-weight:500;letter-spacing:-.035em;margin:0}
.tag{font-size:8px;letter-spacing:.07em;color:#a1a5af;border:0;background:#222428;border-radius:999px;padding:4px 8px}
.specimen-heading>code{font-size:10px;color:#969aa5}
.specimen-body{display:grid;grid-template-columns:minmax(0,1fr) 218px;gap:24px}
.stage{position:relative;display:flex;align-items:center;min-height:280px;background:#15171a;border:0;border-radius:24px;overflow:hidden;padding:32px 28px 56px}
.stage-inner{width:100%;min-width:0;margin:auto;max-width:1000px}
.phone-width .stage-inner{max-width:360px}
.phone-width .field-grid,.phone-width .card-grid{grid-template-columns:1fr}
.stage-caption{position:absolute;bottom:15px;left:20px;right:20px;color:#868b96;font-size:8px;display:flex;gap:8px}
.stage-caption span{color:#a5ba83}
.specimen-notes{padding:12px 0 0;min-width:0}
.specimen-notes p{font-size:13px;color:#aeb1bb;line-height:1.7;margin:12px 0 24px}
.props{display:flex;flex-direction:column;gap:9px}
.props>span{font:8px ui-monospace,monospace;letter-spacing:.1em;color:#878c96}
.props code{color:#b2b7c2;font-size:10px;line-height:1.9}
.code-toggle{display:flex;align-items:center;gap:9px;width:100%;border:0;background:none;padding:14px 0;margin-top:22px;text-align:left;color:#bfc3cc;font:11px system-ui,sans-serif;min-height:44px}
.code-toggle>span:last-child{margin-left:auto}
.specimen-notes pre{white-space:pre-wrap;overflow-wrap:anywhere;padding:12px;border:0;background:#1c1f24;color:#c3d6a8;border-radius:16px;font-size:10px;line-height:1.8;margin:0}
.sample-label{color:#959ba8;font-size:9px;display:block}
.spaced{margin-top:28px}
.button-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:13px}
.interaction{font-size:11px;color:#9fa5b1;line-height:1.5}
.edit-label{display:flex;align-items:center;flex-wrap:wrap;gap:12px;color:#a9afba;font-size:11px;margin-top:28px;padding-top:18px}
.edit-label input{padding:7px 10px;border:0;border-radius:14px;background:#1b1e23;color:#ccd0d8;font:11px system-ui,sans-serif;min-width:0;max-width:100%}
.field-grid{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.field{display:flex;flex-direction:column;gap:9px;font-size:12px;color:#e0e2e9}
.field small{font-size:10px;line-height:1.6;color:#a1a7b4}
.input-foot{margin-top:26px;padding-top:16px;display:flex;gap:16px;align-items:center;flex-wrap:wrap}
.input-foot output{color:#c0c5d0;font:11px ui-monospace,monospace;overflow-wrap:anywhere;min-width:0}
.card-grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.card-grid p{font-size:13px;margin:0 0 16px}
.card-grid p.plain-sample{font-size:14px;font-weight:550;margin:16px 0 8px}
.detail-row{display:flex;justify-content:space-between;gap:16px;font-size:13px;overflow-wrap:anywhere}
.stack-preview{display:grid;grid-template-columns:minmax(0,1fr) 125px;gap:24px;align-items:center}
.stack-item{display:flex;align-items:center;gap:13px;min-height:42px;padding:10px 14px;border:0;border-radius:14px;background:#22252b;font-size:11px;color:#d0d4dd;overflow-wrap:anywhere}
.gap-control{display:flex;flex-direction:column;gap:14px}
.gap-control .sample-label{display:flex;justify-content:space-between}
.gap-control output{color:#d4dacb}
.gap-control input{width:100%;accent-color:var(--inscribe-accent);margin:0;min-height:32px}
.gap-control small{color:#959caa;font-size:10px;line-height:1.5}
.section-preview p{font-size:12px}
.quiet-row{display:flex;align-items:center;justify-content:space-between;gap:20px;border-top:1px solid #363a42;padding-top:14px;font-size:12px}
.section-preview .inscribe-section:last-child{margin-bottom:0}
.page-preview .ruler{font:9px ui-monospace,monospace;display:flex;justify-content:space-between;gap:8px;color:#989fac;margin:0 0 24px;padding-bottom:14px}
.page-preview p{font-size:12px}
.page-lines{display:grid;gap:10px}
.page-lines i{height:5px;background:#3a3d45;border-radius:4px;width:75%}
.page-lines i:nth-child(2){width:90%}
.page-lines i:last-child{width:55%}
.composition{display:grid;grid-template-columns:1fr 1.2fr;gap:44px;padding:60px 0;border-bottom:1px solid var(--line)}
.composition h2{font-size:clamp(24px,2.8vw,37px);font-weight:500;line-height:1.2;letter-spacing:-.045em;margin:18px 0}
.composition header>p,.foundations>div>p{color:#a0a6b3;font-size:12px;line-height:1.7;max-width:300px}
.component-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:24px}
.component-pills a{font:9px ui-monospace,monospace;border:0;background:#222428;border-radius:999px;padding:8px 12px;color:#b8bdc8}
.composition-stage{padding:28px;border:0;border-radius:24px;background:#15171a;min-width:0}
.composition-stage .inscribe-section p{font-size:12px}
.session-note{color:#a1a8b6;font-size:10px;text-align:center;margin:16px 0 0}
.saved-ideas{margin-top:24px}
.saved-idea{display:flex;gap:10px;align-items:center;color:#cdd3de;padding:10px 0;border-bottom:1px solid #323844;font-size:12px;overflow-wrap:anywhere}
.saved-idea>span{color:var(--inscribe-accent)}
.saved-idea button{flex-shrink:0;margin-left:auto;min-height:44px;min-width:44px;border:0;border-radius:999px;background:transparent;color:#a7afbd;font-size:20px}
.foundations{padding:44px 0;scroll-margin-top:20px}
.foundations h2{font-size:24px;font-weight:500;letter-spacing:-.035em;margin:15px 0 10px}
.foundations>div>p{max-width:500px}
.swatches{display:flex;gap:14px;margin-top:28px}
.swatch{padding:0;border:0;flex:1;min-width:0;background:none;text-align:left;color:#adb4c0;font:10px ui-monospace,monospace}
.swatch>span:first-child{height:62px;display:flex;align-items:center;justify-content:center;border-radius:16px;color:#15171d;font:18px system-ui,sans-serif}

.swatch>span:last-child{display:block;margin-top:12px;text-transform:capitalize}
.token-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:20px;margin-top:34px;padding-top:26px;border-top:1px solid var(--line)}
.token{display:flex;align-items:center;gap:10px;min-width:0;color:#c6cbd5;font-size:11px}
.token i{width:26px;height:26px;border-radius:8px;border:0;flex-shrink:0}
.token code{display:block;color:#8f98a7;font-size:9px;margin-top:4px;overflow-wrap:anywhere}
.footer{display:flex;justify-content:space-between;gap:20px;padding:26px 0;border-top:1px solid var(--line);font-size:10px;color:#b5bdca}
.footer a{margin-left:18px;color:#cedbb5}
.skip-link{position:fixed;z-index:100;top:8px;left:240px;background:#d1e7a3;color:#121315;padding:12px;transform:translateY(-200%)}
.skip-link:focus{transform:none}

/* A light blur separates the sticky toolbar from scrolling content. */
@supports ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){
  .toolbar{background:#101113ed;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}
}
.field .field-error{color:#ee9aa9}
.edit-label input{min-height:44px;transition:background 120ms ease}

.button-preview>.interaction{min-height:18px;margin:16px 0 0}
.rail nav a,.width-switch button,.reset,.code-toggle,.component-pills a,.swatch,.saved-idea button,.tone-picker select{transition:background 120ms ease,color 120ms ease,transform 240ms cubic-bezier(.2,.8,.25,1.12)}
.reset,.code-toggle{border-radius:14px}
.reset{padding-left:8px;padding-right:8px}
.component-pills a{min-height:44px;display:inline-flex;align-items:center}
@media(hover:hover) and (pointer:fine){
  .rail nav a:not([aria-current]):hover,.width-switch button:not([aria-pressed=true]):hover,.reset:hover,.code-toggle:hover,.saved-idea button:hover{background:#ffffff0b;color:#edf0f6}
  .component-pills a:hover{background:#ffffff0a;color:#edf0f6}
  .swatch:hover{color:#f1f3f7}
  .tone-picker select:hover,.edit-label input:hover{background:#292b30}
}
.rail nav a:active,.width-switch button:active,.reset:active,.code-toggle:active,.component-pills a:active,.swatch:active,.saved-idea button:active{background:#ffffff0a;transform:scale(.985,.96);transition-duration:60ms,60ms,90ms;transition-timing-function:ease,ease,cubic-bezier(.2,.8,.2,1)}

.swatch:focus-visible{outline-offset:6px;border-radius:16px}

@media(min-width:1650px){.main{padding-left:70px;padding-right:70px}
.specimen-body{grid-template-columns:minmax(0,1fr) 260px}
.stage{min-height:310px;padding-left:45px;padding-right:45px}
}

@media(max-width:1150px){.rail{width:194px;padding-left:14px;padding-right:14px}
.main{margin-left:194px;padding:0 28px}
.specimen-body{grid-template-columns:minmax(0,1fr) 170px;gap:18px}
.stage{padding-left:20px;padding-right:20px}
.card-grid,.field-grid{grid-template-columns:1fr}
.stack-preview{grid-template-columns:1fr}
.gap-control{max-width:180px}
.token-grid{grid-template-columns:repeat(2,1fr)}
.toolbar-count{display:none}
.toolbar-tools{gap:12px}
}

@media(max-width:800px){.rail{width:164px;padding:26px 10px}
.workshop-brand{gap:8px;font-size:17px}
.workshop-brand small{font-size:8px}
.brand-icon{width:30px;height:32px}
.rail-label{font-size:8px}
.main{margin-left:164px;padding:0 22px}
.specimen-body{grid-template-columns:1fr}
.specimen-notes{display:grid;grid-template-columns:1fr 1fr;gap:10px 20px}
.specimen-notes>.eyebrow{display:none}
.specimen-notes p{margin:0;font-size:11px}
.props{gap:5px}
.code-toggle{grid-column:1/-1;margin-top:0}
.specimen-notes pre{grid-column:1/-1}
.composition{grid-template-columns:1fr;gap:24px}
.hero{padding:36px 0}
.toolbar{align-items:flex-start;flex-direction:column;gap:10px;padding:13px 0}
.toolbar-tools{justify-content:space-between;width:100%}
.hero h1{font-size:40px}
.stage{min-height:260px}
.swatches{gap:10px}
.swatch{font-size:9px}
.swatch>span:first-child{height:48px}
.footer{flex-direction:column;gap:12px}
}

@media(max-width:580px){html{scroll-padding-top:140px}
.rail{position:static;width:auto;padding:20px 18px 0;border-right:0;border-bottom:1px solid var(--line)}
.workshop-brand{margin-bottom:16px}
.rail-label,.rail-divider,.rail-footer,.rail nav:nth-of-type(2){display:none}
.rail nav:first-of-type{flex-direction:row;overflow-x:auto;gap:4px;padding-bottom:10px}
.rail nav a{font-size:11px;min-height:44px;padding:0 10px;gap:6px;white-space:nowrap}
.rail nav a .index,.nav-dot{display:none}
.main{margin-left:0;padding:0 18px}
.topline{height:48px;font-size:8px}
.hero{padding:30px 0}
.hero h1{font-size:38px}
.hero p{font-size:12px}
.specimen{padding-top:25px}
.tag{font-size:7px}
.specimen-heading>code{font-size:9px}
.stage{padding:24px 18px 48px}
.specimen-notes{grid-template-columns:1fr}
.props{margin:4px 0}
.props code{font-size:10px}
.swatches{display:grid;grid-template-columns:repeat(3,1fr);gap:20px 14px}
.token-grid{grid-template-columns:1fr 1fr;gap:20px 12px}
.token code{font-size:8px}
.composition-stage{padding:20px 15px}
.skip-link{left:12px}
.toolbar-tools{gap:8px}
.width-switch button{padding:0 9px}
.tone-picker{gap:6px}
.specimen-title{gap:9px}
}

@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}
.stage-inner{transition:none}
.rail nav a:active,.width-switch button:active,.reset:active,.code-toggle:active,.component-pills a:active,.swatch:active,.saved-idea button:active{transform:none}
.swatch:hover{transform:none}
}

`;
