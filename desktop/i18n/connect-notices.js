// What a sign-in tells the person when an answer arrives from a tab of an earlier press (lib/oauth-handoff.js).
import {registerMessages} from './index.js';

// One row per sentence: en, de, fr, it, es, ro, ru.
const rows = {
  stale: ["Notion answered from an older tab. Finish in the newest tab, or press Connect again.", "Notion hat aus einem älteren Tab geantwortet. Schließen Sie die Anmeldung im neuesten Tab ab oder klicken Sie erneut auf Verbinden.", "Notion a répondu depuis un ancien onglet. Terminez dans l’onglet le plus récent ou appuyez de nouveau sur Connecter.", "Notion ha risposto da una vecchia scheda. Completa nella scheda più recente oppure premi di nuovo Connetti.", "Notion respondió desde una pestaña antigua. Termina en la pestaña más reciente o pulsa Conectar otra vez.", "Notion a răspuns dintr-o filă mai veche. Termină în fila cea mai nouă sau apasă din nou pe Conectează.", "Notion ответил из старой вкладки. Завершите вход в самой новой вкладке или снова нажмите «Подключить»."],
};
export const STALE_ENGLISH = rows.stale[0];   // the flow's own error string is the same sentence
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
for (const [column, locale] of locales.entries()) registerMessages(locale, 'connectNotice', Object.fromEntries(Object.entries(rows).map(([key, row]) => [key, row[column]])));
