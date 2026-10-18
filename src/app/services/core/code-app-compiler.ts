import { Injectable } from '@angular/core';
import { EXTENDED_CONTROLS_TYPES } from './code-app-controls';
import type * as TypeScript from 'typescript';

const TOOLCHAIN = '/micro-app-toolchain/';

export const SDK_TYPES = `
declare namespace React {
  const Fragment: any;
  type ReactNode = any;
  type FC<P = {}> = (props: P) => any;
  type CSSProperties = Record<string, string | number | undefined>;
  type SetStateAction<T> = T | ((previous: T) => T);
  type Dispatch<T> = (value: T) => void;
  type ChangeEvent<T = any> = { target: T };
  type FormEvent<T = any> = { currentTarget: T; preventDefault(): void };
  type KeyboardEvent<T = any> = { currentTarget: T; key: string; preventDefault(): void };
  type PointerEvent<T = any> = { currentTarget: T; pointerId: number; preventDefault(): void };
  namespace JSX { interface IntrinsicElements { [name: string]: any; } interface IntrinsicAttributes { key?: string | number; } interface Element {} }
  function createElement(type: any, props?: any, ...children: any[]): any;
  function useState<T>(initial: T | (() => T)): [T, (next: T | ((previous: T) => T)) => void];
  function useState<T = undefined>(): [T | undefined, (next: T | undefined | ((previous: T | undefined) => T | undefined)) => void];
  function useEffect(effect: () => void | (() => void), deps?: readonly unknown[]): void;
  function useMemo<T>(factory: () => T, deps: readonly unknown[]): T;
  function useCallback<T extends (...args: any[]) => any>(callback: T, deps: readonly unknown[]): T;
  function useReducer<S, A>(reducer: (state: S, action: A) => S, initial: S): [S, (action: A) => void];
  function useRef<T>(initial: T): { current: T };
}
declare namespace JSX { interface IntrinsicElements { [name: string]: any; } interface IntrinsicAttributes { key?: string | number; } interface Element {} }
type AppValue = string | number | boolean;
type AppRecord<T = Record<string, AppValue>> = {
  id: string; collection: string; value: T; updatedAt: number
};
declare const sdk: {
  list<T = Record<string, AppValue>>(collection: string): Promise<AppRecord<T>[]>;
  put<T extends object = Record<string, AppValue>>(collection: string, value: T, id?: string): Promise<AppRecord<T>>;
  remove(collection: string, id: string): Promise<void>;
  todayLocal(): string;
};
declare const UI: {
${EXTENDED_CONTROLS_TYPES}
  Page: (props: { children?: any; className?: string; style?: Record<string, any> }) => any;
  Section: (props: { title?: string; children?: any; className?: string; style?: Record<string, any> }) => any;
  Card: (props: { title?: string; children?: any; className?: string; style?: Record<string, any> }) => any;
  Stack: (props: { children?: any; gap?: number | string; className?: string; style?: Record<string, any> }) => any;
  Button: (props: { children?: any; onClick?: () => void; onPointerDown?: (event: any) => void; onPointerUp?: (event: any) => void; onPointerCancel?: (event: any) => void; onKeyDown?: (event: any) => void; disabled?: boolean; loading?: boolean; type?: 'button' | 'submit'; variant?: string; size?: string; className?: string; style?: Record<string, any>; 'aria-label'?: string; 'aria-pressed'?: boolean; 'aria-expanded'?: boolean; 'aria-controls'?: string }) => any;
  Input: (props: { id?: string; value?: string | number; onChange?: (event: any) => void; onBlur?: (event: any) => void; onFocus?: (event: any) => void; placeholder?: string; type?: string; required?: boolean; disabled?: boolean; readOnly?: boolean; className?: string; 'aria-label'?: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => any;
};
declare const Inscribe: { mount(component: () => any): void };
`;

type CompilerGlobal = Window & { InscribeTypeScript?: typeof TypeScript };

@Injectable({ providedIn: 'root' })
export class CodeAppCompiler {
  private compilerPromise: Promise<typeof TypeScript> | null = null;
  private librariesPromise: Promise<Record<string, string>> | null = null;
  private reactRuntimePromise: Promise<string> | null = null;

  async compile(source: string): Promise<{ javascript: string; diagnostics: string[]; digest: string }> {
    if (typeof source !== 'string' || source.length < 40 || source.length > 32_000 ||
        /\b(?:import|export)\s*(?:[({*]|['"]|\b(?:type|default|const|function|class)\b)/.test(source) ||
        !/\bfunction\s+App\s*\(/.test(source)) {
      throw new Error('App source must define function App without imports or exports (40–32,000 characters).');
    }
    const [ts, libraries] = await Promise.all([this.loadCompiler(), this.loadLibraries()]);
    const files: Record<string, string> = { 'app.tsx': source, 'sdk.d.ts': SDK_TYPES, ...libraries };
    const options: TypeScript.CompilerOptions = {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.None,
      jsx: ts.JsxEmit.React,
      strict: true,
      noEmit: true,
      skipLibCheck: true,
      lib: ['lib.es2022.full.d.ts'],
      types: [],
    };
    const host: TypeScript.CompilerHost = {
      getSourceFile: (fileName, languageVersion) =>
        files[fileName] === undefined ? undefined : ts.createSourceFile(fileName, files[fileName], languageVersion, true),
      getDefaultLibFileName: () => 'lib.es2022.full.d.ts',
      writeFile: () => undefined,
      getCurrentDirectory: () => '/',
      getDirectories: () => [],
      fileExists: (fileName) => files[fileName] !== undefined,
      readFile: (fileName) => files[fileName],
      useCaseSensitiveFileNames: () => true,
      getCanonicalFileName: (fileName) => fileName,
      getNewLine: () => '\n',
    };
    const program = ts.createProgram(['app.tsx', 'sdk.d.ts'], options, host);
    const errors = ts.getPreEmitDiagnostics(program)
      .filter((diagnostic) => diagnostic.category === ts.DiagnosticCategory.Error)
      .map((diagnostic) => {
        const line = diagnostic.file && diagnostic.start !== undefined
          ? diagnostic.file.getLineAndCharacterOfPosition(diagnostic.start).line + 1 : 0;
        return `${diagnostic.file?.fileName ?? 'app'}:${line} ${ts.flattenDiagnosticMessageText(diagnostic.messageText, ' ')}`;
      }).slice(0, 20);
    if (errors.length) throw new Error(`TypeScript check failed:\n${errors.join('\n')}`);
    const transpiled = ts.transpileModule(source, {
      fileName: 'app.tsx',
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None, jsx: ts.JsxEmit.React },
      reportDiagnostics: true,
    });
    const syntax = transpiled.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error) ?? [];
    if (syntax.length) throw new Error(`Compilation failed: ${syntax.map((item) =>
      ts.flattenDiagnosticMessageText(item.messageText, ' ')).join('; ')}`);
    const javascript = `${transpiled.outputText}\nInscribe.mount(App);`;
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(javascript))))
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return { javascript, diagnostics: [], digest };
  }

  async verifyJavascript(javascript: string, digest: string): Promise<boolean> {
    const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(javascript))))
      .map((byte) => byte.toString(16).padStart(2, '0')).join('');
    return actual === digest;
  }

  getReactRuntime(): Promise<string> {
    this.reactRuntimePromise ??= fetch(`${TOOLCHAIN}react-runtime.js`).then((response) => {
      if (!response.ok) throw new Error('React runtime asset is unavailable. Run npm start or npm run build.');
      return response.text();
    }).catch((error) => { this.reactRuntimePromise = null; throw error; });
    return this.reactRuntimePromise;
  }

  private loadCompiler(): Promise<typeof TypeScript> {
    this.compilerPromise ??= new Promise<typeof TypeScript>((resolve, reject) => {
      const existing = (window as CompilerGlobal).InscribeTypeScript;
      if (existing) return resolve(existing);
      const script = document.createElement('script');
      script.src = `${TOOLCHAIN}typescript-compiler.js`;
      script.onload = () => {
        const loaded = (window as CompilerGlobal).InscribeTypeScript;
        loaded ? resolve(loaded) : reject(new Error('TypeScript compiler failed to initialize.'));
      };
      script.onerror = () => reject(new Error('TypeScript compiler asset is unavailable.'));
      document.head.append(script);
    }).catch((error) => { this.compilerPromise = null; throw error; });
    return this.compilerPromise!;
  }

  private loadLibraries(): Promise<Record<string, string>> {
    this.librariesPromise ??= fetch(`${TOOLCHAIN}typescript-libs.json`)
      .then((response) => {
        if (!response.ok) throw new Error('TypeScript library asset is unavailable.');
        return response.json() as Promise<Record<string, string>>;
      }).catch((error) => { this.librariesPromise = null; throw error; });
    return this.librariesPromise;
  }
}
