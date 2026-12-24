// The name people know an iPhone by, from the model id it reports ("iPhone17,3"). One that is not listed is "iPhone".
const NAMES = {'12,1': '11', '12,3': '11 Pro', '12,5': '11 Pro Max', '12,8': 'SE', '13,1': '12 mini', '13,2': '12', '13,3': '12 Pro', '13,4': '12 Pro Max', '14,4': '13 mini', '14,5': '13', '14,2': '13 Pro', '14,3': '13 Pro Max', '14,6': 'SE',
  '14,7': '14', '14,8': '14 Plus', '15,2': '14 Pro', '15,3': '14 Pro Max', '15,4': '15', '15,5': '15 Plus', '16,1': '15 Pro', '16,2': '15 Pro Max', '17,3': '16', '17,4': '16 Plus', '17,1': '16 Pro', '17,2': '16 Pro Max', '17,5': '16e',
  '18,3': '17', '18,1': '17 Pro', '18,2': '17 Pro Max', '18,4': 'Air'};
/** "iPhone17,3" -> "iPhone 16"; anything else -> "iPhone". The text comes from a phone, so only a name of this list is ever shown. */
export const phoneName = model => { const name = Object.hasOwn(NAMES, String(model).replace(/^iPhone/, '')) ? NAMES[String(model).replace(/^iPhone/, '')] : ''; return name ? `iPhone ${name}` : 'iPhone'; };
