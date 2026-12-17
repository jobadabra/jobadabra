// One local clock for Jobs, batch cards and session timestamps.
import {date} from '../i18n/format.js';

/** Show a local weekday and 24-hour time. Missing or invalid timestamps stay blank. */
export function sessionTime(value) {
  if (value == null || !Number.isFinite(new Date(value).getTime())) return '';
  return date(value, {weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'});
}

const two = number => String(number).padStart(2, '0');
/** The local day (YYYY-MM-DD) of a timestamp (ms or an ISO time, as a session's startedAt), for a date field; missing or invalid stays ''. */
export function sessionDay(value) {
  const at = typeof value === 'number' ? value : Date.parse(String(value ?? ''));
  if (!Number.isFinite(at) || at <= 0) return '';
  const day = new Date(at);
  return `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;
}
