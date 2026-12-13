// The floating box with a fill's current step, for a page whose panel cannot show it (background.js progress, messages-learning.js).
import {displayStepText} from './display-cache.js';

/** The floating step box: drawn, updated, or (with no text) removed. Only for pages whose panel can't show the step. Takes the tab id and the step's text. */
export function stepBox(tabId, message) {
  return chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', args: [displayStepText(message)], func: message => {
    let box = document.getElementById('jobadabra-progress');
    // The panel (review.js) shows the step itself: never a second copy of it in the corner.
    if (!message || document.getElementById('jobadabra-review-host')) { box?.remove(); return; }
    if (!box) {
      box = Object.assign(document.createElement('div'), {id: 'jobadabra-progress'});
      box.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;max-width:320px;background:#132439;color:#fff;' +
        'border-radius:10px;padding:12px 14px;font:13px/1.45 system-ui,sans-serif;box-shadow:0 6px 24px #0008;display:flex;gap:10px';
      const spin = document.createElement('span');
      spin.style.cssText = 'flex:none;width:14px;height:14px;margin-top:2px;border-radius:50%;border:2px solid #3b5170;border-top-color:#ffb224';
      spin.animate([{transform: 'rotate(0)'}, {transform: 'rotate(360deg)'}], {duration: 800, iterations: Infinity});
      box.append(spin, document.createElement('span'));
      document.documentElement.append(box);
    }
    box.lastChild.textContent = `Jobadabra: ${message}`;
  }}).catch(() => {});
}
