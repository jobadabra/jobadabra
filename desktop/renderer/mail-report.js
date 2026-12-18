import '../i18n/screens-helpers.js';
import {t} from '../i18n/index.js';
// A Gmail check's message as the parts of it the owner reads. src/ai/mail.py writes the lines (prep_message and the
// notes around it); nothing here re-words them, it only puts each one where it belongs.
//
// The shapes a check really produces (30 Sep 2026, from Notion):
//   🗓 Tomorrow 08:30 — Huxley — Principal SRE / <what> / <where> / With: … / 🏋️ Answered weakly in past interviews /
//   • topic / 📝 <next step> / Recording? … / Application in Notion (url)      → the interview card
//   🎤 How did … go? Send the transcript …                                    → a note
//   📧 Job emails and calendar / ❓ … / 🗓 …                                    → notes
//   📧 Gmail checked: no new job emails.                                      → the status line alone
import {notChecked} from './run-status.js';
const SCHEDULED = /^🗓\s+(.+?)\s+—\s+(.+?)\s+—\s+(.+)$/;
const WEAK = /^(?:🏋️\s*)?(?:Answered weakly in past interviews|Prepare\s*$)/i;   // "Prepare" since 19 Dec 2026
// Since the plain layout (src/tgcard.py; mail.prep_message()): "🗓 Interview tomorrow", then "Huxley · Principal SRE · Interview",
// "Tomorrow · 08:30", the event, the link, "With: …", the weak topics, "Next step" and its text on the next line.
// Since 19 Dec 2026 the title holds the time ("🗓 Interview tomorrow, 08:30") and the job is one line, "Huxley · Principal SRE[ · Geneva]".
const PREP_TITLE = /^🗓\s+Interview (today|tomorrow)(?:,\s*(\d{1,2}:\d{2}))?\s*$/i;
const PREP_JOB = /^(.+?)\s+·\s+(.+?)(?:\s+·\s+(.+))?$/;
const JOIN = /^Join the call\s*\((\S+)\)\s*$/i;
const PREP_HEAD = /^(.+?)\s+·\s+(.+?)\s+·\s+Interview\s*$/;
const PREP_WHEN = /^(Today|Tomorrow)\s+·\s+(\d{1,2}:\d{2})\s*$/;
const NEXT_HEAD = /^Next step\s*$/;
const TOPIC = /^[•·]\s*(.+)$/;
const NEXT_STEP = /^📝\s*(.+)$/;
const CONSENT = /^Recording\?/i;
const NOTION_LINK = /^Application in Notion\s*\((\S+)\)\s*$/i;
const PEOPLE = /^With:\s*(.+)$/i;
const HEAD = /^(📧|📬|❓|🗓|🎤|📝|🔔|📥|🎯|⚠️|🏋️)\s*/u;

// The "Job emails & calendar" message's own blocks (src/ai/mail.py, tgcard.card): its title and "N updates" subtitle
// (the status strip already says both), then (since 19 Dec 2026) the grouped lines GROUP and ITEM below read, or (stored
// messages from before) per update "Company · Role · Kind" with its summary under it (OUTCOME), and a rejection's review
// line (src/ai/rejection.py line()):
// "🛠 Why rejected · Anthropic — Staff+ SWE: Hard skills (medium). <summary>".
// "📧 Gmail checked / No new job emails / Nothing that changes your applications." say what the strip already says.
const UPDATES_TITLE = /^(?:Job emails (?:&|and) calendar|\d+ updates?|Gmail checked(?::\s*no new job emails\.?)?|No new job emails|\d+ new emails?|Nothing that changes your applications\.?)$/i;
const OUTCOME = /^([^·]+?)\s+·\s+(.+?)\s+·\s+([^·]+)$/;
// Since 19 Dec 2026 (src/ai/mail_lines.py blocks): one heading a kind with its count, then one line an e-mail,
// "• Huxley · Principal SRE: <what it said> · Tue 06 Oct, 08:30". "Which job is this for? (n)" lists e-mails Focus asks about
// (each e-mail's row asks already), so its lines and its "Next step:" are not notes.
const GROUP = /^(Offers|Interviews|Replies|Rejections|Applications received|Marked applied|Transcripts|Other|Which job is this for\?)\s+\(\d+\)$/;
const GROUP_KIND = {Offers: 'Offer', Interviews: 'Interview', Replies: 'Reply received', Rejections: 'Rejected', 'Applications received': 'Application received',
  'Marked applied': 'Applied', Transcripts: 'Transcript', Other: 'Other'};
// "• Acme: <what it said>" has no role (a recruiter lead's role named the sender again): the role is '', so the line still finds its
// e-mail's row, "Acme — Reply from Acme", by the company (review, 19 Dec 2026).
const ITEM = /^•\s+(.+?)(?:\s+·\s+|:\s+)(.+)$/;
const ROLELESS = /^•\s+[^·:]+?:\s/;   // the producer writes a company's own ": " as " - " (src/ai/mail_lines.py item), so this colon is the mark
function groupItem(kind, line) {
  const [, company, rest] = ITEM.exec(line) || [];
  if (!company) return null;
  const parts = rest.split(/\s+·\s+/), when = WHEN_PART.test(parts.at(-1)) && parts.length > 1 ? parts.pop() : '';
  const [role, ...said] = ROLELESS.test(line) ? ['', parts.join(' · ')] : parts.join(' · ').split(/:\s+/);
  return {company: company.trim(), role: role.trim(), kind, summary: said.join(': ').trim() || when, details: []};
}
const WHY = /Why rejected\s+·\s+(.+?):\s+([^():]+?)\s+\((low|medium|high)\)\.\s*(.*)$/u;
// "…role needing X; your experience is SRE/platform." reads as what the role wanted and what you bring.
const GAP = /^(.*?);\s*(?:but\s+)?your (?:experience|background|profile) (?:is|was|lies in|is in|centres on|centers on)\s+(.+)$/i;
function assessment(line) {
  const [, job, verdict, confidence, summary] = WHY.exec(line) || [];
  if (!job) return null;
  const gap = GAP.exec(summary);
  const sentence = text => { const t = text.trim().replace(/^./, c => c.toUpperCase()); return /[.!?]$/.test(t) ? t : `${t}.`; };
  return {job: job.trim(), verdict: verdict.trim(), confidence, summary: summary.trim(),
          focus: gap ? sentence(gap[1]) : '', background: gap ? sentence(gap[2]) : ''};
}

// Whether a Gmail check gets its result card at all. A check that never read the inbox (Gmail off, the run failed or was stopped)
// makes no claim about it: its status box says why, and a green "No new job emails" beside it was a false all-clear (issue #359).
// What a failed run did record before it stopped (report rows, updates) is still shown.
export function mailCardShown(run) {
  if (!run || notChecked(run)) return false;
  if (run.ok !== false && !run.interrupted) return true;
  return [...(run.report || []), ...(run.updates || [])].some(line => String(line || '').trim());
}

// The row's own result line as one sentence: "Gmail check: 1 new email(s) read, 0 update(s) recorded".
export function mailStatus(result) {
  // "Gmail check: 1 new email(s) read, 0 update(s) recorded" (a Notion row), or "Mail: 6 new email(s) classified, 1 update(s)"
  // (a run this Mac kept from its own log): one card for both.
  const found = /(\d+)\s+new email\(s\)\s+(?:read|classified),\s*(\d+)\s+update\(s\)/i.exec(String(result || ''));
  if (!found) return {title: t('helperTail.checkComplete'), sentence: '', emails: null, updates: null};
  const emails = Number(found[1]), updates = Number(found[2]);
  if (!emails && !updates) return {title: t('helperTail.checkComplete'), sentence: t('helperTail.noMailChanges'), emails, updates};
  const read = emails ? t('helperTail.emailsReviewed', {count: emails}) : t('helperTail.noNewEmails');
  const changed = updates ? t('helperTail.recordsChanged', {count: updates}) : t('helperTail.noRecordsChanged');
  return {title: t('helperTail.checkComplete'), sentence: `${read} ${changed}`, emails, updates};
}

// One card per email the check read, with what it recorded on that job and the AI's reading of a rejection attached;
// an update or review no email row claims gets a card of its own. Matched on "Company — Role" (each writer cuts the
// role at 60 characters, so a prefix decides). Returns the cards and the report-row updates left for "What changed".
const jobKey = text => String(text || '').toLowerCase().replace(/\s+/g, ' ').trim();
const sameJob = (a, b) => { const x = jobKey(a), y = jobKey(b); return !!x && !!y && (x.startsWith(y) || y.startsWith(x)); };
const splitJob = label => { const [company = '', ...role] = String(label || '').split(/\s+—\s+/); return {company: company.trim(), role: role.join(' — ').trim()}; };
export function mailResults(report) {
  const results = report.emails.map(email => ({...splitJob(email.by), email, outcome: null, assessment: null, update: null}));
  const claim = (label, make) => {
    const found = results.find(result => result.company && sameJob(`${result.company} — ${result.role}`, label));
    if (found) return found;
    const made = {...splitJob(label), email: null, outcome: null, assessment: null, update: null, ...make};
    results.push(made);
    return made;
  };
  for (const outcome of report.outcomes || []) {
    const result = claim(`${outcome.company} — ${outcome.role}`);
    if (!result.outcome) result.outcome = outcome;
  }
  for (const review of report.assessments || []) claim(review.job).assessment = review;
  // One row per email, holding its own change: each recorded update goes to the email about the same job. An update no email
  // row claims (a Mac-kept run lists none, a calendar event has no email) stays on its own, so none is ever dropped.
  const left = [];
  for (const update of report.updates) {
    const result = results.find(r => !r.update && r.company && sameJob(`${r.company} — ${r.role}`, update.job));
    if (result) result.update = update; else left.push(update);
  }
  // An email about the very interview the card's "Upcoming interview" band describes: that band already says when, where,
  // the event and the source, so its row keeps only the job and the stage it moved to (owner, 6 Oct 2026).
  const meeting = report.interview;
  if (meeting) for (const result of results) result.covered = !!result.company && sameJob(`${result.company} — ${result.role}`, `${meeting.company} — ${meeting.title}`);
  const hidden = Math.max(0, (report.status?.emails ?? 0) - report.emails.length);
  return {results, updates: left, hidden};
}

// The strip's numbers, counted from what the card lists so they never disagree (owner, 6 Oct 2026: "2 emails reviewed, 2 updates"
// over one email row and one change). Emails the check set aside (not about your applications) are said in the strip, not
// in small print under the rows: "2 new emails · 1 relevant". The engine counts a rejection's AI review as an update too;
// the card shows it on the email, so "updates" is What changed's rows. A run kept on this Mac has no email rows: its
// own count stays, with no claim about which were relevant. -> [{value, label}], or [] when there is nothing to count.
// Both the strip and empty-card summary use data counts, never translated label matching.
const recordedUpdates = report => report.updates.length ? report.updates.filter(update => !update.question).length : report.status.updates || 0;
export function mailCounts(report) {
  const listed = report.emails.length;
  const seen = report.status.emails ?? listed;
  // A "which job?" moved nothing: it is a question, not a change.
  const changes = recordedUpdates(report);
  if (!seen && !changes) return [];
  const updates = {value: changes, label: t('helperTail.updateLabel', {count: changes})};
  if (listed && seen > listed) return [{value: seen, label: t('helperTail.newEmailLabel', {count: seen})}, {value: listed, label: t('helperTail.relevant')}, updates];
  return [{value: seen, label: t('helperTail.emailLabel', {count: seen})}, updates];
}

// The one line a check with no email cards shows under its strip. It uses the strip's own update count (mailCounts), so the card never says
// "No application records changed" beside "3 updates recorded" (issue #343: a run kept on this Mac has a count but no rows).
export function mailNoCards(report) {
  const recorded = recordedUpdates(report);
  return recorded
    ? t('helperTail.unlistedUpdates', {count: recorded})
    : t('helperTail.noRecordsChanged');
}

// A next step with a clause in it reads as two paragraphs ("…salary expectations, with a further call planned to
// discuss …"): the pipeline's own punctuation decides the breaks, no word is added or dropped.
const paragraphs = text => String(text).split(/,\s+(?=with\b)/i)
  .flatMap(part => part.split(/(?<=\.)\s+(?=[A-Z])/))
  .map((part, i) => {
    const sentence = i ? part.charAt(0).toUpperCase() + part.slice(1) : part;
    return /[.!?]$/.test(sentence) ? sentence : `${sentence}.`;  // a comma became a break: finish the sentence
  })
  .filter(Boolean);

// What one recorded update changed on a job, from the run's own words: "Stage Applied → Confirmation received;
// Confirmation email set" -> [{from: 'Stage Applied', to: 'Confirmation received'}, {flag: 'Confirmation email set'}].
// A movement reads as a label and where it went; anything else ("Confirmation email set") is a flag on its own.
export function mailChanges(changes) {
  return String(changes || '').split(';').map(part => part.trim()).filter(Boolean).map(part => {
    const move = /^(.+?)\s*→\s*(.+)$/.exec(part);
    return move ? {from: move[1].trim(), to: move[2].trim()} : {flag: part};
  });
}

// The two lines a Gmail check's run page adds about the emails themselves: the update it recorded on a job
// ("📬 Application received · Canonical — SRE · Stage Applied → Confirmation received"), and one line per email read
// ("Thank you for applying … · us.greenhouse-mail.io · 01 Oct 03:45 — [recorded] · Canonical — SRE · changed …").
// src/notion/cron_runs.py writes both; the card draws them as rows, not as loose text.
const EMAIL_ACTION = /—\s*\[([^\]]+)\]\s*/;
// "· changed Stage Applied → Confirmation received" or "· nothing to record": where the email's tail stops being the
// job it is about. Matched from the tail's end (greedy), so "Canonical · nothing to record" keeps its job.
const EMAIL_TAIL = /\s*·\s*(?:changed\s+(.*)|((?:nothing|already known)\b.*))$/;
const EMAIL_HEAD = /^(.*?)\s+—\s+/;
// "📬 Application received · Canonical — Site Reliability Engineer · Stage Applied → Confirmation received":
// the summary ("Application received"), the job, then what moved. The job's own name has a "—" in it, so the change
// is found by what a change looks like (an arrow, or one of the fields an email can move), not by counting "·"s.
const UPDATED = /^([^·]+?)\s*·\s*(.*)$/;
const WHEN_PART = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)\s+\d{1,2}\s+\w{3}\b/;
const CHANGE = /→|^(?:Stage|Next interview|Confirmation email|Feedback status)\b/;
function parseUpdated(line) {
  const parsed = parseUpdate(line);
  // "Interview · <calendar title> — which job? Add details": not sure which job, so it asked you and moved nothing.
  const ask = /^(.*?)\s+—\s+which job\?/.exec(parsed.job);
  return ask ? {...parsed, job: ask[1].trim(), question: true} : parsed;
}
function parseUpdate(line) {
  const [, summary, rest] = UPDATED.exec(line.replace(DID, '').trim()) || [];
  if (!summary || rest === undefined) return {summary: '', job: (summary || '').trim(), changes: ''};
  const parts = rest.split(/\s*·\s*/);
  const at = parts.findIndex(part => CHANGE.test(part));
  const named = at < 0 ? parts : parts.slice(0, at);
  // "Tue 06 Oct 08:30" after the job is when, not part of its name ("Mapped to Huxley — SRE · Tue 06 Oct 08:30").
  const job = named.filter(part => !WHEN_PART.test(part)).join(' · ').trim();
  const when = named.find(part => WHEN_PART.test(part)) || '';
  return {summary: summary.trim(), job, ...(when ? {when} : {}), changes: at < 0 ? '' : parts.slice(at).join(' · ').trim()};
}
// Any leading emoji (❌ Rejected, 📬 Application received, ❓ … which job?, …) or a "[recorded]" tag: a fixed list of
// emojis once missed ❌ and the rejection never reached "What changed" (5 Oct 2026).
const DID = /^\p{Extended_Pictographic}\uFE0F?|\[\w[\w ]*\]/u;

export function parseMailLines(fromRow = []) {
  const record = {updates: [], emails: [], assessments: []};
  for (const raw of fromRow.slice(1)) {
    const line = String(raw || '').trim();
    const action = EMAIL_ACTION.exec(line);
    if (action) {  // one email read: head — [action] · by · changed what
      if (action[1].trim() === 'not about your applications') continue;  // noise, not a finding (older runs listed these)
      const [, head] = EMAIL_HEAD.exec(line) || [];
      const tail = line.slice(action.index + action[0].length);
      const changed = EMAIL_TAIL.exec(tail);
      const by = (changed ? tail.slice(0, changed.index) : tail).split(/\s*·\s*/).filter(Boolean);
      // "subject · sender · time": read from the right, since a subject may hold " · " itself (the sender is a name or a domain,
      // the time comes last); cut at the first one, it no longer matched its Focus question and drew it as answered.
      const parts = (head || '').split(/\s+·\s+/);
      const time = parts.length > 2 ? parts.pop() : '';
      const sender = parts.length > 1 ? parts.pop() : '';
      const subject = parts.join(' · ');
      record.emails.push({subject, sender, time, action: action[1].trim(), by: by[0] || '', changes: (changed?.[1] || changed?.[2] || '')});
      continue;
    }
    const review = assessment(line);   // "🛠 Why rejected · …": the AI's reading of a rejection, not a change
    if (review) { record.assessments.push(review); continue; }
    if (DID.test(line)) record.updates.push(parseUpdated(line));
  }
  return record;
}

// fromRow: the run's own report lines, read from its Notion row (lib/run-history.js). A check that sent nothing to
// Telegram has no message, and then these are the only account of what it did: the update it recorded, with what it
// changed ("📬 … · Stage Applied → Confirmation received"). Its first line is the summary the status already shows,
// and the run's other report lines (the "Stages" cost line, warnings) are not about the emails.
// The reminder's own lines: its title (since 19 Dec 2026 with the time: "prepTitle:Tomorrow 08:30"), the job under it and,
// in the older layout, "Tomorrow · 08:30" on a line of its own. -> what the parser reads next, or '' when the line is none of them.
// "Huxley · Principal SRE · Interview" heads the reminder only under "🗓 Interview tomorrow"; anywhere else it is an
// update the check recorded (a new interview, with its date, event and source under it), not the reminder.
function readPrep(line, reading, report) {
  const title = PREP_TITLE.exec(line);
  if (title) return title[2] ? `prepTitle:${title[1][0].toUpperCase()}${title[1].slice(1).toLowerCase()} ${title[2]}` : 'prepTitle';
  const when = reading.startsWith('prepTitle:') ? reading.slice(10) : '';
  const job = reading.startsWith('prepTitle') && !report.interview && (PREP_HEAD.exec(line) || (when && PREP_JOB.exec(line)));
  if (job) {
    report.interview = {when, company: job[1], title: job[2], summary: '', where: job[3] || '', people: []};
    return when ? 'meeting' : 'prep';
  }
  const at = reading === 'prep' && report.interview && !report.interview.when && PREP_WHEN.exec(line);
  if (!at) return '';
  report.interview.when = `${at[1]} ${at[2]}`;
  return 'meeting';
}

// A line under the meeting (the reminder's own lines): who joins, the call's link, the event, the place. -> whether it was one.
function readMeeting(line, interview) {
  if (!interview) return false;
  const call = JOIN.exec(line);
  // A place and a call: the place stays the where, the call's link goes beside it (the panel shows "where · summary"; review, 19 Dec 2026).
  if (call) { if (interview.where) interview.summary ||= call[1]; else interview.where = call[1]; return true; }
  const people = PEOPLE.exec(line);
  if (people) { interview.people = people[1].split(/\s*[,;]\s*/).map(name => name.trim()).filter(Boolean); return true; }
  if (!interview.summary) { interview.summary = line; return true; }
  if (!interview.where) { interview.where = line; return true; }
  return false;
}

// A line of the grouped updates card: a group's heading, one of its e-mails, or its next step. -> what the parser reads next,
// or '' when the line is none of them. The "which job?" group is skipped whole: each e-mail's own row asks it.
const ENDS_AT_BLANK = /^(?:outcome|asked|group:.*)$/;
function readGroupLine(line, reading, report) {
  const group = GROUP.exec(line);
  if (group) return GROUP_KIND[group[1]] ? `group:${GROUP_KIND[group[1]]}` : 'asked';
  if (reading === 'asked') return reading;
  if (!reading.startsWith('group:')) return '';
  if (/^Next step:/.test(line)) return reading;   // the group's own step (a transcript: send it for a review)
  const listed = groupItem(reading.slice(6), line);
  if (listed) report.outcomes.push(listed);
  return listed ? reading : '';
}

export function parseMailReport(message, result = '', fromRow = []) {
  const said = String(message || '').split('\n');
  const parsed = parseMailLines(fromRow);
  // A message is what the check told Telegram; the report lines are what it did. Both are drawn, so a check (or a
  // later reader of its page) shows the emails it found even when it sent nothing. Each line is remembered with where
  // it came from: the card draws the report lines as its own structured sections, never as loose text.
  const lines = [...(message ? said.map(text => [text, false]) : []),
                 ...fromRow.slice(1).map(text => [text, true]).filter(([line]) => DID.test(String(line)))]
    .map(([line, fromRow_]) => [line.trim(), fromRow_]);  // blank lines kept: they end a message block
  const counted = /\d+\s+new email\(s\)/i.test(String(result || ''));   // nothing to list still has its counts to say
  if (!lines.some(([line]) => line) && !parsed.emails.length && !counted) return null;
  const report = {status: mailStatus(result), interview: null, topics: [], nextSteps: [], consent: '', notes: [],
                  url: '', updates: parsed.updates, emails: parsed.emails, outcomes: [], assessments: parsed.assessments};
  let reading = '';  // what the last line put us inside: the meeting's own lines, its topics, or the next step
  for (const [line, fromRow_] of lines) {
    if (!line) { if (ENDS_AT_BLANK.test(reading)) reading = ''; continue; }
    const link = NOTION_LINK.exec(line);
    if (link) { report.url = link[1]; reading = ''; continue; }
    if (CONSENT.test(line)) { report.consent = line; reading = ''; continue; }
    const prepared = readPrep(line, reading, report);
    if (prepared) { reading = prepared; continue; }
    if (NEXT_HEAD.test(line)) { reading = 'nextHead'; continue; }
    if (reading === 'nextHead') { report.nextSteps.push(...paragraphs(line)); reading = 'next'; continue; }
    const at = SCHEDULED.exec(line);
    if (at) { report.interview = {when: at[1], company: at[2], title: at[3], summary: '', where: '', people: []}; reading = 'meeting'; continue; }
    if (WEAK.test(line)) { reading = 'topics'; continue; }
    const topic = TOPIC.exec(line);
    if (topic && reading === 'topics') { report.topics.push(topic[1]); continue; }
    const step = NEXT_STEP.exec(line);
    if (step) { report.nextSteps.push(...paragraphs(step[1])); reading = 'next'; continue; }
    if (reading === 'meeting' && readMeeting(line, report.interview)) continue;
    if (!fromRow_) {
      const review = assessment(line);
      if (review) { if (!report.assessments.some(seen => seen.job === review.job)) report.assessments.push(review); reading = ''; continue; }
      if (UPDATES_TITLE.test(line.replace(HEAD, ''))) { reading = ''; continue; }
      const grouped = readGroupLine(line, reading, report);
      if (grouped) { reading = grouped; continue; }
      const outcome = OUTCOME.exec(line);
      if (outcome && !HEAD.test(line)) {
        report.outcomes.push({company: outcome[1].trim(), role: outcome[2].trim(), kind: outcome[3].trim(), summary: '', details: []});
        reading = 'outcome';
        continue;
      }
      const current = reading === 'outcome' && report.outcomes.at(-1);
      if (current) { if (current.summary) current.details.push(line); else current.summary = line; continue; }
    }
    const head = HEAD.exec(line);
    report.notes.push({icon: head ? head[1] : '', text: head ? line.slice(head[0].length) : line, fromRow: fromRow_});
    reading = '';
  }
  // The "which job?" note repeats the question the email's row already asks: drop it.
  report.notes = report.notes.filter(note => !/which job\?.*Answer in Jobadabra/.test(note.text));
  const empty = !report.interview && !report.topics.length && !report.nextSteps.length && !report.consent && !report.notes.length
    && !report.outcomes.length && !report.assessments.length;
  return empty && !report.status.sentence && !parsed.updates.length && !parsed.emails.length ? null : report;
}

// A "which job?" line a Gmail check wrote stays in its run for good, long after the owner answered it in Focus.
// Given the questions Focus still holds, a line whose company is no longer among them reads as answered; one that
// is still open is left as it was. `pending` is null while Focus has not loaded: then nothing is judged.
const ASKED = /^(?:.*?·\s*)?([^:·—]+?)(?:\s+—\s+which job\?|:.*which job\?)/u;
export function settleQuestion(text, pending) {
  const line = String(text || '');
  if (!pending || !/which job\?/.test(line)) return line;
  const company = (ASKED.exec(line.replace(HEAD, '')) || [])[1]?.trim();
  if (!company) return line;
  const open = pending.some(item => `${item.headline || ''} ${item.title || ''} ${item.detail || ''}`.toLowerCase().includes(company.toLowerCase()));
  return open ? line : t('helperTail.whichJobFocus', {text: company});
}
