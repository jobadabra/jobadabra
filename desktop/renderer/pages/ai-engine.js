// The AI engine chooser, one component for the setup wizard's AI step and Settings → Connections → AI: one big Free card first, then two small
// cards, Claude and OpenAI (with their marks), for people with their own account; the one picked opens that family's two cards (API key / its own CLI:
// Claude Code or Codex), the CLI's status block with Verify,
// the in-family plan-limit fallback and the note.
// The user picks; in the wizard the step's Continue commits the pick. In Settings a click switches only once that AI is proven (owner, 11 Dec 2026): a plan answers one
// test call, a key is saved and passes its test; then "Switched to <name> · Undo"; until then the AI in use stays and the card says why. Nothing left behind is deleted, so Undo is instant; leaving the AI settings while the AI cannot run asks first (owner, 8 Dec 2026, after the 17 Nov case: renderer/ai-switch-guard.js).
import '../../i18n/screens-pages.js';
import '../../i18n/ai-switch.js';
import {ENGINE, engineOfKey, isKeyEngine, isPlanEngine} from '../ai-engines.js';
import {aiProblem, askAiGuard} from '../ai-switch-guard.js';
import {NO_PLACE} from '../targets.js';
import {t} from '../../i18n/index.js';
import {refreshClaudeHelp} from '../claude-help.js';
import {choiceCards, el, pill} from '../components.js';
import {outOfCredit, API_OF, CLI_OF, FAMILY_CARDS, TEXT, afterClick, builtInText, chosen, INSTALL_STATES, cliStatus, consentStep, defaultMethod, familyOf, fallbackOn, ownKeys, runOutcome, selection, showFallback, statusLines} from '../ai-engine-view.js';
import {applyAiNames} from '../ai-name.js';
import {FAMILY, consent, guide, whileTrying} from '../ai-plan-guide.js';
import {clock, planCard, progressCard} from '../ai-plan-card.js';
import {shared} from './shared.js';
import {bindSwitch} from '../setting-save.js';

const hasKey = () => !!ownKeys(shared.state).ANTHROPIC_API_KEY;
const hasKeyOf = id => !!ownKeys(shared.state)[ENGINE[id].key];   // the person's own key for this engine
const COMPANY_LOGO = {claude: 'anthropic', openai: 'openai', google: 'gemini', openrouter: 'openrouter'};   // the companies' own marks (renderer/assets/ai/)
const iconOf = id => (isKeyEngine(id) ? 'key' : 'terminal');
const WIZARD_KEY = {api: '#anthropic-key', openai: '#openai-key', gemini: '#gemini-key', openrouter: '#openrouter-key'};   // the setup's key boxes (index.html)
export const RECHECK_MS = 3000;   // how often a missing CLI is looked for again while its chooser is on screen
// The family's own CLI, in words and through its IPC (Claude Code / Codex / Antigravity); OpenRouter has none.
const CLI = {claude: {name: 'Claude Code CLI', short: 'Claude Code', status: () => window.pilot.claudeCodeStatus(), verify: () => window.pilot.verifyClaudeCode()},
  openai: {name: 'Codex CLI', short: 'Codex', status: () => window.pilot.codexStatus(), verify: () => window.pilot.verifyCodex()},
  google: {name: 'Antigravity CLI', short: 'Antigravity', status: () => window.pilot.antigravityStatus(), verify: () => window.pilot.verifyAntigravity()}};

// mountEngine(box, {context: 'wizard' | 'settings', onChange(picked)}) -> {picked(), refresh()}
export function mountEngine(box, {context = 'settings', onChange = () => {}} = {}) {
  const inUse = () => chosen(shared.state?.settings, hasKey(), 'settings');   // the AI that runs now (Settings' view of it)
  let picked = chosen(shared.state?.settings, hasKey(), context), busy = false, problem = '', copied = false;
  let confirming = '';   // the Install the person pressed ('install' | 'install-git'), waiting on its permission card (owner, 3 Dec 2026: nothing runs before their yes)
  let running = null, manual = false;   // running: the person's own Install / Sign in {what, family, since, seconds}; manual: an install did not finish, so its numbered steps are shown
  let family = picked && picked !== 'free' ? familyOf(picked) : null;   // null: no family open (Free picked, or nothing yet)
  const statuses = {claude: null, openai: null, google: null};   // each family's CLI, found and verified separately
  let trying = null;   // Settings: the engine card clicked whose AI is not proven yet; its plan block or key box shows, the AI in use stays (owner, 11 Dec 2026)
  let saves = 0;   // Why (3 Dec 2026, PR #4467): a Settings refresh must not replace the person's pick while its IPC save still owns it.
  let lastInUse = inUse();   // a Settings refresh follows the AI in use only while the shown card is that one
  let toldStays = '';   // the card whose "not in use yet" was already said on the way out
  // Why (14 Dec 2026, a person on 0.9.55: "switched to Claude, pressed Find jobs and it still goes to Antigravity"): a clicked card is drawn selected before anything is saved,
  // so every card says which AI really runs, and leaving with another one open says it again.
  const familyInUse = () => (inUse() && inUse() !== 'free' ? familyOf(inUse()) : null);
  const notYet = () => trying || (family && family !== familyInUse() ? `family-${family}` : '');   // the card opened that runs nothing yet, or ''
  const badgeOf = id => {
    if (context !== 'settings') return null;   // the wizard saves its pick with Continue: nothing is in use before
    if ((id === inUse() || id === `family-${familyInUse()}`) && outOfCredit(shared.state, inUse())) return [t('aiSwitch.outOfCredit'), 'warn'];
    if (id === inUse() || id === `family-${familyInUse()}`) return [t('aiSwitch.inUse'), 'good'];
    return id === notYet() || (trying && id === `family-${familyOf(trying)}`) ? [t('aiSwitch.notYet'), 'warn'] : null;
  };
  const staysLine = () => (context === 'settings' && !trying && notYet() ? [el('p', 'muted small engine-not-yet', t('aiSwitch.stays', {name: stays()}))] : []);   // a company opened, nothing tried yet
  // A company's click in Settings: its AI in use is shown again; a company with one way in, or whose plan program already works, goes on to that one (owner, 14 Dec 2026:
  // "Yes, switch directly"; replaces his 16 Oct "only opens its two cards" for those); any other only opens its cards.
  const openedCompany = id => {
    if (familyInUse() === id) { picked = inUse(); render(); }
    else if (FAMILY_CARDS[id].length === 1) pick(FAMILY_CARDS[id][0]);
    else if (cliStatus(statusOf(), id).usable) pick(CLI_OF[id]);
  };
  const statusOf = () => statuses[family];   // family is null while Free leads: nothing to read
  // The two small family cards under Free (owner, 16 Oct 2026; was a Claude | OpenAI switch): picking one opens that family's two cards, it picks no engine.
  const familyCards = () => {
    const cards = choiceCards(Object.entries(TEXT.families).map(([id, title]) => ({id: `family-${id}`, logo: COMPANY_LOGO[id], title, size: 'compact', badge: badgeOf(`family-${id}`),
      text: TEXT.familyHint[id]})), {selected: family && `family-${family}`, label: TEXT.ownAccount, onPick: choice => {
      const id = choice.replace('family-', '');
      if (family !== id) {
        ({picked, family} = afterClick({picked, family}, choice)); problem = ''; confirming = ''; trying = null; render();
        // The wizard also picks its method, so one card carries the check.
        if (context === 'settings') openedCompany(id); else pick(defaultMethod(id, {saved: chosen(shared.state?.settings, hasKey(), context), cliUsable: cliStatus(statusOf(), id).usable}));
      }   // one selection: Free and the other family's pick let go
    }});
    cards.classList.add('is-pair');
    return cards;
  };
  // Settings: the key box under the chooser shows only for the API key card of the open family (owner, 16 Oct 2026: hide technical details until asked).
  const showKeyBox = keyBox => { for (const foot of document.querySelectorAll('#setting-ai [data-family]')) foot.hidden = keyBox !== API_OF[foot.dataset.family] || foot.dataset.family !== family; };
  // The engine cards of the open family (API key / its own CLI), only once a family is open; null when it has a single way in (OpenRouter's key).
  const methodCards = (status, chosenCards) => {
    const ids = FAMILY_CARDS[family] || [];
    if (ids.length < 2) return null;
    const cliMissing = status && ['app-only', 'nothing', 'elsewhere', 'broken'].includes(status.state);
    return choiceCards(ids.map(id => ({id, icon: iconOf(id), title: TEXT[id].title, badge: badgeOf(id), text: context === 'settings' ? TEXT[id].short : TEXT[id].text,
      note: id === CLI_OF[family] && cliMissing ? t('pagesShortActivity.m63', {"cli": FAMILY[family].cli}) : ''})), {selected: chosenCards.find(id => ids.includes(id)), onPick: pick, label: TEXT.title});
  };
  const render = () => {
    const cli = cliStatus(family && statusOf(), family || 'claude');
    const status = family && statusOf();
    // The card being tried is the one drawn selected, with its details (key box, plan block, note) under it; the line under it says the AI in use stays
    // (owner, 11 Dec 2026: "the api key field/input should not be shown when subscription card is selected"). Nothing is saved until it works.
    const shown = selection({picked: trying || picked, family});
    const chosenCards = shown.cards;
    // Free leads: one big card (owner, 16 Oct 2026: most early users are not technical), in the wizard and in Settings.
    const builtIn = builtInText(shared.plan?.plan);
    const free = choiceCards([{id: 'free', icon: 'sparkle', title: builtIn.title, size: 'hero', badge: badgeOf('free'), text: context === 'settings' ? builtIn.short : builtIn.text}],
      {selected: chosenCards.includes('free') ? 'free' : null, onPick: pick, label: TEXT.free.title});
    free.classList.add('is-single');
    const cards = methodCards(status, chosenCards);
    if (context === 'settings') showKeyBox(shown.keyBox);
    const head = el('div', 'engine-head');
    head.append(el('h3', '', TEXT.title), el('p', 'muted small', context === 'settings' ? TEXT.settingsSubtitle : TEXT.subtitle));
    const parts = [head];
    parts.push(free, el('p', 'muted small engine-own', TEXT.ownAccount), familyCards(), el('p', 'muted small engine-quality', TEXT.ownQuality), el('p', 'muted small engine-headroom', TEXT.ownHeadroom));
    if (cards) parts.push(cards);
    parts.push(...staysLine());
    if (shown.note) parts.push(el('p', 'muted small engine-notice', TEXT.plans[family].notice));   // under the selected card, quiet: it asks for nothing (owner, 24 Oct and 14 Dec 2026)
    // Only the picked subscription card says more: one line (ready, or what is missing), the rest folded under "More about this".
    const aboutCli = !!CLI_OF[family] && (trying || picked) === CLI_OF[family];
    if (aboutCli) parts.push(cli.checking || busy ? statusBlock(cli) : planBlock(status));
    if (aboutCli && copied) parts.push(el('p', 'muted small', t('pagesActivityMore.detailsCopied')));
    if (isKeyEngine(trying) && !busy) parts.push(el('p', 'muted small engine-not-yet', t('aiSwitch.addKeyFirst', {name: stays()})));
    if (problem) parts.push(el('p', 'message error', problem));   // our own words only (a file refused, Free AI could not start): never a CLI's raw message
    if (aboutCli && cli.usable) parts.push(moreAbout(cli));
    box.replaceChildren(...parts);
  };
  // The CLI's last check for an engine (null: not checked yet, never counted as a problem).
  const cliUsableOf = id => isPlanEngine(id) && statuses[familyOf(id)] && !cliStatus(statuses[familyOf(id)], familyOf(id)).checking ? cliStatus(statuses[familyOf(id)], familyOf(id)).usable : null;
  const problemNow = () => aiProblem(inUse(), shared.state, cliUsableOf(inUse()), statuses[familyOf(inUse())]?.installed === false);
  // One switch, from a card's click (setAiEngine; Free through its kept token) or back (Undo, the guard: useAiEngine tests an API key once). -> true when it switched.
  async function switchTo(id, {back = false, test = false} = {}) {
    const before = inUse();
    problem = ''; saves++;
    let result;
    try { result = back || test || id === 'free' ? await window.pilot.useAiEngine(id) : {ok: true, settings: await window.pilot.setAiEngine(id)}; }
    catch (error) { result = {ok: false, error: error.message}; } finally { saves--; }
    if (!result?.ok) { problem = result?.error || ''; if (refreshPending) { refreshPending = false; follow(); } render(); return false; }
    await switched(result.settings);
    refreshPending = false;   // switched() just read the window's state back: newer than any refresh that came meanwhile
    ({picked, family} = {picked: inUse(), family: inUse() === 'free' ? null : familyOf(inUse())});
    render();
    say(back ? {title: t('aiSwitch.switchedBack', {name: engineName(id)}), body: '', tone: 'good', target: NO_PLACE.itself}
      : {title: t('aiSwitch.switched', {name: engineName(id)}), body: '', tone: 'good', target: NO_PLACE.itself,
        action: before && before !== id ? {label: t('aiSwitch.undo'), run: () => switchTo(before, {back: true})} : null});
    return true;
  }
  // After a switch: the window's state follows main (keys and settings), every AI name and Claude entry point redraws.
  async function switched(settings) {
    shared.state.settings = settings || shared.state.settings;
    const fresh = await window.pilot.state?.().catch(() => null);
    if (fresh?.settings) shared.state = fresh;
    lastInUse = inUse();
    applyAiNames();   // the window's static texts name the new engine at once
    window.dispatchEvent(new Event('claude-help'));   // and every Claude entry point (Jobs ⋯, Apply dialog, sessions) shows or hides with the family
    refreshClaudeHelp();
    onChange(picked);
  }
  // Leaving with a card open that is not in use yet: a pop-up that informs, once per card; the AI in use works, so nothing is held.
  const sayStays = () => {
    const card = context === 'settings' ? notYet() : '';
    if (card && card !== toldStays) say({title: t('aiSwitch.still', {name: stays()}), body: t('aiSwitch.notInUse', {name: trying ? engineName(trying) : companyName(family)}), tone: 'warn', target: {card: 'ai'}});
    toldStays = card;
  };
  // Leaving the AI settings (nav.js guardLeave, settings.js settingsPage) or the setup's AI step with an AI that cannot run: Stay and fix, or Use Built-in AI, which always
  // runs (owner, 11 Dec 2026: "If everything he tries doesn't work and he still wants to leave, we should suggest to fallback to Built-in AI"). -> true: go on.
  const guard = proceed => {
    const found = problemNow();
    if (!found) { sayStays(); return true; }
    askAiGuard({reason: found.reason, where: 'settings', builtIn: inUse() === 'free' ? '' : engineName('free'),
      onFix: () => document.querySelector(context === 'settings' ? `#setting-ai [data-family="${familyOf(inUse())}"] input` : WIZARD_KEY[inUse()] || '#anthropic-key')?.focus(),
      onBuiltIn: async () => { if (await switchTo('free', {back: true})) proceed(); }});
    return false;
  };
  if (context === 'settings') settingsGuard = guard; else wizardGuard = guard;
  if (context === 'settings') {   // the panel's "Use the Built-in AI" (pages/open-target.js): this chooser switches, with its toast and Undo
    settingsSwitch = id => (id === inUse() ? true : switchTo(id));
    if (askedSwitch) { const id = askedSwitch; askedSwitch = ''; settingsSwitch(id); }
  }
  // A Settings refresh: the shown card follows the AI in use while it was that one (a card the person opened stays open).
  let refreshPending = false;
  function follow() {
    const now = inUse();
    if (!picked || picked === lastInUse) {
      picked = now || picked;
      if (picked === 'free') family = null; else if (picked) family = familyOf(picked);
    }
    lastInUse = now;
  }
  // One readiness state, drawn from lib/plan-readiness.js (the status carries it): the words and the one next step are renderer/ai-plan-guide.js.
  const stateOf = found => found.state || (found.installed ? (found.authenticated ? 'ready' : 'sign-in') : 'nothing');
  const RUNNING = {install: f => ({title: t('pagesShortActivity.m64', {"short": CLI[f].short}), text: t('pagesActivityMore.minuteDone')}),
    'install-git': () => ({title: t('pagesActivityMore.installGit'), text: t('pagesActivityMore.windowsAllow')}),
    'sign-in': () => ({title: t('pagesActivityMore.waitingSignIn'), text: t('pagesActivityMore.finishSignIn')})};
  const planBlock = found => {
    if (manual && !INSTALL_STATES.includes(stateOf(found))) manual = false;   // the manual steps belong to the install states only: another state gets its own buttons
    if (!INSTALL_STATES.includes(stateOf(found))) confirming = '';   // found meanwhile (installed by hand): no question left to ask
    if (!running && confirming) return planCard(consent(confirming === 'install-git' ? 'git' : family, {platform: window.pilot.platform}), {onAction: act});
    return running && running.family === family ? progressCard({...RUNNING[running.what](family), seconds: running.seconds, onCancel: () => window.pilot.planCancel()})
      : planCard(triedCard(guide(stateOf(found), {family, platform: window.pilot.platform, inApp: !manual})), {onAction: act});
  };
  const stays = () => engineName(inUse()) || TEXT.free.title;   // the AI that stays while another card is tried
  const triedCard = card => (trying ? whileTrying(card, stays()) : card);
  // One Install / Sign in at a time (lib/plan-install.js): a card with the seconds and Cancel, then the verdict: the new state, or one plain sentence (never the installer's text).
  async function run(what) {
    if (running) return;   // one at a time here too; main refuses a second as busy
    const which = what === 'install-git' ? 'claude' : family, name = what === 'install-git' ? 'git' : which;
    const mine = running = {what, family: which, since: Date.now(), seconds: 0};
    const tick = setInterval(() => {   // only the seconds change: a click on Cancel is never lost to a redraw
      mine.seconds = Math.floor((Date.now() - mine.since) / 1000);
      const node = box.querySelector('[data-seconds]');
      if (node) node.textContent = clock(mine.seconds);
    }, 1000);
    render();
    let result = {ok: false, reason: 'failed'};
    try { result = await (what === 'sign-in' ? window.pilot.planSignIn(which) : window.pilot.planInstall(name)); } catch { /* shown as "did not finish" */ }
    clearInterval(tick);
    if (running === mine) running = null;
    if (result.status) statuses[which] = result.status;
    const outcome = runOutcome(what, result, result.status?.state, name === 'git' ? 'git' : which);
    ({problem, manual} = outcome);
    render(); onChange(picked);
    if (!outcome.check || family !== which) return;
    await recheckPlan();   // it appeared (or Git was added): one real check decides signed in or not
    // An install the person allowed goes on to Anthropic's or OpenAI's sign-in page by itself: one press fewer (owner, 3 Dec 2026: "Everything happening as automatic as possible").
    if (what !== 'sign-in' && family === which && statuses[which]?.state === 'sign-in' && !FAMILY[which].terminalSignIn) run('sign-in');   // Antigravity signs in inside its own window: its card shows the steps
  }
  const REFUSED = {'not-the-cli': file => t('pagesDynamicSetup.m56', {"file": file, "file2": file}), 'did-not-start': () => t('pagesAuditFirst.a28')};
  async function act(id) {
    const which = family;
    problem = ''; copied = false;
    if (id === 'check') return recheckPlan();
    const step = consentStep(id, {confirming, manual});   // Install opens the permission card first; nothing runs before Allow
    if (step) { ({confirming, manual} = step); return step.run ? run(step.run) : render(); }
    if ((id === 'install' || id === 'install-git') && manual) await window.pilot.planOpenGuide(id === 'install' ? which : 'git');   // the person chose the steps: the button opens the official page
    else if (id === 'sign-in') return run(id);
    else if (id === 'details') { copied = await navigator.clipboard?.writeText(await window.pilot.planSupportDetails(which)).then(() => true, () => false) ?? false; }
    else if (id === 'choose-file') return chooseFile(which);
    render();
  }
  // "Choose claude.exe": the person's own file; a refused one says why in our words. Moved out of act (3 Dec 2026, 2/3) to keep it under the complexity limit.
  async function chooseFile(which) {
    const result = await window.pilot.planChooseFile(which);
    if (result.ok) { statuses[which] = result.status; onChange(picked); if (picked === CLI_OF[which] && !result.status.authenticated) return recheckPlan(); }
    else if (REFUSED[result.reason]) problem = REFUSED[result.reason](`${FAMILY[which].file}${window.pilot.platform === 'win32' ? '.exe' : ''}`);
    render();
  }
  const statusBlock = cli => {
    const block = el('div', 'engine-status');  // one tinted line: ready, or what is missing, then "Check again"
    const row = el('div', 'engine-status-row');
    const again = el('button', 'link', busy ? t('pagesCommon.checking') : t('pagesCommon.checkAgain'));
    Object.assign(again, {type: 'button', disabled: busy});
    again.addEventListener('click', () => check());
    const lines = el('div', 'engine-status-lines');
    for (const line of statusLines(cli, busy)) lines.append(pill(line.text, line.tone, {dot: true}));
    row.append(el('b', '', CLI[family].short), lines, again);
    block.append(row);
    return block;
  };
  // The technical rest, folded: version and path, how it is billed, and the plan-limit fallback.
  const moreAbout = cli => {
    const details = el('details', 'engine-details plain');
    details.append(el('summary', 'small', t('pagesStatus.moreAbout')));
    for (const line of cli.lines.filter(each => each.tone === 'good')) details.append(el('p', 'muted small', line.text));
    if (cli.path) details.append(el('code', 'engine-path', cli.path));
    details.append(el('p', 'muted small engine-note', TEXT.plans[family].note));
    if (showFallback(picked, ownKeys(shared.state)) && familyOf(picked) === family) details.append(fallbackRow());
    return details;
  };
  const fallbackRow = () => {
    const label = el('label', 'check-row');
    const box = Object.assign(document.createElement('input'), {type: 'checkbox', checked: fallbackOn(shared.state?.settings)});
    bindSwitch(box, on => window.pilot.setAiFallback(on), {target: {card: 'ai'}, done: settings => { shared.state.settings = settings; }});
    const words = el('span');
    words.append(el('span', '', TEXT.plans[family].fallback), el('span', 'muted small', TEXT.fallbackHint));
    label.append(box, words);
    return label;
  };
  async function check() {
    busy = true; problem = ''; render();
    const which = family;
    try { statuses[which] = await CLI[which].verify(); } catch { statuses[which] = {...statuses[which], installed: !!statuses[which]?.installed, authenticated: false, state: 'check-failed'}; }   // a failed check is a state, never its message
    busy = false;
    if (refreshPending) { refreshPending = false; follow(); }   // a Settings refresh that came during the check is applied now, never lost (Gitar on #4556)
    render();
    return cliStatus(statuses[which], which).usable;
  }
  async function pick(id) {
    problem = ''; copied = false;
    if (context === 'settings') {   // a click switches only once that AI is proven (owner, 11 Dec 2026); Undo in the pop-up, the guard on leaving
      if (id === inUse() || id === 'free') {
        trying = null;
        if (id !== inUse() && !(await switchTo(id))) { render(); onChange(picked); return; }   // Built-in AI could not start: its error stays
        ({picked, family} = afterClick({picked, family}, id)); render();
        if (isPlanEngine(id) && !cliStatus(statusOf(), family).usable) await check();   // the plan in use, not known to run: checked again
        render(); onChange(picked);
        return;
      }
      trying = id; family = familyOf(id); render();
      await prove(id);
      return;
    }
    if (isPlanEngine(id)) {
      ({picked, family} = afterClick({picked, family}, id)); render();   // selected at once; the wizard's Continue saves it once it can run
      if (!cliStatus(statusOf(), family).usable && !(await check())) { render(); onChange(picked); return; }
    }
    ({picked, family} = afterClick({picked, family}, id));
    if (isPlanEngine(id)) shared.state.settings = {...shared.state.settings, [ENGINE[id].notice]: true};
    applyAiNames();
    window.dispatchEvent(new Event('claude-help'));
    refreshClaudeHelp();
    render();
    onChange(picked);
  }
  // The card being tried: a plan answers one test call (lib/claude-code.js verify, lib/ai/codex-cli.js), a saved key is tested once (useAiEngine);
  // only then the switch and its pop-up. A key not saved yet waits for its Save (the 'ai-key-saved' event below). The check never runs twice at once.
  async function prove(id) {
    if (trying !== id) return;
    const isKey = isKeyEngine(id);
    if (isKey && !hasKeyOf(id)) { render(); onChange(picked); return; }
    if (!isKey && !(await check())) { render(); onChange(picked); return; }
    if (trying !== id) return;   // another card was clicked meanwhile
    if (await switchTo(id, {test: isKey})) ({trying, picked, family} = {trying: null, picked: id, family: familyOf(id)});
    render(); onChange(picked);
  }
  // A check of the card being tried goes on to the switch when the plan answers (installed, signed in, a limit that reset); any other card is only checked.
  const recheckPlan = () => (isPlanEngine(trying) && trying === CLI_OF[family] ? prove(trying) : check());
  // A key saved and tested in the key box (pages/connections.js): the card being tried for that key switches now, with its pop-up.
  const onKeySaved = event => {
    if (!box.isConnected) { removeEventListener('ai-key-saved', onKeySaved); return; }   // a chooser Settings replaced never switches
    const id = engineOfKey(event.detail?.name);
    if (trying !== id) return;
    event.detail.switching = true;   // its pop-up says "Switched to …"; the key box's own "works" pop-up is left out
    switchTo(id).then(done => { if (done) ({trying, picked, family} = {trying: null, picked: id, family: familyOf(id)}); render(); onChange(picked); });
  };
  if (context === 'settings') addEventListener('ai-key-saved', onKeySaved);
  render();
  // Each CLI's status is read now and again whenever it could have changed: the window regains focus (the user came back from installing it),
  // and every few seconds while one is still missing. Installing Codex or Claude Code never needs an app restart.
  // `again`: the window regained focus: a CLI that said "signed out" is checked again (free: no AI call, lib/plan-login.js); the timer and every other state only re-read files.
  const recheck = (again = false) => {
    if (busy) return;   // a Verify in progress owns the status
    for (const which of Object.keys(CLI)) {
      if (again === true && family === which && statuses[which]?.state === 'sign-in' && statuses[which]?.login === 'signed-out') { recheckPlan(); continue; }   // the person came back from signing in: `auth status` answers free; a failed or unknown check is the person's "Check again" (under the sign-in card's Other options) (a paid call per focus otherwise; review of #3014)
      CLI[which].status().then(found => {
        if (busy || JSON.stringify(found) === JSON.stringify(statuses[which])) return;
        statuses[which] = found; render(); onChange(picked);
        if (found.state === 'checking' && family === which) recheckPlan();   // found but never checked: one real check decides signed in or not (no guess from a file)
      }, () => { if (!statuses[which]) { statuses[which] = {installed: false}; render(); } });
    }
  };
  recheck();
  const watch = () => { if (!box.isConnected) { clearInterval(timer); removeEventListener('focus', onFocus); removeEventListener('ai-key-saved', onKeySaved); document.removeEventListener('visibilitychange', onVisible); } };
  const onFocus = () => recheck(true);
  const onVisible = () => { if (!document.hidden) recheck(true); };
  const timer = setInterval(() => { watch(); if (box.isConnected && Object.values(statuses).some(found => !found?.installed)) recheck(); }, RECHECK_MS);
  addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  return {picked: () => picked, family: () => family, status: () => statuses[familyOf(picked || CLI_OF[family])],
    refresh: () => {
      if (saves || busy) refreshPending = true; else follow();   // during a switch or a check: applied when it ends
      render();
    }};
}

// Settings → Connections → AI: the same chooser, mounted once, redrawn each time Settings loads.
let settingsChooser = null, settingsGuard = null, wizardGuard = null;
// Why (16 Dec 2026, owner: "fall back to built-in Ai... Or just redirect to Settings -> AI"): the fill's AI could not answer and the panel offered the Built-in AI; asked before this
// chooser is drawn (Settings opens with it), the switch waits for it.
let settingsSwitch = null, askedSwitch = '';
document.addEventListener?.('use-ai-engine', event => { const id = String(event.detail || ''); if (settingsSwitch) settingsSwitch(id); else askedSwitch = id; });
let say = () => {};
/** Takes the window's pop-up function (pages/startup.js toastMessage, bound at start-up so this page does not import the start-up page); returns nothing.
 *  Until it is bound a switch says nothing (tests bind their own); a switch's words come from the aiSwitch catalog. */
export const bindEngineToast = toast => { say = toast; };
/** The wizard's AI step (pages/wizard.js goStep): leaving it while the AI in use cannot run asks the same question (owner, 8 Dec 2026). -> true: go on. */
export const aiStepGuard = proceed => !wizardGuard || wizardGuard(proceed);
/** nav.js guardLeave / settings.js settingsPage: leaving the AI settings while the AI in use cannot run asks first. -> true: go on. */
export function aiLeaveGuard(proceed) {
  for (let node = document.getElementById('setting-ai'); node; node = node.parentElement) if (node.hidden) return true;   // the AI panel is not on screen
  if (!settingsGuard || !document.getElementById('setting-ai')) return true;
  return settingsGuard(proceed);
}
const companyName = family => TEXT.families[family].split(' (')[0];   // 'Claude (Anthropic)' -> 'Claude'
/** Takes 'free' or an id of ai-engines.js ENGINE; returns its name in "Switched to <name>", the card notes and the guard's "Use <name>" (the id itself when unknown). Words: the catalogs, read when called. */
export const engineName = id => ({free: builtInText(shared.plan?.plan).title}[id] || (isKeyEngine(id) ? `${companyName(familyOf(id))} (${t('helperMore.apiKey')})` : ENGINE[id]?.program) || id);

export function showEngineSettings() {
  const box = document.getElementById('ai-engine-settings');
  if (!box) return;
  if (settingsChooser) settingsChooser.refresh(); else settingsChooser = mountEngine(box, {context: 'settings'});
}
// The plan answered (pages/plan.js): the Built-in AI card's line says what it costs on that plan, so a chooser already drawn is redrawn.
export const planChanged = () => settingsChooser?.refresh();
