// The new words of Settings → Automation and Data & backup (owner, 2 Jan 2027: "yes" to each): the card's name, its rows, the three parts of the consent question and the short places in Schedules.
const locales = ["en","de","fr","it","es","ro","ru"];
const rows = {
  off: ["When your Mac is off","Wenn dein Mac aus ist","Quand votre Mac est éteint","Quando il Mac è spento","Cuando tu Mac está apagado","Când Mac-ul tău este oprit","Когда Mac выключен"],
  more: ["More","Mehr","Plus","Altro","Más","Mai mult","Ещё"],
  profile: ["Your profile","Dein Profil","Votre profil","Il tuo profilo","Tu perfil","Profilul tău","Ваш профиль"],
  keep: ["What we keep","Was wir speichern","Ce que nous gardons","Cosa conserviamo","Qué guardamos","Ce păstrăm","Что мы храним"],
  protect: ["How it is protected","Wie es geschützt ist","Comment c’est protégé","Come è protetto","Cómo está protegido","Cum este protejat","Как это защищено"],
  remove: ["How to delete it","Wie du es löschst","Comment le supprimer","Come eliminarlo","Cómo borrarlo","Cum se șterge","Как это удалить"],
  ours: ["Our servers","Unsere Server","Nos serveurs","I nostri server","Nuestros servidores","Serverele noastre","Наши серверы"],
  here: ["This Mac","Dieser Mac","Ce Mac","Questo Mac","Este Mac","Acest Mac","Этот Mac"],
};
export const messages = Object.fromEntries(locales.map((locale, index) => [locale, Object.fromEntries(Object.entries(rows).map(([key, values]) => [key, values[index]]))]));
