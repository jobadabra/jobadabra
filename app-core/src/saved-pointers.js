// The saved lines that answer questions of this form an earlier fill left empty: named beside the fields, so the AI reads them there and not somewhere in a long profile.
// Why (23 Dec 2026, owner's screen): "Have you worked in a SaaS company?" stayed empty although the CV said so; the look-up that found the line (desktop/lib/ask-sources.js) now hands it to the next fill instead of asking the person.
// Invariants: a pointer is our note, never a saved answer: it is in no text a quote is checked against, and only lines saved now are named; every floor of the fill still holds.
// Guard: app-core/test/saved-pointers.test.js.
import { savedLines } from './declared-facts.js';

/** The block for the form's message, '' when nothing is known. `env.savedLinesFor(labels, lines)` -> [{question, lines}], from the app. Never throws. */
export async function pointersBlock(env, fields, texts) {
  if (!env.savedLinesFor) return '';
  const saved = savedLines(texts), labels = fields.map((f) => f.label).filter(Boolean);
  const found = await Promise.resolve().then(() => env.savedLinesFor(labels, saved)).catch(() => []);
  const real = (Array.isArray(found) ? found : []).map((each) => ({ question: each.question, saved_lines: (each.lines || []).filter((line) => saved.includes(line)) })).filter((each) => labels.includes(each.question) && each.saved_lines.length);
  return real.length ? `<saved_lines_for_these_questions>\nAn earlier form left these questions empty although the applicant saved these lines. Read them for this job by the same rules; quote the saved line, never this note.\n${JSON.stringify(real)}\n</saved_lines_for_these_questions>` : '';
}
