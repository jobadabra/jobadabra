// A154 (22 Dec 2026, coordinator 27): after a Send with no confirmation, the page's own panel says what the drawer says, from one source (renderer/ready-groups.js sendTitleKey).
import assert from 'node:assert/strict';
import {test} from 'node:test';
import * as review from '../../../lib/review.js';
import {sessionCard} from '../../../renderer/live-card.js';
import {t} from '../../../i18n/index.js';

const session = {id: 's1', url: 'https://jobs.example.com/acme/apply/1', title: 'Platform Engineer', company: 'Acme', status: 'running'};
const form = {url: session.url, title: 'Apply', session: 's1', left: 0, total: 3, watch: []};   // the tab carries its session (bound by the extension)
const lost = {state: 'needs_user_handoff', reason: 'submission_outcome_unknown', submittedAt: Date.parse('2026-12-22T10:00:00Z')};
const panelTitle = background => { review._reset(); return review.report([{...session, background}], form).session.sendTitle; };

test('after a Send with no confirmation the panel gets the drawer\'s own title for each page state', () => {
  for (const afterPress of ['form', 'unsent', 'refused', 'spam', 'check_failed', 'moved', '']) {
    const background = {...lost, ...(afterPress ? {afterPress} : {})};
    assert.equal(panelTitle(background), sessionCard({background}).title, `after ${afterPress || 'nothing read'}`);
  }
  assert.equal(panelTitle({...lost, afterPress: 'refused'}), t('pagesApplying.refusedTitle'));
  assert.equal(panelTitle({...lost, afterPress: 'form'}), t('pagesApplying.formStillTitle'));
  assert.equal(panelTitle(lost), t('pagesApplying.wasItSent'));
});

// The owner, 22 Dec 2026, via coordinator 27: "Send pressed + page moved on → Sent, 'Not confirmed yet'", in the drawer as on the page.
test('a page that moved on after Send reads "Not confirmed yet" in the drawer and on the page, as its Sent row does', () => {
  const moved = {...lost, afterPress: 'moved'};
  assert.equal(panelTitle(moved), t('pagesApplying.notConfirmedYet'));
  assert.equal(sessionCard({background: moved}).title, t('pagesApplying.notConfirmedYet'));
});

test('no title before a Send, after a confirmed one, or when the app recorded it submitted', () => {
  assert.equal(panelTitle(undefined), undefined);
  assert.equal(panelTitle({state: 'ready_for_review'}), undefined);
  assert.equal(panelTitle({state: 'receipt_confirmed', unsurePress: true}), undefined);
  review._reset();
  assert.equal(review.report([{...session, outcome: 'submitted', background: lost}], form).session.sendTitle, undefined);
});

// A179 (live on 0.9.94): while a Send ran, the page's panel still said "Ready to submit" and offered its Fill.
test('A179: while a Send runs the panel gets the drawer\'s "Sending" title and no result to act on', () => {
  for (const background of [{state: 'ready_for_review', send: {step: 'checking', at: 1, since: 1}}, {state: 'submitting', submittedAt: 2}]) {
    review._reset();
    const said = review.report([{...session, background}], form).session;
    assert.deepEqual([said.sendTitle, said.sending, said.resultUnknown], [t('pagesApplying.sendingTitle'), true, undefined], background.state);
  }
});
