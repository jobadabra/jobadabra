// The facts our servers need to prepare an application while this computer is off (the server store's "prepare_inputs"), built from the same readers the Mac's own steps use.
// Nothing here uploads or keeps them, and no API key is in them. Spec: docs/superpowers/specs/2026-12-30-server-prepares-design.md.
import {engineBundle} from './about-you.js';
import {chosen, keysOf} from './ai/index.js';
import {applyOf} from '../renderer/apply-settings-model.js';
import {workTable} from './base-facts.js';
import {configForPrompt} from './config-text.js';
import * as contactDetails from './contact.js';
import * as cvlib from './cv.js';
import {fillSettingsOf} from './fill-settings.js';
import * as letterStyle from './letter-style.js';
import {tailorFacts} from './tailor-facts.js';

export const VERSION = 1;

/**
 * -> the inputs, or null when there is no CV to work from: none imported, or cv.json was read from another PDF than today's (the Mac reads it again at its next Tailor;
 * building inputs never spends on AI). Throws when the Profile or the contact details cannot be read: a server told less would prepare something else.
 */
export async function prepareInputs(storage, {now = new Date()} = {}) {
  const main = cvlib.baseCv(storage), cvHash = cvlib.pdfHash(storage);
  if (!main || !cvHash || !cvlib.readFromThisPdf(storage)) return null;
  const forStore = {forStore: true};   // an answer not judged by today's list of sensitive details stays here (lib/question-verdicts.js sensitiveForStore)
  const {base, known, about} = await tailorFacts(storage, main, forStore);
  const table = await workTable(storage), settings = storage.settings(), {clickDropdowns, acceptConsents} = fillSettingsOf(settings);
  return {
    version: VERSION, madeAt: now.toISOString(), cvHash, cv: main, cvBase: base, known,
    about: {kit: engineBundle(storage, 'kit'), cv_tailor: about, letter: await cvlib.aboutFor(storage, 'letter', forStore)},
    contact: await contactDetails.read(storage), letterStyle: await letterStyle.read(storage),
    work: table ? JSON.stringify(table) : '', search: configForPrompt(storage, 'search.json'),
    ai: {kind: chosen(settings, keysOf(storage))},
    acceptConsents, clickDropdowns, allowIneligible: applyOf(settings).allowIneligible === true,
  };
}
