// The stuck page's Claude offer in the form panel (owner, 10 Oct 2026; spec docs/superpowers/specs/2026-10-10-claude-finishes-stuck-pages.md parts 1-4).
// A classic panel script, injected before review.js (which stays frozen at its size: it only hands this file the panel's root and each render's facts through
// window.__jobadabraClaude). Owns: the three choices ("Let Claude finish this page" / "I'll do it myself" / "Always let Claude finish when I'm stuck"), the consent line on
// the first press, the visible 5 s countdown with Cancel for "always", and "Tell me what's needed" when Claude is not ready. It never clicks or types in the page: a press
// asks the app (panelTakeOver), which starts Claude's session; Claude never presses Submit. Guards: desktop/test/unit/extension/panel-claude.test.js (the choices as a pure function),
// the real-extension check (desktop/integration/extension/real-extension.test.mjs).
(() => {
  const t = (...args) => window.__jobadabraPanelI18n.t(...args);
  if (window.__jobadabraClaude) return;
  const countdownText = count => t('claude.countdown','Claude takes over in {count} s',{count});
  let countdownLeft = 0;
  const COUNT = 5;   // seconds the person sees before "always" starts Claude

  // The view for the facts (info: on = Claude ready, stuck, auto = countdown allowed [always + "Do it for me"], consent) and what the person pressed.
  // mem is what was decided on this page: {phase: null | 'consent' | 'countdown' | 'sent', dismissed}. Pure: the tests drive it.
  const INFORM = ['email', 'told', 'other', 'site_broken'];   // the page says what to do, or the site is broken: no Claude offer (desktop/lib/application-journey.js INFORM; desktop/test/unit/extension/stuck-reasons.test.js)
  function next(info, mem, action = null) {
    // Why (16 Dec 2026, owner: "Stop, say it and offer buttons on how to fix it" · "fall back to built-in Ai... Or just redirect to Settings -> AI"): the fill's AI cannot answer
    // at all (no credit, a refused key, signed out): the fill stopped, and this says why with the two ways out; no Claude offer, it would need an AI too.
    if (info.stuck === 'ai_stopped') return {view: 'ai', mem};
    if (!info.stuck || INFORM.includes(info.stuck)) return {view: 'hidden', mem: {phase: null, dismissed: false}};
    // Claude's takeover is off (the app's flag, sent with each report): where Claude was offered, a visible "Report this form" button (owner, 15 Oct 2026).
    if (info.takeover === false) return {view: info.report ? 'report' : 'needs', mem};
    if (!info.on) return {view: 'needs', mem};
    const m = {...mem};
    if (action === 'myself' || action === 'cancel') { m.phase = null; m.dismissed = true; }
    else if (action === 'press') m.phase = info.consent ? 'sent' : 'consent';
    else if (action === 'continue' || action === 'done') m.phase = 'sent';
    if (m.dismissed) return {view: 'hidden', mem: m};
    if (!m.phase && info.auto && info.consent) m.phase = 'countdown';
    return {view: m.phase || 'offer', mem: m};
  }

  const STYLE = `.claude-offer { display: flex; flex-direction: column; gap: 8px; padding: 10px; border-radius: 10px; background: var(--soft); font-size: 12.5px; width: 100%; }
    .claude-offer p { margin: 0; } .claude-offer .co-muted { color: var(--muted); }
    .claude-offer .co-row { display: flex; gap: 6px; flex-wrap: wrap; }
    .claude-offer .co-report { width: 100%; padding: 10px 12px; font-weight: 700; }
    .claude-offer .co-always { display: flex; gap: 6px; align-items: center; color: var(--muted); cursor: pointer; }
    .claude-offer .co-count b { font-size: 18px; }
    .ai-layer { position: fixed; inset: 0; z-index: 2147483646; display: flex; align-items: center; justify-content: center; background: rgba(19,36,57,.55); }
    .ai-layer .card { position: static; width: 400px; max-width: calc(100vw - 32px); transform: none; }
    .ai-layer .claude-offer { margin: 0; }
    .ai-layer .co-row > button { flex: 1 1 0; }
    .ai-layer .co-row.co-main > button { flex-basis: 100%; }`;

  let stopped = false;   // the person's Stop reached this tab (stop.js sends 'stopped'): the line says so instead of "stuck"
  if (typeof chrome !== 'undefined') chrome.runtime?.onMessage?.addListener(message => { if (message?.type === 'stopped') { stopped = true; if (last && shown === 'report') draw('report'); } });
  let box = null, layer = null, panelRoot = null, closedOn = '', send = null, mem = {phase: null, dismissed: false}, page = '', last = null, shown = null, timer = null;

  function mount(root, sendMessage) {
    send = sendMessage;
    panelRoot = root;
    if (!root.querySelector('style[data-claude-offer]')) root.append(Object.assign(document.createElement('style'), {textContent: STYLE}));
    root.querySelector('style:last-of-type').setAttribute('data-claude-offer', '');
    box = root.querySelector('.claude-offer');
    window.__jobadabraPanelI18n.onChange(() => { if (shown === 'countdown') paintCountdown(); else if (shown) draw(shown); });
  }
  const el = (tag, props = {}, ...kids) => { const node = Object.assign(document.createElement(tag), props); node.append(...kids); return node; };
  const button = (text, action, className = 'secondary') => el('button', {className, textContent: text, onclick: () => act(action)});

  // A press (or the countdown's end): decided by next(); a start is one message to the app, which starts Claude's session (and keeps it to one per application).
  function act(action) {
    if (!last) return;
    if (action === 'needs') { last.needs?.(); return; }
    if (action === 'ai-builtin' || action === 'ai-settings') {   // the app opens Settings → Connections → AI (and switches there: lib/ext-server-handlers.js CARD_ASKS); the box says its progress and failure
      const note = (layer || box)?.querySelector('.co-ai-note'), failed = () => { if (note) note.textContent = t('panel.openFailed', 'Jobadabra is not answering: open the app, then try again.'); };
      if (note) { note.hidden = false; note.textContent = t('panel.opening', 'Opening…'); }
      send({type: 'panelOpenApp', session: action === 'ai-builtin' ? 'setup:ai-builtin' : 'setup:ai'}).then(answer => { if (!answer?.ok) failed(); }, failed);
      return;
    }
    const before = mem.phase, result = next(last, mem, action);
    mem = result.mem;
    if (result.view === 'sent' && before !== 'sent') {
      const failed = () => { mem = {...mem, phase: null}; shown = null; render(last); };   // the app did not answer: the offer comes back
      send({type: 'panelTakeOver', consent: action === 'continue'}).then(answer => { if (!answer?.ok) failed(); }).catch(failed);
    }
    shown = result.view;
    draw(result.view);
  }

  // Repaint only owned countdown copy; the existing timer and remaining seconds stay intact.
  function paintCountdown() {
    box.replaceChildren(el('p', {className:'co-count'}, el('b', {textContent:countdownText(Math.max(countdownLeft,0))})),
      el('div', {className:'co-row'}, button(t('common.cancel', 'Cancel'), 'cancel')),
      el('p', {className:'co-muted'}, t('claude.stops', 'It works in this tab and stops before Submit.')));
  }

  // Why (17 Dec 2026, owner: "a central popup dimmed, just about this problem: AI is not working. Go fix it", "Build it", second-row buttons filling the row): the AI stop is a pop-up
  // in the middle of the dimmed page, its own layer (never the fill overlay, whose one owner is the worker's verdict: apply-state.js). × leaves the panel's short line.
  function closeLayer() { layer?.remove(); layer = null; }
  function popUp() {
    if (layer?.isConnected || closedOn === page) return;
    const head = panelRoot.querySelector('.head')?.cloneNode(true);
    head?.querySelector('.min')?.remove();
    const x = head?.querySelector('.x');
    if (x) x.onclick = () => { closedOn = page; closeLayer(); };
    const again = el('button', {className: 'secondary', textContent: t('claude.aiTryAgain', 'Try again'), onclick: () => { closeLayer(); last?.again?.(); }});   // the panel's own fill (review.js), never a click on its button
    const second = [again, ...(last?.aiBuiltin ? [button(t('claude.aiBuiltin', 'Use the Built-in AI'), 'ai-builtin', 'secondary')] : [])];
    const offer = el('div', {className: 'claude-offer'}, el('p', {}, el('b', {textContent: t('claude.aiStopped', 'The AI isn\'t working.')})), ...(last?.aiWhy ? [el('p', {className: 'co-muted', textContent: last.aiWhy})] : []),
      el('p', {className: 'co-muted'}, t('claude.aiGoFix', 'Go and fix it in the Jobadabra app: Settings → Connections → AI. Then press Try again.')),
      el('div', {className: 'co-row co-main'}, button(t('claude.aiSettings', 'Fix it in Jobadabra'), 'ai-settings', 'primary')), el('div', {className: 'co-row'}, ...second),
      el('p', {className: 'co-muted co-ai-note', hidden: true}));
    layer = el('div', {className: 'ai-layer', role: 'dialog', ariaModal: 'true', ariaLabel: t('claude.aiStopped', 'The AI isn\'t working.')}, el('div', {className: 'card'}, ...(head ? [head] : []), el('div', {className: 'body'}, offer)));
    (panelRoot.querySelector('.jp') || panelRoot).append(layer);
  }

  function draw(view) {
    if (!box) return;
    box.hidden = view === 'hidden';
    if (view !== 'ai') closeLayer();
    if (view !== 'countdown' && timer) { clearInterval(timer); timer = null; }
    if (view === 'hidden') { box.replaceChildren(); return; }
    if (view === 'report') {
      box.replaceChildren(el('p', {}, stopped ? t("claude.stopped", 'Stopped by you.') : t("claude.stuck", 'The extension is stuck on this page.')));   // one Report on the panel: the footer's (review.js); a second button here was two doors to the same card (owner, 19 Oct 2026)
    } else if (view === 'ai') {
      box.replaceChildren(el('p', {}, el('b', {textContent: t('claude.aiStopped', 'The AI isn\'t working.')})), ...(last?.aiWhy ? [el('p', {className: 'co-muted', textContent: last.aiWhy})] : []),
        el('div', {className: 'co-row'}, button(t('claude.aiSettings', 'Fix it in Jobadabra'), 'ai-settings', 'primary')), el('p', {className: 'co-muted co-ai-note'}, t('claude.aiThen', 'Then press Fill again.')));
      popUp();
    } else if (view === 'needs') {
      box.replaceChildren(el('p', {}, t("claude.stuck", 'The extension is stuck on this page.')), el('div', {className: 'co-row'}, button(t("claude.needs", 'Tell me what\'s needed'), 'needs')));
    } else if (view === 'offer') {
      const check = el('input', {type: 'checkbox', checked: !!last.always, onchange: () => { last.always = check.checked; send({type: 'panelClaudeAuto', on: check.checked}).catch(() => {}); }});
      box.replaceChildren(el('p', {}, t("claude.offer", 'Stuck on this page? Claude works in this tab and stops before Submit.')),
        el('div', {className: 'co-row'}, button(t("claude.finish", 'Let Claude finish this page'), 'press', 'primary'), button(t("claude.myself", 'I\'ll do it myself'), 'myself')),
        el('label', {className: 'co-always'}, check, t("claude.always", 'Always let Claude finish when I\'m stuck')));
    } else if (view === 'consent') {
      box.replaceChildren(el('p', {}, t("claude.consent", 'Claude will click and type in this tab without asking each step. It never presses Submit.')),
        el('div', {className: 'co-row'}, button(t("common.continue", 'Continue'), 'continue', 'primary'), button(t("common.cancel", 'Cancel'), 'myself')));
    } else if (view === 'countdown') {
      countdownLeft = COUNT;
      paintCountdown();
      timer = setInterval(() => { countdownLeft -= 1; box.querySelector('.co-count b').textContent = countdownText(Math.max(countdownLeft,0)); if (countdownLeft <= 0) { clearInterval(timer); timer = null; act('done'); } }, 1000);
    } else if (view === 'sent') {
      box.replaceChildren(el('p', {}, t("claude.starting", 'Claude is starting in Jobadabra. It works in this tab and stops before Submit.')));
    }
  }

  // Called by the panel at every render with what it knows: on, stuck, auto, consent, always (the checkbox), needs() (flashes the first field the person must give).
  // Only a change of view redraws, so the countdown is not restarted by each render.
  function render(info) {
    last = info;
    const key = location.pathname + location.search;
    if (key !== page) { page = key; mem = {phase: null, dismissed: false}; }   // another page of the application: asked again
    const result = next(info, mem);
    mem = result.mem;
    if (result.view !== shown) { shown = result.view; draw(result.view); }
  }
  window.__jobadabraClaude = {next, mount, render, act};
})();
