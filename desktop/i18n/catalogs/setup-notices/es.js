// Setup failure display copy; tagged diagnostics keep canonical English and private values outside serialized payloads.
export default {
  "openaiRejected": "Esta clave se ha rechazado. Cópiala de nuevo desde platform.openai.com → API keys.",
  "anthropicRejected": "Esta clave se ha rechazado. Cópiala de nuevo desde console.anthropic.com.",
  "keyMissing": "Añade primero tu clave de API: pégala en el campo de abajo y pulsa Guardar. Se prueba una vez y solo se usa si funciona.",
  "badCharacter": "El carácter {position} (\"{char}\", {code}) no puede formar parte de una clave: parece una letra de otra distribución de teclado o de un editor de texto. Vuelve a copiar la clave con su botón de copia y pégala aquí.",
  "freeStartFailed": "No se ha podido iniciar la IA integrada. Comprueba tu conexión e inténtalo de nuevo.",
  "freeNotRegular": "Esta no es una instalación normal, así que no se contacta con la IA integrada.",
  "notionTimeout": "Notion no ha respondido en 5 minutos. Inténtalo de nuevo o usa «¿Problemas? Usar un token» más abajo.",
  "notionMissingToken": "Notion no ha enviado un token. Inténtalo de nuevo.",
  "browserOpenFailed": "No se pudo abrir tu navegador.",
  "hostedKeyFailed": "No se ha podido obtener tu clave gratuita. Comprueba tu conexión e inténtalo de nuevo.",
  "hostedKeyTomorrow": "Nuestros servidores no dan más claves gratuitas a tu red hoy. Inténtalo de nuevo mañana."
};
