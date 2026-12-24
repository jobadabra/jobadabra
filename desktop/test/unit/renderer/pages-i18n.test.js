// Dynamic page localization: catalog parity and explicit boundaries preserve applicant content.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {test} from 'node:test';
import '../../../i18n/screens-pages.js';
import {setLocale, t} from '../../../i18n/index.js';
import {install} from '../../tiny-dom.js';

const root = new URL('../../../', import.meta.url);
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
// These small phrases have the same correct spelling in English and the named language.
const sameSpelling = new Set(['ready-review.js/fr/cv', 'ready-review.js/it/cv', 'ready-review.js/es/cv', 'ready-review.js/ro/cv', 'short-settings.js/ro/m325','short-settings.js/fr/m322', 'short-settings.js/fr/m355', 'short-settings.js/fr/m359','short-ready.js/de/m293','short-jobs.js/fr/m141','short-jobs.js/de/m184', 'short-jobs.js/fr/m200','short-activity.js/fr/m4', 'short-activity.js/es/m4','dynamic-profile-ready.js/fr/page','status.js/it/no', 'status.js/es/no', 'status.js/fr/question', 'next-step.js/fr/lineAnswer', 'count-nouns.js/fr/suggestion', 'count-nouns.js/fr/site', 'count-nouns.js/fr/version', 'dynamic-cv-data.js/de/inNotion', 'dynamic-cv-data.js/it/inNotion',
  'common.js/fr/remoteEurope', 'step-mark.js/fr/questions', 'find-row.js/de/details', 'find-row.js/fr/minutes', 'find-row.js/it/minutes', 'find-row.js/es/minutes', 'find-row.js/ro/minutes',
  'form-fills.js/de/seconds', 'form-fills.js/fr/seconds', 'form-fills.js/it/seconds', 'form-fills.js/es/seconds', 'form-fills.js/ro/seconds', 'form-fills.js/fr/minSeconds', 'form-fills.js/it/minSeconds', 'form-fills.js/es/minSeconds', 'form-fills.js/ro/minSeconds',   // s and min are the unit symbols in these languages
  ...['de', 'fr', 'it', 'es', 'ro', 'ru'].map(locale => `phone.js/${locale}/name`)]);   // iPhone is a product name
const parameters = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort();

function checkMessageForms(file, locale, key, value, english) {
  const forms = typeof value === 'string' ? [['other', value]] : Object.entries(value);
  const fallback = typeof english === 'string' ? english : english.other;
  assert.ok(forms.length);
  for (const [category, form] of forms) {
    const expected = typeof english === 'string' ? english : english[category] || fallback;
    assert.equal(typeof form, 'string');
    assert.deepEqual(parameters(form), parameters(expected), `${locale}.${key}`);
    if (locale !== 'en' && !sameSpelling.has(`${file}/${locale}/${key}`)) assert.notEqual(form, fallback, `${locale}.${key}: real translation`);
  }
}

function checkLocaleMessages(file, locale, messages, keys) {
  assert.deepEqual(Object.keys(messages[locale]).sort(), keys, `${file}: ${locale} keys`);
  for (const key of keys) {
    const value = messages[locale][key];
    checkMessageForms(file, locale, key, value, messages.en[key]);
    if (typeof value !== 'object') continue;
    for (const category of new Intl.PluralRules(locale).resolvedOptions().pluralCategories) {
      assert.ok(Object.hasOwn(value, category), `${locale}.${key}.${category}: explicit plural form`);
    }
  }
}

test('page catalogs provide seven real translations with matching interpolation', async () => {
  const dir = new URL('i18n/catalogs/pages/', root);
  const files = fs.readdirSync(dir).filter(file => file.endsWith('.js'));
  assert.ok(files.length);
  for (const file of files) {
    const {messages} = await import(new URL(file, dir));
    const keys = Object.keys(messages.en).sort();
    for (const locale of locales) checkLocaleMessages(file, locale, messages, keys);
  }
});

test('page display copy uses explicit keys while workflow identifiers remain unchanged', () => {
  const actions = fs.readFileSync(new URL('renderer/pages/session-actions.js', root), 'utf8');
  assert.match(actions, /stage: 'Applied', status: 'applied'/);
  assert.match(actions, /result\?\.error \|\| t\('pagesCommon\.tryAgain'\)/);
});


test('board counts use Russian and Romanian categories, preserving English', () => {
  try {
    setLocale('ru');
    assert.equal(t('pagesCounts.board', {count: 1}), '1 отклик на доске');
    assert.equal(t('pagesCounts.board', {count: 2}), '2 отклика на доске');
    assert.equal(t('pagesCounts.board', {count: 5}), '5 откликов на доске');
    setLocale('ro');
    assert.equal(t('pagesCounts.board', {count: 1}), '1 candidatură pe panou');
    assert.equal(t('pagesCounts.board', {count: 2}), '2 candidaturi pe panou');
    assert.equal(t('pagesCounts.board', {count: 20}), '20 de candidaturi pe panou');
    setLocale('en');
    assert.equal(t('pagesCounts.board', {count: 1}), '1 application on the board');
    assert.equal(t('pagesCounts.board', {count: 2}), '2 applications on the board');
  } finally { setLocale('en'); }
});

test('counted page nouns use native categories without translating noun identifiers', async () => {
  const {counted} = await import('../../../renderer/pages/page-counts.js');
  try {
    setLocale('ru');
    assert.equal(counted('job', 1), '1 вакансия');
    assert.equal(counted('job', 2), '2 вакансии');
    assert.equal(counted('job', 5), '5 вакансий');
    setLocale('ro');
    assert.equal(counted('site', 1), '1 site');
    assert.equal(counted('site', 2), '2 site-uri');
    assert.equal(counted('site', 20), '20 de site-uri');
  } finally { setLocale('en'); }
});

test('stored completion receipts keep their identifiers and user answers while their labels translate', async () => {
  const {outcomeLabel} = await import('../../../renderer/pages/session-outcomes.js');
  try {
    setLocale('ru');
    assert.equal(outcomeLabel('Filled in the form'), 'Заполнено в форме');
    assert.equal(outcomeLabel('Ticked in the form'), 'Отмечено в форме');
    assert.equal(outcomeLabel('Checked'), 'Проверено');
    assert.equal(outcomeLabel('To send: <em>Original answer</em>'), 'К отправке: <em>Original answer</em>');
    assert.equal(outcomeLabel('user-written content'), 'user-written content');
  } finally { setLocale('en'); }
});

test('a ready interview transcript keeps its Review & save action in Russian', async () => {
  const body = install();
  globalThis.window.pilot = {state: async () => ({settings: {}}), interviews: {}};
  for (const id of ['iv-drafts-block', 'iv-unsaved', 'iv-drafts']) {
    const node = globalThis.document.createElement('div'); node.id = id; body.append(node);
  }
  const {renderDrafts} = await import('../../../renderer/pages/interview-lists.js');
  let opened = '';
  try {
    setLocale('ru');
    renderDrafts([{id: 'fictional-draft', status: 'ready', kind: 'audio', createdAt: '2026-11-01T12:00:00Z', title: 'Fictional interview'}],
      {openId: () => '', openDraft: id => { opened = id; }});
    const button = body.querySelector('.iv-main');
    assert.equal(button.textContent, t('pagesJobs.reviewSave'));
    button.click();
    assert.equal(opened, 'fictional-draft');
  } finally { setLocale('en'); }
});

test('stored status, kind and error identifiers are never translated in comparisons', () => {
  for (const file of ['interview-lists', 'jobs-lead', 'linkedin-import', 'contact-proposals']) {
    const source = fs.readFileSync(new URL(`renderer/pages/${file}.js`, root), 'utf8');
    assert.doesNotMatch(source, /(?:draft\.status|v\.kind|item\.chip|result\.error)\s*[!=]==\s*t\(/, file);
  }
});

test('stage display labels preserve stored and unknown stages', async () => {
  const {stageName} = await import('../../../renderer/pages/page-labels.js');
  try {
    setLocale('ru');
    assert.equal(stageName('Applied'), 'Отклик отправлен');
    assert.equal(stageName('Withdrawn'), 'Отозвано');
    assert.equal(stageName('Custom stage <text>'), 'Custom stage <text>');
    setLocale('en');
    assert.equal(stageName('Kit ready'), 'Saved');
  } finally { setLocale('en'); }
});

test('every explicit page catalog reference resolves in English', () => {
  setLocale('en');
  const dir = new URL('renderer/pages/', root);
  for (const file of fs.readdirSync(dir).filter(file => file.endsWith('.js'))) {
    if (['core.js', 'shared.js', 'nav.js', 'startup.js', 'language.js'].includes(file)) continue;
    const source = fs.readFileSync(new URL(file, dir), 'utf8');
    for (const [, key] of source.matchAll(/['"](pages[A-Z][\w]*\.[\w]+)['"]/g)) {
      assert.notEqual(t(key), key, `${file}: ${key}`);
    }
  }
});

test('unnamed field summaries keep the marker consumed by proposal-pick while the title translates', () => {
  const source = fs.readFileSync(new URL('renderer/pages/session-needs.js', root), 'utf8');
  const body = source.match(/export (function emptyFields[\s\S]*?\n\})/)[1];
  const states = new Map([['localized-summary', {left: 3, pending: []}]]);
  const emptyFields = new Function('reviewStates', 'agreeLabel', 'sameQuestion', 't', `${body}; return emptyFields;`)(states, () => '', () => false, t);
  try {
    setLocale('de');
    assert.deepEqual(emptyFields({id: 'localized-summary'}, []), ['3 more fields']);
    assert.match(source, /titleLine\(more \? t\('pagesDynamicSessionReports\.m350'/);
    assert.equal(t('pagesDynamicSessionReports.m350', {unnamed: 3, count: 3}), '3 weitere Felder');
  } finally { setLocale('en'); }
});

test('the Recorded answers fold translates the count of listed answers', () => {
  const source = fs.readFileSync(new URL('renderer/pages/session-form-card.js', root), 'utf8');
  assert.match(source, /pagesSessionSimple\.filledAnswers/);
  try {
    setLocale('ru');
    assert.equal(t('pagesSessionSimple.filledAnswers', {count: 7}), 'Записанные ответы (7)');
  } finally { setLocale('en'); }
});
