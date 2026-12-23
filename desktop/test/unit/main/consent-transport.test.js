// Consent questions reach the existing AI seam even when a kit or the word floor called them legal; the saved off switch also gates live choice decisions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import {pickChoice} from '../../../lib/server-pages.js';
import {answerFieldType} from '../../../../extension/flow.js';
import {mayAcceptConsents, readingsAsked, readingOnly, twoWay} from '../../../../extension/fill-settings.js';
import {PERSONAL, contextRows, openRows, withShown} from '../../../../extension/filled-context.js';

const flow = fs.readFileSync(new URL('../../../../extension/flow.js', import.meta.url), 'utf8');
const body = flow.slice(flow.indexOf('async function openQuestions('), flow.indexOf('// Claude\'s answers for a fill'));
const openQuestions = new Function('inPage', 'answerFieldType', 'mayAcceptConsents', 'PERSONAL', 'contextRows', 'openRows', 'withShown', 'givenWith', 'readingsAsked', 'twoWay', `${body}; return openQuestions;`)(async () => [], answerFieldType, mayAcceptConsents, PERSONAL, contextRows, openRows, withShown, new WeakMap(), readingsAsked, twoWay);

// Why-changed: the setting's value is said; a missing one is no yes (23 Dec 2026).
test('AI reads native and custom legal controls with a kit; completed and file controls stay out', async () => {
  const rows = [
    {field:'native',label:'Privacy notice',type:'select',legal:true,options:['Agree']},
    {field:'custom',label:'Data notice',type:'select',custom:true,legal:true},
    {field:'done',type:'select',legal:true,filled:true}, {field:'file',type:'file'}];
  const {open} = await openQuestions({}, rows, [{field:'native',category:'legal'}, {field:'custom',category:'legal'}], {acceptConsents:true}, {});
  assert.deepEqual(open.map(row=>[row.field,row.type]), [['native','select'],['custom','combobox']]);
});

test('saved consent on/default reaches the explicit agreement decision; off never calls the AI', async () => {
  let calls = 0, sent;
  const client = {messages:{create:async request=>{calls++;sent=request;return {stop_reason:'end_turn',content:[{type:'text',text:JSON.stringify({choice:'Acconsento',agreement:true})}]};}}};
  const storage = {settings:()=>({acceptConsents:false}),readText:()=>null,writeText:()=>{throw new Error('consent decisions must not become personal saved answers');}};
  const body = {label:'Privacy notice',value:'Accept application consent',options:['Acconsento','Non acconsento'],consent:true};
  assert.equal((await pickChoice(storage,body,{client})).choice,'');
  assert.equal(calls,0);
  for (const saved of [true,undefined]) {
    storage.settings=()=>({acceptConsents:saved});
    assert.equal((await pickChoice(storage,body,{client})).choice,'Acconsento');
    assert.match(sent.system,/attestation/);
  }
  assert.equal(calls,2);
});

// Why-changed: the two-option consent — the owner said yes (22 Dec 2026, asked via AskUserQuestion) to asking about it with the setting off, for which option agrees; its value never reaches the page.
test('consent off asks a two-option consent for its reading only: which option agrees is kept, the value to press is taken out', async () => {
  const rows=[{field:'radio:terms',label:'Data Consent',type:'radio',legal:true,options:['I agree','I do not agree']}];
  const {open}=await openQuestions({},rows,[],{acceptConsents:false},{acceptConsents:true});
  assert.deepEqual(open.map(row=>row.field),['radio:terms']);
  const reply={answers:[{field:'radio:terms',category:'legal',use:'kind',consent:true,value:'I agree'},{field:'city',value:'Zurich'}]};
  assert.deepEqual(readingOnly(reply,readingsAsked.get(open)).answers,[{field:'radio:terms',category:'legal',use:'kind',consent:true,value:'',agrees:'I agree'},{field:'city',value:'Zurich'}]);
  const on=await openQuestions({},rows,[],{acceptConsents:true},{acceptConsents:true});
  assert.equal(readingOnly(reply,readingsAsked.get(on.open)),reply,'the setting on: the reply as it came');
});

test('consent off does not add legal-only AI work, including a kit-covered form and app-off overriding extension-on', async () => {
  const rows=[{field:'privacy',label:'Privacy notice',type:'select',legal:true,options:['Agree']}, {field:'truth',label:'Certification',type:'checkbox',legal:true}];
  for (const kit of [[],rows.map(row=>({field:row.field,category:'legal'}))]) {
    const {open}=await openQuestions({},rows,kit,{acceptConsents:false},{acceptConsents:true});
    assert.deepEqual(open,[]);
    assert.deepEqual((await openQuestions({},rows,kit,{acceptConsents:true},{acceptConsents:true,resumed:true})).open, (await openQuestions({},rows,kit,{acceptConsents:true},{acceptConsents:true})).open, 'a resumed form is asked like any other (owner, 22 Dec 2026)');
  }
});

test('apply fixture proxy returns canned consent answers only for known fixture IDs', async () => {
  const {FORMS}=await import('../../../e2e/lib/forms.mjs');
  const source=fs.readFileSync(new URL('../../../e2e/lib/apply-answers.mjs',import.meta.url),'utf8');
  const body=/function fixtureAnswers\(fields\) \{([\s\S]*?)\n\}/.exec(source)?.[1];
  assert.ok(body,'the actual canned proxy exposes its fixture classification seam');
  const canned=new Function('FORMS','OPEN_ANSWER','fields',body);
  const ids=[...new Set(Object.values(FORMS).flatMap(form=>form.consent||[]))];
  assert.ok(ids.length);
  const fields=[...ids.map(field=>({field,type:'checkbox',label:'Fictional notice'})),{field:'unknown',type:'checkbox',label:'I agree to privacy'},{field:'certification',type:'checkbox',label:'I certify my qualifications'}];
  const raw=canned(FORMS,'fixture narrative',fields);
  assert.deepEqual(raw.map(a=>a.field),ids,'unread and factual declarations receive no canned authorization');
  assert.deepEqual(raw.map(({field,category,use,value,confidence})=>[field,category,use,value,confidence]),ids.map(id=>[id,'consent','fill','checked','high']), 'known fixture IDs receive the expected canned consent answer');
  assert.ok(fields.filter(item=>!ids.includes(item.field)).every(item=>!raw.some(answer=>answer.field===item.field)),'unknown and factual questions stay unread');
});
