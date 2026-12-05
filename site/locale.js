const labels = {zh: '中文', en: 'English', ja: '日本語'};
export const languageNames = labels;
export const supported = value => Object.hasOwn(labels, value);

export function saveSiteLanguage(language) {
  if (!supported(language)) return;
  localStorage.setItem('beeeval-site-language', language);
  localStorage.setItem('beescene-language', language);
  const url = new URL(location.href);
  if (url.searchParams.has('lang') && url.searchParams.get('lang') !== language) {
    url.searchParams.set('lang', language);
    history.replaceState(history.state, '', url);
  }
}

const linkedLanguage = new URLSearchParams(location.search).get('lang');
if (supported(linkedLanguage)) saveSiteLanguage(linkedLanguage);

export function siteLanguage() {
  const value = localStorage.getItem('beeeval-site-language');
  return supported(value) ? value : 'zh';
}
const japanese = await fetch('/languages-ja.json').then(response => response.json()).catch(() => ({}));
export function inJapanese(value) {
  const key = value.trim();
  return Object.hasOwn(japanese, key) ? value.replace(key, () => japanese[key]) : value;
}
export function localize(zh, en, language = siteLanguage()) {
  if (language === 'ja') return inJapanese(en);
  return language === 'en' ? en : zh;
}
export function reportPath(record) {
  const language = siteLanguage();
  if (language === 'ja') return record.englishPath.replace(/en\.html$/, 'ja.html');
  return language === 'en' ? record.englishPath : record.path;
}
