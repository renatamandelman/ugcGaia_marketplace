export type UserRole = "creator" | "brand" | "admin";

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  handle?: string | null;
  bio?: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  portfolio_url?: string | null;
  location?: string | null;
  tags?: string[] | null;
  industry?: string | null;
  website?: string | null;
  tiktok_url?: string | null;
  instagram_url?: string | null;
  youtube_url?: string | null;
  plan?: "free" | "premium" | null;
  premium_until?: string | null;
  base_rate?: number | null;
  email_notifications?: boolean | null;
  premium_subscription_id?: string | null;
  premium_cancel_at?: string | null;
  suspended_at?: string | null;
  suspension_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export type CampaignStatus = "open" | "filled" | "closed";

export interface CampaignRow {
  id: string;
  brand_id: string;
  title: string;
  description: string;
  category: string;
  budget_min: number;
  budget_max?: number | null;
  deliverables?: string | null;
  deadline?: string | null;
  status: CampaignStatus;
  tags?: string[] | null;
  image_url?: string | null;
  brief_link?: string | null;
  brief_pdf_url?: string | null;
  hidden_at?: string | null;
  moderation_note?: string | null;
  created_at: string;
}

export type ApplicationStatus = "pending" | "accepted" | "rejected";

export interface ApplicationRow {
  id: string;
  campaign_id: string;
  creator_id: string;
  pitch?: string | null;
  status: ApplicationStatus;
  created_at: string;
}

export interface ConversationRow {
  id: string;
  campaign_id: string | null;
  application_id: string | null;
  brand_id: string;
  creator_id: string;
  created_at: string;
  updated_at: string;
}

export interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string;
  created_at: string;
}

export type NotificationType =
  | "new_brief_match"
  | "brief_available"
  | "application_received"
  | "application_accepted"
  | "application_rejected"
  | "deliverable_submitted"
  | "changes_requested"
  | "deliverable_approved"
  | "collaboration_cancelled"
  | "payment_released"
  | "campaign_funded"
  | "card_refund"
  | "withdrawal_requested"
  | "withdrawal_paid"
  | "premium_activated"
  | "premium_renewed"
  | "premium_payment_failed"
  | "premium_cancelled"
  | "dispute_opened"
  | "dispute_resolved"
  | "account_suspended"
  | "account_restored"
  | "campaign_moderated"
  | "support_ticket"
  | "support_reply"
  | "message_received";

export type EmailStatus = "pending" | "sending" | "sent" | "skipped" | "failed";

export interface NotificationRow {
  id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string | null;
  link: string | null;
  read_at: string | null;
  created_at: string;
  email_status?: EmailStatus;
  email_attempts?: number;
  email_error?: string | null;
  emailed_at?: string | null;
}

export type CollaborationStatus =
  | "brief_sent"
  | "in_progress"
  | "submitted"
  | "approved"
  | "cancelled";

export type PaymentStatus = "held" | "released" | "refunded";

export type DeliverableStatus = "submitted" | "approved" | "changes_requested";

export interface BriefSnapshot {
  title?: string;
  description?: string;
  category?: string;
  deliverables?: string | null;
  deadline?: string | null;
  budget_min?: number;
  budget_max?: number | null;
}

export interface CollaborationRow {
  id: string;
  campaign_id: string;
  application_id: string;
  brand_id: string;
  creator_id: string;
  status: CollaborationStatus;
  payment_status: PaymentStatus;
  amount: number;
  commission_rate: number;
  commission_amount: number;
  creator_amount: number;
  brief_snapshot: BriefSnapshot;
  deadline: string | null;
  created_at: string;
  updated_at: string;
}

export interface DeliverableRow {
  id: string;
  collaboration_id: string;
  creator_id: string;
  version: number;
  file_path: string | null;
  external_url: string | null;
  notes: string | null;
  status: DeliverableStatus;
  feedback: string | null;
  reviewed_by: string | null;
  submitted_at: string;
  reviewed_at: string | null;
}

export interface WalletRow {
  user_id: string;
  balance: number;
  updated_at: string;
}

export type WalletTransactionKind =
  | "hold"
  | "release"
  | "refund"
  | "deposit"
  | "premium"
  | "withdrawal"
  | "campaign_transfer";

export type WithdrawalMethod = "cbu" | "alias";
export type WithdrawalStatus = "pending" | "paid" | "cancelled";

export interface WithdrawalRow {
  id: string;
  user_id: string;
  amount: number;
  method: WithdrawalMethod;
  destination: string;
  status: WithdrawalStatus;
  created_at: string;
  settled_at: string | null;
}

export interface WalletTransactionRow {
  id: string;
  user_id: string;
  collaboration_id: string | null;
  kind: WalletTransactionKind;
  amount: number;
  created_at: string;
}

export type PaymentKind = "wallet_topup" | "premium" | "campaign_funding";
export type StripePaymentStatus = "pending" | "paid" | "failed" | "expired";

export interface PaymentRow {
  id: string;
  user_id: string;
  stripe_session_id: string | null;
  stripe_subscription_id: string | null;
  kind: PaymentKind;
  amount: number;
  currency: string;
  status: StripePaymentStatus;
  created_at: string;
  paid_at: string | null;
  campaign_id?: string | null;
  stripe_payment_intent?: string | null;
  stripe_invoice_id?: string | null;
  refunded_amount?: number;
  description?: string | null;
}

/** Cuenta corriente de una campaña (supabase/campaign-accounts.sql). */
export interface CampaignAccountRow {
  campaign_id: string;
  brand_id: string;
  available: number;
  held: number;
  deposited: number;
  released: number;
  refunded_out: number;
  updated_at: string;
}

export type CampaignTransactionKind =
  | "deposit"
  | "hold"
  | "release"
  | "refund"
  | "transfer_in"
  | "transfer_out"
  | "card_refund"
  | "adjustment"
  | "migration";

export interface CampaignTransactionRow {
  id: string;
  campaign_id: string;
  brand_id: string;
  collaboration_id: string | null;
  payment_id: string | null;
  kind: CampaignTransactionKind;
  amount: number;
  available_delta: number;
  held_delta: number;
  available_after: number;
  held_after: number;
  description: string | null;
  external_ref: string | null;
  created_at: string;
}

export type DisputeStatus = "open" | "resolved";
export type DisputeResolution = "release" | "refund" | "split" | "continue";

export interface DisputeRow {
  id: string;
  collaboration_id: string;
  opened_by: string;
  reason: string;
  status: DisputeStatus;
  resolution: DisputeResolution | null;
  /** Versión de la otra parte (quien no abrió la disputa). */
  response: string | null;
  responded_by: string | null;
  responded_at: string | null;
  /** Monto en discusión al resolver y parte asignada al creador (antes de comisión). */
  original_amount: number | null;
  creator_gross: number | null;
  admin_note: string | null;
  resolved_by: string | null;
  created_at: string;
  resolved_at: string | null;
}

export type PortfolioPlatform = "tiktok" | "instagram" | "youtube" | "other";
export type PortfolioMediaType = "video" | "image";

export interface PortfolioItem {
  id: string;
  creator_id: string;
  title: string;
  description?: string | null;
  media_type: PortfolioMediaType;
  media_url: string;
  platform: PortfolioPlatform;
  thumbnail_url?: string | null;
  created_at: string;
  updated_at: string;
}
export type SupportCategory =
  | "general"
  | "payments"
  | "collaboration"
  | "campaign"
  | "account"
  | "bug";
export type SupportStatus = "open" | "answered" | "closed";

export interface SupportTicketRow {
  id: string;
  user_id: string;
  subject: string;
  category: SupportCategory;
  collaboration_id: string | null;
  campaign_id: string | null;
  status: SupportStatus;
  user_unread: boolean;
  admin_unread: boolean;
  created_at: string;
  updated_at: string;
  last_message_at: string;
}

export interface SupportMessageRow {
  id: string;
  ticket_id: string;
  sender_id: string | null;
  from_admin: boolean;
  body: string;
  created_at: string;
}
