// Settings → Data & backup → Automatic backup: whether a backup outlives this computer's disk, and the way to another folder (owner, 30 Dec 2026: "I approve" to the design after a lost Mac).
// Why: without iCloud Drive or OneDrive the weekly backup went to Documents on the same disk, under a green "On". The facts come from lib/backup.js placed(). Guard: test/unit/renderer/backup-place.test.js.
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';
import {icon} from './icons.js';

/** Draws the card's pill and what is under its facts. `status`: backupStatus' answer; `choose(usual)`: asks for a folder, or goes back to the usual one. */
export function drawBackupPlace({pill, box}, {safe, chosen, missing, place}, choose) {
  const words = key => t(`pagesBackupPlace.${key}`, {place});
  pill.textContent = safe && !missing ? t('screenCommon.on') : words(missing ? 'missingPill' : 'herePill');
  pill.className = `ui-pill ${safe && !missing ? 'tone-good' : 'tone-warn'}`;
  const press = (className, key, usual) => {
    const button = Object.assign(el('button', className, words(key)), {type: 'button'});
    button.addEventListener('click', () => choose(usual));
    return button;
  };
  const actions = el('div', 'alert-actions');
  actions.append(press(safe ? 'arrow-link' : 'primary', 'choose', false));
  if (chosen || missing) actions.append(press('link', 'usual', true));
  if (safe && !missing) { box.replaceChildren(actions); return; }
  const text = el('div');
  text.append(el('b', '', words(missing ? 'missingTitle' : 'hereTitle')), el('p', '', words(missing ? 'missingText' : 'hereText')));
  if (missing && !safe) text.append(el('p', '', words('hereTitle')));
  text.append(actions);
  const note = el('div', 'alert tone-warn');
  note.append(icon('alert'), text);
  box.replaceChildren(note);
}
