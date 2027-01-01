// The person's digest minimum for the iPhone's copy (lib/phone-lists-read.js): the saved preferences, or nothing when they cannot be read.
export function readPreferences(storage) {
  try { return JSON.parse(storage.readText('config/preferences.json') || 'null'); } catch { return null; }
}
