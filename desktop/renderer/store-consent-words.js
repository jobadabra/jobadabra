// The words of the one server-store consent, shown once, as the owner decided them on 31 Dec 2026 (passed on by the Coordinator session). A changed word goes back to the owner,
// and a changed meaning is a new version (the version the record of the yes carries, lib/store-consent.js, which arrives with #5489). English only until the owner approves a translation.
export const STORE_WORDS = {
  title: 'Keep a copy on Jobadabra\'s servers?',
  text: 'Your profile, CV, letters, answers, jobs and applications, encrypted. You get them back on a new computer, and we can work while this one is off. Our servers can read them. '
    + 'Your profile and search settings are stored as you wrote them, including anything sensitive in them, such as health or religion. Answers to private questions on forms stay on this computer. Delete any time.',
  yes: 'Keep a copy', no: 'Not now',
};
// Asked once per phone. Owner, 31 Dec 2026, asked via AskUserQuestion with these exact words (title, text, "Allow" / "Not now"): "Yes, as written". A changed word needs a new yes and a new PHONE_WORDS_VERSION (lib/store-ask.js).
export const PHONE_COPY_WORDS = {
  title: 'Let this iPhone read your copy?',
  text: 'It can read Focus, Jobs and Applying from the copy on Jobadabra\'s servers, also while this computer is off.',
  yes: 'Allow', no: 'Not now',
};
// Said when "Allow" did not reach our site (owner, 31 Dec 2026, asked via AskUserQuestion: "Yes, as written").
export const PHONE_FAILED_WORDS = {title: 'The iPhone was not allowed yet', body: 'Jobadabra could not be reached. You will be asked again next time you open the app.'};
