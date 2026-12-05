import { useState, useEffect } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import { translateText } from '../api';

const hasHan = (text: string) => /[一-鿿]/.test(text);
const memoryCache = new Map<string, string>();
const pendingRequests = new Map<string, Promise<string>>();
const MAX_CONCURRENT = 3;
let active = 0;
const queue: Array<() => void> = [];

async function getTranslation(text: string, language: string, english?: string | null) {
  const key = JSON.stringify([language, text]);
  const cached = memoryCache.get(key);
  if (cached) return cached;
  const pending = pendingRequests.get(key);
  if (pending) return pending;

  const request = (async () => {
    if (active >= MAX_CONCURRENT) await new Promise<void>(resolve => queue.push(resolve));
    else active++;
    try {
      const result = await translateText(text, language, english);
      const value = result.translated?.trim();
      if (!value || (language === 'en' && hasHan(text) && value === text.trim())) {
        throw new Error('Translation unavailable');
      }
      memoryCache.set(key, value);
      return value;
    } finally {
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  })().finally(() => pendingRequests.delete(key));
  pendingRequests.set(key, request);
  return request;
}

export function useTranslatedContent(text?: string | null, english?: string | null, japanese?: string | null) {
  const { language, t } = useLanguage();
  const original = text || '';
  const saved = language === 'ja' ? japanese?.trim()
    : language === 'en' && english && !hasHan(english) ? english.trim() : '';
  const needsTranslation = !saved && (language === 'en' ? hasHan(original)
    : language === 'ja' && original !== 'N/A' && /\p{L}/u.test(original));
  const key = JSON.stringify([language, original]);
  const [result, setResult] = useState<{ key: string; value?: string }>();

  useEffect(() => {
    if (!needsTranslation) return;
    let current = true;
    getTranslation(original, language, english).then(value => {
      if (current) setResult({ key, value });
    }, () => {
      if (current) setResult({ key });
    });
    return () => { current = false; };
  }, [original, english, language, key, needsTranslation]);

  if (!needsTranslation) return { content: saved || original, loading: false };
  const cached = memoryCache.get(key);
  if (cached) return { content: cached, loading: false };
  if (result?.key === key) return { content: result.value ?? t('english_translation_unavailable'), loading: false };
  return { content: t('english_translation_pending'), loading: true };
}
