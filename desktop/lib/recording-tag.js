// Which kept recordings a deleted interview takes with it. A recording's name holds its interview's id in brackets: the whole of it, or only its first 8
// characters in one kept before. Two interviews made close together can begin alike, so 8 characters alone delete only when exactly one interview fits them.
const bare = id => String(id || '').replace(/-/g, '');

/** -> the bracket a new recording is named with. */
export const tagFor = pageId => `[${bare(pageId)}]`;

/** -> 'delete' | 'keep' (it may be another's) | '' (not this interview's). `ids`: every interview there is, the one being deleted included. */
export function belongs(name, pageId, ids) {
  const tag = /\[([^\]]+)\]/.exec(name)?.[1], id = bare(pageId);
  if (!tag || !id) return '';
  if (tag === id) return 'delete';
  if (tag !== id.slice(0, 8)) return '';
  return ids.filter(each => bare(each).startsWith(tag)).length === 1 ? 'delete' : 'keep';
}
