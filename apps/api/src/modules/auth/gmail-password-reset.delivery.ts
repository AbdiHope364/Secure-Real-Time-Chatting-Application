import nodemailer, { type Transporter } from "nodemailer";
import type { AccountDeletionNotificationDelivery, AccountDeletionNotificationInput } from "./account-deletion-notification.delivery";
import type { PasswordResetDelivery, PasswordResetDeliveryInput } from "./password-reset.delivery";

export type GmailPasswordResetDeliveryConfig = {
  smtpUser: string;
  smtpAppPassword: string;
  fromAddress: string;
  passwordResetUrl: string;
};

export function buildPasswordResetUrl(passwordResetUrl: string, token: string): string {
  const url = new URL(passwordResetUrl);
  url.searchParams.set("token", token);
  return url.toString();
}

export function createGmailSmtpTransport(config: GmailPasswordResetDeliveryConfig) {
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: {
      user: config.smtpUser,
      pass: config.smtpAppPassword,
    },
  });
}

export class GmailPasswordResetDelivery implements PasswordResetDelivery, AccountDeletionNotificationDelivery {
  private readonly transporter: Pick<Transporter, "sendMail">;

  constructor(
    private readonly config: GmailPasswordResetDeliveryConfig,
    transporter?: Pick<Transporter, "sendMail">,
  ) {
    this.transporter = transporter ?? createGmailSmtpTransport(config);
  }

  async deliver(input: PasswordResetDeliveryInput): Promise<void> {
    const resetUrl = buildPasswordResetUrl(this.config.passwordResetUrl, input.token);
    await this.transporter.sendMail({
      from: this.config.fromAddress,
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

  async deliverDeletionRequested(input: AccountDeletionNotificationInput): Promise<void> {
    await this.transporter.sendMail({
      from: this.config.fromAddress,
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
    await this.transporter.sendMail({
      from: this.config.fromAddress,
      to: input.email,
      subject: "Your SecureChat account deletion was cancelled",
      text: "Your SecureChat account deletion request was cancelled. You can now log in again.",
    });
  }
}
