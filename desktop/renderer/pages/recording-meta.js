// The line under a recording's title on Interviews → Recordings: when, how long, its state and where it is kept, each said once. Guarded by test/unit/renderer/recording-meta.test.js.

// The name startRecording (lib/interviews.js) gives a recording: it already says when.
const OWN_TITLE = /^Interview \d{1,2} [A-Z][a-z]{2,3} \d\d:\d\d$/;

/** The parts to show. Why (3 Jan 2027, the owner's app after the move): "Interview 17 Nov 20:25" stood over "Nov 18, 03:25 AM" (two time zones), "Not transcribed" stood twice in a row,
 * and a recording the account held said "Stored on this Mac". `inAccount`: lib/interview-handlers.js found its file there. */
export function recordingMeta(draft, {when, length, state, pillSays, notion, local}) {
  return [OWN_TITLE.test(draft.title || '') ? '' : when, length, state === pillSays ? '' : state,
    draft.pageUrl ? notion : draft.inAccount ? '' : local].filter(Boolean);
}
