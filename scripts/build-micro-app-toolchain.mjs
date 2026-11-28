import { build } from 'esbuild';
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const destination = 'public/micro-app-toolchain';
await mkdir(destination, { recursive: true });

await build({
  entryPoints: ['scripts/micro-app-react-entry.js'],
  outfile: join(destination, 'react-runtime.js'),
  bundle: true, minify: true, platform: 'browser', format: 'iife',
  legalComments: 'none',
});

await build({
  entryPoints: ['node_modules/typescript/lib/typescript.js'],
  outfile: join(destination, 'typescript-compiler.js'),
  bundle: true, minify: true, platform: 'browser', format: 'iife',
  globalName: 'InscribeTypeScript', legalComments: 'none',
});

const libraryDirectory = 'node_modules/typescript/lib';
const files = (await readdir(libraryDirectory)).filter((name) => /^lib\..+\.d\.ts$/.test(name));
const libraries = Object.fromEntries(await Promise.all(files.map(async (name) =>
  [name, await readFile(join(libraryDirectory, name), 'utf8')],
)));
await writeFile(join(destination, 'typescript-libs.json'), JSON.stringify(libraries));

const versions = {
  react: (await import('react/package.json', { with: { type: 'json' } })).default.version,
  reactDom: (await import('react-dom/package.json', { with: { type: 'json' } })).default.version,
  typescript: (await import('typescript/package.json', { with: { type: 'json' } })).default.version,
  esbuild: (await import('esbuild/package.json', { with: { type: 'json' } })).default.version,
  htmlToImage: (await import('html-to-image/package.json', { with: { type: 'json' } })).default.version,
};
await writeFile(join(destination, 'versions.json'), JSON.stringify(versions));

const licenses = await Promise.all(['react', 'react-dom', 'scheduler', 'typescript', 'html-to-image'].map(async (name) =>
  `${name}\n${await readFile(join('node_modules', name, name === 'typescript' ? 'LICENSE.txt' : 'LICENSE'), 'utf8')}`,
));
await writeFile(join(destination, 'licenses.txt'), licenses.join('\n\n-----\n\n'));

// Ship ready-to-use apps without downloading the browser compiler on first launch.
await import('./build-starter-apps.mjs');
