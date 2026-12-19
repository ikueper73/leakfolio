export interface Preferences {
  version: 1;
  subscribed_services: string[];
  subscribed_categories: string[];
  dismissed_breaches: string[];
}

const storageKey = 'leakfolio.preferences.v1';
export const preferencesChangedEvent = 'leakfolio:preferences-changed';

function emptyPreferences(): Preferences {
  return {
    version: 1,
    subscribed_services: [],
    subscribed_categories: [],
    dismissed_breaches: [],
  };
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((item): item is string => typeof item === 'string'))]
    : [];
}

export function loadPreferences(): Preferences {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return emptyPreferences();
    const parsed = JSON.parse(raw) as Partial<Preferences>;
    if (parsed.version !== 1) return emptyPreferences();
    return {
      version: 1,
      subscribed_services: stringArray(parsed.subscribed_services),
      subscribed_categories: stringArray(parsed.subscribed_categories),
      dismissed_breaches: stringArray(parsed.dismissed_breaches),
    };
  } catch {
    return emptyPreferences();
  }
}

export function savePreferences(preferences: Preferences): void {
  localStorage.setItem(storageKey, JSON.stringify(preferences));
  window.dispatchEvent(new CustomEvent(preferencesChangedEvent, { detail: preferences }));
}

export function toggleValue(values: string[], value: string): string[] {
  return values.includes(value)
    ? values.filter((item) => item !== value)
    : [...values, value];
}
