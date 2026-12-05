import english from './locales/en.json' with {type:'json'};
import japanese from './locales/ja.json' with {type:'json'};

const KEY = 'beescene-language';
const locale = value => ['en', 'ja'].includes(value) ? value : 'zh';
let language = 'zh';
try {
  language = locale(localStorage.getItem('beeeval-site-language') || localStorage.getItem(KEY));
} catch {}

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const phrasePattern = new RegExp(Object.keys(english).filter(s => /[\u4e00-\u9fff]/.test(s))
  .sort((a,b) => b.length-a.length).map(escape).join('|'), 'g');

export function getLanguage() { return language; }
export function setLanguage(next) {
  language = locale(next);
  try {
    localStorage.setItem(KEY, language);
    localStorage.setItem('beeeval-site-language', language);
  } catch {}
  updateDocument();
}
function updateDocument() {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
  document.title = {zh:'蜂舱 · 场景探索库', en:'BeeScene · Scenario Explorer', ja:'BeeScene · シナリオライブラリ'}[language];
}
export function localize(zh, en) {
  if (language === 'zh') return zh;
  if (language === 'ja' && typeof en === 'string') return japanese[en.trim()] ?? en;
  return en;
}
export function englishText(value) {
  if (typeof value !== 'string') return value;
  return english[value] ?? value.replace(phrasePattern, match => english[match]);
}
export function t(value) {
  if (language === 'zh' || typeof value !== 'string') return value;
  if (english[value]) return localize(value, english[value]);
  return value.replace(phrasePattern, match => localize(match, english[match]));
}
updateDocument();
