// Settings → Help the pool grow (opt-in; lib/pool-share.js): the switch and, on request, exactly what would be sent.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {$} from './core.js';
import {bindSwitch} from '../setting-save.js';

async function show() {
  const {text} = await window.pilot.poolShareShown().catch(() => ({text: t('pagesMisc.sentUnknown')}));
  $('pool-share-text').textContent = text;
}

export async function init() {
  const {on} = await window.pilot.poolShareGet().catch(() => ({on: true}));
  $('pool-share-on').checked = on;
  bindSwitch($('pool-share-on'), on => window.pilot.poolShareSet(on), {target: {card: 'pool'}});
  document.querySelector('.pool-share-shown').addEventListener('toggle', event => { if (event.target.open) show(); });
}
