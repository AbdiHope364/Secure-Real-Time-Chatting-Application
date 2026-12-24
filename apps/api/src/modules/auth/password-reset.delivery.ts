export type PasswordResetDeliveryInput = {
  email: string;
  token: string;
  expiresAt: Date;
};

/**
 * Delivery is deliberately injectable. No mail provider is configured in this
 * repository, so the default implementation never represents a message as sent.
 */
export interface PasswordResetDelivery {
  deliver(input: PasswordResetDeliveryInput): Promise<void>;
}

export class UnconfiguredPasswordResetDelivery implements PasswordResetDelivery {
  async deliver(_input: PasswordResetDeliveryInput): Promise<void> {
    throw new Error("Password-reset email delivery is not configured");
  }
}
