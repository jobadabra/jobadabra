// Setup failure display copy; tagged diagnostics keep canonical English and private values outside serialized payloads.
export default {
  "openaiRejected": "Этот ключ отклонён. Скопируйте его заново на platform.openai.com → API keys.",
  "anthropicRejected": "Этот ключ отклонён. Скопируйте его заново на console.anthropic.com.",
  "keyMissing": "Сначала добавьте свой API-ключ: вставьте его в поле ниже и нажмите «Сохранить». Он проверяется один раз и используется, только если работает.",
  "badCharacter": "Символ {position} («{char}», {code}) не может быть частью ключа: похоже, это буква из другой раскладки клавиатуры или текстового редактора. Скопируйте ключ заново кнопкой копирования и вставьте его сюда.",
  "freeStartFailed": "Не удалось запустить Встроенный ИИ. Проверьте подключение и повторите попытку.",
  "freeNotRegular": "Это нестандартная установка, поэтому запрос к встроенному ИИ не выполняется.",
  "notionTimeout": "Notion не ответил за 5 минут. Повторите попытку или выберите ниже «Не получается? Использовать токен».",
  "notionMissingToken": "Notion не отправил токен. Повторите попытку.",
  "browserOpenFailed": "Не удалось открыть браузер."
};
