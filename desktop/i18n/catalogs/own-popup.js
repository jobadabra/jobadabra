// The words of the app's own pop-ups (renderer/own-popup.js) and of the line under a toast that says where its click leads (renderer/pages/startup.js), in en/de/fr/it/es/ro/ru.
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const rows = {
  close: ['Close', 'Schließen', 'Fermer', 'Chiudi', 'Cerrar', 'Închide', 'Закрыть'],
  cancel: ['Cancel', 'Abbrechen', 'Annuler', 'Annulla', 'Cancelar', 'Anulează', 'Отмена'],
  later: ['Later', 'Später', 'Plus tard', 'Più tardi', 'Más tarde', 'Mai târziu', 'Позже'],
  remove: ['Remove', 'Entfernen', 'Retirer', 'Rimuovi', 'Quitar', 'Elimină', 'Удалить'],
  delete: ['Delete', 'Löschen', 'Supprimer', 'Elimina', 'Eliminar', 'Șterge', 'Удалить'],
  replace: ['Replace', 'Ersetzen', 'Remplacer', 'Sostituisci', 'Reemplazar', 'Înlocuiește', 'Заменить'],
  dismiss: ['Dismiss interview', 'Interview verwerfen', 'Écarter l’entretien', 'Scarta il colloquio', 'Descartar la entrevista', 'Renunță la interviu', 'Отклонить собеседование'],
  notSubmitted: ['It was not submitted', 'Sie wurde nicht gesendet', 'Elle n’a pas été envoyée', 'Non è stata inviata', 'No se envió', 'Nu a fost trimisă', 'Отклик не отправлен'],
  signInLinkedin: ['Sign in to LinkedIn', 'Bei LinkedIn anmelden', 'Se connecter à LinkedIn', 'Accedi a LinkedIn', 'Iniciar sesión en LinkedIn', 'Conectează-te la LinkedIn', 'Войти в LinkedIn'],
  linkedinPaused: ['Your LinkedIn searches are paused until you sign in again. The other job sites are still searched.', 'Deine LinkedIn-Suchen pausieren, bis du dich wieder anmeldest. Die anderen Jobseiten werden weiter durchsucht.', 'Vos recherches LinkedIn sont en pause jusqu’à votre reconnexion. Les autres sites d’emploi sont toujours consultés.', 'Le tue ricerche su LinkedIn sono in pausa finché non accedi di nuovo. Gli altri siti di lavoro vengono ancora consultati.', 'Tus búsquedas en LinkedIn están en pausa hasta que vuelvas a iniciar sesión. Los demás sitios de empleo se siguen consultando.', 'Căutările tale pe LinkedIn sunt în pauză până te conectezi din nou. Celelalte site-uri de joburi sunt căutate în continuare.', 'Поиск в LinkedIn приостановлен, пока вы не войдёте снова. Остальные сайты с вакансиями просматриваются как обычно.'],
  showChrome: ['Show me in Chrome', 'In Chrome zeigen', 'Voir dans Chrome', 'Mostra in Chrome', 'Ver en Chrome', 'Arată-mi în Chrome', 'Показать в Chrome'],
  seeResult: ['See the result', 'Ergebnis ansehen', 'Voir le résultat', 'Vedi il risultato', 'Ver el resultado', 'Vezi rezultatul', 'Посмотреть результат'],
  openJob: ['Open the job', 'Stelle öffnen', 'Ouvrir l’offre', 'Apri l’offerta', 'Abrir la oferta', 'Deschide jobul', 'Открыть вакансию'],
  openApplication: ['Open the application', 'Bewerbung öffnen', 'Ouvrir la candidature', 'Apri la candidatura', 'Abrir la solicitud', 'Deschide candidatura', 'Открыть отклик'],
  open: ['Open', 'Öffnen', 'Ouvrir', 'Apri', 'Abrir', 'Deschide', 'Открыть'],
};
export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
