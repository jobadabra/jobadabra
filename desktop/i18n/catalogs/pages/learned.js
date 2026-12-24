// The words of Profile → What we learned (the picture the owner approved on 24 Dec 2026): the rows, the panel of an open row, the folded lists at the bottom.
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const rows = {
  toCheck: ['To check', 'Zu prüfen', 'À vérifier', 'Da verificare', 'Por revisar', 'De verificat', 'Для проверки'],
  oneByOne: ['Check one by one', 'Einzeln prüfen', 'Vérifier un par un', 'Verifica una per una', 'Revisar una a una', 'Verifică pe rând', 'Проверить по одному'],
  toldUs: ['What you told us through applying', 'Was du uns beim Bewerben gesagt hast', 'Ce que vous nous avez dit en postulant', 'Cosa ci hai detto candidandoti', 'Lo que nos has contado al postular', 'Ce ne-ai spus aplicând', 'Что вы рассказали нам, откликаясь'],
  ourGuess: ['Our guess', 'Unsere Vermutung', 'Notre supposition', 'La nostra ipotesi', 'Nuestra suposición', 'Presupunerea noastră', 'Наше предположение'],
  oneQuestion: ['One question', 'Eine Frage', 'Une question', 'Una domanda', 'Una pregunta', 'O întrebare', 'Один вопрос'],
  right: ['Yes, that’s right', 'Ja, stimmt', 'Oui, c’est exact', 'Sì, è giusto', 'Sí, es correcto', 'Da, e corect', 'Да, верно'],
  change: ['Change', 'Ändern', 'Modifier', 'Modifica', 'Cambiar', 'Schimbă', 'Изменить'],
  answer: ['Answer', 'Antworten', 'Répondre', 'Rispondi', 'Responder', 'Răspunde', 'Ответить'],
  dontAsk: ['Don’t ask again', 'Nicht mehr fragen', 'Ne plus demander', 'Non chiedere più', 'No volver a preguntar', 'Nu mai întreba', 'Больше не спрашивать'],
  setAside: ['We won’t ask this again', 'Wir fragen das nicht mehr', 'Nous ne le demanderons plus', 'Non lo chiederemo più', 'No lo volveremos a preguntar', 'Nu vom mai întreba asta', 'Мы больше не будем об этом спрашивать'],
  askAgain: ['Undo, ask me again', 'Rückgängig, neu fragen', 'Annuler, me redemander', 'Annulla, chiedimelo di nuovo', 'Deshacer, preguntarme otra vez', 'Anulează, întreabă-mă din nou', 'Отменить и спросить снова'],
  remove: ['Delete', 'Löschen', 'Supprimer', 'Elimina', 'Eliminar', 'Șterge', 'Удалить'],
  keep: ['Keep it', 'Behalten', 'Conserver', 'Tieni', 'Conservar', 'Păstrează', 'Оставить'],
  willAsk: ['Will be asked again once you save', 'Wird nach dem Speichern neu gefragt', 'Sera redemandé après l’enregistrement', 'Sarà chiesto di nuovo dopo il salvataggio', 'Se volverá a preguntar al guardar', 'Va fi întrebat din nou după salvare', 'Спросим снова после сохранения'],
  willGo: ['Will be deleted once you save', 'Wird beim Speichern gelöscht', 'Sera supprimé à l’enregistrement', 'Sarà eliminato al salvataggio', 'Se eliminará al guardar', 'Va fi șters la salvare', 'Будет удалено при сохранении'],
  youWrote: ['You wrote', 'Du hast geschrieben', 'Vous avez écrit', 'Hai scritto', 'Escribiste', 'Ai scris', 'Вы написали'],
  onForm: ['On this form', 'In diesem Formular', 'Sur ce formulaire', 'In questo modulo', 'En este formulario', 'În acest formular', 'В этой анкете'],
  forms: ['Seen on', 'Gesehen bei', 'Vu chez', 'Visto su', 'Visto en', 'Văzut la', 'Встречалось у'],
  youTold: ['You told {company}', 'Du hast es {company} gesagt', 'Vous l’avez dit à {company}', 'L’hai detto a {company}', 'Se lo dijiste a {company}', 'I-ai spus companiei {company}', 'Вы сообщили {company}'],
  youToldUs: ['You told us', 'Du hast es uns gesagt', 'Vous nous l’avez dit', 'Ce l’hai detto', 'Nos lo dijiste', 'Ne-ai spus', 'Вы сообщили нам'],
  fromForm: ['From the {company} form', 'Aus dem Formular von {company}', 'Du formulaire de {company}', 'Dal modulo di {company}', 'Del formulario de {company}', 'Din formularul {company}', 'Из анкеты {company}'],
  ourSuggestion: ['Our suggestion, from the {company} form', 'Unser Vorschlag, aus dem Formular von {company}', 'Notre suggestion, du formulaire de {company}', 'Il nostro suggerimento, dal modulo di {company}', 'Nuestra sugerencia, del formulario de {company}', 'Sugestia noastră, din formularul {company}', 'Наше предложение, из анкеты {company}'],
  askedBy: ['Asked by {company}', 'Gefragt von {company}', 'Demandé par {company}', 'Chiesto da {company}', 'Preguntado por {company}', 'Întrebat de {company}', 'Спросила компания {company}'],
  otherSaved: ['Other saved answers', 'Weitere gespeicherte Antworten', 'Autres réponses enregistrées', 'Altre risposte salvate', 'Otras respuestas guardadas', 'Alte răspunsuri salvate', 'Другие сохранённые ответы'],
  otherLead: ['Facts any job asks for, answers for one job, and consents. They stay saved here.', 'Angaben für jede Stelle, Antworten für eine Stelle und Einwilligungen. Sie bleiben hier gespeichert.', 'Informations demandées partout, réponses pour un seul poste et consentements. Elles restent enregistrées ici.', 'Dati chiesti ovunque, risposte per un solo lavoro e consensi. Restano salvati qui.', 'Datos que pide cualquier empleo, respuestas para un solo empleo y consentimientos. Siguen guardados aquí.', 'Date cerute la orice job, răspunsuri pentru un singur job și acorduri. Rămân salvate aici.', 'Сведения для любой вакансии, ответы для одной вакансии и согласия. Они остаются сохранёнными здесь.'],
  inDetails: ['Every job asks for permits, pay, notice period and languages. Their place is', 'Nach Bewilligungen, Gehalt, Kündigungsfrist und Sprachen fragt jede Stelle. Ihr Platz ist', 'Permis, salaire, préavis et langues sont demandés partout. Leur place est dans', 'Permessi, stipendio, preavviso e lingue sono chiesti ovunque. Il loro posto è', 'Todos los empleos piden permisos, salario, preaviso e idiomas. Su sitio es', 'Orice job cere permise, salariu, preaviz și limbi. Locul lor este în', 'Разрешения, зарплату, срок уведомления и языки спрашивают везде. Их место — раздел'],
};
const used = {
  en: {one: 'used in {count} form', other: 'used in {count} forms'}, de: {one: 'in {count} Formular verwendet', other: 'in {count} Formularen verwendet'},
  fr: {one: 'utilisé dans {count} formulaire', other: 'utilisé dans {count} formulaires', many: 'utilisé dans {count} formulaires'}, it: {one: 'usato in {count} modulo', other: 'usato in {count} moduli', many: 'usato in {count} moduli'},
  es: {one: 'usado en {count} formulario', other: 'usado en {count} formularios', many: 'usado en {count} formularios'}, ro: {one: 'folosit în {count} formular', few: 'folosit în {count} formulare', other: 'folosit în {count} de formulare'},
  ru: {one: 'использовано в {count} анкете', few: 'использовано в {count} анкетах', many: 'использовано в {count} анкетах', other: 'использовано в {count} анкетах'},
};
export const messages = Object.fromEntries(locales.map((locale, index) => [locale, {...Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]])), usedIn: used[locale]}]));
