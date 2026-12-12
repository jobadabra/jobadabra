// The first-launch tour's sample job: the real drawer's own parts (header, tab strip, Documents tab) drawn once into the drawer's place for the "Open a job" stop, then taken away.
// Why (owner, 12 Dec 2026: "there should be no job... we can add a sample/demo/empty/blank job just to demonstrate"): it is a drawing, never a job. It is not in shared.allJobs,
// no store or engine is asked, and `inert` keeps every button in it (Tailor CV too) from being pressed, so nothing can save, count, score or send it. Guard: test/unit/renderer/tour-sample.test.js.
import '../../i18n/screens-helpers.js';
import {t} from '../../i18n/index.js';
import {el, pill} from '../components.js';
import {TABS} from '../job-page-view.js';
import {documentsTab} from '../job-drawer/tab-documents.js';
import {drawerHeader} from '../job-drawer/header.js';
import {tabStrip} from '../job-drawer/tabs.js';

const none = () => {};
/** Draws the sample into the drawer `layer` and `panel` and shows it. -> the function that takes it away again (safe to call twice). */
export function showSample(layer, panel) {
  const job = Object.freeze({title: t('helperGuide.sampleJob'), company: t('helperGuide.sampleCompany'), fit: 82, code: 'sample'});
  const head = drawerHeader(job, null, {at: null, back: null, expanded: false, on: {prev: none, next: none, interviews: none, prepare: none, expand: none, close: none}});
  head.querySelector('h2').append(' ', pill(t('helperGuide.sampleTag'), 'info'));
  const body = el('div', 'jd-body');
  body.append(...documentsTab({job, parts: {kit: {letter: t('helperGuide.sampleLetter')}}}, none));
  panel.replaceChildren(head, tabStrip(TABS, 'documents', none), body);
  panel.inert = true;
  layer.hidden = false;
  return () => {
    if (!panel.inert) return;
    panel.inert = false;
    panel.replaceChildren();
    layer.hidden = true;
  };
}
