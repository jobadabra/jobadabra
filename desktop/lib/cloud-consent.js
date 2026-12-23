// The person's yes to sending applications (CV, letter, answers, profile) to our servers, as this computer keeps it: `settings.cloudConsent` {version, at}. One reader for every sender, so none can forget to ask.
// Owner, 13 Dec 2026 (relayed): "we should inform the user that his data leave the computer ... If they agree. we go forward and we keep their consent". The screen that asks is not live yet, so nobody has one.
// Invariant: anything but a yes to the current words counts as no. Guard: test/guards/safety/cloud-auto-consent.test.js.

/** The version of the words the person agrees to; new words that say more need a new number, and everybody is asked again. The site keeps the same number (jobadabra-web api/ready-consent.js). */
export const CONSENT_VERSION = 1;

/** The version of the yes to 7 more days for a filled form not sent yet (i18n/catalogs/pages/held-copy.js): a yes of its own, `settings.heldCopy` {version, answer: 'yes' | 'no', at}. No answer = 24 hours. */
export const COPY_VERSION = 1;

/** Whether the person said yes to the current words. */
export const cloudYes = storage => {
  const given = storage.settings().cloudConsent;
  return given?.version === CONSENT_VERSION && Number.isFinite(Date.parse(given.at));
};
