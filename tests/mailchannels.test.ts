import { describe, expect, it } from 'vitest';
import de from '../locales/de.json';
import en from '../locales/en.json';
import es from '../locales/es.json';
import fr from '../locales/fr.json';
import type { Locale } from '../src/lib/schema';
import { MailchannelsGateway } from '../workers/email/mailchannels';

const messages = { en, de, fr, es };
const confirmationUrl = 'https://alerts.example.test/api/subscriptions/confirm?token=abc&locale=de';
const unsubscribeUrl = 'https://alerts.example.test/api/subscriptions/unsubscribe?token=def&locale=de';

interface CapturedRequest {
  url: string;
  init?: RequestInit;
}

function fetchRecorder(status = 202) {
  const requests: CapturedRequest[] = [];
  const fetchImpl = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    requests.push({ url: String(input), init });
    return new Response(null, { status });
  };
  return { requests, fetchImpl: fetchImpl as typeof fetch };
}

describe('MailchannelsGateway', () => {
  it.each(['en', 'de', 'fr', 'es'] as const)('renders a localized plain-text confirmation for %s', async (locale: Locale) => {
    const { requests, fetchImpl } = fetchRecorder();
    const gateway = new MailchannelsGateway({
      senderEmail: 'alerts@example.test',
      enabled: true,
      fetchImpl,
    });

    await gateway.sendConfirmation({
      email: 'user@example.com',
      locale,
      confirmationUrl,
      unsubscribeUrl,
    });

    expect(requests).toHaveLength(1);
    const request = requests[0];
    if (!request) throw new Error('expected a request');
    expect(request.url).toBe('https://api.mailchannels.net/tx/v1/send');
    expect(request.init?.method).toBe('POST');
    expect(request.init?.headers).toEqual({ 'Content-Type': 'application/json' });
    const payload = JSON.parse(String(request.init?.body));
    expect(payload.personalizations).toEqual([{ to: [{ email: 'user@example.com' }] }]);
    expect(payload.from).toEqual({ email: 'alerts@example.test', name: 'Leakfolio' });
    expect(payload.subject).toBe(messages[locale].email.confirmation_subject);
    expect(payload.content).toEqual([{
      type: 'text/plain',
      value: messages[locale].email.confirmation_text
        .replace('{{confirmation_url}}', confirmationUrl)
        .replace('{{unsubscribe_url}}', unsubscribeUrl),
    }]);
    expect(payload.headers).toEqual({
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('does not call the mail provider when explicitly disabled', async () => {
    const { requests, fetchImpl } = fetchRecorder();
    const gateway = new MailchannelsGateway({
      senderEmail: 'alerts@example.test',
      enabled: false,
      fetchImpl,
    });

    await expect(gateway.sendConfirmation({
      email: 'user@example.com',
      locale: 'en',
      confirmationUrl,
      unsubscribeUrl,
    })).rejects.toThrow('Email delivery is disabled');
    expect(requests).toHaveLength(0);
  });

  it('rejects a non-successful mail provider response', async () => {
    const { fetchImpl } = fetchRecorder(500);
    const gateway = new MailchannelsGateway({
      senderEmail: 'alerts@example.test',
      enabled: true,
      fetchImpl,
    });

    await expect(gateway.sendConfirmation({
      email: 'user@example.com',
      locale: 'en',
      confirmationUrl,
      unsubscribeUrl,
    })).rejects.toThrow('Mailchannels returned HTTP 500');
  });
});
