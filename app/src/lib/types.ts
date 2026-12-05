export type StockStatus =
  | 'requested' | 'offered' | 'accepted' | 'supplier_paid' | 'delivered'
  | 'completed' | 'declined' | 'rejected' | 'cancelled' | 'expired' | 'written_off';

export type StockItem = { name: string; qty: number; unit_cost_minor: number };

export type StockRequest = {
  id: string;
  ref: string;
  offered_at?: string | null;
  accepted_at?: string | null;
  supplier_paid_at?: string | null;
  delivered_at?: string | null;
  completed_at?: string | null;
  member_id: string;
  product_code: string;
  supplier_name: string;
  supplier_phone: string | null;
  supplier_payment: string;
  items: StockItem[];
  requested_total_minor: number;
  member_note: string | null;
  status: StockStatus;
  cost_minor: number | null;
  markup_minor: number | null;
  sale_price_minor: number | null;
  instalment_count: number | null;
  frequency: 'daily' | 'weekly' | 'monthly' | null;
  first_due_date: string | null;
  offer_expires_at: string | null;
  admin_note: string | null;
  paid_minor: number;
  supplier_payment_ref: string | null;
  plan_code: string | null;
  deposit_minor: number;
  processing_fee_minor: number | null;
  eligibility: { saved_3_months: boolean; savings_minor: number; savings_multiple: number } | null;
  created_at: string;
};

export type FinancingPlan = {
  code: string;
  product_code: string;
  name: string;
  weeks: number;
  markup_bps: number;
  deposit_bps: number;
  sort: number;
  staff_only?: boolean;
};

export type GuarantorRole = 'chama' | 'treasurer' | 'household';
export type Guarantor = { role: GuarantorRole; full_name: string; phone: string; relationship: string | null };
export const GUARANTOR_LABEL: Record<GuarantorRole, string> = {
  chama: 'Your chama',
  treasurer: 'Your chama treasurer',
  household: 'Someone in your household',
};

export type MemberFee = {
  id: string;
  member_id: string;
  request_id: string | null;
  kind: 'registration' | 'upfront' | 'passbook' | 'group_book' | 'maintenance';
  period?: string | null;
  amount_minor: number;
  breakdown: { account_code: string; label: string; amount_minor: number }[];
  status: 'due' | 'paid' | 'waived';
  method: string | null;
  reference: string | null;
  paid_at: string | null;
};

export type Instalment = { id: number; seq: number; due_date: string; amount_minor: number; paid_minor: number };

export type Duka = {
  id: string;
  owner_id: string;
  name: string;
  business_type: string;
  county: string;
  town: string;
  years_operating: number;
  daily_sales_minor: number;
  till_number: string | null;
  main_supplier: string | null;
};

export type FinancingProduct = {
  code: string;
  name: string;
  tagline: string;
  structure: 'murabaha' | 'qard';
  min_minor: number;
  max_minor: number;
  max_instalments: number;
  sort: number;
  guarantor_roles: GuarantorRole[];
  savings_multiple: number;
  requires_3_months: boolean;
  flat_fee_minor: number | null;
};

export const PRODUCT_ICON: Record<string, 'storefront' | 'construct' | 'heart' | 'school' | 'bicycle'> = {
  duka_stock: 'storefront',
  boda: 'bicycle',
  asset: 'construct',
  school_fees: 'school',
  qard: 'heart',
};

export const STATUS_LABEL: Record<StockStatus, string> = {
  requested: 'Waiting for an offer',
  offered: 'Offer ready',
  accepted: 'Pay the upfront amount',
  supplier_paid: 'Paid out, confirm delivery',
  delivered: 'Repaying',
  completed: 'Fully paid',
  declined: 'You declined',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
  expired: 'Offer expired',
  written_off: 'Closed as a loss',
};

export const OPEN_STATUSES: StockStatus[] = ['requested', 'offered', 'accepted', 'supplier_paid', 'delivered'];
