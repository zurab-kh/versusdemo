import en from '../locales/en.js';
import ru from '../locales/ru.js';

const LOCALES = { en, ru };
const KEY = 'wreckline.lang';
const listeners = new Set();

function initial() {
  try { const saved = localStorage.getItem(KEY); if (saved in LOCALES) return saved; } catch { /* storage unavailable */ }
  return (navigator.language || 'en').toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

let current = initial();
document.documentElement.lang = current;

/** Translate a key, filling `{placeholders}` from vars. */
export function t(key, vars) {
  let text = LOCALES[current][key] ?? LOCALES.en[key] ?? key;
  if (vars) for (const k of Object.keys(vars)) text = text.replace('{' + k + '}', vars[k]);
  return text;
}

/** [name, description] for an upgrade id. */
export const upgradeText = (id) => LOCALES[current].upg[id] || LOCALES.en.upg[id] || [id, ''];

export const getLang = () => current;

export function toggleLang() {
  current = current === 'ru' ? 'en' : 'ru';
  document.documentElement.lang = current;
  try { localStorage.setItem(KEY, current); } catch { /* ignore */ }
  listeners.forEach((fn) => fn(current));
}

export const onLangChange = (fn) => { listeners.add(fn); };
