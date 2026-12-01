/**
 * Email delivery (plan §15.2).
 *
 * Provider-agnostic adapter: a real provider is used when configured, and the
 * console fallback keeps the OTP flow testable in development without
 * inventing a delivery requirement.
 */

export interface EmailMessage {
  to: string;
  subject: string;
  body: string;
}

export interface EmailSender {
  readonly name: string;
  send(message: EmailMessage): Promise<void>;
}

class ConsoleEmailSender implements EmailSender {
  readonly name = 'console';

  async send(message: EmailMessage): Promise<void> {
    if (process.env.NODE_ENV === 'production') {
      throw new Error(
        'No email provider configured. Set EMAIL_PROVIDER_* before sending in production.',
      );
    }
    console.info(
      `[email:console] to=${message.to} subject=${message.subject}\n${message.body}`,
    );
  }
}

class HttpEmailSender implements EmailSender {
  readonly name = 'http';

  constructor(
    private readonly endpoint: string,
    private readonly apiKey: string,
  ) {}

  async send(message: EmailMessage): Promise<void> {
    const response = await fetch(this.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify(message),
    });

    if (!response.ok) {
      throw new Error(`Email provider returned ${response.status}`);
    }
  }
}

let sender: EmailSender | null = null;

/** Resolve the configured email sender. */
export function getEmailSender(): EmailSender {
  if (sender) return sender;

  const endpoint = process.env.EMAIL_PROVIDER_ENDPOINT;
  const apiKey = process.env.EMAIL_PROVIDER_API_KEY;

  if (endpoint && apiKey) {
    sender = new HttpEmailSender(endpoint, apiKey);
  } else {
    sender = new ConsoleEmailSender();
  }

  return sender;
}

/** Send a password-recovery code. */
export async function sendPasswordResetCode(
  to: string,
  code: string,
): Promise<void> {
  await getEmailSender().send({
    to,
    subject: 'KhataDesk — password reset code',
    body: [
      `Your KhataDesk password reset code is: ${code}`,
      '',
      `The code expires in 10 minutes. If you did not request this, you can ignore this email.`,
    ].join('\n'),
  });
}
