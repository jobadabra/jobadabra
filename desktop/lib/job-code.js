// A job's short stable code, from its address: the same as the engine's `job_code` (src/notion/client.py), so the app, the engine and our site name one job alike.
import {createHash} from 'node:crypto';

/** The first 8 hex digits of the SHA-1 of the trimmed address. Pure; the same address always gives the same code, and an empty one a code of its own. */
export const jobCode = url => createHash('sha1').update(String(url || '').trim()).digest('hex').slice(0, 8);
