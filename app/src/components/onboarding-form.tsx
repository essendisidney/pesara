import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, ProgressBar, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { shillingsToMinor } from '@/lib/money';
import type { Client } from '@/lib/supabase';
import type { Duka } from '@/lib/types';
import { uploadKycPhoto } from '@/lib/upload';
import { colors } from '@/theme';

const CONSENT_VERSION = '2026-11-v1';
const BUSINESS_TYPES = ['General shop', 'Groceries', 'Hardware', 'Cosmetics', 'Other'] as const;
type Kind = 'id-front' | 'id-back' | 'selfie';

// "15/03/1990" -> "1990-03-15"
function parseDob(input: string): string | null {
  const m = input.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m;
  const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00`);
  return Number.isNaN(date.getTime()) || date.getDate() !== Number(d) ? null : iso;
}

type Props = {
  client: Client;
  uid: string;
  initialName?: string | null;
  // True when a field officer fills this in for the member, on the officer's phone.
  assisted?: boolean;
  onSubmitted: () => void | Promise<void>;
};

// The four onboarding steps. Used by members themselves and by field officers.
export function OnboardingForm({ client, uid, initialName, assisted, onSubmitted }: Props) {
  const supabase = client;
  const you = assisted ? 'the member' : 'you';
  const your = assisted ? "the member's" : 'your';
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [fullName, setFullName] = useState(initialName ?? '');
  const [nationalId, setNationalId] = useState('');
  const [dob, setDob] = useState('');

  const [dukaName, setDukaName] = useState('');
  const [businessType, setBusinessType] = useState<string | null>(null);
  const [county, setCounty] = useState('');
  const [town, setTown] = useState('');
  const [years, setYears] = useState('');
  const [dailySales, setDailySales] = useState('');
  const [till, setTill] = useState('');
  const [supplier, setSupplier] = useState('');

  const [photos, setPhotos] = useState<Partial<Record<Kind, string>>>({});
  const [uploading, setUploading] = useState<Kind | null>(null);
  const [agreed, setAgreed] = useState(false);

  useEffect(() => {
    supabase.from('dukas').select('*').eq('owner_id', uid).maybeSingle().then(({ data }) => {
      const d = data as Duka | null;
      if (!d) return;
      setDukaName(d.name);
      setBusinessType(d.business_type);
      setCounty(d.county);
      setTown(d.town);
      setYears(String(d.years_operating));
      setDailySales(String(d.daily_sales_minor / 100));
      setTill(d.till_number ?? '');
      setSupplier(d.main_supplier ?? '');
    });
  }, [uid, supabase]);

  function next() {
    setError(null);
    if (step === 1) {
      if (fullName.trim().split(/\s+/).length < 2) return setError('Enter the full name as on the ID.');
      if (!/^\d{6,9}$/.test(nationalId.trim())) return setError('Enter the ID number (digits only).');
      if (!parseDob(dob)) return setError('Enter the date of birth as DD/MM/YYYY.');
      return setStep(2);
    }
  }

  async function saveDuka() {
    setError(null);
    const sales = shillingsToMinor(dailySales);
    if (dukaName.trim().length < 2) return setError('Enter the duka name.');
    if (!businessType) return setError('Choose what your duka sells.');
    if (!county.trim() || !town.trim()) return setError('Enter the county and town.');
    if (!/^\d{1,2}$/.test(years.trim())) return setError('Enter how many years the duka has been running.');
    if (sales == null) return setError('Enter the usual daily sales in shillings.');
    if (till.trim() && !/^\d{5,8}$/.test(till.trim())) return setError('A till number is 5 to 8 digits.');
    setBusy(true);
    const { error: e } = await supabase.rpc('save_duka', {
      p_name: dukaName,
      p_business_type: businessType,
      p_county: county.trim(),
      p_town: town,
      p_years_operating: Number(years),
      p_daily_sales_minor: sales,
      p_till_number: till.trim() || null,
      p_main_supplier: supplier,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setStep(3);
  }

  async function takePhoto(kind: Kind) {
    setError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setError('Allow camera access in your phone settings to continue.');
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      cameraType: kind === 'selfie' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
    });
    if (result.canceled) return;
    setUploading(kind);
    try {
      const path = await uploadKycPhoto(uid, kind, result.assets[0].uri, client);
      setPhotos((p) => ({ ...p, [kind]: path }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(null);
    }
  }

  async function submit() {
    setError(null);
    if (!agreed) return setError('Tick the box to agree before you submit.');
    setBusy(true);
    const { error: e } = await supabase.rpc('submit_onboarding', {
      p_full_name: fullName,
      p_national_id: nationalId.trim(),
      p_date_of_birth: parseDob(dob),
      p_id_front_path: photos['id-front'],
      p_id_back_path: photos['id-back'],
      p_selfie_path: photos.selfie,
      p_consent_version: CONSENT_VERSION,
    });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    await onSubmitted();
  }

  const photoRow = (kind: Kind, title: string, hint: string) => (
    <Card key={kind}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <Text style={{ fontSize: 16, fontWeight: '700', color: colors.ink }}>{title}</Text>
        {photos[kind] ? <Pill label="Done" tone="good" /> : null}
      </View>
      <Body muted>{hint}</Body>
      <Button
        label={photos[kind] ? 'Retake' : 'Take photo'}
        onPress={() => takePhoto(kind)}
        loading={uploading === kind}
        disabled={uploading !== null && uploading !== kind}
        variant={photos[kind] ? 'ghost' : 'primary'}
      />
    </Card>
  );

  return (
    <>
      <View style={{ gap: 8 }}>
        <ProgressBar value={step / 4} />
        <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 13 }}>
          Step {step} of 4 · {['Your details', 'Your duka', 'Photos', 'Agree and submit'][step - 1]}
        </Text>
      </View>
      {step === 1 && (
        <>
          <Heading>{assisted ? 'Member details' : 'Your details'}</Heading>
          <Body muted>{`Use the details exactly as they appear on ${your} national ID.`}</Body>
          <Field label="Full name" value={fullName} onChangeText={setFullName} autoComplete="name" autoCapitalize="words" />
          <Field label="ID number" value={nationalId} onChangeText={setNationalId} keyboardType="number-pad" maxLength={9} />
          <Field label="Date of birth (DD/MM/YYYY)" value={dob} onChangeText={setDob} placeholder="15/03/1990" keyboardType="numbers-and-punctuation" maxLength={10} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Next" onPress={next} />
        </>
      )}

      {step === 2 && (
        <>
          <Heading>{assisted ? 'Their duka' : 'Your duka'}</Heading>
          <Field label="Duka name" value={dukaName} onChangeText={setDukaName} autoCapitalize="words" />
          <Segmented
            label="What do you sell?"
            options={BUSINESS_TYPES.map((t) => ({ value: t, label: t }))}
            value={businessType}
            onChange={setBusinessType}
          />
          <Field label="County" value={county} onChangeText={setCounty} autoCapitalize="words" placeholder="e.g. Nairobi" />
          <Field label="Town or area" value={town} onChangeText={setTown} autoCapitalize="words" placeholder="e.g. Kawangware" />
          <Field label="Years in business" value={years} onChangeText={setYears} keyboardType="number-pad" maxLength={2} />
          <Field label="Usual daily sales (KSh)" value={dailySales} onChangeText={setDailySales} keyboardType="number-pad" placeholder="e.g. 8000" />
          <Field label="M-Pesa till number (if you have one)" value={till} onChangeText={setTill} keyboardType="number-pad" maxLength={8} />
          <Field label="Main supplier (optional)" value={supplier} onChangeText={setSupplier} placeholder="e.g. Bidco distributor, Gikomba" />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Save and continue" onPress={saveDuka} loading={busy} />
          <Button label="Back" variant="ghost" onPress={() => setStep(1)} />
        </>
      )}

      {step === 3 && (
        <>
          <Heading>Photos</Heading>
          <Body muted>Take clear photos in good light. Make sure all four corners of the ID are visible.</Body>
          {photoRow('id-front', assisted ? 'Front of their ID' : 'Front of your ID', 'The side with the photo.')}
          {photoRow('id-back', assisted ? 'Back of their ID' : 'Back of your ID', 'The side with the fingerprint.')}
          {photoRow('selfie', assisted ? 'A photo of the member' : 'A selfie', assisted ? 'Their face, looking straight at the camera. No hat or sunglasses.' : 'Look straight at the camera. No hat or sunglasses.')}
          {error && <ErrorText>{error}</ErrorText>}
          <Button
            label="Continue"
            onPress={() => setStep(4)}
            disabled={!photos['id-front'] || !photos['id-back'] || !photos.selfie}
          />
          <Button label="Back" variant="ghost" onPress={() => setStep(2)} />
        </>
      )}

      {step === 4 && (
        <>
          <Heading>{assisted ? 'Read this to the member' : 'Your data'}</Heading>
          <Card>
            <Body>{`Pesara Limited collects ${your} name, ID number, date of birth, phone number, ID photos, photo and duka details to confirm who ${you === 'you' ? 'you are' : 'they are'}, to decide on stock orders and to meet our legal duties under Kenyan law.`}</Body>
            <Body>{`We keep ${your} data secure, we do not sell it, and we only share it with partners who help us run the service or where the law requires. ${assisted ? 'They' : 'You'} can ask to see or correct ${assisted ? 'their' : 'your'} data at any time.`}</Body>
          </Card>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            onPress={() => setAgreed(!agreed)}
            style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
            <View
              style={{
                width: 26, height: 26, borderRadius: 6, borderWidth: 2, borderColor: colors.green,
                backgroundColor: agreed ? colors.green : 'transparent', alignItems: 'center', justifyContent: 'center',
              }}>
              {agreed && <Text style={{ color: '#fff', fontWeight: '900' }}>✓</Text>}
            </View>
            <Text style={{ flex: 1, fontSize: 15, color: colors.ink }}>{assisted ? 'I have read this to the member and they agree to Pesara using their data as described.' : 'I agree to Pesara using my data as described above.'}</Text>
          </Pressable>
          <Card style={{ backgroundColor: colors.greenSoft }}>
            <Body>{assisted ? 'Once approved, the member gets a Pesara member number and their own member account. Every payout and payment is recorded there.' : 'When we approve you, you get a Pesara member number and your own member account. Every payout and payment you make is recorded there, so your statement in the app matches our books.'}</Body>
          </Card>
          {error && <ErrorText>{error}</ErrorText>}
          <Button label="Submit for review" variant="accent" onPress={submit} loading={busy} />
          <Button label="Back" variant="ghost" onPress={() => setStep(3)} />
        </>
      )}
    </>
  );
}
