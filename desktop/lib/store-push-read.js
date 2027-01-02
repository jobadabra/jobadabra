// Reads what the copy on our servers is made of from the store on this computer, each record with its one normalised link (python -m src.stores server_copy).
import * as engine from './store/engine.js';
import {movedHere} from './store/device.js';
import {FIELDS} from './store-push.js';

/**
 * {applications, matches} from the active store; throws when it cannot be read, so nothing is taken for deleted. `run` is for tests.
 * Only what can leave is read (FIELDS); an account that moved sends no records, so of each row only its link is read.
 */
export const readTables = (storage, {run = engine.call, moved = movedHere(storage)} = {}) =>
  run(storage, 'server_copy', 'read', {fields: moved ? [] : [...new Set(Object.values(FIELDS).flat())]});

/** {url: its one normalised link} for the Applying rows' links, by the same rule as the records'; throws when it cannot be had. */
export const readLinks = async (storage, urls, {run = engine.call} = {}) => (urls.length ? run(storage, 'server_copy', 'keys', {urls}) : {});
