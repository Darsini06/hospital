export type InvitationStatus = 'active' | 'used' | 'revoked' | 'expired';

export type TimestampLike = Date | string | number;

export interface Invitation {
  id: string;
  token: string;
  batch?: string;
  maxUses?: number;
  usedCount?: number;
  status: InvitationStatus;
  recipientEmail?: string;
  recipientName?: string;
  expiresAt: TimestampLike;
  createdAt: TimestampLike;
  usedAt?: TimestampLike;
  usedByStudentId?: string;
  usedByStudentEmail?: string;
  notes?: string;
}

export interface InvitationValidationResult {
  valid: boolean;
  reason?: string;
  invitation?: Invitation;
}
