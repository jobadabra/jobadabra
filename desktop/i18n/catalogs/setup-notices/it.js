// Setup failure display copy; tagged diagnostics keep canonical English and private values outside serialized payloads.
export default {
  "openaiRejected": "Questa chiave è stata rifiutata. Copiala di nuovo da platform.openai.com → API keys.",
  "anthropicRejected": "Questa chiave è stata rifiutata. Copiala di nuovo da console.anthropic.com.",
  "keyMissing": "Aggiungi prima la tua chiave API: incollala nel campo qui sotto e premi Salva. Viene provata una volta e usata solo se funziona.",
  "badCharacter": "Il carattere {position} (\"{char}\", {code}) non può far parte di una chiave: sembra una lettera proveniente da un altro layout di tastiera o editor di testo. Copia di nuovo la chiave con il relativo pulsante e incollala qui.",
  "freeStartFailed": "Non è stato possibile avviare l’IA integrata. Controlla la connessione e riprova.",
  "freeNotRegular": "Questa non è un’installazione standard, quindi l’IA integrata non viene contattata.",
  "notionTimeout": "Notion non ha risposto entro 5 minuti. Riprova oppure usa «Problemi? Usa un token» qui sotto.",
  "notionMissingToken": "Notion non ha inviato un token. Riprova.",
  "browserOpenFailed": "Non è stato possibile aprire il browser.",
  "hostedKeyFailed": "Non è stato possibile ottenere la tua chiave gratuita. Controlla la connessione e riprova.",
  "hostedKeyTomorrow": "Per oggi i nostri server non danno altre chiavi gratuite alla tua rete. Riprova domani."
};
