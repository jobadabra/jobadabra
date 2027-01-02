// The services Settings lists (Overview's "Your setup", Connections, the alert and the dot): each one's name, icon, words and whether it is required.
// Moved out of pages/settings.js (26 Oct 2026, pure move, the file was past 450 lines). Guards: test/unit/renderer/notify-choice.test.js (Telegram's required rule), the settings tests.
import {view as messagesView} from './linkedin-messages-row.js';
import '../../i18n/screens-pages.js';
import {t} from '../../i18n/index.js';
import {shared} from './shared.js';
import {offered} from '../key-sources.js';
import {telegramRequired} from '../notify-words.js';
import {LINE} from '../linkedin-words.js';
import {rowOf, view as easyApplyView} from '../easy-apply-words.js';
import {inNotion} from '../store-words.js';
import {view as phoneView} from '../phone-view.js';

const always = () => true;
// "On your own accounts" is the way picked on the Always on card now (pages/always-on-choice.js); nothing picked yet: a repository set up before says it.
const ownAccounts = () => (shared.alwaysOnWay ? shared.alwaysOnWay === 'own' : !!shared.state.settings.cloud?.repo);

// Off (owner, 12 Dec 2026: "Gmail only (Recommended)"): the engine's src/sources/gmail_route.py READ_CALENDAR. The Google Calendar row then shows only
// while a Google sign-in is still connected, so it can be disconnected; it is not required.
export const READ_CALENDAR = false;

// Connections status, shared by Overview (cards + alert), Connections (Connected / Available + alert) and the
// dot on Connections. required: counted for the alert and the dot (Google Jobs and Always on are optional extras;
// Always on's card opens its setup on the Automation page).
// needed: whether something the person uses, or the way they picked, needs it (isListed below; a required one always is). Why (13 Dec 2026, owner: "there is no point to show here GitHub, unless user wants to enable
// Always On, using their own servers" · "not all of them make sense for him"): Available offered every service to everyone.
const ALL_SERVICES = [
  {id: 'ai', name: 'AI', icon: 'bot', what: t('pagesDetails.aiChoices'), required: true,
    why: t('pagesDetails.aiWhy')},
  {id: 'notion', name: 'Notion', icon: 'layers', what: t('pagesDetails.workspace'), required: false, needed: () => inNotion() || ownAccounts(),   // about Notion
    // Why (3 Jan 2027, 0.9.132): a moved account still showed Notion "Connected", "where your applications are kept", from the key kept for one last read (lib/notion-after-move.js).
    gone: () => shared.state.settings.store === 'server' || (shared.state.settings.store === 'sqlite' && !ownAccounts()),   // one's own GitHub writes into Notion
    why: t('pagesDetails.notionWhy')},
  {id: 'google', name: t('pagesLinkedinServices.googleCalendar'), icon: 'calendar', what: t('pagesDetails.readOnly'), required: () => READ_CALENDAR,
    why: t('pagesDetails.calendarWhy'), needed: () => READ_CALENDAR},   // Calendar only (owner, 8 Dec 2026: "IMAP only (Recommended)"); Gmail is the next row
  {id: 'gmail', name: 'Gmail', icon: 'mail', what: t('pagesGmailTruto.what'), required: false, needed: always,   // Google's sign-in through Truto (pages/gmail-imap.js, plan 2026-12-10-gmail-truto 5/6)
    why: t('pagesGmailImap.why')},
  {id: 'extension', name: t('pagesDetails.extensionName'), icon: 'puzzle', what: t('pagesDetails.formFilling'), required: true,
    why: t('pagesDetails.extensionWhy')},
  {id: 'linkedin-jobs', name: t('pagesLinkedinServices.linkedinJobs'), icon: 'linkedin', what: t('pagesDynamicSessionReports.m333', {"LINE": LINE}), required: false, needed: always, connect: t('pagesCommon.turnOn')},   // opt-in (owner, 31 Oct 2026): pages/linkedin-consent.js
  {id: 'linkedin-messages', name: t('pagesLinkedinMessages.name'), icon: 'linkedin', what: t('pagesLinkedinMessages.what'), required: false, needed: () => messagesView.signedIn},   // on by default while LinkedIn is signed in: pages/linkedin-messages-row.js
  {id: 'linkedin-easy-apply', name: 'LinkedIn Easy Apply', icon: 'linkedin', what: t('pagesEasyApply.what'), required: false, connect: t('pagesCommon.turnOn'),   // plan 1/5: pages/easy-apply-consent.js
    needed: () => rowOf(easyApplyView).shown},
  {id: 'telegram', name: 'Telegram', icon: 'send', what: t('pagesDetails.digests'), needed: always, required: () => telegramRequired(shared.state.notifyBy, shared.state.settings.notifyBy) || !!shared.state.settings.telegramChatId,   // always listed (owner, 13 Dec 2026); optional with e-mail unless chosen
    why: t('pagesLinkedinServices.notificationWhy')},
  {id: 'phone', name: t('pagesPhone.name'), icon: 'smartphone', get what() { return t(shared.state.settings.store === 'server' ? 'pagesPhone.whatServers' : 'pagesPhone.what'); }, required: false, needed: () => phoneView.offered},   // pages/phone-connect.js; listed only while our site has it on
  {id: 'serpapi', name: 'Google Jobs (SerpApi)', icon: 'search', what: t('pagesDetails.moreResults'), needed: always, connect: t('pagesDetails.addKey')},
  {id: 'brave', name: t('pagesLinkedinServices.webSearch'), icon: 'search', what: t('pagesLinkedinServices.findOwnSites'), needed: always, connect: t('pagesDetails.addKey')},
  {id: 'cloud', name: t('pagesLinkedinServices.githubAlways'), icon: 'cloud', what: t('pagesLinkedinServices.runsMacOff'), needed: ownAccounts, connect: t('pagesCommon.setup')},
  {id: 'tg-cloud', name: t('pagesLinkedinServices.cloudflareButtons'), icon: 'zap', what: t('pagesLinkedinServices.botMacOff'), connect: t('pagesCommon.setup'),
    needed: () => ownAccounts() && !!shared.state.settings.cloud?.repo && !!shared.state.settings.telegramChatId},  // it starts runs in the GitHub repository from the Telegram bot's buttons
];
export const SERVICES = ALL_SERVICES.filter(service => offered(service.id));
export const isRequired = service => (typeof service.required === 'function' ? service.required() : !!service.required);
/** Whether Connections (and ⌘K) lists it: connected, so it can be managed or disconnected, or required, or needed, and never one the account has left (gone). on: each service's state by id (pages/settings.js statusFrom). */
export const isListed = (service, on) => !service.gone?.() && (!!on[service.id] || isRequired(service) || !!service.needed?.());
