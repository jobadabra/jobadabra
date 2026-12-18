// Which salary fact of Your details is for a job's market ("Salary expectation, UK" for a job in London), decided by Claude from the place and the facts'
// labels alone, once per place and label set and kept (salary-market-places.json). Claude never sees an amount. Why (19 Dec 2026, owner's 0.9.71 retest A11):
// a London job got an empty salary control while "Salary expectation, United Kingdom" was saved, because renderer/salary-market.js matched words only;
// which market holds a place is a judgment (CLAUDE.md: AI decides, code validates), in any language and any spelling of the market.
// Guarded by test/unit/main/salary-markets.test.js.
import {inFlight} from './in-flight.js';

export const MODEL = 'claude-haiku-5-5';
export const FILE = 'salary-market-places.json';
const clean = text => String(text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
const keyOf = (place, labels) => [clean(place).toLowerCase(), ...labels.map(label => label.toLowerCase()).sort()].join('\n');

const INSTRUCTIONS = `A job is in the place given. Each label names a salary expectation for one market: a country, a region or a city, in any language or short form.
Return the label whose market contains the job's place, or "none" when no label's market contains it, or when it is unclear which one does.
A label that names no market (only "Salary expectation") is never the answer.`;
const schemaFor = labels => ({type: 'object', additionalProperties: false, required: ['label'], properties: {label: {type: 'string', enum: [...labels, 'none']}}});

const once = inFlight();
const readKept = storage => { try { return JSON.parse(storage.readText(FILE) || '{}') || {}; } catch { return {}; } };

/**
 * The label of the salary fact whose market holds the job's place, '' for none.
 * storage: readText/writeText; place: the job's location as listed; labels: the salary facts' labels; client: the AI (null: kept answers only).
 * The same question asked twice at once (two redraws) makes one call.
 */
export function marketFor(storage, place, labels, options = {}) {
  const asked = [...new Set((labels || []).map(clean).filter(Boolean))].slice(0, 20);
  if (!clean(place) || !asked.length) return Promise.resolve('');
  return once(keyOf(place, asked), () => marketForNow(storage, place, asked, options)).then(() => marketForNow(storage, place, asked, {...options, client: null}));
}
async function marketForNow(storage, place, labels, {client, log = () => {}} = {}) {
  const kept = readKept(storage), key = keyOf(place, labels);
  if (!(key in kept) && client) {
    try {
      const response = await client.messages.create({model: MODEL, max_tokens: 1000, system: INSTRUCTIONS,
        messages: [{role: 'user', content: JSON.stringify({place: clean(place), labels})}], output_config: {format: {type: 'json_schema', schema: schemaFor(labels)}}});
      if (response.stop_reason === 'max_tokens') throw new Error('answer cut short');
      const label = JSON.parse(response.content?.find(block => block.type === 'text')?.text || '{}').label;
      kept[key] = labels.includes(label) ? label : '';   // anything not one of the labels is no market
      storage.writeText(FILE, JSON.stringify(kept));
      log('profile', `salary market for a job's place: ${kept[key] ? 'found' : 'none'}`, {labels: labels.length});
    } catch (error) { log('profile', `salary market not read: ${String(error?.message || error).slice(0, 160)}`, {labels: labels.length}); }
  }
  return kept[key] || '';
}
