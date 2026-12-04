import ts from 'typescript';
import { build } from 'esbuild';
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const colors = await build({entryPoints:['src/app/design/palette.ts'],bundle:true,platform:'node',format:'esm',write:false});
const {PALETTES} = await import('data:text/javascript;base64,'+Buffer.from(colors.outputFiles[0].text).toString('base64'));
const root = 'src/app/starter-apps';
const catalog = JSON.parse(await readFile(`${root}/catalog.json`, 'utf8'));
const common = await readFile(`${root}/common.tsx`, 'utf8');
const css = await readFile(`${root}/common.css`, 'utf8');
const widgetLayout = await readFile(`${root}/widget-layout.css`, 'utf8');
const compiler = await readFile('src/app/services/core/code-app-compiler.ts', 'utf8');
const sdk = compiler.match(/export const SDK_TYPES = `([\s\S]*?)`;/)?.[1].replace('${EXTENDED_CONTROLS_TYPES}', '');
if (!sdk) throw new Error('Starter apps need the platform SDK types.');
const widgets = `.home-widget{display:flex;flex-direction:column;gap:5px;height:100%;min-width:0;box-sizing:border-box;color:var(--widget-foreground);font-family:system-ui,-apple-system,sans-serif}.home-widget *{box-sizing:border-box}.home-widget .widget-label{font-size:11px;opacity:.75;line-height:1.25}.home-widget .widget-number{font-weight:650;font-size:clamp(32px,25vw,48px);letter-spacing:-.075em;line-height:1.15;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.home-widget .widget-number small{font-weight:450;font-size:16px;letter-spacing:-.04em}.home-widget .widget-caption{font-size:11px;line-height:1.35;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;opacity:.8}.home-widget button{min-height:44px;border:0;border-radius:999px;background:var(--widget-foreground);color:var(--widget-background);font:600 11px system-ui;cursor:pointer;padding:7px 8px;margin-top:auto;flex-shrink:0;max-width:100%}.home-widget button:disabled{opacity:.45}.home-widget button:active{transform:scale(.97)}.home-widget button:focus-visible,.home-widget input:focus-visible{outline:2px solid currentColor;outline-offset:2px}.home-widget .widget-bars{display:flex;gap:6px;align-items:flex-end;height:28px;margin:auto 0 3px}.home-widget .widget-bars i{flex:1;min-height:2px;max-height:100%;background:currentColor;opacity:.7;border-radius:999px}.home-widget .widget-track{height:7px;background:color-mix(in srgb,currentColor 15%,transparent);border-radius:999px;overflow:hidden;margin:3px 0 6px;flex-shrink:0}.home-widget .widget-track i{display:block;height:100%;background:currentColor;border-radius:inherit}.home-widget .widget-money{font-size:clamp(26px,24vw,44px)}.home-widget .widget-time{font-size:clamp(32px,27vw,50px);font-weight:550}.home-widget .widget-quick{display:flex;gap:6px;margin-top:auto;align-items:center}.home-widget input{min-width:0;width:100%;height:44px;border:0;border-radius:999px;padding:0 9px;background:color-mix(in srgb,currentColor 12%,transparent);color:inherit;font:12px system-ui}.home-widget input::placeholder{color:inherit;opacity:.65}.home-widget .widget-circle{width:44px;height:44px;flex:0 0 44px;border-radius:50%;font-size:24px;font-weight:400;margin:0}.home-widget .notice{font-size:11px;line-height:1.4}.home-widget .notice p{margin:0}.home-widget .muted{font-size:12px;opacity:.75}.home-widget .reminder-widget-title{font-size:clamp(18px,16vw,25px);font-weight:450;letter-spacing:-.05em;line-height:1.1;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}.home-widget.reminder-widget .widget-caption{-webkit-line-clamp:1}.home-widget .widget-wave{display:flex;gap:3px;align-items:center;justify-content:center;height:12px;opacity:.35;margin:auto 0 0}.home-widget .widget-wave i{width:2px;max-height:100%;background:radial-gradient(circle,currentColor 1px,transparent 1.1px) 0 0/2px 4px;flex-shrink:0}`;
const compactActions = `.home-widget>button{align-self:center;width:fit-content;padding:0 14px;min-height:44px;background:transparent;position:relative;isolation:isolate}.home-widget>button::before{content:'';position:absolute;inset:5px 0;border-radius:999px;background:var(--widget-foreground);z-index:-1;pointer-events:none}.home-widget .widget-quick{width:calc(100% - 8px);align-self:center;gap:8px}.home-widget .widget-amount{position:relative;display:block;flex:1;min-width:0;height:44px}.home-widget .widget-amount>span{position:absolute;left:9px;top:0;height:44px;display:flex;align-items:center;font-size:12px;pointer-events:none;opacity:.8}.home-widget .widget-amount input{width:100%;padding-left:22px;padding-right:7px}`;
const artifacts = [];
const prepared = [];
for (const entry of catalog) {
  const palette = entry.colors || PALETTES[entry.palette];
  const shared = entry.shared ? await readFile(`${root}/${entry.shared}.tsx`, 'utf8') + '\n' : '';
  const source = (entry.standalone ? '' : common) + '\n' + shared + await readFile(`${root}/${entry.file}.tsx`, 'utf8');
  if (source.length > 32000) throw new Error(`${entry.title} source exceeds the edit limit.`);
  const file = resolve('__starter-app.tsx'), types = resolve('__starter-sdk.d.ts');
  const files = { [file]: source, [types]: sdk };
  const options = { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React, strict: true, skipLibCheck: true, noEmit: true, types: [] };
  const host = ts.createCompilerHost(options);
  const original = host.getSourceFile;
  host.getSourceFile = (name, version, ...args) => files[name] !== undefined ? ts.createSourceFile(name, files[name], version, true) : original(name, version, ...args);
  const program = ts.createProgram([file, types], options, host);
  const errors = ts.getPreEmitDiagnostics(program).filter(d => d.category === ts.DiagnosticCategory.Error);
  if (errors.length) throw new Error(entry.title + '\n' + errors.map(d => `${d.file?.getLineAndCharacterOfPosition(d.start || 0).line + 1}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`).join('\n'));
  const javascript = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React } }).outputText + '\nInscribe.mount(App, Widget);';
  const extra = await readFile(`${root}/${entry.file}.css`, 'utf8').catch(() => '');
  const crafted = entry.modern ? await readFile(`${root}/crafted.css`, 'utf8') : '';
  const stylesheet = (entry.standalone ? '' : css + `\n.starter{--accent:${entry.accent};--budget-background:${palette.color}}\n`) + `\n.home-widget{--widget-background:${palette.color};--widget-foreground:${palette.ink};--widget-edge:${palette.edge};background:transparent}\n` + (entry.standalone ? '' : widgets + compactActions + crafted) + extra + (entry.standalone ? '' : widgetLayout);
  (entry.prepared ? prepared : artifacts).push({ appId: entry.id, versionId: 'starter-' + createHash('sha256').update(source + stylesheet).digest('hex').slice(0,12), createdAt: 0,
    manifest: { schemaVersion: 1, sdkVersion: 1, toolchain: 'react-tsx-v1', title: entry.title, description: entry.description, collections: entry.collections,
      ...(entry.capabilities ? { capabilities: entry.capabilities } : {}), widget: { caption: entry.description.slice(0,80), tone: entry.tone, surface: 'solid' }, actions: [{ id: 'open', label: 'Open app', presentation: 'open-app' }] },
    source, css: stylesheet,
    javascript, digest: createHash('sha256').update(javascript).digest('hex'), hasWidget: true, diagnostics: [] });
}
await mkdir('public/micro-app-toolchain', { recursive: true });
await writeFile('public/micro-app-toolchain/starter-apps.json', JSON.stringify(artifacts));
await writeFile('public/micro-app-toolchain/prepared-apps.json', JSON.stringify(prepared));
console.log(`Built ${artifacts.length} type-checked starter apps with live widgets.`);
