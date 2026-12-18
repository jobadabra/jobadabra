// "Turn on LinkedIn" sign-in window (owner, 3 Nov 2026: "Both: window first"; spec docs/superpowers/specs/2026-10-31-linkedin-headless-design.md "Sign-in window"): a Jobadabra window on
// LinkedIn's own sign-in page. The person types their password THERE; this module never sees it, only the two session cookies LinkedIn sets once they are in. It disguises nothing (Electron's
// own honest user agent), solves no check (a checkpoint page is the person's to finish, or to close), and keeps nothing: the window's storage is its own in-memory partition, cleared when it
// ends. A sign-in provider's popup (Google, Apple: it needs window.opener) opens as a child of this window with the same limits (owner, 5 Nov 2026: "Allow popup, you try once"); the person types there too. The cookies go back to the caller (lib/linkedin-handlers.js -> linkedin-session.js -> Keychain); they are never logged. Guard: test/unit/main/linkedin-signin-window.test.js.
import {getLocale} from '../i18n/index.js';
import {openOutside} from './open-outside.js';
export const PARTITION = 'linkedin-signin';   // no "persist:" prefix = in memory only
export const COOKIE_URL = 'https://www.linkedin.com/';   // the cookies are read by this address, never by a domain filter (see look)
export const TIMEOUT_MS = 10 * 60 * 1000;
// Why (owner, 3 Dec 2026, live test from Indonesia: "It should be english"): a fresh window has no LinkedIn language, so LinkedIn picks one by location and ignores Accept-Language;
// it follows its `_l` parameter, so the page opens in the app's display language (i18n getLocale at the press).
const LINKEDIN_LANG = Object.freeze({en: 'en_US', de: 'de_DE', fr: 'fr_FR', it: 'it_IT', es: 'es_ES', ro: 'ro_RO', ru: 'ru_RU'});
export const startUrl = (locale = getLocale()) => `https://www.linkedin.com/login?_l=${LINKEDIN_LANG[locale] || LINKEDIN_LANG.en}`;
export const START_URL = startUrl('en');
const MAX_POPUPS = 3;   // popups open at once (the sign-in window itself not counted): a page cannot bury the person in windows
// LinkedIn pages that are part of signing in. li_at can exist while one of them is still on screen, so "signed in" needs the page to have left them too.
const SIGN_IN_PAGE = /^\/(login|uas|checkpoint|check|authwall|signup|add-phone)(\/|$)/;   // /check/add-phone is the phone interstitial

const onLinkedin = host => host === 'linkedin.com' || host.endsWith('.linkedin.com');
const hostOf = url => { try { return new URL(url).hostname.toLowerCase(); } catch { return ''; } };

/** The ONE verdict for "this person is now signed in": the window is on a LinkedIn page that is not a sign-in page, and LinkedIn set li_at. -> boolean. */
export function signedIn({url, cookies = []}) {
  let page;
  try { page = new URL(url); } catch { return false; }
  if (page.protocol !== 'https:' || !onLinkedin(page.hostname.toLowerCase()) || SIGN_IN_PAGE.test(page.pathname)) return false;
  return cookies.some(c => c?.name === 'li_at' && c.value && onLinkedin(String(c.domain || '').replace(/^\./, '').toLowerCase()));
}

/**
 * The window opener. `BrowserWindow`, `shell` and `hidden` come from the app (an e2e run never shows a window); `timeoutMs` is a test hook.
 * -> signIn(): Promise<{ok: true, cookies} | {ok: false, reason: 'cancelled' | 'timeout' | 'load-failed' | 'popup-ended'}>. Invariants: one window at a time (a second press brings it forward and shares its
 * answer); closing the window or 10 minutes is a cancel ('popup-ended' when a popup had opened: the app cannot read the provider's page, so it only says the sign-in there did not come through);
 * a page's popup (disposition 'new-window', https) is a hardened child window, any other new-window request is a link for the person's browser; children end with the window; storage is cleared on every end.
 */
export function createSignIn({BrowserWindow, shell, hidden = false, timeoutMs = TIMEOUT_MS}) {
  let current = null;
  return function signIn() {
    if (current) { current.win.show?.(); current.win.focus?.(); return current.promise; }
    const win = new BrowserWindow({width: 520, height: 760, title: 'Sign in to LinkedIn · Jobadabra', show: !hidden,
      webPreferences: {partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false}});
    const web = win.webContents, jar = web.session;
    let finish, popupOpened = false, ended = false;   // popupOpened: a popup to a page outside LinkedIn opened (the provider's), the only kind that makes 'popup-ended' true
    const children = new Set();
    const promise = new Promise(resolve => {
      let over = false;
      const timer = setTimeout(() => finish({ok: false, reason: 'timeout'}), timeoutMs);
      finish = async answer => {
        if (over) return;
        over = ended = true; clearTimeout(timer);
        for (const child of children) if (!child.isDestroyed?.()) child.destroy();
        if (!answer.ok && popupOpened && (answer.reason === 'cancelled' || answer.reason === 'timeout')) answer = {ok: false, reason: 'popup-ended'};
        // Why (independent review, 3 Nov 2026): `current` is released only after the storage is cleared, so a new press cannot open a window on the same partition that this clear then wipes.
        jar.cookies.removeListener('changed', onCookie);
        await Promise.resolve(jar.clearStorageData()).catch(() => {});
        current = null;
        if (!win.isDestroyed()) win.destroy();
        resolve(answer);
      };
    });
    current = {win, promise};
    // Why (independent review, 3 Nov 2026): did-navigate and did-stop-loading fire together, and the person may close the window mid-read; the window is checked again after the await.
    const look = async () => {
      if (win.isDestroyed()) return;
      // Why (owner's live test, 3 Dec 2026: signed in, the window stayed open): LinkedIn sets li_at on `.www.linkedin.com`, which Electron's {domain: 'linkedin.com'} filter leaves out;
      // the cookies of the address are every cookie LinkedIn's own pages are sent (`.linkedin.com` ones included).
      const cookies = await jar.cookies.get({url: COOKIE_URL}).catch(() => []);
      if (!win.isDestroyed() && signedIn({url: web.getURL(), cookies})) finish({ok: true, cookies});
    };
    for (const event of ['did-navigate', 'did-navigate-in-page', 'did-stop-loading']) web.on(event, look);
    // Why (tester's video, 16 Nov 2026: after "Continue with Google" the window reached "Feed | LinkedIn" and stayed open): the verdict needs the page AND li_at, which may arrive in
    // either order; LinkedIn can set li_at after the feed's last load event, so a new li_at in this window's jar asks again.
    const onCookie = (_event, cookie, _cause, removed) => { if (!removed && cookie?.name === 'li_at') look(); };
    jar.cookies.on('changed', onCookie);
    // Only LinkedIn's own pages load in this window; a link (a help page, a terms page) opens in the person's browser.
    const outside = url => { if (/^https:/.test(url)) openOutside(shell, url); };
    // Why (owner, 5 Nov 2026: "Allow popup, you try once"): a provider's sign-in popup talks back to the page through window.opener, which a page opened in Chrome does not have (it stayed blank). A popup is told from
    // a link by how it opens (Electron's 'new-window'), never by a host name; it gets the parent's webPreferences and permissions (it may go to any https page, its provider's), and a page cannot open more than MAX_POPUPS at once.
    const popupOptions = () => ({parent: win, width: 480, height: 680, show: !hidden, autoHideMenuBar: true,
      webPreferences: {partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false}});
    const harden = contents => {
      contents.setWindowOpenHandler(({url, disposition}) => {
        if (disposition === 'new-window' && (/^https:/.test(url) || url === 'about:blank') && children.size < MAX_POPUPS) {
          if (!onLinkedin(hostOf(url))) popupOpened = true;   // a LinkedIn help popup is not a provider's, so closing the window after it is a plain cancel
          return {action: 'allow', overrideBrowserWindowOptions: popupOptions()};
        }
        outside(url);
        return {action: 'deny'};
      });
      contents.on('did-create-window', child => {
        if (ended || win.isDestroyed()) { child.destroy(); return; }   // the sign-in ended while Electron was making it
        // A popup may go to any https page (its provider's), never to another scheme.
        for (const event of ['will-navigate', 'will-redirect']) child.webContents.on(event, (e, url) => { if (!/^https:/.test(url) && url !== 'about:blank') e.preventDefault(); });
        children.add(child);
        child.on('closed', () => children.delete(child));
        harden(child.webContents);
      });
    };
    harden(web);
    // will-redirect: a server 302 is not a will-navigate. The window grants no permission (camera, notifications, ...): it only signs in.
    for (const event of ['will-navigate', 'will-redirect']) web.on(event, (e, url) => { if (!onLinkedin(hostOf(url))) { e.preventDefault(); outside(url); } });
    jar.setPermissionRequestHandler?.((_, __, answer) => answer(false));
    win.on('closed', () => finish({ok: false, reason: 'cancelled'}));
    Promise.resolve(win.loadURL(startUrl())).catch(error => { if (error?.code !== 'ERR_ABORTED') finish({ok: false, reason: 'load-failed'}); });
    return promise;
  };
}
