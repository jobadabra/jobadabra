// Pure: what the "answer here or open in Chrome" pop-up's close means (pages/answer-here-dialog.js draws it). Guard test/unit/renderer/answer-here-choice.test.js.

/** `how`: 'save' | 'chrome' | anything else (Close, Esc); `typed`: the box. -> {answer} | {chrome: true} | null. Save with an empty box is no answer. */
export function choiceOf(how, typed) {
  const answer = String(typed || '').trim();
  if (how === 'save') return answer ? {answer} : null;
  return how === 'chrome' ? {chrome: true} : null;
}
