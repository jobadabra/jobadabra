// How often each job runs, chosen by the user (Settings → How often), as GitHub Actions schedules.
// Times are picked in the user's own time zone; GitHub schedules are UTC, so they're converted here
// (a daylight-saving change shifts them by an hour until the next update).
// scout is off for new installs: one central scout finds employers for everyone and the app downloads its index
// (src/employer_index.py). Installs set up before that keep their daily pace (migrate.js → pinScoutSchedule): their scheduled search ends with it (lib/search-steps.js scoutDue).
// mail: twice a day by default (owner, 12 Dec 2026: "So let's make the gmail check twice a day", "by default"): each check is paid Truto calls past
// the free allowance; a saved choice stays as it was.
// ready: twice a day by default, for installs that already exist too (owner, 13 Dec 2026); it never submits, and no run starts before the person was told (settings.readyToldAt, lib/scheduled-apply.js). apply: off.
export const DEFAULTS = {search: 4, insights: 'daily', scout: 'off', mail: 2, ready: 2, apply: 0};
export const CHOICES = {
  search: [1, 2, 3, 4, 6, 8, 12, 24, 0],   // hours between searches; 0 = off
  insights: ['daily', 'off'],              // morning insight (and the Monday weekly report)
  scout: ['daily', 'weekly', 'off'],
  mail: [1, 2, 3, 6, 0],                    // times a day; 0 = off
  ready: [0, 1, 2],                        // Ready to send, times a day; 0 = off
  apply: [0, 1, 2],                        // Apply for me, times a day; 0 = off
};
export const MAIL_HOURS = {1: [8], 2: [8, 18], 3: [7, 12, 18], 6: [7, 10, 13, 16, 19, 22]};

// Ready to send and Apply for me run on this computer only, while the app is open (lib/scheduled-apply.js); they are never a GitHub schedule (owner, 13 Dec 2026: 09:00 and 17:00).
export const APPLY_HOURS = {1: [9], 2: [9, 17]};

export function cadence(settings = {}) {
  return {...DEFAULTS, ...(settings.schedule || {})};
}

// A local hour:minute as a UTC cron minute and hour, for this Mac's current offset from UTC.
function utc(hour, minute, offsetMinutes) {
  const total = ((hour * 60 + minute - offsetMinutes) % 1440 + 1440) % 1440;
  return {minute: total % 60, hour: Math.floor(total / 60)};
}

// {daily.yml: cron or null (off), scout.yml: null, mail.yml: …}
export function crons(settings, offsetMinutes = -new Date().getTimezoneOffset()) {
  const {search, mail} = cadence(settings);
  const at = (hours, minute) => {
    const times = hours.map(hour => utc(hour, minute, offsetMinutes));
    const minutes = [...new Set(times.map(t => t.minute))];
    if (minutes.length === 1) return `${minutes[0]} ${times.map(t => t.hour).sort((a, b) => a - b).join(',')} * * *`;
    return `${times[0].minute} ${times[0].hour} * * *`;  // offsets like +05:45: keep the first time only
  };
  let daily = null;
  if (search === 24) daily = at([7], 30);
  else if (search > 0) daily = at(Array.from({length: 24 / search}, (_, i) => (7 + i * search) % 24), 30);
  return {
    'daily.yml': daily,
    'scout.yml': null,   // the employer finder has no timer of its own (owner, 12 Dec 2026): null takes it off a repo that still has one
    'mail.yml': mail > 0 ? at(MAIL_HOURS[mail], 0) : null,
  };
}

// The template's schedule set to `cron`, or removed (manual and bot-started runs still work).
export function withSchedule(yaml, cron) {
  yaml = yaml.replace(/\r\n/g, '\n');  // a Windows checkout may have given the template CRLF endings
  const block = /  schedule:\n    - cron: '[^']*'\n/;
  const schedule = cron ? `  schedule:\n    - cron: '${cron}'\n` : '';
  if (block.test(yaml)) return yaml.replace(block, schedule);
  // Templates ship without one: add it after the "on:" line (and its comment).
  return yaml.replace(/^on:\n(  #[^\n]*\n)?/m, match => match + schedule);
}
