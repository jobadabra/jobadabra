// Reports → Form fills: one row per job with its tries, and a try's field → value table (renderer/pages/form-fills.js), in all seven display languages.
const locales = ["en", "de", "fr", "it", "es", "ro", "ru"];
const rows = {
  colNow: ["Now", "Jetzt", "Maintenant", "Ora", "Ahora", "Acum", "Сейчас"],
  colTries: ["Tries", "Versuche", "Essais", "Tentativi", "Intentos", "Încercări", "Попытки"],
  colLast: ["Last fill", "Letztes Ausfüllen", "Dernier remplissage", "Ultima compilazione", "Último relleno", "Ultima completare", "Последнее заполнение"],
  colFilled: ["Filled", "Ausgefüllt", "Remplis", "Compilati", "Rellenados", "Completate", "Заполнено"],
  filledOf: ["{filled} of {all}", "{filled} von {all}", "{filled} sur {all}", "{filled} di {all}", "{filled} de {all}", "{filled} din {all}", "{filled} из {all}"],
  nothingNew: ["Nothing new to fill", "Nichts Neues auszufüllen", "Rien de nouveau à remplir", "Niente di nuovo da compilare", "Nada nuevo que rellenar", "Nimic nou de completat", "Нечего заполнять"],
  tries: ["Tries, newest first", "Versuche, neueste zuerst", "Essais, le plus récent d’abord", "Tentativi, dal più recente", "Intentos, el más reciente primero", "Încercări, cele mai noi întâi", "Попытки, сначала новые"],
  reopened: ["Reopened, filled again", "Neu geöffnet, erneut ausgefüllt", "Rouvert, rempli de nouveau", "Riaperto, ricompilato", "Reabierto, rellenado de nuevo", "Redeschis, completat din nou", "Открыта и заполнена снова"],
  value: ["Value", "Wert", "Valeur", "Valore", "Valor", "Valoare", "Значение"],
  from: ["From", "Quelle", "Source", "Fonte", "Origen", "Sursa", "Источник"],
  since: ["Since the try before", "Seit dem vorigen Versuch", "Depuis l’essai précédent", "Dal tentativo precedente", "Desde el intento anterior", "Față de încercarea anterioară", "С прошлой попытки"],
  isNew: ["New", "Neu", "Nouveau", "Nuovo", "Nuevo", "Nou", "Новое"],
  changed: ["Changed", "Geändert", "Modifié", "Modificato", "Cambiado", "Schimbat", "Изменено"],
  stillEmpty: ["Still empty", "Noch leer", "Toujours vide", "Ancora vuoto", "Sigue vacío", "Încă gol", "Всё ещё пусто"],
  notRecorded: ["Not recorded", "Nicht erfasst", "Non enregistré", "Non registrato", "No registrado", "Neînregistrat", "Не записано"],
  leftEmpty: ["Left empty", "Leer gelassen", "Laissé vide", "Lasciato vuoto", "Dejado vacío", "Lăsat gol", "Оставлено пустым"],
  optionalLeft: ["{count} optional left","{count} optionale offen","{count} facultatifs vides","{count} facoltativi vuoti","{count} opcionales sin rellenar","{count} opționale necompletate","Необязательных пусто: {count}"],
  reading: ["Reading this fill from {storeName}…","Dieses Ausfüllen wird aus {storeName} gelesen…","Lecture de ce remplissage depuis {storeName}…","Lettura di questa compilazione da {storeName}…","Leyendo este relleno de {storeName}…","Se citește această completare din {storeName}…","Читаем это заполнение из {storeName}…"],
  latestOf: ["latest {count}", "die letzten {count}", "les {count} derniers", "gli ultimi {count}", "los últimos {count}", "ultimele {count}", "последние {count}"],
  jobs: ["{count} jobs", "{count} Stellen", "{count} offres", "{count} annunci", "{count} empleos", "{count} joburi", "Вакансий: {count}"],
  seconds: ["{s} s", "{s} s", "{s} s", "{s} s", "{s} s", "{s} s", "{s} с"],
  minSeconds: ["{m} min {s} s", "{m} Min. {s} s", "{m} min {s} s", "{m} min {s} s", "{m} min {s} s", "{m} min {s} s", "{m} мин {s} с"],
};

export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
