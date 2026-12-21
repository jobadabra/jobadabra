// What a PR's OWN change is at a head, so a review carries over a merge of main or a rebase instead of being run again (Claude and Codex).
// Why (owner, 21 Dec 2026: "after resolving a conflict wihch basically doesn't chage the implementation at all... we start to get new review comments.. What can we do the faster/shorten/lower the feedback loop?"):
//   a review was run on every new head, and on a merge of main its diff held main's commits too. A head's own change is its diff against its own merge base with the PR's base branch (GitHub's compare).
// Every doubt fails closed: a comparison that cannot be read, a list GitHub cut, or a file without a patch whose content differs is a change, and the normal review runs.
// Used by tools/claude-review.mjs and tools/codex-label.mjs in every repo of the org (API only, no clone). Guard: desktop/test/guards/money/review-carry.test.js.

/** GitHub's compare lists at most this many files; a longer list is cut without saying so. */
const FILE_LIMIT = 300;
const HUNK = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/** One file's own change as a string that line offsets and trailing blanks do not alter: hunk headers out; a binary or oversized file (no patch) is its content's id. Leading blanks stay: indentation is code. */
const signature = f => [f.status, f.previous_filename || '', f.patch ? f.patch.split('\n').filter(l => !l.startsWith('@@')).map(l => l.replace(/\s+$/, '')).join('\n') : `blob:${f.sha}`].join('\n');

/** The own change of `sha` against `base`: Map path -> {sig, patch}. Throws when it cannot be read whole. `run` is the gh call. */
export function ownChange(run, repo, base, sha) {
  const files = JSON.parse(run('api', `repos/${repo}/compare/${base}...${sha}`)).files;
  if (!Array.isArray(files) || files.length >= FILE_LIMIT) throw new Error(`the files of ${base}...${sha} cannot be read whole`);
  return new Map(files.map(f => [f.filename, {sig: signature(f), patch: f.patch || ''}]));
}

/** The paths whose own change differs between two ownChange() maps, a change that appeared or went away included. Sorted. */
export const changedFiles = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter(p => before.get(p)?.sig !== after.get(p)?.sig).sort();

/** {before, after, changed} for a reviewed head and a new one, or null when it cannot be told (the caller then reviews as usual). */
export function compareOwn(run, repo, base, reviewed, head) {
  try {
    const before = ownChange(run, repo, base, reviewed), after = ownChange(run, repo, base, head);
    return {before, after, changed: changedFiles(before, after)};
  } catch (error) { console.error(`review-carry: ${reviewed.slice(0, 7)}..${head.slice(0, 7)} not compared, so a normal review: ${error.message}`); return null; }
}

/** A patch's hunks: {from, to (new-side lines), lines (its added and removed lines)}. */
function hunks(patch) {
  const found = [];
  for (const line of patch.split('\n')) {
    const at = HUNK.exec(line);
    if (at) found.push({from: Number(at[1]), to: Number(at[1]) - 1, lines: []});
    else if (found.length) {
      const hunk = found.at(-1);
      if (line[0] !== '-' && line[0] !== '\\') hunk.to += 1;
      if (line[0] === '+' || line[0] === '-') hunk.lines.push(line.replace(/\s+$/, ''));
    }
  }
  return found;
}

/** True when `line` of `path` is code the PR did not change since the reviewed head (`diff`: compareOwn()'s answer). A hunk with any new added or removed line counts as changed, all of it; an unknown line or comparison is "changed". */
export function unchangedSince(diff, path, line) {
  if (!diff || !path || !line) return false;
  if (!diff.changed.includes(path)) return diff.after.has(path);
  const now = diff.after.get(path), before = diff.before.get(path);
  if (!now?.patch || !before?.patch) return false;
  const seen = hunks(before.patch).flatMap(h => h.lines);
  const fresh = hunks(now.patch).filter(h => {
    const left = [...seen];
    return h.lines.some(l => { const i = left.indexOf(l); if (i < 0) return true; left.splice(i, 1); return false; });
  });
  return !fresh.some(h => line >= h.from && line <= h.to);
}
