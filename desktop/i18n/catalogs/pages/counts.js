// Counted page messages use each display language's plural categories and named values.
export const messages = {
  en: {
    declUsed: {"one": "Used in {count} application.", "other": "Used in {count} applications."},
    board: {one: '{count} application on the board', other: '{count} applications on the board'},
    menuStep: '{current} of {total}',
  },
  de: {
    declUsed: {"one": "In {count} Bewerbung verwendet.", "other": "In {count} Bewerbungen verwendet."},
    board: {one: '{count} Bewerbung auf dem Board', other: '{count} Bewerbungen auf dem Board'},
    menuStep: '{current} von {total}',
  },
  fr: {
    declUsed: {"one": "Utilisé dans {count} candidature.", "many": "Utilisé dans {count} candidatures.", "other": "Utilisé dans {count} candidatures."},
    board: {"one":"{count} candidature sur le tableau","other":"{count} candidatures sur le tableau","many":"{count} candidatures sur le tableau"},
    menuStep: '{current} sur {total}',
  },
  it: {
    declUsed: {"one": "Usata in {count} candidatura.", "many": "Usata in {count} candidature.", "other": "Usata in {count} candidature."},
    board: {"one":"{count} candidatura sulla bacheca","other":"{count} candidature sulla bacheca","many":"{count} candidature sulla bacheca"},
    menuStep: '{current} di {total}',
  },
  es: {
    declUsed: {"one": "Usada en {count} solicitud.", "many": "Usada en {count} solicitudes.", "other": "Usada en {count} solicitudes."},
    board: {"one":"{count} solicitud en el tablero","other":"{count} solicitudes en el tablero","many":"{count} solicitudes en el tablero"},
    menuStep: '{current} de {total}',
  },
  ro: {
    declUsed: {"one": "Folosit în {count} candidatură.", "few": "Folosit în {count} candidaturi.", "other": "Folosit în {count} candidaturi."},
    board: {one: '{count} candidatură pe panou', few: '{count} candidaturi pe panou', other: '{count} de candidaturi pe panou'},
    menuStep: '{current} din {total}',
  },
  ru: {
    declUsed: {"one": "Использовано в {count} отклике.", "few": "Использовано в {count} откликах.", "many": "Использовано в {count} откликах.", "other": "Использовано в {count} откликах."},
    board: {one: '{count} отклик на доске', few: '{count} отклика на доске', many: '{count} откликов на доске', other: '{count} отклика на доске'},
    menuStep: '{current} из {total}',
  },
};
