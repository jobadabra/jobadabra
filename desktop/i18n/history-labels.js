// Project only the two canonical app-owned history reasons; stored rows and arbitrary explanations remain original.
import {registerMessages, SUPPORTED_LOCALES, t} from './index.js';
import {rows} from './catalogs/history-labels.js';
for (const [column, locale] of SUPPORTED_LOCALES.entries()) registerMessages(locale, 'historyLabels', Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[column]])));
// What the change list stores (lib/desktop-ai-changes.js MOVED decides by these exact words whether a change can be undone): kept as written on every install, shown with the tab's name of today.
const reasons = {...Object.fromEntries(Object.entries(rows).map(([key, values]) => [values[0], key])), 'It moved to Your details; change it there.': 'moved'};

/** Translate a known producer-owned history reason at display time; preserve every unknown explanation exactly. */
export function historyReason(value) { return Object.hasOwn(reasons, value) ? t(`historyLabels.${reasons[value]}`) : value; }
