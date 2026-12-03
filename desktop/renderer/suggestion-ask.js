// The Suggestions popup that asks for an e-mail address (owner, 3 Dec 2026: "It's too scattered. The input should be in a popup."): a row keeps its title, one line and buttons, and
// its button opens this dialog (#suggestion-ask-dialog, the shared save-dialog look) with the question, the field, its note and the confirm button. Guard: test/unit/renderer/suggestion-ask.test.js.
import {bindHostedOffer} from './hosted-suggestion.js';

const $ = id => document.getElementById(id);

/** Opens the popup. Invariant: nothing is sent until the popup's own button is pressed with a valid address; a success closes it, a refusal stays in it for a retry. Returns the send. */
export function openAsk({title, text = '', go, field, turnOn, onSuccess, draft = {}, words}) {
  const dialog = $('suggestion-ask-dialog'), body = $('suggestion-ask-body'), button = $('suggestion-ask-go');
  $('suggestion-ask-title').textContent = title;
  $('suggestion-ask-text').textContent = text;
  button.textContent = go;
  body.replaceChildren();
  if (!draft.busy) Object.assign(draft, {bad: false, note: ''});   // Why (Gitar, #4492): a reopened popup keeps the typed address, never the last refusal
  const send = bindHostedOffer({body, button, email: '', emailField: field, draft, words, turnOn, onSuccess: sentTo => { dialog.close(); return onSuccess(sentTo); }});
  button.onclick = send;
  // Why (Gitar, #4492): a send in flight cannot be taken back, so Cancel and Escape wait for its answer instead of hiding it.
  $('suggestion-ask-later').onclick = () => { if (!draft.busy) dialog.close(); };
  dialog.oncancel = event => { if (draft.busy) event.preventDefault(); };
  // Why: one field inside <form method="dialog"> makes Enter submit the form, which would close the popup unsent; Enter sends instead.
  const input = body.querySelector('input');
  input?.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); send(); } });
  dialog.showModal();
  input?.focus();
  return send;
}
