// Kenyan mobile numbers: 07XX / 01XX, with or without +254 / 254.
// Returns E.164 without the plus (e.g. 254722000000), the format Supabase stores.
export function normalizeKenyanPhone(input: string): string | null {
  const digits = input.replace(/[^\d]/g, '');
  let local: string;
  if (digits.startsWith('254')) local = digits.slice(3);
  else if (digits.startsWith('0')) local = digits.slice(1);
  else local = digits;
  if (!/^[17]\d{8}$/.test(local)) return null;
  return `254${local}`;
}

export function formatKenyanPhone(e164: string): string {
  const local = e164.replace(/^254/, '0');
  return `${local.slice(0, 4)} ${local.slice(4, 7)} ${local.slice(7)}`;
}
