import { tr } from '@/lib/i18n';

// Database functions raise plain-language messages; pass them through, hide anything technical.
export function friendlyError(error: { message?: string } | null | undefined): string | null {
  if (!error) return null;
  const m = error.message ?? '';
  // A second payment with the same M-Pesa code (two taps, or the code was already entered).
  if (/payment_claims_mpesa_ref_key|member_fees_reference_key|receipts_.*key|stock_payments_reference/i.test(m)) {
    return tr('This M-Pesa code has already been entered. Check the code, or look under payments: it may already be recorded.');
  }
  if (!m || /violates|syntax|permission denied|JWT|fetch failed|Network request failed/i.test(m)) {
    return /Network|fetch/i.test(m) ? tr('No connection. Check your data and try again.') : tr('Something went wrong. Please try again.');
  }
  return tr(m.replace(/^ERROR:\s*/, ''));
}
