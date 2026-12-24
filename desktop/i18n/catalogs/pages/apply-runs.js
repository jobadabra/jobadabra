// An ended Apply batch or scheduled Apply run in its run panel (renderer/apply-run-model.js): the title, each job's state, and the buttons, in the seven display languages.
export const messages = {
  en: {
    started: {"one": "{count} application started", "other": "{count} applications started"}, partly: '{started} of {asked} applications started', none: 'No application was started',
    sent: 'Sent', unsure: 'Check if it was sent', submit: 'Ready to send', auto: 'Can be sent for you', needs: 'Needs you', unread: 'Form could not be read',
    openApplying: 'Open Applying', openReady: 'See them in Applying', openJobs: 'See the jobs', openSchedules: 'Open schedules', more: 'And {count} more in Applying.',
    nextApplying: 'Next: follow them in Applying.', nextReady: 'Next: check them in Applying.', nextJobs: 'Next: apply to them yourself.', nextAgain: 'Next: start it again when you are ready.', nextWaits: 'Next: see what it waits for.',
  },
  de: {
    started: {"one": "{count} Bewerbung gestartet", "other": "{count} Bewerbungen gestartet"}, partly: '{started} von {asked} Bewerbungen gestartet', none: 'Keine Bewerbung wurde gestartet',
    sent: 'Gesendet', unsure: 'Prüfe, ob sie gesendet wurde', submit: 'Bereit zum Senden', auto: 'Kann für dich gesendet werden', needs: 'Braucht dich', unread: 'Formular nicht lesbar',
    openApplying: 'Bewerben öffnen', openReady: 'In Bewerben ansehen', openJobs: 'Stellen ansehen', openSchedules: 'Zeitpläne öffnen', more: 'Und {count} weitere in Bewerben.',
    nextApplying: 'Weiter: verfolge sie in Bewerben.', nextReady: 'Weiter: prüfe sie in Bewerben.', nextJobs: 'Weiter: bewirb dich selbst darauf.', nextAgain: 'Weiter: starte neu, wenn du bereit bist.', nextWaits: 'Weiter: ansehen, worauf es wartet.',
  },
  fr: {
    started: {"one": "{count} candidature lancée", "many": "{count} candidatures lancées", "other": "{count} candidatures lancées"}, partly: '{started} sur {asked} candidatures lancées', none: 'Aucune candidature lancée',
    sent: 'Envoyée', unsure: 'Vérifiez si elle est partie', submit: 'Prête à envoyer', auto: 'Peut être envoyée pour vous', needs: 'Vous attend', unread: 'Formulaire illisible',
    openApplying: 'Ouvrir Candidatures', openReady: 'Les voir dans Candidatures', openJobs: 'Voir les offres', openSchedules: 'Ouvrir les horaires', more: 'Et {count} de plus dans Candidatures.',
    nextApplying: 'Ensuite : suivez-les dans Candidatures.', nextReady: 'Ensuite : vérifiez-les dans Candidatures.', nextJobs: 'Ensuite : postulez-y vous-même.', nextAgain: 'Ensuite : relancez quand vous serez prêt.', nextWaits: 'Ensuite : voyez ce qui manque.',
  },
  it: {
    started: {"one": "{count} candidatura avviata", "many": "{count} candidature avviate", "other": "{count} candidature avviate"}, partly: '{started} di {asked} candidature avviate', none: 'Nessuna candidatura avviata',
    sent: 'Inviata', unsure: 'Controlla se è partita', submit: 'Pronta da inviare', auto: 'Può essere inviata per te', needs: 'Ti aspetta', unread: 'Modulo non leggibile',
    openApplying: 'Apri Candidature', openReady: 'Vedile in Candidature', openJobs: 'Vedi le offerte', openSchedules: 'Apri gli orari', more: 'E altre {count} in Candidature.',
    nextApplying: 'Poi: seguile in Candidature.', nextReady: 'Poi: controllale in Candidature.', nextJobs: 'Poi: candidati tu stesso.', nextAgain: 'Poi: riavvia quando vuoi.', nextWaits: 'Poi: guarda che cosa manca.',
  },
  es: {
    started: {"one": "{count} solicitud iniciada", "many": "{count} solicitudes iniciadas", "other": "{count} solicitudes iniciadas"}, partly: '{started} de {asked} solicitudes iniciadas', none: 'No se inició ninguna solicitud',
    sent: 'Enviada', unsure: 'Comprueba si se envió', submit: 'Lista para enviar', auto: 'Se puede enviar por ti', needs: 'Te necesita', unread: 'No se pudo leer el formulario',
    openApplying: 'Abrir Postulaciones', openReady: 'Verlas en Postulaciones', openJobs: 'Ver las ofertas', openSchedules: 'Abrir horarios', more: 'Y {count} más en Postulaciones.',
    nextApplying: 'Siguiente: síguelas en Postulaciones.', nextReady: 'Siguiente: revísalas en Postulaciones.', nextJobs: 'Siguiente: postúlate tú mismo.', nextAgain: 'Siguiente: vuelve a empezar cuando quieras.', nextWaits: 'Siguiente: mira qué falta.',
  },
  ro: {
    started: {"one": "{count} candidatură pornită", "few": "{count} candidaturi pornite", "other": "{count} de candidaturi pornite"}, partly: '{started} din {asked} candidaturi pornite', none: 'Nicio candidatură pornită',
    sent: 'Trimisă', unsure: 'Verifică dacă s-a trimis', submit: 'Gata de trimis', auto: 'Poate fi trimisă pentru tine', needs: 'Te așteaptă', unread: 'Formular necitibil',
    openApplying: 'Deschide Aplicări', openReady: 'Vezi-le în Aplicări', openJobs: 'Vezi joburile', openSchedules: 'Deschide programările', more: 'Și încă {count} în Aplicări.',
    nextApplying: 'Urmează: urmărește-le în Aplicări.', nextReady: 'Urmează: verifică-le în Aplicări.', nextJobs: 'Urmează: aplică tu la ele.', nextAgain: 'Urmează: pornește din nou când vrei.', nextWaits: 'Urmează: vezi ce lipsește.',
  },
  ru: {
    started: {"one": "{count} отклик запущен", "few": "{count} отклика запущено", "many": "{count} откликов запущено", "other": "{count} отклика запущено"}, partly: 'Запущено {started} из {asked}', none: 'Ни один отклик не запущен',
    sent: 'Отправлен', unsure: 'Проверьте, отправлен ли', submit: 'Готов к отправке', auto: 'Можно отправить за вас', needs: 'Ждёт вас', unread: 'Форма не прочитана',
    openApplying: 'Открыть отклики', openReady: 'Посмотреть в откликах', openJobs: 'Посмотреть вакансии', openSchedules: 'Открыть расписания', more: 'И ещё {count} в откликах.',
    nextApplying: 'Дальше: следите за ними в откликах.', nextReady: 'Дальше: проверьте их в откликах.', nextJobs: 'Дальше: откликнитесь сами.', nextAgain: 'Дальше: начните снова, когда будете готовы.', nextWaits: 'Дальше: посмотрите, чего не хватает.',
  },
};
