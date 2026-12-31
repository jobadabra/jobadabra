// After Dismiss: a one-tap "why?" (optional, gone in 15 seconds). The reason is one of a fixed list and is counted with the job's score band only
// (site /intelligence), so the scorer and the filters can learn why jobs get turned down. Never the job, its title or its company.
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {REASONS, scoreBucket} from '../intel.js';
import {closeToast, goesByItself} from '../own-popup.js';
import {toastsBox} from '../toast-place.js';

export function askWhy(job) {
  const toast = Object.assign(document.createElement('div'), {className: 'toast why-toast'});
  toast.append(Object.assign(document.createElement('b'), {textContent: t('pagesProfile.dismissWhy')}));
  const chips = Object.assign(document.createElement('div'), {className: 'why-chips'});
  for (const reason of REASONS) {
    const button = Object.assign(document.createElement('button'), {type: 'button', className: 'why-chip', textContent: reason.label});
    button.addEventListener('click', event => {
      event.stopPropagation();
      window.pilot.dismissReason({reason: reason.id, bucket: scoreBucket(job.fit)}).catch(() => {});
      toast.remove();
    });
    chips.append(button);
  }
  toast.append(chips, closeToast(toast));
  toast.addEventListener('click', () => toast.remove());
  toastsBox().append(toast);
  goesByItself(toast, 15000);
  return toast;
}
