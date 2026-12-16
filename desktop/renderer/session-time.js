// One local clock for Jobs, batch cards and session timestamps.
import {date} from '../i18n/format.js';

/** Show a local weekday and 24-hour time. Missing or invalid timestamps stay blank. */
export function sessionTime(value) {
  if (value == null || !Number.isFinite(new Date(value).getTime())) return '';
  return date(value, {weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
}
