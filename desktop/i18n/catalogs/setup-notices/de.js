// Setup failure display copy; tagged diagnostics keep canonical English and private values outside serialized payloads.
export default {
  "openaiRejected": "Dieser Schlüssel wurde abgelehnt. Kopieren Sie ihn erneut unter platform.openai.com → API keys.",
  "anthropicRejected": "Dieser Schlüssel wurde abgelehnt. Kopieren Sie ihn erneut von console.anthropic.com.",
  "keyMissing": "Fügen Sie zuerst Ihren API-Schlüssel hinzu: Fügen Sie ihn unten ein und drücken Sie Speichern. Er wird einmal getestet und nur verwendet, wenn er funktioniert.",
  "badCharacter": "Zeichen {position} (\"{char}\", {code}) kann nicht Teil eines Schlüssels sein: Es sieht wie ein Buchstabe aus einer anderen Tastaturbelegung oder einem Texteditor aus. Kopieren Sie den Schlüssel erneut mit seiner Kopierschaltfläche und fügen Sie ihn hier ein.",
  "freeStartFailed": "Die integrierte KI konnte gerade nicht gestartet werden. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  "freeNotRegular": "Dies ist keine reguläre Installation, daher wird die integrierte KI nicht angefragt.",
  "notionTimeout": "Notion hat innerhalb von 5 Minuten nicht geantwortet. Versuchen Sie es erneut oder nutzen Sie unten „Probleme? Stattdessen ein Token verwenden“.",
  "notionMissingToken": "Notion hat kein Token gesendet. Versuchen Sie es erneut.",
  "browserOpenFailed": "Dein Browser konnte nicht geöffnet werden.",
  "hostedKeyFailed": "Ihr kostenloser Schlüssel konnte gerade nicht geholt werden. Prüfen Sie Ihre Verbindung und versuchen Sie es erneut.",
  "hostedKeyTomorrow": "Unsere Server geben Ihrem Netzwerk heute keine weiteren kostenlosen Schlüssel. Versuchen Sie es morgen erneut."
};
