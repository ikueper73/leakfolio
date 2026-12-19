const localeStorageKey = 'leakfolio.locale';

function persistCurrentLocale(): void {
  const locale = document.documentElement.dataset.locale;
  if (!locale) return;
  try {
    localStorage.setItem(localeStorageKey, locale);
  } catch {
    // Navigation still works when storage is unavailable.
  }
}

document.addEventListener('astro:page-load', persistCurrentLocale);
persistCurrentLocale();
