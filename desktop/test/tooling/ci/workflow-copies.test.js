// Guard: safety — a workflow runs our scripts from a copy the AI or a patch cannot change; without it a new import makes that copy fail at run time, or tempts someone to run the changeable file instead.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {fileURLToPath} from 'node:url';

const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const WORKFLOWS = path.join(ROOT, '.github/workflows');

/** The repository files a word of a `cp` line names: `dir/{a,b}.mjs` and `dir/*.mjs` expanded. */
function expand(word) {
  const braces = /\{([^}]*)\}/.exec(word);
  if (braces) return braces[1].split(',').flatMap(one => expand(word.replace(braces[0], one)));
  if (!word.includes('*')) return [word];
  const dir = path.posix.dirname(word), name = new RegExp(`^${path.posix.basename(word).replace(/\./g, '\\.').replace(/\*/g, '.*')}$`);
  return fs.readdirSync(path.join(ROOT, dir)).filter(file => name.test(file)).map(file => `${dir}/${file}`);
}

/** Each `cp` of our scripts into the runner's temp folder: {at, flat, files, runs}; `runs` = the copied scripts the workflow starts, from that line to the next such copy (the next job's). */
function copies() {
  return fs.readdirSync(WORKFLOWS).flatMap(workflow => {
    const lines = fs.readFileSync(path.join(WORKFLOWS, workflow), 'utf8').replace(/\\\n\s*/g, ' ').split('\n');
    const sets = lines.flatMap((line, i) => {
      const found = /^\s*cp\s+(.*)\s+"\$RUNNER_TEMP\/[\w-]+\/?"\s*$/.exec(line);
      if (!found) return [];
      const words = found[1].split(/\s+/);
      const files = words.filter(word => !word.startsWith('-')).map(word => word.replace(/^nf-tools\//, '')).filter(word => /^(tools|desktop)\//.test(word)).flatMap(expand);
      return files.length ? [{i, at: `${workflow}:${i + 1}`, flat: !words.includes('--parents'), files}] : [];
    });
    return sets.map((set, n) => {
      const after = lines.slice(set.i + 1, sets[n + 1]?.i).join('\n');
      return {...set, runs: [...after.matchAll(/(?:\$RUNNER_TEMP\/(?:nf|fbt)|\$FBT|(?<=\s)\/fbt)\/([\w./-]+\.(?:mjs|js))/g)].map(found => found[1])};
    });
  });
}

/** The scripts of our own a script loads: imports, requires and the `new URL('./x', import.meta.url)` of a script it runs (code only: a data file is read by the command that needs it). */
const loads = file => [...fs.readFileSync(path.join(ROOT, file), 'utf8').matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*|new URL\(\s*)['"](\.{1,2}\/[^'"]+\.(?:mjs|cjs|js|py))['"]/g)].map(found => found[1]);

test('every script a workflow runs from its copy finds all it loads in that copy', () => {
  const sets = copies();
  assert.ok(sets.some(set => set.at.startsWith('review-notes-shared.yml') && set.runs.includes('notes-fix.mjs')), 'the review notes copy and what runs from it are read');
  assert.ok(sets.filter(set => set.at.startsWith('ai-fixer.yml') && set.runs.length).length >= 3, 'the AI fixer copies and what runs from them are read');
  const missing = [];
  for (const {at, flat, files, runs} of sets) {
    const kept = new Map(files.map(file => [flat ? path.posix.basename(file) : file, file]));
    const queue = [...new Set(runs)], seen = new Set(queue);
    while (queue.length) {
      const name = queue.shift(), file = kept.get(name);
      if (!file) { missing.push(`${at}: ${name} is run or loaded from the copy but not copied`); continue; }
      if (file.endsWith('.py')) continue;
      for (const specifier of loads(file)) {
        const wanted = path.posix.join(path.posix.dirname(name), specifier);
        if (!seen.has(wanted)) { seen.add(wanted); queue.push(wanted); }
      }
    }
  }
  assert.deepEqual(missing, []);
});
