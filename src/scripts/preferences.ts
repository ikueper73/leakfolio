import {
  loadPreferences,
  preferencesChangedEvent,
  savePreferences,
  toggleValue,
  type Preferences,
} from './preferences-store';

interface PreferencesWindow extends Window {
  __leakfolioPreferencesInitialized?: boolean;
}

const preferenceWindow = window as PreferencesWindow;

function updateInterface(preferences: Preferences): void {
  document.querySelectorAll<HTMLButtonElement>('[data-follow-service]').forEach((button) => {
    const slug = button.dataset.followService ?? '';
    const active = preferences.subscribed_services.includes(slug);
    button.setAttribute('aria-pressed', String(active));
    button.textContent = active
      ? button.dataset.labelFollowing ?? ''
      : button.dataset.labelFollow ?? '';
  });

  document.querySelectorAll<HTMLButtonElement>('[data-dismiss-breach]').forEach((button) => {
    const slug = button.dataset.dismissBreach ?? '';
    const dismissed = preferences.dismissed_breaches.includes(slug);
    button.setAttribute('aria-pressed', String(dismissed));
    button.textContent = dismissed
      ? button.dataset.labelDismissed ?? ''
      : button.dataset.labelDismiss ?? '';
  });

  document.querySelectorAll<HTMLInputElement>('[data-follow-category]').forEach((input) => {
    input.checked = preferences.subscribed_categories.includes(input.value);
  });
}

function refreshInterface(): void {
  const preferences = loadPreferences();
  updateInterface(preferences);
  window.dispatchEvent(new CustomEvent(preferencesChangedEvent, { detail: preferences }));
}

function mutatePreferences(mutate: (preferences: Preferences) => void): void {
  const preferences = loadPreferences();
  mutate(preferences);
  savePreferences(preferences);
  updateInterface(preferences);
}

if (!preferenceWindow.__leakfolioPreferencesInitialized) {
  preferenceWindow.__leakfolioPreferencesInitialized = true;

  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const follow = target.closest<HTMLButtonElement>('[data-follow-service]');
    if (follow?.dataset.followService) {
      const slug = follow.dataset.followService;
      mutatePreferences((preferences) => {
        preferences.subscribed_services = toggleValue(preferences.subscribed_services, slug);
      });
      return;
    }

    const dismiss = target.closest<HTMLButtonElement>('[data-dismiss-breach]');
    if (dismiss?.dataset.dismissBreach) {
      const slug = dismiss.dataset.dismissBreach;
      mutatePreferences((preferences) => {
        preferences.dismissed_breaches = toggleValue(preferences.dismissed_breaches, slug);
      });
    }
  });

  document.addEventListener('change', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || !target.dataset.followCategory) return;
    const category = target.value;
    mutatePreferences((preferences) => {
      preferences.subscribed_categories = target.checked
        ? [...new Set([...preferences.subscribed_categories, category])]
        : preferences.subscribed_categories.filter((item) => item !== category);
    });
  });

  document.addEventListener('astro:page-load', refreshInterface);
}

refreshInterface();
