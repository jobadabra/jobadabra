// What a job's CV is tailored from, read on this computer: the Mac's Tailor and the inputs our servers get (lib/prepare-inputs.js) read it here, so the two cannot differ.
import * as cvlib from './cv.js';
import * as experience from './experience.js';
import * as strategy from './strategy.js';

/** main: the main CV. -> {base: it with the experience bank's extra bullets (same jobs and dates), known: the facts a claim may rest on, about: the About you bundle}. options: aboutYou's ({forStore: true} for what leaves this computer). */
export async function tailorFacts(storage, main, options = {}) {
  const base = experience.withExtras(storage, main);
  const {profile} = await strategy.profileTexts(storage);
  const about = await cvlib.aboutFor(storage, 'cv_tailor', options);
  return {base, known: `${profile} ${experience.knownText(storage, main)}`, about};
}
