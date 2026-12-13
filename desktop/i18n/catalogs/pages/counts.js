// Counted page messages use each display language's plural categories and named values.
export const messages = {
  en: {
    board: {one: '{count} application on the board', other: '{count} applications on the board'},
    menuStep: '{current} of {total}',
  },
  de: {
    board: {one: '{count} Bewerbung auf dem Board', other: '{count} Bewerbungen auf dem Board'},
    menuStep: '{current} von {total}',
  },
  fr: {
    board: {"one":"{count} candidature sur le tableau","other":"{count} candidatures sur le tableau","many":"{count} candidatures sur le tableau"},
    menuStep: '{current} sur {total}',
  },
  it: {
    board: {"one":"{count} candidatura sulla bacheca","other":"{count} candidature sulla bacheca","many":"{count} candidature sulla bacheca"},
    menuStep: '{current} di {total}',
  },
  es: {
    board: {"one":"{count} solicitud en el tablero","other":"{count} solicitudes en el tablero","many":"{count} solicitudes en el tablero"},
    menuStep: '{current} de {total}',
  },
  ro: {
    board: {one: '{count} candidatură pe panou', few: '{count} candidaturi pe panou', other: '{count} de candidaturi pe panou'},
    menuStep: '{current} din {total}',
  },
  ru: {
    board: {one: '{count} отклик на доске', few: '{count} отклика на доске', many: '{count} откликов на доске', other: '{count} отклика на доске'},
    menuStep: '{current} из {total}',
  },
};
