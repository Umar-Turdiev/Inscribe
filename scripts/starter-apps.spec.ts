import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { validateManifest, validateRecord } from '../src/app/models/code-app';
import ts from 'typescript';
import { resolve } from 'node:path';
import { PALETTES } from '../src/app/design/palette';

const artifacts = JSON.parse(readFileSync('public/micro-app-toolchain/starter-apps.json', 'utf8'));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
let roots: Array<ReturnType<typeof createRoot>> = [];
let sequence = 0;
function harness(id: string) {
  const artifact = artifacts.find((app: any) => app.appId === id);
  const data = new Map<string, any[]>();
  const listeners = new Set<() => void>();
  const sdk = {
    todayLocal: () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; },
    list: vi.fn(async (name: string) => structuredClone(data.get(name) || [])),
    put: vi.fn(async (name: string, value: any, id = 'test-' + ++sequence) => {
      validateRecord(artifact.manifest, name, value);
      const row = { id, value: structuredClone(value), updatedAt: Date.now() };
      data.set(name, [...(data.get(name) || []).filter(row => row.id !== id), row]);
      listeners.forEach(listener => listener()); return row;
    }),
    remove: vi.fn(async (name: string, id: string) => { data.set(name,(data.get(name)||[]).filter(row => row.id !== id)); listeners.forEach(listener => listener()); }),
    onRecordsChanged: (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); },
    openApp: vi.fn().mockResolvedValue(undefined),
    reminders: { status: vi.fn().mockResolvedValue({ notifications:'unavailable', speech:false }), speak: vi.fn().mockResolvedValue(undefined), stopSpeaking: vi.fn().mockResolvedValue(undefined), enableNotifications: vi.fn().mockResolvedValue({notifications:'denied'}) },
  };
  let App: any, Widget: any;
  new Function('React','sdk','Inscribe',artifact.javascript)(React,sdk,{ mount: (a: any,w: any) => { App=a;Widget=w; } });
  async function mount(view = 'app') {
    const container = document.createElement('div'); document.body.append(container);
    const root = createRoot(container); roots.push(root);
    await act(async () => { root.render(React.createElement(view === 'app' ? App : Widget)); });
    return container;
  }
  return { sdk, data, mount, artifact };
}
async function click(container: HTMLElement, text: string) {
  const button = [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text || b.getAttribute('aria-label') === text);
  if (!button) throw new Error(`No button ${text} in ${container.textContent}`);
  await act(async () => { button.click(); });
}
async function fill(container: HTMLElement, label: string, value: string) {
  const input = [...container.querySelectorAll('input,textarea,select')].find(input => input.getAttribute('aria-label') === label || input.closest('label')?.textContent?.startsWith(label)) as HTMLInputElement;
  if (!input) throw new Error('No field ' + label);
  await act(async () => {
    const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input',{bubbles:true}));
  });
}
afterEach(async () => { await act(async () => roots.forEach(root => root.unmount())); roots=[]; document.body.replaceChildren(); vi.useRealTimers(); });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-27T09:00:00')); });

it('ships four valid, editable and integrity-checked app/widget artifacts', () => {
  expect(artifacts.map((a:any)=>a.appId)).toEqual(['starter-workout','starter-reminders','starter-budget','starter-focus']);
  for (const app of artifacts) { validateManifest(app.manifest); expect(createHash('sha256').update(app.javascript).digest('hex')).toBe(app.digest); expect(app.hasWidget).toBe(true); expect(app.source.length).toBeLessThan(32000); }
});
it('keeps the original four widget base, edge and text colors exact', () => {
  for (const key of ['workout','reminders','budget','focus'] as const) {
    const artifact = artifacts.find((app:any)=>app.appId===`starter-${key}`);
    expect(artifact.css).toContain(`--widget-background:${PALETTES[key].color};--widget-foreground:${PALETTES[key].ink};--widget-edge:${PALETTES[key].edge}`);
  }
});
it('accepts standard async React click handlers as well as zero-argument handlers in UI.Button', () => {
  const compiler = readFileSync('src/app/services/core/code-app-compiler.ts', 'utf8');
  const sdk = compiler.match(/export const SDK_TYPES = `([\s\S]*?)`;/)![1].replace('${EXTENDED_CONTROLS_TYPES}', '');
  const file = resolve('__event-handler.tsx'), types = resolve('__event-sdk.d.ts');
  const source = `function App(){return <UI.Page><UI.Button onClick={async(e:React.MouseEvent<HTMLButtonElement>)=>{e.preventDefault();e.currentTarget.disabled=true;await sdk.put('entries',{label:'Test',amount:1});}}>Save</UI.Button><UI.Button onClick={()=>undefined}>Cancel</UI.Button></UI.Page>}`;
  const files: Record<string,string> = { [file]: source, [types]: sdk };
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React, strict: true, skipLibCheck: true, noEmit: true, types: [] };
  const host = ts.createCompilerHost(options), original = host.getSourceFile;
  host.getSourceFile = (name, version, ...args) => files[name] !== undefined ? ts.createSourceFile(name, files[name], version, true) : original(name, version, ...args);
  const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([file, types], options, host));
  expect(diagnostics.map(d => ts.flattenDiagnosticMessageText(d.messageText,'\n'))).toEqual([]);
});
it('logs, edits and removes workouts and keeps widget totals in sync', async () => {
  const app = harness('starter-workout'), full = await app.mount(), widget = await app.mount('widget');
  await click(full,'Log workout'); await fill(full,'Minutes','42'); await click(full,'Save workout');
  expect(app.data.get('workouts')?.[0].value.minutes).toBe(42); expect(widget.textContent).toContain('1 / 3');
  await click(full,'Edit Strength workout'); await fill(full,'Minutes','35'); await click(full,'Save changes');
  expect(app.data.get('workouts')).toHaveLength(1); expect(app.data.get('workouts')?.[0].value.minutes).toBe(35);
  await click(widget,'Log a 30-minute workout'); expect(app.data.get('workouts')).toHaveLength(2);
  await click(full,'Remove Strength workout'); expect(app.data.get('workouts')).toHaveLength(1);
  await click(full,'Start session'); await act(async()=>{vi.advanceTimersByTime(125000);}); await click(full,'Finish and log session');
  expect(app.data.get('workouts')?.find(row=>row.value.note==='Timed session').value.minutes).toBe(3);
});
it('keeps exact budget cents across the app, quick expense widget and edited monthly limits', async () => {
  const app = harness('starter-budget'), full = await app.mount(), widget = await app.mount('widget');
  await click(full,'Set budget'); await fill(full,'Monthly limit ($)','100.50'); await click(full,'Save budget');
  await click(full,'Log expense'); await fill(full,'Expense name','Lunch'); await fill(full,'Amount ($)','5.25'); await click(full,'Save expense');
  expect(full.textContent).toContain('$95.25'); expect(widget.textContent).toContain('$95.25');
  await fill(widget,'Quick expense amount','7.15'); await click(widget,'Add quick expense');
  expect(widget.textContent).toContain('$88.10'); expect(app.data.get('expenses')?.reduce((sum,row)=>sum+row.value.cents,0)).toBe(1240);
  await click(full,'Edit Lunch'); await fill(full,'Amount ($)','6.25'); await click(full,'Save changes'); expect(widget.textContent).toContain('$87.10');
});
it('retains a failed quick expense input and supports retry', async () => {
  const app = harness('starter-budget'), widget = await app.mount('widget');
  await fill(widget,'Quick expense amount','8.25'); app.sdk.put.mockRejectedValueOnce(new Error('disk full'));
  await click(widget,'Add quick expense'); expect(widget.textContent).toContain('could not be saved');
  await click(widget,'Retry'); expect((widget.querySelector('input') as HTMLInputElement).value).toBe('8.25');
});
it('keeps a focus timer through unmounting, pauses, resumes and saves completion once', async () => {
  const app = harness('starter-focus'), widget = await app.mount('widget');
  await click(widget,'Begin focus'); await act(async()=>{vi.advanceTimersByTime(65000);});
  expect(widget.textContent).toContain('23:55'); await click(widget,'Pause');
  await act(async()=>{vi.advanceTimersByTime(30000);}); expect(widget.textContent).toContain('23:55');
  await click(widget,'Resume'); const full = await app.mount(); expect(full.textContent).toContain('23:55');
  await act(async()=>{vi.advanceTimersByTime(1435000);});
  expect(app.data.get('sessions')).toHaveLength(1); expect(app.data.get('sessions')?.[0].value.seconds).toBe(1500);
  expect(app.data.get('timer')?.[0].value.running).toBe(false);
});
it('parses natural dates, saves a reminder, snoozes and completes it from the widget', async () => {
  const app = harness('starter-reminders'), full = await app.mount(), widget = await app.mount('widget');
  const input = full.querySelector('#smart-reminder') as HTMLInputElement;
  await act(async()=>{Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(input,'Call Sam tomorrow at 6pm'); input.dispatchEvent(new Event('input',{bubbles:true}));});
  await click(full,'Prepare reminder'); expect((full.querySelector('input[type=date]') as HTMLInputElement).value).toBe('2026-11-28');
  expect((full.querySelector('input[type=time]') as HTMLInputElement).value).toBe('18:00');
  await click(full,'Save reminder'); expect(widget.textContent).toContain('Call Sam');
  await click(full,'Snooze 10 min'); expect(app.data.get('reminders')?.[0].value.dueAt).toBe(Date.now()+600000);
  await click(widget,'✓  Mark done'); expect(app.data.get('reminders')?.[0].value.completed).toBe(true); expect(widget.textContent).toContain('All clear.');
});
it('creates one next occurrence for a completed repeating reminder', async () => {
  const app = harness('starter-reminders');
  app.data.set('reminders',[{id:'first',updatedAt:Date.now(),value:{title:'Stretch',notes:'',dueAt:Date.now(),repeat:'daily',completed:false,createdAt:Date.now(),notifiedAt:0,seriesId:'series'}}]);
  const widget = await app.mount('widget'); await click(widget,'✓  Mark done');
  expect(app.data.get('reminders')).toHaveLength(2); expect(app.data.get('reminders')?.filter(row=>!row.value.completed)).toHaveLength(1);
  expect(app.data.get('reminders')?.find(row=>!row.value.completed).value.dueAt).toBe(Date.now()+86400000);
});
