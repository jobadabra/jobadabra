// Server-originated notices localize only owned copy, preserving external values and notification targets/actions.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test,afterEach} from 'node:test';
import '../../../i18n/server-notices.js';
import {setLocale,SUPPORTED_LOCALES,t} from '../../../i18n/index.js';
import {newer} from '../../../lib/updater.js';
import {fillNotice,noticeName} from '../../../lib/fill-notice.js';
const read=file=>fs.readFileSync(new URL('../../../lib/'+file,import.meta.url),'utf8');
afterEach(()=>setLocale('en'));
test('a started fill says nothing; a finished one keeps its session target',()=>{
  const source=read('server.js').match(/async function notifyFill\([\s\S]*?\n}\n(?:\/\/[^\n]*\n)*async function notifyFillDone\([\s\S]*?\n}\n/)[0];
  assert.match(source,/if \(event\.type === 'fill-started'\) return;/,'owner, 13 Dec 2026: nothing to act on when a fill starts');
  assert.match(source,/notify\(notice\.title, notice\.body, \{view: 'sessions', \.\.\.\(id \? \{session: id\} : \{\}\)\}, notice\.tone\)/);
});
test('catalogs have identical keys/parameters and valid Russian/Romanian plural forms',async()=>{
  const {catalogs}=await import('../../../i18n/server-notices.js');
  const params=value=>[...new Set((typeof value==='string'?[value]:Object.values(value)).flatMap(text=>[...text.matchAll(/\{(\w+)\}/g)].map(match=>match[1])))].sort();
  for(const locale of SUPPORTED_LOCALES) {
    assert.deepEqual(Object.keys(catalogs[locale]).sort(),Object.keys(catalogs.en).sort(),locale);
    for(const key of Object.keys(catalogs.en))assert.deepEqual(params(catalogs[locale][key]),params(catalogs.en[key]),locale+'.'+key);
    if(['ru','ro'].includes(locale))for(const [key,value] of Object.entries(catalogs[locale]))if(typeof value==='object')for(const category of new Intl.PluralRules(locale).resolvedOptions().pluralCategories)assert.ok(value[category],locale+'.'+key+'.'+category);
  }
});
test('the four Form filled notices the owner saw read the panel\'s count, in every language, and keep raw job text',()=>{
  const job='Employer {count} <keep> $&';
  for(const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    const signin=fillNotice({event:{filled:1,left:1},state:{account:true,total:2,left:1},name:job});
    assert.deepEqual([signin.title,signin.tone],[t('serverNotice.fillSigninTitle'),'warn'],locale);assert.ok(signin.body.includes(job));
    const none=fillNotice({event:{filled:0,left:0},name:job});
    assert.deepEqual([none.title,none.tone],[t('serverNotice.fillNoneTitle'),'warn'],locale);assert.ok(!none.title.includes('✓'));
    const robot=fillNotice({event:{filled:25,left:0},state:{total:17,left:1,missing:['Confirm you are not a robot']},name:job});
    assert.equal(robot.body,t('serverNotice.fillLeftNamed',{job,count:1,done:16,total:17,names:'Confirm you are not a robot'}),locale);
    const counts=fillNotice({event:{filled:5,left:6},state:{total:12,left:5,pending:['A','B','C','D','E']},name:job});
    assert.equal(counts.body,t('serverNotice.fillLeftNamed',{job,count:5,done:7,total:12,names:'A, B'+t('serverNotice.fillMore',{count:3})}),locale);
    const done=fillNotice({state:{total:9,left:0,ready:true},name:job});
    assert.deepEqual([done.title,done.tone],[t('serverNotice.fillDoneTitle'),'good']);assert.ok(done.body.includes(job));
  }
  setLocale('en');
  assert.equal(fillNotice({event:{filled:5,left:6},state:{total:12,left:5,pending:['Visa','Notice period']},name:'Engineer · Nebius'}).body,'Engineer · Nebius: 5 left: Visa, Notice period. Required filled: 7 of 12.');
});
test('the notice names the job, else the session, never "this job" when either is known',()=>{
  setLocale('en');
  assert.equal(noticeName({title:'Engineer',company:'GitLab'},null),'Engineer · GitLab');
  assert.equal(noticeName(null,{title:'Engineer',company:'Amazon'}),'Engineer · Amazon');
  assert.equal(noticeName(null,{company:'Amazon'}),'Amazon');
  assert.equal(noticeName(null,null),t('serverNotice.thisJob'));
});
test('local launcher fallback translates while raw message/job and authorization response stay unchanged',async()=>{
  const source=read('server-routes.js').match(/async function handleClaudeNotify\([\s\S]*?\n}\n/)[0];
  const notices=[],headers=[],bodies=[];
  const handle=new Function('notify','t','jsonHeaders','jsonBody',`${source};return handleClaudeNotify;`)((...args)=>notices.push(args),t,(_res,status)=>headers.push(status),(_res,value)=>bodies.push(value));
  const message='Provider {count} <keep> $&',job='Employer {where}';
  for(const locale of SUPPORTED_LOCALES) {
    setLocale(locale);await handle({method:'POST',headers:{'x-jobadabra':'launcher'}},{},Buffer.from(new URLSearchParams({message}).toString()));
    assert.deepEqual(notices.at(-1),['Jobadabra · '+t('serverNotice.application'),message,{view:'sessions'},'info']);
    await handle({method:'POST',headers:{'x-jobadabra':'launcher'}},{},Buffer.from(new URLSearchParams({message,job}).toString()));
    assert.equal(notices.at(-1)[0],'Jobadabra · '+job);assert.equal(notices.at(-1)[1],message);
    assert.equal(headers.at(-1),200);assert.deepEqual(bodies.at(-1),{ok:true});
  }
  const before=notices.length;await handle({method:'POST',headers:{origin:'https://foreign.test'}},{},Buffer.from(new URLSearchParams({message}).toString()));
  assert.equal(notices.length,before);assert.equal(headers.at(-1),403);assert.deepEqual(bodies.at(-1),{ok:false});
});
test('waiting notice retains its once-per-run throttle and exact focus callback',()=>{
  const source=read('ext-server-handlers.js').match(/visits\.onWaiting\(\(\) => \{[\s\S]*?\n  \}\);/)[0];
  const notices=[],focus=[];let callback,now=1000000;
  new Function('notify','visits','t','Date','own','NO_PLACE',`let waitingSaid=0;${source}`)((...args)=>notices.push(args),{onWaiting:fn=>{callback=fn;},focusBrowser:()=>focus.push('same-browser')},t,{now:()=>now},key=>key,{outside:'outside'});
  setLocale('ru');callback();assert.equal(notices[0][0],t('serverNotice.waitingTitle'));assert.equal(notices[0][3],'warn');
  const {popup}=notices[0][4];assert.equal(popup.yes,'ownPopup.showChrome');assert.equal(popup.atOnce,true);
  popup.run();assert.deepEqual(focus,['same-browser']);callback();assert.equal(notices.length,1);
  now+=10*60000;setLocale('ro');callback();assert.equal(notices.length,2);assert.equal(notices[1][0],t('serverNotice.waitingTitle'));
});
test('learned notice plurals and fallback labels never reinterpret interpolated company text',()=>{
  const company='Company {count} <keep> $&';
  for(const locale of SUPPORTED_LOCALES)for(const count of [1,2,5,20]) {
    setLocale(locale);for(const key of ['rememberedBody','learnedBody','questionBody']) {
      const text=t('serverNotice.'+key,{count,company});assert.ok(text.includes(company),locale+'.'+key);assert.ok(text.includes(String(count)));
    }
  }
});
test('Applied display location changes only notice copy and keeps job target and successful response shape',()=>{
  const source=read('server-env.js').match(/const where = notionGate\.notionInUse\(storage\)[\s\S]*?return \{ok: true, message:[^\n]+/)[0];
  const job={title:'Role {where}',company:'Company <keep>',url:'https://fictional.test',code:'same-code'},notices=[];
  const display=new Function('notionGate','storage','notify','jobName','job','t',source);
  for(const locale of SUPPORTED_LOCALES)for(const notion of [false,true]) {
    setLocale(locale);const result=display({notionInUse:()=>notion},{},(...args)=>notices.push(args),()=>job.title+' · '+job.company,job,t);
    const where=t('serverNotice.'+(notion?'whereNotion':'whereApp'));
    assert.deepEqual(result,{ok:true,message:t('serverNotice.appliedMessage',{where})});
    const notice=notices.at(-1);assert.ok(notice[1].includes(job.title+' · '+job.company));assert.ok(notice[1].includes(where));
    assert.deepEqual(notice.slice(2),[{view:'jobs',job:'same-code'},'good']);
  }
});
test('learned/salary/question producer branches keep counts, targets and fallback inputs',()=>{
  const source=read('server-env.js').split('\n').filter(line=>/if \((taught|seeded|added)\) notify\(/.test(line)).join('\n');
  assert.equal(source.split('\n').length,3);
  const notices=[],draw=new Function('notify','t','job','taught','seeded','added',source);
  setLocale('ro');draw((...args)=>notices.push(args),t,{company:'Employer {count} <keep>'},2,1,20);
  assert.equal(notices.length,3);assert.ok(notices[0][1].includes('Employer {count} <keep>'));assert.ok(notices[2][1].includes('20 de întrebări'));
  assert.deepEqual(notices.map(notice=>notice.slice(2)),[[{view:'settings',section:'profile'},'good'],[{view:'settings',section:'profile'},'good'],[{view:'jobs'},'warn']]);
  draw((...args)=>notices.push(args),t,null,0,0,0);assert.equal(notices.length,3,'zero counts retain no-notification behavior');
});
test('version notices preserve store/folder decisions, exact versions and canonical diagnostic constant',()=>{
  const source=read('server-env.js');
  const token=source.match(/export const EXTENSION_CHANGED = ('[^\n]+');/)[1];
  const canonical=new Function('return '+token)();
  assert.equal(canonical,'extension changed: reload it (chrome://extensions → ↻ on Jobadabra); a development copy does not reload itself');
  const changedSource=source.match(/export function extensionChangedNote\([\s\S]*?\n}/)[0].replace('export ','');
  const changed=new Function('EXTENSION_CHANGED',changedSource+';return extensionChangedNote;')(canonical);
  const staleSource=source.match(/export function staleExtension\([\s\S]*?\n}/)[0].replace('export ','');
  const stale=new Function('t','STORE_EXTENSION_ID','checkedInId','newer',staleSource+';return staleExtension;')(t,'same-store','folder',newer);   // a copy is "stale" only when strictly older (10 Nov 2026), so the versions are real ones
  const version='0.9.100',latest='0.9.101';
  setLocale('en');const storeDiagnostic=stale(version,latest,'same-store'),folderDiagnostic=stale(version,latest,'folder');
  for(const locale of SUPPORTED_LOCALES) {
    setLocale(locale);
    assert.equal(stale(version,version),'');assert.equal(stale('',latest),'');
    assert.equal(stale(version,latest,'same-store'),storeDiagnostic);
    assert.equal(stale(version,latest,'folder'),folderDiagnostic);
    for(const key of ['versionStore','versionFolder']) { const display=t('serverNotice.'+key,{version,latest});assert.ok(display.includes(version));assert.ok(display.includes(latest)); }
    if(locale==='en') {assert.equal(t('serverNotice.versionStore',{version,latest}),storeDiagnostic);assert.equal(t('serverNotice.versionFolder',{version,latest}),folderDiagnostic);}
    const first=changed({boot:'same-boot',version:'0.9',at:100},null,{latest:'0.9',newest:()=>200});
    assert.deepEqual(first,{state:{boot:'same-boot',at:100,told:true},note:canonical});
    assert.equal(changed({boot:'same-boot',version:'0.9',at:100},first.state,{latest:'0.9',newest:()=>200}).note,'');
  }
});

test('Russian remembered-answer fallback agrees with the passive employer phrase',()=>{
  setLocale('ru');const company=t('serverNotice.secondEmployer');
  assert.equal(company,'другим работодателем');
  assert.match(t('serverNotice.rememberedBody',{count:2,company}),/запрошенных другим работодателем: сохранены как стандартные/);
  assert.match(t('serverNotice.rememberedBody',{count:1.5,company}),/Прежние ответы .* сохранены как стандартные/);
});
