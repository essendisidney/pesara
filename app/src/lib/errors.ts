import { tr } from '@/lib/i18n';

// Database functions raise plain-language messages; pass them through, hide anything technical.
export function friendlyError(error: { message?: string } | null | undefined): string | null {
  if (!error) return null;
  const m = error.message ?? '';
  if (!m || /violates|syntax|permission denied|JWT|fetch failed|Network request failed/i.test(m)) {
    return /Network|fetch/i.test(m) ? tr('No connection. Check your data and try again.') : tr('Something went wrong. Please try again.');
  }
  return tr(m.replace(/^ERROR:\s*/, ''));
}
