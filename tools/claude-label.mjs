#!/usr/bin/env node
// Keeps the ONE "Claude: …" label of a PR in step with the Claude review of its head; READY (tools/ship-watch.sh) and the owner's PR list read it. Usage: GITHUB_REPOSITORY=o/r node tools/claude-label.mjs <pr> | notes
// Why (owner, 13 Nov 2026: "We should replace Gitar" / "With Claude Code review"; coordinator mac-95: READY needs the Claude ✅ marker only): the label is a pure function of ONE signal, the newest of our marker reviews
//   (tools/claude-review.mjs ourReviews(): the sha it reviewed and its verdict, read from the body's headline, never from GitHub's review state: "Allow Actions to approve" is off, so an Approve is posted as a COMMENT) and the PR's head.
//   Design (owner, 14 Nov 2026: "Why it's so complicated?"; coordinator: drop "reviewing"): FOUR states, all computed from the newest review of ours and the head, so every writer (the review job's last step, pr-labels on a push) gets
//   the same answer from the same inputs: never reviewed -> "not reviewed"; reviewed head -> approved | changes requested; a head moved on since the last review -> the same verdict "· not re-reviewed". There is no "reviewing" state:
//   it was the only one with a second writer, and 4 Gitar rounds on #4124-#4134 came from it and from review windows.
//   An approval of the current head with an open high, medium or unreadable thread of the reviewer's reads "Claude: N notes to fix" and never "approved" until resolved. With only low ones open it reads
//   "Claude: approved · N small notes later" and counts as approved (owner, 22 Dec 2026: "Yes, collect them"; replaces the 15 Dec "Approve only at 0 open notes"). Resolving a thread starts no workflow on GitHub,
//   so `notes` recounts: pr-labels on the tick and a push to main, tools/ship-watch.sh while it waits for READY on "notes to fix".
//   No comma in the name: `gh pr edit --add-label` splits at commas and would add the plain "Claude: approved".
//   READY never trusts the label alone: it also reads the newest review's sha against the head (tools/ship-watch.sh).
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {readPr} from './claude-review.mjs';

const GH_RETRY = fileURLToPath(new URL('./gh_retry.py', import.meta.url));
const gh = (...args) => execFileSync('python3', [GH_RETRY, ...args], {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024});
export const OLD = ' · not re-reviewed';

/** The one switch of the Claude reviewer's label: the repository variable CLAUDE_REVIEW_ENABLED is exactly "true" (a missing variable is off).
 * Why (14 Nov 2026, owner: "I think we can disable Claude for now"; coordinator mac-95): with the reviewer off, a leftover "Claude: not reviewed" label held every new PR out of READY (tools/ship-watch.sh reads Claude's label first);
 *   one switch, read by this writer and by the watcher, means off really is off, and turning it back on is: enable the 2 workflows + set the variable to "true". */
export const enabled = (env = process.env) => env.CLAUDE_REVIEW_ENABLED === 'true';

export const LABELS = {
  approved: {name: 'Claude: approved', color: '0e8a16', description: 'Claude reviewed the current head and found no high or medium problem'},
  changes: {name: 'Claude: changes requested', color: 'd73a4a', description: 'Claude found a high or medium problem on the current head'},
  none: {name: 'Claude: not reviewed', color: 'f97316', description: 'Claude has not reviewed this PR yet; it does when the checks are green, or on "@claude review"'},
  approvedOld: {name: 'Claude: approved' + OLD, color: '86d98d', description: 'Claude approved an earlier head; the newest push is not reviewed yet'},
  changesOld: {name: 'Claude: changes requested' + OLD, color: 'f0a1a8', description: 'Claude asked for changes on an earlier head; the newest push is not reviewed yet'},
  limit: {name: 'Claude: limit reached', color: 'cfd3d7', description: 'Not reviewed: the plan limit or our daily cap is reached. "@claude review" later'},
  failed: {name: 'Claude: review failed', color: 'b60205', description: 'The Claude review of the current head failed (not a plan limit); see its run, then comment "@claude review"'},
};
export const ALL = Object.values(LABELS);
const NOTES = /^Claude: (\d+ notes? to fix|approved · \d+ notes? open|approved · \d+ small notes? later)$/;   // the old name too, so a label already on an open PR is recounted and replaced
/** The label of an approved head with `count` of our threads unresolved: one name per count, made the first time a repository needs it. */
export const notesLabel = count => ({name: `Claude: ${count} ${count === 1 ? 'note' : 'notes'} to fix`, color: 'e36209', description: 'Claude found no high or medium problem; fix or answer its open notes, then resolve them'});

/** The label of an approved head whose open threads are all low: they are fixed later, together (owner, 22 Dec 2026: "Yes, collect them"). READY counts it as approved. */
export const laterLabel = count => ({name: `Claude: approved · ${count} small ${count === 1 ? 'note' : 'notes'} later`, color: '0e8a16', description: 'Approved; its small notes do not hold the merge and are fixed later, together'});

/** The one label name the PR should hold: `reviews` = ourReviews() oldest first ({sha, verdict}), `head` = the PR's head sha, `notes` = our unresolved threads (claude-review.mjs openNotes()), `held` = those of them that are not low (heldNotes()),
 * `stopped` = 'limit' | 'failed' when the review of this head ended without a review (claude-review.mjs failed() left its note). Why (15 Dec 2026, coordinator 27): "not reviewed" hid that the plan
 * was out, or that the review broke. */
export function wantedLabel(reviews, head, notes = 0, stopped = '', held = notes) {
  const last = [...(reviews || [])].pop();
  if (stopped && last?.sha !== head) return (stopped === 'limit' ? LABELS.limit : LABELS.failed).name;
  if (!last) return LABELS.none.name;
  const approved = last.verdict === 'APPROVE';
  if (last.sha === head && approved && notes) return (held ? notesLabel(notes) : laterLabel(notes)).name;
  if (last.sha === head) return (approved ? LABELS.approved : LABELS.changes).name;
  return (approved ? LABELS.approvedOld : LABELS.changesOld).name;
}

/** Adds `wanted` (creating the label once when the repo lacks it) and removes every other "Claude: …" label; -> how many it changed. `run` is the gh call. */
export function setLabel(repo, pr, wanted, have, run = gh) {
  let changed = 0;
  const known = NOTES.test(wanted) ? [...ALL, (wanted.endsWith(' later') ? laterLabel : notesLabel)(Number(/\d+/.exec(wanted)[0]))] : ALL;
  for (const name of have.filter(n => n.startsWith('Claude: ') && n !== wanted && !ALL.some(l => l.name === n))) { run('pr', 'edit', String(pr), '--remove-label', name, '-R', repo); changed++; }   // another count of open notes, or a "Claude: …" label this tool no longer writes
  for (const l of known) {
    if (l.name === wanted && !have.includes(l.name)) {
      const add = () => run('pr', 'edit', String(pr), '--add-label', l.name, '-R', repo);
      try { add(); } catch (error) {
        if (!String(error.message).includes(`'${l.name}' not found`)) throw error;
        run('label', 'create', l.name, '--color', l.color, '--description', l.description, '--force', '-R', repo);
        add();
      }
      changed++;
    } else if (l.name !== wanted && have.includes(l.name)) { run('pr', 'edit', String(pr), '--remove-label', l.name, '-R', repo); changed++; }
  }
  return changed;
}

/** 'limit' | 'failed' | '': how the newest note of claude-review.mjs failed() about `head` says its review ended; else 'limit' while today's daily-cap note is there (`today`: the UTC date in its mark).
 * Why (1 Jan 2027, web #952, the owner: "why Claude or Gitar is not reviewing or not having the GH Labels on the PR?"): the cap left a note and no label. */
export function stoppedOf(comments, head, today = new Date().toISOString().slice(0, 10)) {
  const last = [...(comments || [])].reverse().find(c => (c || '').match(new RegExp(`<!-- claude-review-(skipped|failed) sha=${head} -->`)));
  if (!last) return (comments || []).some(c => (c || '').includes(`<!-- claude-review-cap ${today} -->`)) ? 'limit' : '';
  return last.includes('claude-review-skipped') ? 'limit' : 'failed';
}

/** Reads the PR and writes its label until a fresh read wants no change (at most 4 rounds); a closed or merged PR is left alone. -> the label name, or '' when it was left.
 * Why (13 Nov 2026, Gitar's finding on #4119): the review job and the push's pr-labels run both write this label, in different concurrency groups; a writer that read before the other one's review landed could
 * leave a stale state. Each writer therefore re-reads after its write and corrects until the PR agrees with the newest review. */
export function sync(repo, pr, run = gh, on = enabled()) {
  let wanted = '';
  for (let round = 1; round <= 4; round++) {
    const {pr: p, reviews, notes, held, comments = []} = readPr(repo, pr, run);
    if (p.state !== 'OPEN') return wanted;
    wanted = on ? wantedLabel(reviews, p.head, notes, stoppedOf(comments, p.head), held) : '';   // off: no label at all, so setLabel removes every "Claude: …" one
    const changed = setLabel(repo, pr, wanted, p.labels, run);
    console.log(`claude-label: #${pr} → ${wanted || '(reviewer off: no label)'}${changed ? '' : ' (unchanged)'}`);
    if (!changed) break;
  }
  return wanted;
}

/** Sets the label again on every open PR that shows open notes: a thread resolved since then is seen here. The others are not read. -> their numbers. */
export function recount(repo, run = gh, on = enabled()) {
  const open = JSON.parse(run('pr', 'list', '--state', 'open', '--limit', '200', '--json', 'number,labels', '-R', repo));
  const shown = open.filter(p => p.labels.some(l => NOTES.test(l.name))).map(p => p.number);
  for (const number of shown) sync(repo, number, run, on);
  return shown;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const pr = process.argv[2];
    if (pr === 'notes') console.log(`claude-label: open notes recounted on ${recount(process.env.GITHUB_REPOSITORY).map(n => `#${n}`).join(' ') || 'no PR'}`);
    else if (!/^\d+$/.test(pr || '')) throw new Error('usage: GITHUB_REPOSITORY=o/r node tools/claude-label.mjs <pr number> | notes');
    else sync(process.env.GITHUB_REPOSITORY, pr);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
