// The two or three words a job's row shows of its next step (renderer/step-mark.js), in the seven display languages; a counted one holds its plural forms.
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const rows = {
  questions: [{one: '{count} question', other: '{count} questions'}, {one: '{count} Frage', other: '{count} Fragen'}, {one: '{count} question', many: '{count} questions', other: '{count} questions'}, {one: '{count} domanda', many: '{count} domande', other: '{count} domande'},
    {one: '{count} pregunta', many: '{count} preguntas', other: '{count} preguntas'}, {one: '{count} întrebare', few: '{count} întrebări', other: '{count} de întrebări'}, {one: '{count} вопрос', few: '{count} вопроса', many: '{count} вопросов', other: '{count} вопроса'}],
  asks: ['Questions', 'Fragen', 'Des questions', 'Domande', 'Preguntas', 'Întrebări', 'Вопросы'],
  fields: ['Fields left', 'Felder offen', 'Champs restants', 'Campi mancanti', 'Campos pendientes', 'Câmpuri rămase', 'Остались поля'],
  tick: ['Box to tick', 'Kästchen offen', 'Case à cocher', 'Casella da spuntare', 'Casilla por marcar', 'Casetă de bifat', 'Нужна галочка'],
  check: ['Robot check', 'Roboter-Prüfung', 'Contrôle anti-robot', 'Controllo anti-robot', 'Control antirrobot', 'Verificare anti-robot', 'Проверка на робота'],
  signIn: ['Sign-in needed', 'Anmeldung nötig', 'Connexion requise', 'Accesso richiesto', 'Hay que iniciar sesión', 'Necesită conectare', 'Нужен вход'],
  linkedin: ['LinkedIn sign-in', 'LinkedIn-Anmeldung', 'Connexion LinkedIn', 'Accesso a LinkedIn', 'Sesión de LinkedIn', 'Conectare LinkedIn', 'Вход в LinkedIn'],
  account: ['Account needed', 'Konto nötig', 'Compte requis', 'Account richiesto', 'Cuenta necesaria', 'Necesită cont', 'Нужен аккаунт'],
  confirm: ['Confirm email', 'E-Mail bestätigen', 'E-mail à confirmer', 'Conferma e-mail', 'Confirmar correo', 'Confirmă e-mailul', 'Подтвердите почту'],
  code: ['Code by email', 'Code per E-Mail', 'Code par e-mail', 'Codice via e-mail', 'Código por correo', 'Cod prin e-mail', 'Код из письма'],
  codeInMail: ['Code in your email', 'Code in deiner E-Mail', 'Code dans votre e-mail', 'Codice nella tua e-mail', 'Código en tu correo', 'Cod în e-mailul tău', 'Код в вашей почте'],
  byEmail: ['Apply by email', 'Per E-Mail bewerben', 'Postuler par e-mail', 'Candidatura via e-mail', 'Solicitud por correo', 'Aplică prin e-mail', 'Отклик по почте'],
  file: ['Check the file', 'Datei prüfen', 'Fichier à vérifier', 'Controlla il file', 'Revisar el archivo', 'Verifică fișierul', 'Проверьте файл'],
  read: [{one: 'Read {count} answer', other: 'Read {count} answers'}, {one: '{count} Antwort lesen', other: '{count} Antworten lesen'}, {one: '{count} réponse à lire', many: '{count} réponses à lire', other: '{count} réponses à lire'}, {one: '{count} risposta da leggere', many: '{count} risposte da leggere', other: '{count} risposte da leggere'},
    {one: 'Leer {count} respuesta', many: 'Leer {count} respuestas', other: 'Leer {count} respuestas'}, {one: 'Citește {count} răspuns', few: 'Citește {count} răspunsuri', other: 'Citește {count} de răspunsuri'}, {one: 'Прочитать {count} ответ', few: 'Прочитать {count} ответа', many: 'Прочитать {count} ответов', other: 'Прочитать {count} ответа'}],
  page: ['Read the page', 'Seite lesen', 'Page à lire', 'Leggi la pagina', 'Leer la página', 'Citește pagina', 'Прочитайте страницу'],
  byHand: ['Fill by hand', 'Selbst ausfüllen', 'À remplir soi-même', 'Da compilare a mano', 'Rellenar a mano', 'Completează manual', 'Заполнить вручную'],
  tab: ['Open its tab', 'Tab öffnen', 'Onglet à ouvrir', 'Apri la scheda', 'Abrir su pestaña', 'Deschide fila', 'Откройте вкладку'],
  sent: ['Was it sent?', 'Gesendet?', 'Envoyée ?', 'È stata inviata?', '¿Se envió?', 'S-a trimis?', 'Отправлено?'],
  notSent: ['It wasn’t sent', 'Nicht gesendet', 'Pas envoyée', 'Non inviata', 'No se envió', 'Nu s-a trimis', 'Не отправлено'],
  refused: ['Not accepted', 'Nicht angenommen', 'Non acceptée', 'Non accettata', 'No aceptada', 'Neacceptată', 'Не принято'],
  closed: ['Job closed', 'Stelle geschlossen', 'Offre fermée', 'Offerta chiusa', 'Oferta cerrada', 'Job închis', 'Вакансия закрыта'],
  filled: ['All filled', 'Alles ausgefüllt', 'Tout est rempli', 'Tutto compilato', 'Todo rellenado', 'Totul completat', 'Всё заполнено'],
  nothingFilled: ['Nothing filled', 'Nichts ausgefüllt', 'Rien de rempli', 'Niente compilato', 'Nada rellenado', 'Nimic completat', 'Ничего не заполнено'],
  // A302 (owner, 24 Dec 2026, via coordinator 27: "Yes, with the number (Recommended)"): a full form whose optional questions are still empty; green, never counted as left.
  optional: [{one: '{count} optional question', other: '{count} optional questions'}, {one: '{count} optionale Frage', other: '{count} optionale Fragen'}, {one: '{count} question facultative', many: '{count} questions facultatives', other: '{count} questions facultatives'},
    {one: '{count} domanda facoltativa', many: '{count} domande facoltative', other: '{count} domande facoltative'}, {one: '{count} pregunta opcional', many: '{count} preguntas opcionales', other: '{count} preguntas opcionales'},
    {one: '{count} întrebare opțională', few: '{count} întrebări opționale', other: '{count} de întrebări opționale'}, {one: '{count} необязательный вопрос', few: '{count} необязательных вопроса', many: '{count} необязательных вопросов', other: '{count} необязательного вопроса'}],
  browserSilent: ['Browser not answering', 'Browser antwortet nicht', 'Navigateur sans réponse', 'Browser senza risposta', 'Navegador sin respuesta', 'Browserul nu răspunde', 'Браузер не отвечает'],   // A331
  sending: ['Sending…', 'Wird gesendet…', 'Envoi…', 'Invio…', 'Enviando…', 'Se trimite…', 'Отправка…'],
  reopening: ['Reopening…', 'Wird geöffnet…', 'Réouverture…', 'Riapertura…', 'Reabriendo…', 'Se redeschide…', 'Открывается…'],
};

export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
