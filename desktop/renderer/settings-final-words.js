// Known Settings display labels follow the active locale while storage, channel IDs and unknown raw labels remain canonical.
import {settingsText as words} from '../i18n/settings-native.js';

/** Display known notification-channel names without changing their saved identifiers or order. */
export function channelNames(channels) {
  const keys = {email: 'channelEmail', app: 'channelApp', telegram: 'channelTelegram'};
  return channels.length ? channels.map(name => keys[name] ? words(keys[name]) : name).join(', ') : words('channelNothing');
}

/** Resolve the displayed day independently of the canonical today filter/IPC token. */
export function logDay(day, format) { return day === 'today' ? words('today') : format(day); }
