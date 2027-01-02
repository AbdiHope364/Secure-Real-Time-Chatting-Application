import { Resend } from "resend";
import type {
  AccountDeletionNotificationDelivery,
  AccountDeletionNotificationInput,
} from "./account-deletion-notification.delivery";
import type {
  PasswordResetDelivery,
  PasswordResetDeliveryInput,
} from "./password-reset.delivery";

export type ResendEmailDeliveryConfig = {
  apiKey: string;
  fromAddress: string;
  passwordResetUrl: string;
};

export function buildPasswordResetUrl(passwordResetUrl: string, token: string): string {
  const url = new URL(passwordResetUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

export class ResendEmailDelivery
  implements PasswordResetDelivery, AccountDeletionNotificationDelivery
{
  private readonly resend: Pick<Resend, "emails">;

  constructor(
    private readonly config: ResendEmailDeliveryConfig,
    client?: Pick<Resend, "emails">,
  ) {
    this.resend = client ?? new Resend(config.apiKey);
  }

  private async send(input: {
    to: string;
    subject: string;
    text: string;
  }): Promise<void> {
    const { error } = await this.resend.emails.send({
      from: this.config.fromAddress,
      ...input,
    });

    if (error) {
      throw new Error(`Resend email delivery failed: ${error.name}`);
    }
  }

  async deliver(input: PasswordResetDeliveryInput): Promise<void> {
    const resetUrl = buildPasswordResetUrl(
      this.config.passwordResetUrl,
      input.token,
    );

    await this.send({
      to: input.email,
      subject: "Reset your SecureChat password",
      text: [
        "A password reset was requested for your SecureChat account.",
        "",
        `Reset your password: ${resetUrl}`,
        "",
        `This link expires at ${input.expiresAt.toUTCString()}. If you did not request a password reset, you can ignore this email.`,
      ].join("\n"),
    });
  }

  async deliverDeletionRequested(
    input: AccountDeletionNotificationInput,
  ): Promise<void> {
    await this.send({
      to: input.email,
      subject: "Your SecureChat account deletion request",
      text: [
        "Your SecureChat account deletion request was received.",
        "",
        `Your account is deactivated and is scheduled for permanent deletion after ${input.deletionDueAt.toUTCString()}.`,
        "You can cancel the request before then by using the account-deletion cancellation flow and logging in again.",
      ].join("\n"),
    });
  }

  async deliverDeletionCancelled(input: { email: string }): Promise<void> {
    await this.send({
      to: input.email,
      subject: "Your SecureChat account deletion was cancelled",
      text: "Your SecureChat account deletion request was cancelled. You can now log in again.",
    });
  }
}
