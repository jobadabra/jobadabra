// The Find jobs progress row's words (renderer/find-row-model.js, pages/find-row.js) in all seven supported display languages.
const locales = ["en","de","fr","it","es","ro","ru"];
const plural = (one, other, few = other, many = other) => ({one, other, few, many});
const rows = {
  finding: ["Finding jobs","Stellen werden gesucht","Recherche d’offres","Ricerca offerte","Buscando empleos","Se caută joburi","Поиск вакансий"],
  starting: ["Starting","Wird gestartet","Démarrage","Avvio","Iniciando","Se pornește","Запуск"],
  employers: ["Employers","Arbeitgeber","Employeurs","Datori di lavoro","Empleadores","Angajatori","Работодатели"],
  jobBoards: ["Job boards","Jobbörsen","Sites d’emploi","Siti di lavoro","Portales de empleo","Site-uri de joburi","Сайты вакансий"],
  nOfM: ["{done} of {total}","{done} von {total}","{done} sur {total}","{done} di {total}","{done} de {total}","{done} din {total}","{done} из {total}"],
  soFar: [plural("+{amount} job so far","+{amount} jobs so far"), plural("+{amount} Stelle bisher","+{amount} Stellen bisher"), plural("+{amount} offre pour l’instant","+{amount} offres pour l’instant"),
    plural("+{amount} offerta finora","+{amount} offerte finora"), plural("+{amount} empleo hasta ahora","+{amount} empleos hasta ahora"), plural("+{amount} job până acum","+{amount} de joburi până acum","+{amount} joburi până acum"),
    plural("+{amount} вакансия пока","+{amount} вакансии пока","+{amount} вакансии пока","+{amount} вакансий пока")],
  later: ["+{amount} later","+{amount} später","+{amount} plus tard","+{amount} dopo","+{amount} después","+{amount} mai târziu","+{amount} позже"],
  laterTitle: ["Later: {names}","Später: {names}","Plus tard : {names}","Dopo: {names}","Después: {names}","Mai târziu: {names}","Позже: {names}"],
  employersTotal: [plural("{amount} employer","{amount} employers"), plural("{amount} Arbeitgeber","{amount} Arbeitgeber"), plural("{amount} employeur","{amount} employeurs"),
    plural("{amount} datore di lavoro","{amount} datori di lavoro"), plural("{amount} empleador","{amount} empleadores"), plural("{amount} angajator","{amount} de angajatori","{amount} angajatori"),
    plural("{amount} работодатель","{amount} работодателей","{amount} работодателя","{amount} работодателей")],
  boardsTotal: [plural("{amount} job board","{amount} job boards"), plural("{amount} Jobbörse","{amount} Jobbörsen"), plural("{amount} site d’emploi","{amount} sites d’emploi"),
    plural("{amount} sito di lavoro","{amount} siti di lavoro"), plural("{amount} portal de empleo","{amount} portales de empleo"), plural("{amount} site de joburi","{amount} de site-uri de joburi","{amount} site-uri de joburi"),
    plural("{amount} сайт вакансий","{amount} сайтов вакансий","{amount} сайта вакансий","{amount} сайтов вакансий")],
  newJobs: [plural("{amount} new job","{amount} new jobs"), plural("{amount} neue Stelle","{amount} neue Stellen"), plural("{amount} nouvelle offre","{amount} nouvelles offres"),
    plural("{amount} nuova offerta","{amount} nuove offerte"), plural("{amount} empleo nuevo","{amount} empleos nuevos"), plural("{amount} job nou","{amount} de joburi noi","{amount} joburi noi"),
    plural("{amount} новая вакансия","{amount} новых вакансий","{amount} новые вакансии","{amount} новых вакансий")],
  noNewJobs: ["0 new jobs","0 neue Stellen","0 nouvelle offre","0 nuove offerte","0 empleos nuevos","0 joburi noi","0 новых вакансий"],
  strong: [plural("{amount} strong","{amount} strong"), plural("{amount} stark","{amount} stark"), plural("{amount} forte","{amount} fortes"), plural("{amount} forte","{amount} forti"),
    plural("{amount} fuerte","{amount} fuertes"), plural("{amount} potrivire bună","{amount} de potriviri bune","{amount} potriviri bune"), plural("{amount} сильная","{amount} сильных","{amount} сильные","{amount} сильных")],
  minutes: ["{amount} min","{amount} Min.","{amount} min","{amount} min","{amount} min","{amount} min","{amount} мин"],
  noAnswer: [plural("{amount} job board didn’t answer","{amount} job boards didn’t answer"), plural("{amount} Jobbörse hat nicht geantwortet","{amount} Jobbörsen haben nicht geantwortet"),
    plural("{amount} site d’emploi n’a pas répondu","{amount} sites d’emploi n’ont pas répondu"), plural("{amount} sito di lavoro non ha risposto","{amount} siti di lavoro non hanno risposto"),
    plural("{amount} portal de empleo no respondió","{amount} portales de empleo no respondieron"), plural("{amount} site de joburi nu a răspuns","{amount} de site-uri de joburi nu au răspuns","{amount} site-uri de joburi nu au răspuns"),
    plural("{amount} сайт вакансий не ответил","{amount} сайтов вакансий не ответили","{amount} сайта вакансий не ответили","{amount} сайтов вакансий не ответили")],
  details: ["Details","Details","Détails","Dettagli","Detalles","Detalii","Подробнее"],
  showNew: ["Show {amount} new","{amount} neue zeigen","Voir les {amount} nouvelles","Mostra {amount} nuove","Ver {amount} nuevos","Arată {amount} noi","Показать {amount} новых"],
  newFromSearch: ["New from this search","Neu aus dieser Suche","Nouvelles de cette recherche","Nuove da questa ricerca","Nuevos de esta búsqueda","Noi din această căutare","Новые из этого поиска"],
  dismiss: ["Dismiss","Ausblenden","Masquer","Nascondi","Ocultar","Ascunde","Скрыть"],
};

export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
