// The words and states of the one Always on choice card (owner, 4 Nov 2026: "The user should choose between these 2 options. Either going with our servers, either going with his own, which is his Notion + his Github + his API AI Key"). Pure: renderer/pages/always-on-choice.js draws it.
// Two ways, one running at a time; "ours" is not pickable until the site says it is open (the hosted runner is not live yet), unless it is what runs now (#3158). Guard: test/unit/renderer/always-on-choice-words.test.js.
import '../i18n/screens.js';
import '../i18n/screens-helpers.js';
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
export const NAME = t('helperMore.alwaysOn');
export const LEAD = t('helperMore.alwaysLead');

/** -> 'ours' | 'own' | 'both' | null: what is running now (our servers, the person's own GitHub repo, or, by mistake, both). */
export const running = ({hostedOn = false, cloudRepo = ''} = {}) => (hostedOn && cloudRepo ? 'both' : hostedOn ? 'ours' : cloudRepo ? 'own' : null);

/** `running` from the window's shared state: the one answer the choice card and Run mode give. */
export const runningNow = ({hosted, state} = {}) => running({hostedOn: !!hosted?.on, cloudRepo: state?.settings?.cloud?.repo || ''});
/** After an import, until our site answered whether it runs (lib/hosted-search.js askAfterImport): neither On nor Off is said, unless the person's own GitHub runs it. */
export const unknown = ({hosted, state} = {}) => !!hosted?.unsure && !state?.settings?.cloud?.repo;

/**
 * What a press on Run mode does, `wants` being 'cloud' (Always on) or 'local' (While app is open): '' = already so, 'ours' = open our servers' card, 'off' = turn GitHub off here.
 * Why (13 Dec 2026): "Always on" opened the GitHub card, chosen before our servers existed. Turning our servers off also deletes what they hold, so that stays the card's own button.
 */
export const runModePress = (wants, now) => ((wants === 'cloud') === !!now ? '' : now === 'own' ? 'off' : 'ours');

/** -> the way the card shows first: the running one (the own way when both run, it has the way to turn it off), else ours when it can run, else the person's own. */
export const startWay = ({now, open, store = ''}) => (now === 'both' ? 'own' : now || (open || store === 'server' ? 'ours' : 'own'));

/** -> whether the "our servers" choice can be picked: our servers take a schedule (`open`) and this install has the in-house key (`canRun`) or can get it by itself (`canGetKey`: picking the card fetches it), or they are what runs now (then it must stay reachable: it is where Always on is turned off). */
export const oursPickable = ({open, canRun = true, canGetKey = false, now = null}) => now === 'ours' || now === 'both' || (open && (canRun || canGetKey));

/** -> the two choice cards (components.js choiceCards). `open`: whether our servers can take a schedule yet; `canRun`: whether this install holds the in-house key they need; `canGetKey`: whether picking the card can fetch it (neither only when the site is switched off for this run); `now`: what runs now.
 * Why (#3158, 5 Nov 2026): the running way is always pickable; with hosted Always on running and the site closed, picking "your own accounts" hid the server card and the way back to turn it off. */
export const choices = ({open, canRun = true, canGetKey = false, now = null, store = ''}) => {
  const pickable = oursPickable({open, canRun, canGetKey, now}), oursRuns = now === 'ours' || now === 'both';
  return [
    {id: 'ours', icon: 'cloud', title: t('helperMore.onOurServers'), badge: [t('helperMore.easiest'), 'good'], disabled: !pickable, note: oursRuns ? '' : !open ? t('helperMore.notOpenYet') : canRun || canGetKey ? '' : t('helperMore.needsFreePro'),
      text: t('helperMore.oursMorning')},
    {id: 'own', icon: 'github', title: t('helperMore.onOwnAccounts'), badge: [t('helperMore.advanced'), 'info'], disabled: false,
      text: t('helperMore.ownAccountsText')}, // about Notion
  ].filter(way => way.id !== 'own' || store !== 'server' || now === 'own' || now === 'both');   // the own way reads Notion: not offered once the data is on our servers
};

const LINES = {both: 'dataBoth', own: 'dataOwn'};
// The line key for what searches now.
const searching = (now, paused, here) => (now !== 'ours' ? LINES[now] || 'dataOff' : paused ? 'dataPaused' : here ? 'dataOursHere' : 'dataOursNotion');   // about Notion: chosen by the store

// The row at the top of the card: where jobs and applications are kept and what searches. -> {badge, line}. `store`: settings.store, the store really in use, never read from whether Always on is on.
// Why (owner, 1 Jan 2027): "It shows that I'm using our servers... but behind the scenes I'm relying on Notion", "let's make it clear the data source".
export function dataRow({store, now = null, paused = false, unsure = false} = {}) {
  if (store === 'server') return {badge: t('pagesServerCopy.title'), line: ''};   // after the move of the data (lib/server-move.js): one place, whatever searches
  const here = store === 'sqlite';
  return {badge: t(here ? 'helperMore.dataHere' : 'helperMore.dataNotion'), line: unsure ? '' : t(`helperMore.${searching(now, paused, here)}`)};   // about Notion: chosen by the store
}

/** -> the ways that carry the tick: only what runs. A card that is only opened is never ticked (owner, 1 Jan 2027: looking and running looked the same). */
export const ticked = now => (now === 'both' ? ['ours', 'own'] : now ? [now] : []);

/** -> [text, tone] for the card's status pill. */
export const pill = (now, paused = false) => (paused && now === 'ours' ? [t('helperMore.hostedPausedPill'), 'warn'] : now === 'both' ? [t('helperMore.onTwice'), 'warn'] : now === 'ours' ? [t('helperMore.onOurs'), 'good'] : now === 'own' ? [t('helperMore.onOwn'), 'good'] : [t('helperMore.off'), 'neutral']);

const NAMES = {ours: t('helperMore.ourServers'), own: t('helperMore.yourAccounts')};
/** -> whether the person's own way is closed to setup: our servers run it, and it is turned off there first (the owner, 1 Jan 2027). */
export const ownBlocked = ({now, picked}) => now === 'ours' && picked === 'own';

/** -> one line when the picked way is not the running one (nothing turns off by itself), or when both run, else ''. */
export const notice = ({now, picked}) => (now === 'both' ? t('helperMore.bothAlways') : ownBlocked({now, picked}) ? t('helperMore.oursRunsNow') : now && picked && now !== picked
  ? t('helperMore.alwaysRunning', {where: NAMES[now]}) : '');

/** -> [label, words] of Overview's Automation card for where Always on runs, as the Automation page says it; the GitHub line only for a person on GitHub. */
export function overviewRun(shared) {
  const repo = shared.state?.settings?.cloud?.repo, now = runningNow(shared);
  if (repo && now !== 'both') return [t('screenStaticProfile.text233'), t('pagesShortSettings.m336', {repo})];
  return [NAME, unknown(shared) ? '—' : now ? pill(now, shared.hosted?.schedule?.state === 'paused')[0] : t('pagesSetup.offOpen')];
}
