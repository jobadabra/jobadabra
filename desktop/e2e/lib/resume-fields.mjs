// The CV fields of the refused-CV test (integration/extension/refused-file-never-sent.test.mjs): each is a made-up page's answer to the file it was given, two that take it and the ways pages refuse it.
// Served by the submitter form of lib/forms.mjs at `?resume=<name>`. Only starred, never `required`: the browser itself would hold back an emptied required field and hide what the app does.
// Job: report health

const TOO_LARGE = 'The file is too large. Maximum size: 2 MB.';
const field = (react, {accept = '', style = ''} = {}) => `<div class="field"><label for="resume">Resume/CV *</label><input id="resume" name="resume" type="file"${accept ? ` accept="${accept}"` : ''}${style ? ` style="${style}"` : ''}><p id="beside"></p></div>
<script>document.getElementById('resume').addEventListener('change', event => { const input = event.target, beside = document.getElementById('beside'), name = input.files[0]?.name; if (!name) return; ${react} });</script>`;

/** name -> {html, sends: whether the application may go out, fileState: what a true reader says of the words beside the field, when they carry no mark of an error}. */
export const RESUME_FIELDS = {
  kept: {sends: true, html: field('')},
  chip: {sends: true, html: field('input.value = ""; beside.innerHTML = `<span>${name}</span> <span>3.2 MB</span> <button type="button">Remove</button>`;', {style: 'display:none'})},
  'chip-with-words': {sends: true, fileState: 'accepted', html: field('input.value = ""; beside.innerHTML = `<span>${name}</span> <span>Upload complete</span>`;')},
  'emptied-silently': {sends: false, html: field('input.value = "";')},
  'emptied-error-names-file': {sends: false, html: field('input.value = ""; beside.setAttribute("role", "alert"); beside.textContent = `${name} is larger than 2 MB.`;')},
  'failed-upload-line': {sends: false, fileState: 'too_large', html: field(`input.value = ""; beside.innerHTML = \`<span>\${name}</span> <span>${TOO_LARGE}</span>\`;`)},
  'kept-error-beside': {sends: false, fileState: 'too_large', html: field(`beside.textContent = '${TOO_LARGE}';`)},
  'kept-marked-invalid': {sends: false, html: field(`input.setAttribute('aria-invalid', 'true'); beside.textContent = '${TOO_LARGE}';`)},
  'wrong-type': {sends: false, html: field('', {accept: '.doc,.docx'})},
};
