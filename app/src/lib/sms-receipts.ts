// Reads pasted bank and M-Pesa SMS and pulls out one receipt per message: code, amount, account.
// Handles KCB "received in a/c PESARA LIMITED ... M-PESA Ref X", M-Pesa "X Confirmed. Ksh... sent to"
// and GAB "You have successfully sent KES ... MPESA Ref. X" messages.

export type Receipt = { mpesa_ref: string; amount_minor: number; account: 'kcb' | 'gab'; raw: string };

const START = /(?=\b[A-Z0-9]{10}\s+Confirmed)|(?=\bDear\s)|(?=\b(?:Ksh|KES)\s?[\d,]+(?:\.\d+)?\s+received)/i;

function isCode(s: string) {
  return /^[A-Z0-9]{10}$/.test(s) && /[A-Z]/.test(s) && /\d/.test(s);
}

export function parseReceipts(text: string): Receipt[] {
  const chunks = text
    .split(/\n\s*\n/)
    .flatMap((c) => c.split(START))
    .map((c) => c.trim())
    .filter(Boolean);
  const out = new Map<string, Receipt>();
  for (const chunk of chunks) {
    const refMatch = chunk.match(/(?:M-?PESA\s+)?Ref(?:erence)?\.?\s*:?\s*([A-Z0-9]{10})\b/i) ?? chunk.match(/\b([A-Z0-9]{10})\s+Confirmed/i);
    const amtMatch = chunk.match(/(?:Ksh|KES)\s?([\d,]+(?:\.\d{1,2})?)/i);
    if (!refMatch || !amtMatch) continue;
    const ref = refMatch[1].toUpperCase();
    if (!isCode(ref)) continue;
    const shillings = Number(amtMatch[1].replace(/,/g, ''));
    if (!Number.isFinite(shillings) || shillings <= 0) continue;
    const account = /\bGAB\b|JAMEIYAH/i.test(chunk) ? 'gab' : 'kcb';
    out.set(ref, { mpesa_ref: ref, amount_minor: Math.round(shillings * 100), account, raw: chunk.slice(0, 1000) });
  }
  return [...out.values()];
}

// A payout Pesara (or a staff member) sent from M-Pesa: "UL1NL4V7ZM Confirmed. Ksh5,000.00 sent to LILIAN WANGUI
// 0714553926 on 1/12/26 at 5:09 PM ... Transaction cost, Ksh57.00."
export type Payout = { mpesa_ref: string; amount_minor: number; fee_minor: number; name: string | null; phone: string | null };

export function parsePayout(text: string): Payout | null {
  const t = text.replace(/\s+/g, ' ');
  const ref = t.match(/\b([A-Z0-9]{10})\s+Confirmed/i)?.[1]?.toUpperCase();
  const amt = t.match(/Confirmed\.?\s*(?:Ksh|KES)\s?([\d,]+(?:\.\d{1,2})?)\s+sent to/i)?.[1];
  if (!ref || !isCode(ref) || !amt) return null;
  const to = t.match(/sent to\s+(.+?)\s+(0[17]\d{8}|254[17]\d{8})\b/i);
  const fee = t.match(/Transaction cost,?\s*(?:Ksh|KES)\s?([\d,]+(?:\.\d{1,2})?)/i)?.[1];
  const phone = to?.[2] ? `254${to[2].replace(/^(254|0)/, '')}` : null;
  return {
    mpesa_ref: ref,
    amount_minor: Math.round(Number(amt.replace(/,/g, '')) * 100),
    fee_minor: fee ? Math.round(Number(fee.replace(/,/g, '')) * 100) : 0,
    name: to?.[1]?.trim() ?? null,
    phone,
  };
}
