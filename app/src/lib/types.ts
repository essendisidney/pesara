export type StockStatus =
  | 'requested' | 'offered' | 'accepted' | 'supplier_paid' | 'delivered'
  | 'completed' | 'declined' | 'rejected' | 'cancelled' | 'expired';

export type StockItem = { name: string; qty: number; unit_cost_minor: number };

export type StockRequest = {
  id: string;
  ref: string;
  member_id: string;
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
  created_at: string;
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

export const STATUS_LABEL: Record<StockStatus, string> = {
  requested: 'Waiting for an offer',
  offered: 'Offer ready',
  accepted: 'Accepted, buying stock',
  supplier_paid: 'Supplier paid, awaiting delivery',
  delivered: 'Delivered, paying',
  completed: 'Fully paid',
  declined: 'You declined',
  rejected: 'Not approved',
  cancelled: 'Cancelled',
  expired: 'Offer expired',
};

export const OPEN_STATUSES: StockStatus[] = ['requested', 'offered', 'accepted', 'supplier_paid', 'delivered'];
