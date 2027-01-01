// The words of the one server-store consent, shown once: version 3, jobs and applications only, as the owner approved them on 1 Jan 2027 (passed on by the Coordinator session). A changed word goes back
// to the owner, and a changed meaning is a new version (the version the record of the yes carries, lib/store-consent.js). English only until the owner approves a translation.
export const STORE_WORDS = {
  title: 'Keep a copy on Jobadabra\'s servers?',
  text: 'Your jobs and applications, encrypted, so your iPhone can show them while this computer is off. Our servers can read them. Delete any time.',
  yes: 'Keep a copy', no: 'Not now',
};
// Asked once per phone. Owner, 31 Dec 2026, asked via AskUserQuestion with these exact words (title, text, "Allow" / "Not now"): "Yes, as written". A changed word needs a new yes and a new PHONE_WORDS_VERSION (lib/store-ask.js).
export const PHONE_COPY_WORDS = {
  title: 'Let this iPhone read your copy?',
  text: 'It can read Focus, Jobs and Applying from the copy on Jobadabra\'s servers, also while this computer is off.',
  yes: 'Allow', no: 'Not now',
};
// The same question once the data is on our servers, where there is no copy and the iPhone changes things too (owner, 2 Jan 2027, these exact words, passed on by the Coordinator session).
export const PHONE_MOVED_WORDS = {
  title: 'Let this iPhone use your data on our servers?',
  text: 'It can show and change your Focus, Jobs and Applying, also while this computer is off.',
  yes: 'Allow', no: 'Not now',
};
// Said when "Allow" did not reach our site (owner, 31 Dec 2026, asked via AskUserQuestion: "Yes, as written").
export const PHONE_FAILED_WORDS = {title: 'The iPhone was not allowed yet', body: 'Jobadabra could not be reached. You will be asked again next time you open the app.'};
