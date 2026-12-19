import { createInstance } from 'i18next';
import de from '../../locales/de.json';
import en from '../../locales/en.json';
import es from '../../locales/es.json';
import fr from '../../locales/fr.json';
import { isLocale, locales, type Locale } from './schema';

const messages = { en, de, fr, es };

export type Translator = (key: string, options?: Record<string, unknown>) => string;

export async function getTranslator(locale: Locale): Promise<Translator> {
  const instance = createInstance();
  await instance.init({
    lng: locale,
    fallbackLng: 'en',
    defaultNS: 'translation',
    ns: ['translation'],
    resources: Object.fromEntries(locales.map((code) => [code, { translation: messages[code] }])),
    interpolation: { escapeValue: false },
    returnEmptyString: false,
  });
  return (key, options = {}) => instance.t(key, options) as string;
}

export function normalizeLocale(value: string | undefined): Locale {
  return value && isLocale(value) ? value : 'en';
}

export function localePath(locale: Locale, path = ''): string {
  const clean = path.replace(/^\/+|\/+$/g, '');
  return `/${locale}/${clean ? `${clean}/` : ''}`;
}

export const localeNames: Record<Locale, string> = {
  en: 'English',
  de: 'Deutsch',
  fr: 'Français',
  es: 'Español',
};

export { locales };
export type { Locale } from './schema';
