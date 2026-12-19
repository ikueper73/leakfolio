import { loadPreferences } from './preferences-store';

interface SubscriptionWindow extends Window {
  __leakfolioSubscriptionInitialized?: boolean;
}

const subscriptionWindow = window as SubscriptionWindow;

async function handleSubscriptionSubmit(event: Event): Promise<void> {
  if (!(event.target instanceof HTMLFormElement) || !event.target.matches('[data-subscription-form]')) return;
  const form = event.target;
  event.preventDefault();

  const status = form.parentElement?.querySelector<HTMLElement>('[data-subscription-status]');
  const email = form.elements.namedItem('email');
  if (!(email instanceof HTMLInputElement)) return;

  if (!email.validity.valid) {
    if (status) status.textContent = form.dataset.messageInvalid ?? '';
    email.focus();
    return;
  }

  if (form.dataset.configured !== 'true') {
    if (status) status.textContent = form.dataset.messageLocal ?? '';
    return;
  }

  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  const preferences = loadPreferences();

  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        email: email.value,
        service_ids: preferences.subscribed_services,
        category_ids: preferences.subscribed_categories,
        locale: document.documentElement.lang,
      }),
    });
    if (status) {
      status.textContent = response.status === 202
        ? form.dataset.messagePending ?? ''
        : form.dataset.messageError ?? '';
    }
  } catch {
    if (status) status.textContent = form.dataset.messageError ?? '';
  } finally {
    if (button) button.disabled = false;
  }
}

if (!subscriptionWindow.__leakfolioSubscriptionInitialized) {
  subscriptionWindow.__leakfolioSubscriptionInitialized = true;
  document.addEventListener('submit', handleSubscriptionSubmit, true);
}
