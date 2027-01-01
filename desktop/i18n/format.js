// Display formatting follows the chosen app language while callers retain currency and time-zone semantics.
import {getLocale} from './index.js';

/** Format a numeric value for the app language, preserving caller-supplied currency/unit options. */
export const number = (value, options = {}) => new Intl.NumberFormat(getLocale(), options).format(value);
/** Format an existing date with caller-owned time-zone and precision options. An unreadable or missing time is blank, and the log names who asked. */
export function date(value, options = {}) {
  const at = value instanceof Date ? value : new Date(value);
  // Why (2 Jan 2027): one row with a time that could not be read threw "Invalid time value" and stopped whatever was being drawn. The value itself is not logged: it comes from a person's data.
  if (Number.isNaN(at.getTime())) { console.warn('date: not a time', new Error().stack?.split('\n')[2]?.trim()); return ''; }
  return new Intl.DateTimeFormat(getLocale(), options).format(at);
}
/** Format a relative duration using locale grammar, including translated today/yesterday where applicable. */
export const relative = (value, unit, options = {}) => new Intl.RelativeTimeFormat(getLocale(), {numeric: 'auto', ...options}).format(value, unit);
