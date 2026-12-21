// Where "See what's new" goes for an offered version: its own page on the website once that answers 200, else the list of versions.
// Why (22 Dec 2026, A156, owner met it live): the app offers an update as soon as the GitHub release exists, but the site's notes are drafted by CI some minutes later, so the page answered 404 "No page for version 0.9.89".
// Invariants: one HEAD, a short wait, never throws; any answer but 200, an error or a timeout gives the list, which always exists.
// Guard: test/unit/main/changelog-link.test.js.
import {changelogList, changelogOf} from '../renderer/changelog-url.js';

const WAIT_MS = 4000;
/** The address for `version`: its page when the site has it, else the list. `fetcher` is fetch. -> string */
export async function changelogLink(version, fetcher = fetch) {
  if (typeof version !== 'string' || !/^[0-9][0-9a-z.+-]{0,40}$/i.test(version)) return changelogList;
  const page = changelogOf(version);
  try {
    const answer = await fetcher(page, {method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(WAIT_MS)});
    return answer.status === 200 ? page : changelogList;
  } catch { return changelogList; }
}
