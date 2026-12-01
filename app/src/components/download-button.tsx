// A "Download … (PDF)" button: shows progress, and a plain message if the file can't be made.
import { useState } from 'react';
import { Platform } from 'react-native';

import { Button, ErrorText } from '@/components/ui';
import { useT } from '@/lib/i18n';

export function DownloadButton({ label, run }: { label: string; run: () => Promise<void> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (Platform.OS !== 'web') return null;
  return (
    <>
      <Button label={label} variant="ghost" icon="download-outline" loading={busy} onPress={async () => {
        setBusy(true); setError(null);
        try { await run(); } catch (e) { setError(e instanceof Error ? t(e.message) : t('Could not make the file. Try again.')); }
        setBusy(false);
      }} />
      {error && <ErrorText>{error}</ErrorText>}
    </>
  );
}
