// The words of the notifications history (renderer/pages/notices.js), in en/de/fr/it/es/ro/ru.
const locales = ['en', 'de', 'fr', 'it', 'es', 'ro', 'ru'];
const rows = {
  title: ['Notifications', 'Mitteilungen', 'Notifications', 'Notifiche', 'Notificaciones', 'Notificări', 'Уведомления'],
  unread: ['Notifications: {count} unread', 'Mitteilungen: {count} ungelesen', 'Notifications : {count} non lues', 'Notifiche: {count} da leggere', 'Notificaciones: {count} sin leer', 'Notificări: {count} necitite', 'Уведомления: непрочитанных {count}'],
  markOne: ['Mark as read', 'Als gelesen markieren', 'Marquer comme lu', 'Segna come letto', 'Marcar como leído', 'Marchează ca citit', 'Прочитано'],
  markAll: ['Mark all as read', 'Alle als gelesen markieren', 'Tout marquer comme lu', 'Segna tutto come letto', 'Marcar todo como leído', 'Marchează tot ca citit', 'Отметить всё прочитанным'],
  emptyTitle: ['Nothing yet', 'Noch nichts', 'Rien pour l’instant', 'Ancora niente', 'Nada todavía', 'Nimic încă', 'Пока ничего'],
  emptyText: ['What the app tells you stays here for 30 days.', 'Was die App dir meldet, bleibt hier 30 Tage.', 'Ce que l’app vous signale reste ici 30 jours.', 'Quello che l’app ti segnala resta qui per 30 giorni.', 'Lo que la app te avisa se queda aquí 30 días.', 'Ce îți spune aplicația rămâne aici 30 de zile.', 'Сообщения приложения хранятся здесь 30 дней.'],
  hint: ['What the app told you', 'Was die App dir gemeldet hat', 'Ce que l’app vous a signalé', 'Quello che l’app ti ha segnalato', 'Lo que la app te ha avisado', 'Ce ți-a spus aplicația', 'Что сообщило приложение'],
  seeResult: ['See result', 'Ergebnis', 'Résultat', 'Risultato', 'Resultado', 'Rezultat', 'Результат'],
  openJob: ['Open job', 'Zur Stelle', 'Voir l’offre', 'Vedi offerta', 'Ver oferta', 'Vezi jobul', 'Вакансия'],
  open: ['Open', 'Öffnen', 'Ouvrir', 'Apri', 'Abrir', 'Deschide', 'Открыть'],
};
export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
