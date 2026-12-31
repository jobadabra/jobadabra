// Reads what the copy on our servers is made of from the store on this computer, each record with its one normalised link (python -m src.stores server_copy).
import * as engine from './store/engine.js';

/** {applications, matches} from the active store; throws when it cannot be read, so nothing is taken for deleted. `run` is for tests. */
export const readTables = (storage, {run = engine.call} = {}) => run(storage, 'server_copy', 'read');
