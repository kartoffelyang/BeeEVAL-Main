import copy from './inline.json';

export function localizeEnglish(text: string, language: string) {
  const translations: Record<string, string> = copy;
  return language === 'ja' ? translations[text] ?? text : text;
}
