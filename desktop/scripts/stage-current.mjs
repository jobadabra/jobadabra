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
  if (!fs.existsSync(copy)) return false;
  if (!fs.statSync(source).isDirectory()) return fs.readFileSync(source).equals(fs.readFileSync(copy));
  return fs.readdirSync(source).filter(name => !/__pycache__|node_modules|\.DS_Store/.test(name)).every(name => same(path.join(source, name), path.join(copy, name)));
};

/** True while every source file of `repo` is in `shared`, unchanged. A few hundred small reads, so cheap enough for each start. */
export const isCurrent = (repo, shared) => COPIES.every(([from, to]) => same(path.join(repo, from), path.join(shared, to)));
