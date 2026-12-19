const supportedLocales = ['en', 'de', 'fr', 'es'];

function preferredLocale(): string {
  try {
    const stored = localStorage.getItem('leakfolio.locale');
    if (stored && supportedLocales.includes(stored)) return stored;
  } catch {
    // Fall through to browser preferences.
  }

  for (const language of navigator.languages) {
    const locale = language.toLowerCase().split('-')[0];
    if (supportedLocales.includes(locale)) return locale;
  }
  return 'en';
}

window.location.replace(`/${preferredLocale()}/`);
