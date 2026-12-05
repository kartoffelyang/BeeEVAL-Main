import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './locales/en';
import zh from './locales/zh';
import ja from './locales/ja/messages.json';

const resources = {
  ja: { translation: ja },
  en: { translation: en },
  zh: { translation: zh },
};

const supported = (value: string | null): value is keyof typeof resources =>
  value === 'zh' || value === 'en' || value === 'ja';
const linkedLanguage = new URLSearchParams(window.location.search).get('lang');
const storedLanguage = localStorage.getItem('beeeval-site-language');
const initialLanguage = supported(linkedLanguage) ? linkedLanguage : supported(storedLanguage)
  ? storedLanguage : import.meta.env.MODE === 'live-preview' ? 'ja' : 'zh';

i18n
  .use(initReactI18next)
  .init({
    resources,
    lng: initialLanguage,
    fallbackLng: 'en',
    interpolation: {
      escapeValue: false
    }
  });

function updateLanguage(language: string) {
  if (!supported(language)) return;
  localStorage.setItem('beeeval-site-language', language);
  document.documentElement.lang = language === 'zh' ? 'zh-CN' : language;
  const url = new URL(window.location.href);
  if (url.searchParams.has('lang') && url.searchParams.get('lang') !== language) {
    url.searchParams.set('lang', language);
    window.history.replaceState(window.history.state, '', url);
  }
}
updateLanguage(i18n.language);
i18n.on('languageChanged', updateLanguage);
export default i18n;
