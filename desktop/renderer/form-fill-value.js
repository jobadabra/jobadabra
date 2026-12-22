// The one way a filled field's value reads, on Reports → Form fills and in an application's Recorded answers (A68, 22 Dec 2026): the value, "Left empty", or "Not recorded".
import '../i18n/screens-pages.js';
import {t} from '../i18n/index.js';
import {el} from './components.js';

/** `row` ({filled, value}) -> the element that says what went into the field. A secret is never in a record (app-core/src/fill-values.js), so it reads "Not recorded". */
export function valueCell(row) {
  if (!row.filled) return el('span', 'muted', t('pagesFormFills.leftEmpty'));
  if (row.value === null || row.value === '') return el('span', 'muted', t('pagesFormFills.notRecorded'));
  return el('span', 'ff-value', String(row.value));
}
