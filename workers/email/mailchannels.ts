import { getTranslator } from '../../src/lib/i18n';
import type { EmailGateway } from './handler';

interface MailchannelsOptions {
  senderEmail: string;
  senderName?: string;
  enabled: boolean;
  fetchImpl?: typeof fetch;
}

export class MailchannelsGateway implements EmailGateway {
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: MailchannelsOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  async sendConfirmation(message: {
    email: string;
    locale: Parameters<EmailGateway['sendConfirmation']>[0]['locale'];
    confirmationUrl: string;
    unsubscribeUrl: string;
  }): Promise<void> {
    if (!this.options.enabled) throw new Error('Email delivery is disabled');
    const translate = await getTranslator(message.locale);
    const subject = translate('email.confirmation_subject');
    const text = translate('email.confirmation_text', {
      confirmation_url: message.confirmationUrl,
      unsubscribe_url: message.unsubscribeUrl,
    });
    const response = await this.fetchImpl('https://api.mailchannels.net/tx/v1/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        personalizations: [{ to: [{ email: message.email }] }],
        from: {
          email: this.options.senderEmail,
          name: this.options.senderName ?? 'Leakfolio',
        },
        subject,
        content: [{ type: 'text/plain', value: text }],
        headers: {
          'List-Unsubscribe': `<${message.unsubscribeUrl}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      }),
    });
    if (!response.ok) throw new Error(`Mailchannels returned HTTP ${response.status}`);
  }
}
