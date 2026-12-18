// Actual completion and private error callbacks preserve raw data, targets, privacy and canonical records while localizing user framing.
import assert from 'node:assert/strict';
import {test, afterEach} from 'node:test';
import {notice} from '../../../lib/run-history.js';
import {createAppNotify} from '../../../lib/app-notify.js';
import {createWatcher} from '../../../lib/real-errors.js';
import {assertCatalogs} from '../../../../app-core/test/catalog-parity.js';
import {completionText} from '../../../i18n/completion-notices.js';
import {getLocale, setLocale} from '../../../i18n/index.js';
afterEach(() => setLocale('en'));
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const done = ['Find jobs done', 'Stellen suchen abgeschlossen', 'Recherche d’offres : opération terminée', 'Ricerca di offerte: operazione completata', 'Búsqueda de empleo: tarea completada', 'Căutarea locurilor de muncă: operațiune încheiată', 'Поиск вакансий: завершено'];

test('actual announceRuns callback selects saved language and keeps exact native/toast target', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-11-07T12:00:00Z')});
  for (const [index, locale] of locales.entries()) {
    let rows = []; const output = [], settings = {displayLanguage: locale};
    const storage = {settings: () => settings, readText: () => JSON.stringify(rows)};
    const app = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, getStorage: () => storage,
      targets: {clean: x => x}, toWindow: (...args) => output.push(args), getWindow: () => null});
    app.announceRuns(); setLocale('es');
    rows = [{id: 41, kind: 'search', ok: true, new: 40, endedAt: new Date().toISOString()}];
    app.announceRuns(); app.announceRuns();
    assert.equal(output.length, 1); assert.equal(output[0][1].title, done[index]);
    assert.deepEqual(output[0][1].target, {run: 41});
  }
});

test('all completion branches localize authored copy while raw result/update prose and canonical calls stay unchanged', () => {
  const raw = 'Raw this Mac <result> {count} Keychain ⌘K';
  for (const locale of locales) {
    const cases = [
      {kind: 'search', new: 0}, {kind: 'search', new: 1234, trigger: 'schedule', where: 'github'},
      {kind: 'search', endedByTime: true, new: 2, log: ['Employers: read 2 of 14 sites in the time']},
      {kind: 'search', endedByTime: true}, {kind: 'search', ok: false}, {kind: 'search', off: true},
      {kind: 'search', rescore: true, scored: 21}, {kind: 'search', rescore: true, warnings: ['Raw warning']},
      {kind: 'search', rescore: true, ok: false}, {kind: 'mail', updates: [raw]}, {kind: 'mail', result: '2 updates Raw'},
      ...['insight','interviewInsight','weekly','kits','today','scout','prepare','interview','add','rejection','prep','import','tailor'].map(kind => ({kind, result: raw})),
    ];
    for (const fields of cases) {
      const run = {id: 'raw-id', ok: true, ...fields}, wire = JSON.stringify(run), canonical = notice(run);
      const shown = notice(run, locale);
      assert.deepEqual(shown.target, canonical.target); assert.equal(JSON.stringify(run), wire);
      assert.deepEqual(notice(run), canonical);
      if (locale !== 'en') assert.notEqual(shown.title, canonical.title, `${locale}/${JSON.stringify(fields)}`);
      if (fields.result && fields.kind !== 'search' || fields.updates) assert.ok(shown.body.includes(fields.updates?.[0] || fields.result));
      assert.doesNotMatch(shown.title, /\{\w+\}/);
    }
    assert.equal(notice({kind: 'unknown'}, locale), null);
    assert.equal(notice({kind: 'mail', ok: true}, locale), null);
  }
});

test('actual private error watcher localizes only scrubbed framing per invocation, retains canonical Sentry and throttle', () => {
  const settings = {language: 'de'}, notices = [], reports = []; let now = 1000;
  const watch = createWatcher({locale: () => settings.language, notice: text => notices.push(text), sentry: (...args) => reports.push(args), now: () => now});
  const entry = {kind: 'fill', text: 'the page fill failed', fields: {error: 'Raw <exception> {name} ada@example.test', url: 'https://fictional.test/private?name=Ada', version: 'raw-version'}};
  watch([entry]); watch([entry]);
  assert.equal(notices.length, 1); assert.match(notices[0], /Ein Formular wurde nicht ausgefüllt/);
  assert.ok(notices[0].includes('Raw <exception> {name}')); assert.doesNotMatch(notices[0], /ada@example|private|name=Ada/);
  settings.language = 'ru'; now += 3600001; watch([entry]); assert.match(notices[1], /Форма не заполнена/);
  assert.deepEqual(reports[0], reports[2]);
  const canonical = []; createWatcher({notice: text => canonical.push(text)})([entry]);
  assert.match(canonical[0], /^⚠️ A form was not filled on fictional\.test\n/); assert.ok(!canonical[0].includes('raw-version'), 'the version stays in Sentry');
});


test('completion catalogs align every key, interpolation name and plural category', async () => {
  await assertCatalogs(locales, locale => import(`../../../i18n/catalogs/completion-notices/${locale}.js`));
});

test('counts and warning/partial verdicts use explicit presentation without inventing data', () => {
  for (const locale of locales) for (const count of [0, 1, 2, 5, 21, 1234]) {
    const run = {kind: 'search', ok: true, new: count};
    assert.equal(notice(run, locale).body, count ? completionText(locale, 'added', {count}) : completionText(locale, 'noAdded'));
    const warned = notice({...run, warned: true}, locale);
    assert.equal(warned.title, completionText(locale, 'warned', {name: completionText(locale, 'kind_search'), where: ''}));
    const partial = notice({...run, endedByTime: true}, locale);
    assert.equal(partial.title, completionText(locale, 'limitTitle', {name: completionText(locale, 'kind_search'), where: ''})); assert.doesNotMatch(partial.body, /undefined|NaN/);
    assert.ok(!partial.body.includes(completionText(locale, 'noAdded')));
    const scored = notice({...run, rescore: true, scored: count}, locale);
    assert.equal(scored.body, completionText(locale, 'scores', {count}));
  }
});

test('a search that read no employer site says so, never a time limit or "continues with the rest" (owner, 15 Dec 2026)', () => {
  const log = ['⏳ Reading employer job sites: 0 of 2379', 'Employers: read 0 of 2379 sites in the time; the next search continues with the other 2379.'];
  for (const locale of locales) {
    const said = notice({kind: 'search', trigger: 'schedule', ok: true, new: 0, endedByTime: true, log}, locale);
    assert.equal(said.title, completionText(locale, 'noSiteTitle', {name: completionText(locale, 'scheduled'), where: ''}));
    assert.notEqual(said.title, completionText(locale, 'limitTitle', {name: completionText(locale, 'scheduled'), where: ''}));
    assert.match(said.body, /2[,.\s\u00a0\u202f]?379/); assert.doesNotMatch(said.body, /undefined|NaN/);
  }
  const some = notice({kind: 'search', ok: true, new: 0, endedByTime: true, log: ['Employers: read 40 of 2379 sites in the time; the next search continues with the other 2339.']}, 'en');
  assert.match(some.title, /time limit/, 'a search that read some sites keeps its time-limit words');
});

test('actual not-checked announceRuns short-circuit uses saved language without changing target or canonical verdict', t => {
  t.mock.timers.enable({apis: ['Date'], now: Date.parse('2026-11-07T12:00:00Z')});
  const titles = ['Gmail check not checked', 'Gmail wurde nicht geprüft', 'Gmail non vérifié', 'Gmail non controllato', 'Gmail sin revisar', 'Gmail nu a fost verificat', 'Gmail не проверен'];
  for (const [index, locale] of locales.entries()) for (const off of [true, false]) {
    let rows = []; const output = [], storage = {settings: () => ({displayLanguage: locale}), readText: () => JSON.stringify(rows)};
    const app = createAppNotify({DEMO: false, Notification: {isSupported: () => false}, app: {}, getStorage: () => storage,
      targets: {clean: x => x}, toWindow: (...args) => output.push(args), getWindow: () => null});
    app.announceRuns(); setLocale('es');
    rows = [{id: 42, kind: 'mail', ok: false, off, problem: off ? '' : 'not checked: raw provider reason', endedAt: new Date().toISOString()}];
    const wire = JSON.stringify(rows); app.announceRuns(); app.announceRuns();
    assert.equal(output.length, 1); assert.equal(output[0][1].title, titles[index]);
    assert.deepEqual(output[0][1].target, {run: 42}); assert.equal(JSON.stringify(rows), wire);
    assert.equal(output[0][1].body, completionText(locale, off ? 'gmailDisconnected' : 'gmailWhy'));
  }
});

test('the actual partial-search notice reuses the same wording as the existing result card without ambient-locale dependence', async () => {
  const {partialWords} = await import('../../../renderer/find-card-model.js');
  const run = {id: 'raw-run', kind: 'search', ok: true, endedByTime: true, new: 2,
    log: ['Employers: read 2 of 14 sites in the time']};
  for (const locale of locales) {
    setLocale(locale); const expected = partialWords(run, run.new) + '.' + completionText(locale, 'look');
    setLocale('es'); assert.equal(notice(run, locale).body, expected); assert.equal(getLocale(), 'es');
  }
});

test('the interview reminder, the unread CV and a Gmail reason are said in the person\'s language', async () => {
  const {text} = await import('../../../lib/interview-reminders.js');
  const item = minutes => ({minutes, job: {company: 'Cedar Labs', title: 'Designer'}});
  assert.deepEqual(text(item(10)), {title: 'Interview with Cedar Labs starts in 10 minutes', body: 'Designer. Open Interviews to start the recording (tick that everyone agreed).'});
  const english = [0, 1, 10].map(minutes => text(item(minutes), 'en').title);
  assert.deepEqual(english, [0, 1, 10].map(minutes => text(item(minutes)).title), 'English keeps its words');
  for (const locale of locales.filter(each => each !== 'en')) {
    for (const [i, minutes] of [0, 1, 10].entries()) {
      const said = text(item(minutes), locale);
      assert.ok(said.title.includes('Cedar Labs') && said.title !== english[i] && !/[{}]/.test(said.title + said.body), `${locale}: ${said.title}`);
      assert.doesNotMatch(said.body, /Open Interviews/);
    }
    for (const key of ['cvUnreadTitle', 'cvUnreadBody', 'yourInterview']) assert.notEqual(completionText(locale, key), completionText('en', key), `${locale} ${key}`);
  }
});
