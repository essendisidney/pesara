// Plain words for the codes the database stores, so a screen never shows "under_review" or "mpesa".
const WORDS: Record<string, string> = {
  mpesa: 'M-Pesa', cash: 'Cash', bank: 'Bank', kcb: 'KCB', collection: 'Via officer',
  murabaha: 'Stock agreement', guarantee: 'Guarantee', employment: 'Employment contract',
  draft: 'Draft', approved: 'Approved', paid: 'Paid', pending: 'Waiting', confirmed: 'Confirmed',
  rejected: 'Not approved', declined: 'Declined', signed: 'Signed', unsigned: 'Not signed', sent: 'Sent',
  under_review: 'Waiting for review', pending_kyc: 'Not finished', active: 'Active', suspended: 'On hold',
};
/** The plain word for a stored code; an unknown code reads as words ("written_off" → "Written off"). */
export function plain(code: string | null | undefined): string {
  if (!code) return '';
  return WORDS[code] ?? (code.charAt(0).toUpperCase() + code.slice(1)).replace(/_/g, ' ');
}
