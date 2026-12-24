export type AccountDeletionNotificationInput = {
  email: string;
  deletionDueAt: Date;
};

export interface AccountDeletionNotificationDelivery {
  deliverDeletionRequested(input: AccountDeletionNotificationInput): Promise<void>;
  deliverDeletionCancelled(input: { email: string }): Promise<void>;
}

export class UnconfiguredAccountDeletionNotificationDelivery implements AccountDeletionNotificationDelivery {
  async deliverDeletionRequested(_input: AccountDeletionNotificationInput): Promise<void> {}

  async deliverDeletionCancelled(_input: { email: string }): Promise<void> {}
}
