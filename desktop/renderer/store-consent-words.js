// The words of the two server-store consents, exactly as the owner approved them on 31 Dec 2026, with the short heading over the sensitive question (approved the same day) (private jobadabra-web spec 2026-12-30-server-store-design.md, "The words"). A changed word goes back to the owner,
// and a changed meaning is a new version (lib/store-consent.js WORDS). English only until the owner approves a translation.
export const STORE_WORDS = {
  title: 'Keep a copy on Jobadabra\'s servers?',
  text: 'Your profile, CV, letters, answers, jobs and applications, encrypted. You get them back on a new computer, and we can work while this one is off. Our servers can read them. Delete any time.',
  yes: 'Keep a copy', no: 'Not now',
};
export const SENSITIVE_WORDS = {
  title: 'Keep sensitive details too?',
  text: ['Also keep on our servers what you told us about health, disability, ethnicity or race, religion or philosophical beliefs, sexual orientation, sex life, political opinions, trade-union membership, criminal record, and genetic or biometric data, in your answers or your profile?',
    'We use it to restore it to you, to search and score jobs while your computer is off, and, when you use them, to write letters and application answers, tailor your CV, fill forms that ask and prepare you for interviews. For this it is sent to an AI: the one you chose in Settings or, for the search while your computer is off, the AI built into Jobadabra.'],
  yes: 'Yes, keep them', no: 'No',
};
