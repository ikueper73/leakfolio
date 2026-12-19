import { loadPreferences, preferencesChangedEvent } from './preferences-store';

interface FilterWindow extends Window {
  __leakfolioFiltersInitialized?: boolean;
}

const filterWindow = window as FilterWindow;

function applyFilters(): void {
  const form = document.querySelector<HTMLElement>('[data-filter-form]');
  if (!form) return;

  const search = form.querySelector<HTMLInputElement>('[data-filter-search]');
  const category = form.querySelector<HTMLSelectElement>('[data-filter-category]');
  const criticality = form.querySelector<HTMLSelectElement>('[data-filter-criticality]');
  const mineOnly = form.querySelector<HTMLInputElement>('[data-filter-mine]');
  const showDismissed = form.querySelector<HTMLInputElement>('[data-filter-dismissed]');
  const result = document.querySelector<HTMLElement>('[data-result-count]');
  const cards = [...document.querySelectorAll<HTMLElement>('[data-breach-card]')];
  const preferences = loadPreferences();
  const query = search?.value.trim().toLowerCase() ?? '';
  let visible = 0;

  for (const card of cards) {
    const slug = card.dataset.slug ?? '';
    const dismissed = preferences.dismissed_breaches.includes(slug);
    const followed = preferences.subscribed_services.includes(slug)
      || preferences.subscribed_categories.includes(card.dataset.category ?? '');
    const matches = (!query || (card.dataset.search ?? '').includes(query))
      && (category?.value === 'all' || card.dataset.category === category?.value)
      && (criticality?.value === 'all' || card.dataset.criticality === criticality?.value)
      && (!mineOnly?.checked || followed)
      && (showDismissed?.checked || !dismissed);
    card.hidden = !matches;
    if (matches) visible += 1;
  }

  if (result) {
    const count = new Intl.NumberFormat(document.documentElement.lang).format(visible);
    result.textContent = (result.dataset.template ?? '__COUNT__').replace('__COUNT__', count);
  }
}

function isFilterEvent(event: Event): boolean {
  return event.target instanceof Element && Boolean(event.target.closest('[data-filter-form]'));
}

if (!filterWindow.__leakfolioFiltersInitialized) {
  filterWindow.__leakfolioFiltersInitialized = true;
  document.addEventListener('input', (event) => {
    if (isFilterEvent(event)) applyFilters();
  });
  document.addEventListener('change', (event) => {
    if (isFilterEvent(event)) applyFilters();
  });
  document.addEventListener('submit', (event) => {
    if (event.target instanceof HTMLFormElement && event.target.matches('[data-filter-form]')) {
      event.preventDefault();
      applyFilters();
    }
  }, true);
  window.addEventListener(preferencesChangedEvent, applyFilters);
  document.addEventListener('astro:page-load', applyFilters);
}

applyFilters();
