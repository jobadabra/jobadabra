// Whether a key or the settings mean Built-in (Free) AI: two pure tests, apart from lib/ai-free.js so that the document code (CV, letter) does not load the app with them.
// Why (30 Dec 2026, server prepares): our servers run the same CV and letter code; guard test/guards/rules/document-code-stands-alone.test.js.

// Our own keys: Free AI's JPF1.… and the founder/friend key (JP1.…) older apps used for the $1 credit.
export const isFreeKey = key => /^JPF?1\./.test(String(key || ''));

// Settings written by the credit (`aiTrial`) count as Free: those installs move over when the app starts (migrate).
export const isOn = settings => !!(settings?.aiFree || settings?.aiTrial);
// Free is in charge only while no other engine was picked after it: its flag stays on after a switch to Claude Code or Codex (Free itself is stored as 'api').
export const inCharge = settings => isOn(settings) && (!settings.aiEngine || settings.aiEngine === 'api');
