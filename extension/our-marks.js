// Our own marks on the answers page ("❓", "(guess)"), which are never an answer on an employer's form (A229, seen live 22 Dec 2026).
// The same list as app-core/src/declared-facts.js APP_WORDS and the page scripts' copies (app-core/test/our-marks.test.js).
export const OUR_MARK = /\((?:new|guess|two answers:[^()]*)\)|❓/i;
