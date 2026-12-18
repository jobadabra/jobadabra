// The complete late-answer fill handoff uses fictional DOM controls and fake Chrome/API seams; the run and panel must agree with the actual consent state.
import test from 'node:test';
import assert from 'node:assert/strict';
import {loadJsdom, openPage, userClick} from './helpers/page.js';
const JSDOM = await loadJsdom();

for (const [shape,enabled] of [['native',true],['custom',true],['native',false]]) test(`late ${shape} consent, setting ${enabled ? 'on' : 'off'}, returns and records the final required count without a second fill`, {skip:!JSDOM}, async () => {
  const dom = openPage(JSDOM, `<form><div><label for="notice">Privacy notice for applicants *</label>${shape === 'native'
    ? '<select id="notice" required><option value="">Choose</option><option value="agree">Acconsento</option><option value="no">Non acconsento</option></select>'
    : '<input id="notice" role="combobox" readonly aria-required="true" aria-controls="choices" aria-expanded="false"><ul id="choices" hidden role="listbox"><li role="option">Non acconsento</li><li role="option">Acconsento</li></ul>'}</div></form>`);
  const url = 'https://application.example.test/form', requests = [];
  const notice = dom.document.getElementById('notice'), choices = dom.document.getElementById('choices');
  if (choices) {
    notice.addEventListener('mousedown',()=>{choices.hidden=false;notice.setAttribute('aria-expanded','true');});
    for (const option of choices.children) option.addEventListener('click',()=>{
      notice.value=option.textContent;const chip=dom.document.createElement('span');chip.className='single-value';chip.textContent=option.textContent;notice.parentElement.append(chip);
      notice.setAttribute('aria-expanded','false');choices.hidden=true;
    });
  }
  const before = {window:globalThis.window,document:globalThis.document,chrome:globalThis.chrome,fetch:globalThis.fetch};
  try {
    globalThis.window=dom;globalThis.document=dom.document;
    globalThis.chrome={runtime:{getManifest:()=>({version:'fixture'})},tabs:{get:async()=>({url})},
      storage:{session:{get:async key=>key === 'armed:618' ? {'armed:618':true} : {},set:async()=>{}},local:{get:async()=>({workerUrl:'https://fixture-api.example.test',token:'fictional'})}},
      debugger:{attach:async()=>{},detach:async()=>{},sendCommand:async(target,method,args)=>{if(method==='Input.dispatchMouseEvent'&&args.type==='mousePressed') userClick(dom,notice);}},
      scripting:{executeScript:async({func,args})=>func ? [{result:await func(...args || [])}] : [{}]}};
    globalThis.fetch=async(address,init)=>{
      assert.equal(new URL(address).origin,'https://fixture-api.example.test','never contact the live owner app or a service');
      const path=new URL(address).pathname,body=init?.body ? JSON.parse(init.body) : {};
      requests.push({path,body});
      const data=path==='/extension/me' ? {contact:{},acceptConsents:enabled} : path==='/extension/answer'
        ? {eligible:true,answers:[{field:'notice',category:'legal',use:'kind',consent:true,value:shape==='native'?'Acconsento':'checked'}]}
        : path==='/extension/pick-choice' ? {choice:'Acconsento'} : {};
      return Response.json(data);
    };
    const {fillTab}=await import(`../../extension/flow.js?consent-${shape}`);
    const summary=await fillTab({id:618,url},{workerUrl:'https://fixture-api.example.test',token:'fictional',clickDropdowns:true,acceptConsents:true},{hasKit:true,useAI:true,kitAnswers:enabled ? [] : [{field:'notice',category:'legal',answer:'Acconsento'}]});
    if (!enabled) {
      assert.equal(notice.value,'');
      assert.equal(requests.filter(request=>request.path==='/extension/answer').length,0,'consent off and a kit-covered legal form makes no AI answer call');
      assert.equal(summary.unfilledRequired,1);
      return;
    }
    assert.equal(notice.value,shape==='native'?'agree':'Acconsento');
    const row=summary.trace.find(row=>row.label.startsWith('Privacy notice'));
    assert.equal(row.outcome,'filled');
    assert.equal(row.source,'Claude (on the page)','the late pass must retain its provenance');
    assert.equal(summary.unfilledRequired,0,'count after the dropdown pick');
    assert.equal(requests.find(request=>request.path==='/extension/run').body.unfilled,0,'recorded run uses the same final state');
    if(shape==='custom') assert.equal(requests.find(request=>request.path==='/extension/pick-choice').body.consent,true);
  } finally {dom.close();Object.assign(globalThis,before);}
});

test('the panel reports a manual agreement before the last answer and never claims completion over a judge-only agreement', {skip: !JSDOM, timeout: 5000}, async t => {
  const fs = await import('node:fs');
  const {evalPanel} = await import('./helpers/panel.js');
  const w = openPage(JSDOM, '<form><label for="pay">Expected pay</label><input id="pay" required><label for="agree">I agree</label><input id="agree" type="checkbox" required></form>');
  t.after(() => w.close());
  const reports = [];
  let nextReport;
  w.chrome = {runtime: {id: 'test', getManifest: () => ({version: 'test'}), onMessage: {addListener() {}},
    sendMessage: async message => {
      if (message.type === 'panelAllowed') return {ok: true};
      if (message.type !== 'review') return {};
      reports.push(message.payload);
      nextReport?.();
      return {session: {id: 'manual-consent', kind: 'form', status: 'done'}};
    }}};
  const afterReport = () => new Promise(resolve => { nextReport = resolve; });
  try {
    w.eval(fs.readFileSync(new URL('../../extension/page/review-payload.js', import.meta.url), 'utf8'));
    w.document.documentElement.setAttribute('data-jobadabra-page', 'form');
    const first = afterReport();
    evalPanel(w);
    await first;
    const root = w.document.getElementById('jobadabra-review-host').shadowRoot;
    root.querySelector('.pill').click();
    assert.deepEqual(Array.from(reports.at(-1).manual), ['I agree']);
    assert.equal(reports.at(-1).left, 2);
    assert.match(root.querySelector('.pill b').textContent, /Needs you: I agree/);

    const next = afterReport();
    const agree = w.document.getElementById('agree'), pay = w.document.getElementById('pay');
    agree.parentElement.removeChild(agree);
    w.document.documentElement.setAttribute('data-jobadabra-needs', 'I agree');
    pay.value = '68000';
    pay.dispatchEvent(new w.Event('input', {bubbles: true}));
    await next;
    assert.equal(reports.at(-1).left, 0);
    assert.equal(reports.at(-1).needs, 'I agree');
    assert.match(root.querySelector('.progress-line b').textContent, /Needs you: I agree/);
    assert.doesNotMatch(root.querySelector('.progress-line').textContent, /every required field is filled/i);
    assert.equal(agree.checked, false);

    const cleared = afterReport();
    w.document.documentElement.removeAttribute('data-jobadabra-needs');
    pay.dispatchEvent(new w.Event('input', {bubbles: true}));
    await cleared;
    assert.equal(reports.at(-1).left, 0);
    assert.equal(reports.at(-1).needs, '');
    assert.match(root.querySelector('.pill b').textContent, /Ready to submit/);

    // A route change to another small page (a new address, one field, no agreement) lets the panel go: the agreement it once showed does not keep it up.
    w.history.pushState({}, '', '/next-page');
    w.document.querySelector('form').innerHTML = '<label for="city">City</label><input id="city">';
    for (let i = 0; i < 40 && w.document.getElementById('jobadabra-review-host'); i++) await new Promise(resolve => setTimeout(resolve, 50));
    assert.equal(w.document.getElementById('jobadabra-review-host'), null);
  } finally { w.close(); }
});
