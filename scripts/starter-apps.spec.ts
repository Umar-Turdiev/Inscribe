import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import * as React from 'react';
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { validateManifest, validateRecord } from '../src/app/models/code-app';
import ts from 'typescript';
import { resolve } from 'node:path';
import { reviewGeneratedAppDesign } from '../src/app/services/core/generated-app-design';
import { widgetAppearance } from '../src/app/services/core/widget-contract';
import { PALETTES } from '../src/app/design/palette';

const bundledArtifacts = JSON.parse(readFileSync('public/micro-app-toolchain/starter-apps.json', 'utf8'));
const moodSource = readFileSync('src/app/starter-apps/common.tsx','utf8') + '\n' + readFileSync('src/app/app-refreshes/daily-mood.tsx','utf8');
const moodJavascript = ts.transpileModule(moodSource,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None,jsx:ts.JsxEmit.React}}).outputText + '\nInscribe.mount(App, Widget);';
const preparedArtifacts=JSON.parse(readFileSync('public/micro-app-toolchain/prepared-apps.json','utf8'));
const artifacts = [...bundledArtifacts,...preparedArtifacts, {appId:'refresh-daily-mood',source:moodSource,javascript:moodJavascript,css:readFileSync('src/app/app-refreshes/daily-mood.css','utf8'),manifest:JSON.parse(readFileSync('src/app/app-refreshes/daily-mood.manifest.json','utf8')),digest:createHash('sha256').update(moodJavascript).digest('hex'),hasWidget:true}];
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
    calendar: { f1: vi.fn().mockResolvedValue({ races: [{id:'abu-2026',season:2026,round:23,name:'Abu Dhabi Grand Prix',location:'Abu Dhabi',circuit:'Yas Marina Circuit',timeZone:'Asia/Dubai',raceDate:'2026-12-06',startsAt:Date.parse('2026-12-06T13:00:00Z'),endsAt:Date.parse('2026-12-06T15:00:00Z'),url:'https://www.formula1.com/en/racing/2026/united-arab-emirates'}], fetchedAt:Date.now(),stale:false,source:'https://www.formula1.com/en/racing'}) },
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
  const input = [...container.querySelectorAll('input,textarea,select')].find(input => input.getAttribute('aria-label') === label || Array.from((input as HTMLInputElement).labels || []).some(node => node.textContent?.startsWith(label))) as HTMLInputElement;
  if (!input) throw new Error('No field ' + label);
  await act(async () => {
    const proto = input instanceof HTMLSelectElement ? HTMLSelectElement.prototype : input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto,'value')!.set!.call(input,value);
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input',{bubbles:true}));
  });
}
afterEach(async () => { await act(async () => roots.forEach(root => root.unmount())); roots=[]; document.body.replaceChildren(); vi.useRealTimers(); });
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-27T09:00:00')); });

it('ships ten valid, editable and integrity-checked app/widget artifacts', () => {
  expect(bundledArtifacts.map((a:any)=>a.appId)).toEqual(['starter-workout','starter-reminders','starter-budget','starter-focus','starter-race','starter-market','starter-fuel','starter-reflex','demo-spend-before','demo-spend-after']);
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

it('defaults to grams, converts to pounds, taxes integer cents and shares saved rates with the widget', async () => {
  const app=harness('starter-market'), full=await app.mount(), widget=await app.mount('widget');
  await fill(full,'Price per pound ($)','20'); await fill(full,'Sales tax (%)','8.5'); await click(full,'Save rates');
  expect((full.querySelector('[aria-label="Weight unit"]') as HTMLSelectElement).value).toBe('g');await fill(full,'Weight','453.59237'); expect(full.textContent).toContain('1.000 lb'); expect(full.textContent).toContain('$21.70');
  await fill(widget,'Grams to calculate','226.796185'); expect(widget.textContent).toContain('0.5 lb'); expect(widget.textContent).toContain('$10.85');
  await fill(full,'Weight unit','lb'); expect(Number((full.querySelector('[aria-label="Weight"]') as HTMLInputElement).value)).toBeCloseTo(1,4);expect(full.textContent).toContain('453.6 g');
  await click(full,'Save plate'); expect(app.data.get('quotes')?.[0].value.cents).toBe(2170);
  await fill(full,'Price per pound ($)','30'); await click(full,'Save rates'); expect(widget.textContent).toContain('$16.28');
  await fill(full,'Sales tax (%)','101'); await click(full,'Save rates'); expect(full.textContent).toContain('0 to 100%'); expect(app.data.get('rates')?.[0].value.tax).toBe(8.5);
});
it('does not fabricate a tax rate and retains rate inputs when saving fails', async () => {
  const app=harness('starter-market'), full=await app.mount(), widget=await app.mount('widget');
  expect(widget.textContent).toContain('Set price & tax');await fill(full,'Weight','453.59237');expect(full.textContent).toContain('1.000 lb');expect(app.data.get('rates')).toBeUndefined();
  await fill(full,'Price per pound ($)','19.99'); await fill(full,'Sales tax (%)','0'); app.sdk.put.mockRejectedValueOnce(new Error('disk full')); await click(full,'Save rates');
  expect(full.textContent).toContain('could not be saved'); expect((full.querySelectorAll('input')[1] as HTMLInputElement).value).toBe('19.99');
  await click(full,'Save rates'); expect(app.data.get('rates')?.[0].value).toEqual({price:19.99,tax:0});
});
it('logs food and estimated workouts with real saved widget shortcuts and day isolation', async () => {
  const app=harness('starter-fuel'), full=await app.mount(), widget=await app.mount('widget');
  await fill(full,'Meal name','My breakfast'); await fill(full,'Calories (kcal)','420'); await click(full,'Save shortcut'); await click(full,'Log meal');
  expect(app.data.get('entries')?.[0].value.kcal).toBe(420); expect(widget.textContent).toContain('420');
  await click(widget,'Log My breakfast'); expect(app.data.get('entries')).toHaveLength(2); expect(widget.textContent).toContain('840');
  await click(full,'Workout'); await fill(full,'Workout name','Evening run'); await fill(full,'Activity','Running'); await fill(full,'Minutes','30'); await click(full,'Save shortcut'); await click(full,'Log workout');
  const workout=app.data.get('entries')?.find(row=>row.value.kind==='workout'); expect(workout.value.kcal).toBe(294); expect(widget.querySelector('.fuel-widget-total')?.textContent).toBe('546 kcal');
  await click(widget,'Log Evening run'); expect(widget.querySelector('.fuel-widget-total')?.textContent).toBe('252 kcal');
  await fill(full,'Log date','2026-11-26'); expect(full.textContent).toContain('Nothing logged'); expect(widget.querySelector('.fuel-widget-total')?.textContent).toBe('252 kcal');
  await click(full,'Log My breakfast'); expect(app.data.get('entries')?.at(-1).value.day).toBe('2026-11-26');expect(widget.querySelector('.fuel-widget-total')?.textContent).toBe('252 kcal');
  await click(full,'Unpin My breakfast'); expect(widget.textContent).not.toContain('+ My breakfast');
});
it('runs the ready countdown, ends at ten seconds, saves once and reopens with the same best score', async () => {
  const app=harness('starter-reflex'),full=await app.mount(),widget=await app.mount('widget');
  await click(full,'Start 10-second round');expect(full.textContent).toContain('Ready?');expect(full.querySelector('[aria-label="Hit target"]')).toBeNull();
  await act(async()=>{vi.advanceTimersByTime(3000);});
  await click(full,'Hit target'); await act(async()=>{vi.advanceTimersByTime(100);}); await click(full,'Hit target');
  expect(app.data.get('rounds')).toBeUndefined();
  await act(async()=>{vi.advanceTimersByTime(4900);});expect(app.data.get('rounds')).toBeUndefined();expect(full.querySelectorAll('.reflex-target')).toHaveLength(3);await act(async()=>{vi.advanceTimersByTime(5000);});expect(full.textContent).toContain('Time’s up');expect(app.data.get('rounds')).toHaveLength(1);expect(app.data.get('rounds')?.[0].value.score).toBe(2);expect(widget.textContent).toContain('2');
  await act(async()=>{vi.advanceTimersByTime(5000);});expect(app.data.get('rounds')).toHaveLength(1);
  const reopened=await app.mount();expect(reopened.textContent).toContain('2 hits');
  await click(widget,'Open reaction game');expect(app.sdk.openApp).toHaveBeenCalledOnce();
});
it('cancels reaction rounds when hidden without persisting an unfair score', async () => {
  const app=harness('starter-reflex'),full=await app.mount();await click(full,'Start 10-second round');await act(async()=>{vi.advanceTimersByTime(3000);});await click(full,'Hit target');
  await act(async()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));});
  await act(async()=>{vi.advanceTimersByTime(6000);});expect(app.data.get('rounds')).toBeUndefined();expect(full.textContent).toContain('Round cancelled');
  Object.defineProperty(document,'hidden',{configurable:true,value:false});
});
it('shows official race times in local, track and UTC zones without inventing TBC start times', async () => {
  const app=harness('starter-race'), full=await app.mount(), widget=await app.mount('widget');expect(full.textContent).toContain('Abu Dhabi');expect(widget.textContent).toContain('Abu Dhabi');
  await fill(full,'Time zone','utc');expect(full.textContent).toContain('UTC');
  const pending=harness('starter-race'); const value=await pending.sdk.calendar.f1();value.races[0].startsAt=null;value.races[0].endsAt=null;pending.sdk.calendar.f1.mockResolvedValue(value);
  const tbc=await pending.mount();expect(tbc.textContent).toContain('Start time to be confirmed');expect(tbc.querySelector('[aria-label="Countdown to race"]')).toBeNull();
});
it('retains a failed reaction score and retries it under the same record id',async()=>{
  const app=harness('starter-reflex'),full=await app.mount();await click(full,'Start 10-second round');await act(async()=>{vi.advanceTimersByTime(3000);});await click(full,'Hit target');app.sdk.put.mockRejectedValueOnce(new Error('offline'));await act(async()=>{vi.advanceTimersByTime(10000);});expect(full.textContent).toContain('Retry saving score');expect(app.data.get('rounds')).toBeUndefined();await click(full,'Retry saving score');expect(app.data.get('rounds')).toHaveLength(1);expect(app.data.get('rounds')?.[0].value.score).toBe(1);
});

it('logs a mood and note, updates the widget and preserves the same daily record on edits',async()=>{
  const app=harness('refresh-daily-mood'),full=await app.mount(),widget=await app.mount('widget');expect(widget.textContent).toContain('How’s today?');
  await click(full,'Great');await fill(full,'Add a note','A good walk after work.');await click(full,'Save check-in');
  expect(app.data.get('checkins')).toHaveLength(1);const original=app.data.get('checkins')![0];expect(original.value).toEqual({date:'2026-11-27',rating:5,note:'A good walk after work.'});expect(widget.textContent).toContain('Great');
  await click(full,'Good');await click(full,'Update check-in');expect(app.data.get('checkins')).toHaveLength(1);expect(app.data.get('checkins')![0].id).toBe(original.id);expect(widget.textContent).toContain('Good');
  const reopened=await app.mount();expect((reopened.querySelector('textarea') as HTMLTextAreaElement).value).toBe('A good walk after work.');
});
it('edits a historical mood under its original date and keeps a failed note for retry',async()=>{
  const app=harness('refresh-daily-mood');await app.sdk.put('checkins',{date:'2026-11-25',rating:2,note:'A long day'},'original-id');const full=await app.mount();await click(full,'Edit check-in 2026-11-25');await click(full,'Okay');await fill(full,'Add a note','Feeling better now');app.sdk.put.mockRejectedValueOnce(new Error('offline'));await click(full,'Update check-in');expect((full.querySelector('textarea') as HTMLTextAreaElement).value).toBe('Feeling better now');expect(app.data.get('checkins')![0].value.rating).toBe(2);await click(full,'Update check-in');expect(app.data.get('checkins')![0]).toMatchObject({id:'original-id',value:{date:'2026-11-25',rating:3,note:'Feeling better now'}});await click(full,'Delete this check-in');expect(app.data.get('checkins')).toHaveLength(0);
});

it('exposes the mood palette to the host-painted widget shell',()=>{expect(widgetAppearance(readFileSync('src/app/app-refreshes/daily-mood.css','utf8'))).toEqual({background:'#692641',foreground:'#fff',edge:'#f394b8'});});

it('keeps three non-overlapping targets available and counts a target only once',async()=>{
  const app=harness('starter-reflex'),full=await app.mount();await click(full,'Start 10-second round');await act(async()=>{vi.advanceTimersByTime(3000);});
  const buttons=Array.from(full.querySelectorAll<HTMLButtonElement>('.reflex-target'));expect(buttons).toHaveLength(3);expect(new Set(buttons.map(button=>button.style.left+','+button.style.top)).size).toBe(3);
  await act(async()=>{buttons[0].click();buttons[0].click();});expect(full.querySelector('.reflex-stats strong')?.textContent).toBe('1');expect(full.querySelectorAll('.reflex-target')).toHaveLength(3);
  const ids=Array.from(full.querySelectorAll('.reflex-target')).map(button=>button.id);await act(async()=>{vi.advanceTimersByTime(2050);});const replacements=Array.from(full.querySelectorAll('.reflex-target'));expect(replacements).toHaveLength(3);expect(replacements.every(button=>!ids.includes(button.id))).toBe(true);expect(new Set(replacements.map(button=>(button as HTMLElement).style.left+','+(button as HTMLElement).style.top)).size).toBe(3);
  await act(async()=>{vi.advanceTimersByTime(7950);});expect(app.data.get('rounds')?.[0].value.score).toBe(1);expect(full.querySelectorAll('.reflex-target')).toHaveLength(0);
});
it('keeps legacy five-second records separate from the new ten-second best and widget',async()=>{
  const app=harness('starter-reflex');await app.sdk.put('rounds',{score:99,averageMs:100,at:Date.now()},'round-old-five-seconds');const full=await app.mount(),widget=await app.mount('widget');expect(full.querySelectorAll('.reflex-stats strong')[2].textContent).toBe('0');expect(widget.textContent).toContain('hits / 10 seconds');expect(widget.querySelector('.reflex-widget-score')?.textContent).toBe('0');expect(full.textContent).toContain('Earlier 5-second scores');
  await click(full,'Start 10-second round');await act(async()=>{vi.advanceTimersByTime(3000);});await click(full,'Hit target');await act(async()=>{vi.advanceTimersByTime(10000);});expect(app.data.get('rounds')).toHaveLength(2);expect(widget.querySelector('.reflex-widget-score')?.textContent).toBe('1');expect(app.data.get('rounds')?.some(row=>row.id==='round-old-five-seconds')).toBe(true);
});

it('shows only today’s net calories in the fuel widget and keeps negative totals accurate',async()=>{
  const app=harness('starter-fuel');await app.sdk.put('entries',{kind:'meal',label:'Breakfast',kcal:310,minutes:0,activity:'',day:'2026-11-27',at:Date.now()});await app.sdk.put('entries',{kind:'workout',label:'Swim',kcal:236,minutes:30,activity:'Swimming',day:'2026-11-27',at:Date.now()});await app.sdk.put('entries',{kind:'meal',label:'Yesterday',kcal:1000,minutes:0,activity:'',day:'2026-11-26',at:Date.now()});const widget=await app.mount('widget');expect(widget.querySelector('[aria-label="Net calories today"]')?.textContent).toBe('74 kcal');expect(widget.textContent).not.toContain('Eaten today');expect(widget.textContent).not.toContain('burned');await act(async()=>{await app.sdk.put('entries',{kind:'workout',label:'Walk',kcal:100,minutes:30,activity:'Walking',day:'2026-11-27',at:Date.now()});});expect(widget.querySelector('.fuel-widget-total')?.textContent).toBe('-26 kcal');
});

it('shrinks each target’s ring with its actual remaining lifetime, then resets it for a replacement',async()=>{
  const app=harness('starter-reflex'),full=await app.mount();await click(full,'Start 10-second round');await act(async()=>{vi.advanceTimersByTime(3000);});
  const scale=(ring:Element)=>Number((ring as HTMLElement).style.transform.match(/scale\(([^)]+)\)/)![1]);
  const initial=Array.from(full.querySelectorAll('.reflex-target')).map(button=>({id:button.id,scale:scale(button.querySelector('.reflex-pulse')!)}));expect(initial).toHaveLength(3);
  await act(async()=>{vi.advanceTimersByTime(500);});
  for(const previous of initial){const ring=full.querySelector('#'+previous.id+' .reflex-pulse')!;expect(scale(ring)).toBeCloseTo(previous.scale-.095,5);}
  const urgent=Array.from(full.querySelectorAll<HTMLButtonElement>('.reflex-target')).sort((a,b)=>scale(a.querySelector('.reflex-pulse')!)-scale(b.querySelector('.reflex-pulse')!))[0];
  await act(async()=>{urgent.click();});expect(full.querySelector('#'+urgent.id)).toBeNull();const replacement=Array.from(full.querySelectorAll('.reflex-target')).find(button=>!initial.some(target=>target.id===button.id))!;expect(scale(replacement.querySelector('.reflex-pulse')!)).toBeGreaterThanOrEqual(.886);expect(scale(replacement.querySelector('.reflex-pulse')!)).toBeLessThanOrEqual(1);expect(full.querySelectorAll('.reflex-pulse')).toHaveLength(3);
});

it('ships exactly two static spend demos with identical totals and no record access',async()=>{
  for(const id of ['demo-spend-before','demo-spend-after']){
    const demo=harness(id),app=await demo.mount(),widget=await demo.mount('widget');
    for(const total of ['$1,284.50','$715.50']) {expect(app.textContent).toContain(total);expect(widget.textContent).toContain(total);}
    for(const merchant of ['Nijiya Market','Kumo Sushi','Everyday Supply','Clipper','Internet']) expect(app.textContent).toContain(merchant);
    expect(demo.artifact.manifest.collections).toEqual([]);expect(demo.sdk.list).not.toHaveBeenCalled();expect(demo.sdk.put).not.toHaveBeenCalled();expect(demo.sdk.remove).not.toHaveBeenCalled();
  }
});
it('keeps the intentional design violations scoped to the before demo',()=>{
  const before=artifacts.find((app:any)=>app.appId==='demo-spend-before'),after=artifacts.find((app:any)=>app.appId==='demo-spend-after');
  const findings=(app:any)=>reviewGeneratedAppDesign(app.manifest,app.source,app.css,app.manifest.description).map(item=>item.id);
  expect(findings(before)).toEqual(expect.arrayContaining(['decorative-effects','shadow-overuse','tiny-type']));expect(findings(after)).toEqual([]);
});

it('keeps the prepared parking template out of the installed starters and shares real timer data',async()=>{
  expect(preparedArtifacts.map((app:any)=>app.appId)).toEqual(['prepared-parking-timer']);expect(bundledArtifacts.some((app:any)=>app.appId==='prepared-parking-timer')).toBe(false);
  const app=harness('prepared-parking-timer'),full=await app.mount(),widget=await app.mount('widget');
  await fill(full,'Parking minutes','90');await fill(full,'Where did you park?','Level 2, B14');await click(full,'Start parking');
  expect(app.data.get('parking')?.[0].value).toMatchObject({active:true,minutes:90,spot:'Level 2, B14',endsAt:Date.now()+5400000});expect(widget.textContent).toContain('90:00');
  await act(async()=>{vi.advanceTimersByTime(60000);});expect(widget.textContent).toContain('89:00');await click(widget,'Add 15 parking minutes');expect(full.textContent).toContain('1:44:00');expect(app.data.get('parking')?.[0].value.minutes).toBe(105);
  const reopened=await app.mount();expect(reopened.textContent).toContain('1:44:00');expect(reopened.textContent).toContain('Level 2, B14');
  await click(reopened,'End parking');expect(app.data.get('parking')?.[0].value.active).toBe(false);expect(widget.textContent).toContain('Start');
});
it('validates a parking duration and resumes an expired timer with fifteen fresh minutes',async()=>{
  const app=harness('prepared-parking-timer'),full=await app.mount();await fill(full,'Parking minutes','0');await click(full,'Start parking');expect(app.data.get('parking')).toBeUndefined();expect(full.textContent).toContain('1 to 240');
  await fill(full,'Parking minutes','1');await click(full,'Start parking');await act(async()=>{vi.advanceTimersByTime(65000);});expect(full.textContent).toContain('Time’s up');const widget=await app.mount('widget');await click(widget,'Add 15 parking minutes');expect(app.data.get('parking')?.[0].value.endsAt).toBe(Date.now()+900000);expect(app.data.get('parking')?.[0].value.minutes).toBe(15);
});
