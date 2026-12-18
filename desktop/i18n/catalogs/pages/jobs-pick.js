// Jobs list selection words (renderer/pages/jobs-pick.js, 4 Dec 2026) in all seven supported display languages.
const locales = ["en","de","fr","it","es","ro","ru"];
const rows = {
  pickJob: ["Pick {title} at {company}","{title} bei {company} auswählen","Choisir {title} chez {company}","Scegli {title} presso {company}","Elegir {title} en {company}","Alege {title} la {company}","Выбрать {title} в {company}"],
  atMost: ["Up to {count} jobs at once","Bis zu {count} Jobs auf einmal","Jusqu'à {count} offres à la fois","Fino a {count} offerte alla volta","Hasta {count} empleos a la vez","Până la {count} joburi odată","До {count} вакансий за раз"],
  selected: ["Selected: {count}","Ausgewählt: {count}","Sélectionnées : {count}","Selezionate: {count}","Seleccionados: {count}","Selectate: {count}","Выбрано: {count}"],
  tailor: ["Tailor CV + cover letter","CV + Anschreiben anpassen","Adapter CV + lettre","Adatta CV + lettera","Adaptar CV + carta","Adaptează CV + scrisoare","Адаптировать CV + письмо"],
  apply: ["Apply to selected jobs…","Auf ausgewählte Jobs bewerben…","Postuler aux offres sélectionnées…","Candidati alle offerte selezionate…","Postular a los empleos seleccionados…","Aplică la joburile selectate…","Откликнуться на выбранные вакансии…"],
  cancel: ["Cancel","Abbrechen","Annuler","Annulla","Cancelar","Anulează","Отмена"],
  tickSome: ["Tick the jobs you want","Hake die gewünschten Jobs an","Cochez les offres voulues","Spunta le offerte che vuoi","Marca los empleos que quieras","Bifează joburile dorite","Отметьте нужные вакансии"],
  applyIntro: ["Applies to the {count} jobs you picked.","Bewirbt sich auf die {count} ausgewählten Jobs.","Postule aux {count} offres choisies.","Candida alle {count} offerte scelte.","Postula a los {count} empleos elegidos.","Aplică la cele {count} joburi alese.","Отклик на выбранные вакансии: {count}."],
  unavailableJob: ["Job details unavailable","Jobdetails nicht verfügbar","Détails de l’offre indisponibles","Dettagli dell’offerta non disponibili","Detalles del empleo no disponibles","Detaliile jobului nu sunt disponibile","Сведения о вакансии недоступны"],
  started: ["Tailoring CVs and cover letters","CVs und Anschreiben werden angepasst","Adaptation des CV et lettres","Adattamento di CV e lettere","Adaptando CV y cartas","Se adaptează CV-urile și scrisorile","Адаптируем CV и письма"],
  startedBody: ["{count} picked jobs, 1-2 minutes each. Follow it in Recent activity.","{count} ausgewählte Jobs, je 1-2 Minuten. Verfolge es unter Letzte Aktivität.","{count} offres choisies, 1 à 2 minutes chacune. Suivez-le dans Activité récente.","{count} offerte scelte, 1-2 minuti ciascuna. Seguilo in Attività recenti.","{count} empleos elegidos, 1-2 minutos cada uno. Síguelo en Actividad reciente.","{count} joburi alese, 1-2 minute fiecare. Urmărește în Activitate recentă.","Выбрано вакансий: {count}, 1-2 минуты на каждую. Следите в «Последних действиях»."],
  notStarted: ["Tailoring did not start","Anpassen nicht gestartet","L'adaptation n'a pas démarré","L'adattamento non è partito","La adaptación no empezó","Adaptarea nu a pornit","Адаптация не началась"],
};

export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
