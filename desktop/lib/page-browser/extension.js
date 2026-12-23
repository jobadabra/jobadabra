// The page browser's copy of our extension: the same files, plus the browser functions this engine lacks (abilities.js), loaded before the extension's own worker.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {ROOT} from '../root.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WORKER = `// Order matters: the missing functions first, then the real worker, which adds its listeners as it loads, then the signals.
import './page-abilities.js';
import './background-owned.js';
import './page-abilities-ready.js';
`;
/** Copy the extension `from` -> `into` (replaced), talking to the app at `port`. -> `into`. Throws when a line the copy changes has moved (ready-fill/extension-copy.mjs). */
export async function copyWithAbilities({port, from, into}) {
  const {copyForNight} = await import(pathToFileURL(path.join(ROOT, 'desktop', 'ready-fill', 'extension-copy.mjs')).href);
  fs.rmSync(into, {recursive: true, force: true});
  copyForNight(port, from, into, {owned: true});
  fs.writeFileSync(path.join(into, 'page-abilities.js'), fs.readFileSync(path.join(HERE, 'abilities.js'), 'utf8'));
  fs.writeFileSync(path.join(into, 'page-abilities-ready.js'), 'globalThis.__jobadabraPageSignals();\n');
  fs.writeFileSync(path.join(into, 'background-page.js'), WORKER);
  const file = path.join(into, 'manifest.json'), manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  manifest.background.service_worker = 'background-page.js';
  fs.writeFileSync(file, JSON.stringify(manifest, null, 2));
  return into;
}
