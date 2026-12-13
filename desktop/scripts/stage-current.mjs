// Is desktop/shared/ the same as the sources it is copied from? start.js asks at every start from source; the list of plain copies is here once, for stage.mjs too.
import fs from 'node:fs';
import path from 'node:path';

/** [source in the repo, its place in desktop/shared]: a folder or one file. */
export const COPIES = [
  ['app-core/src', 'app-core'],
  ['extension/recipe-schema.js', 'recipe-schema.js'],   // the recipe format, one source for the site, the extension and the app
  ['extension/alias-schema.js', 'alias-schema.js'],   // the label meanings format: the app validates the aliases it passes on and cleans question wording with it
  ['extension/ladder/core.js', 'ladder-core.js'],   // the ladder's signals and router: the app decides the next rung the same way the extension does
  // The fixed endings and the reason class of a control the fill left: the app turns the panel's cause words into the person card's reason line.
  ['extension/ladder/endings.js', 'ladder/endings.js'],
  ['extension/ladder/control-ending.js', 'ladder/control-ending.js'],
];

const same = (source, copy) => {
  if (!fs.existsSync(source) || !fs.existsSync(copy)) return false;
  if (!fs.statSync(source).isDirectory()) return fs.readFileSync(source).equals(fs.readFileSync(copy));
  return fs.readdirSync(source).filter(name => !/__pycache__|node_modules|\.DS_Store/.test(name)).every(name => same(path.join(source, name), path.join(copy, name)));
};

const newest = file => (fs.statSync(file).isDirectory() ? Math.max(0, ...fs.readdirSync(file).map(name => newest(path.join(file, name)))) : fs.statSync(file).mtimeMs);

// The bot as one file, which the app uploads for "Telegram buttons, always on" (lib/telegram-cloud.js refresh, at each start). `--files-only` (tools/auto-pull.sh) renews the copies and
// leaves this file old; a full staging writes it last. So it is current when it is not older than the copies it is built from.
const bundled = shared => { const bundle = path.join(shared, 'bot-worker.js'); return fs.existsSync(bundle) && fs.statSync(bundle).mtimeMs >= newest(path.join(shared, 'app-core')); };

/** True while every source file of `repo` is in `shared`, unchanged. A few hundred small reads, so cheap enough for each start and each auto-pull. */
export const copiesCurrent = (repo, shared) => COPIES.every(([from, to]) => same(path.join(repo, from), path.join(shared, to)));

/** The same, and the bot bundle was built from those copies: what a start from source needs. */
export const isCurrent = (repo, shared) => copiesCurrent(repo, shared) && bundled(shared);

// `node desktop/scripts/stage-current.mjs`: exit 1 when the copies are old. tools/auto-pull.sh asks at every run; only the copies, as its --files-only staging never renews the bundle.
if (process.argv[1] && import.meta.filename === fs.realpathSync(process.argv[1])) {
  const desktop = path.resolve(import.meta.dirname, '..');
  process.exit(copiesCurrent(path.resolve(desktop, '..'), path.join(desktop, 'shared')) ? 0 : 1);
}
