import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Body, Button, Card, ErrorText, Field, Heading, Pill, ProgressBar, Segmented } from '@/components/ui';
import { friendlyError } from '@/lib/errors';
import { shillingsToMinor } from '@/lib/money';
import { normalizeKenyanPhone } from '@/lib/phone';
import type { Client } from '@/lib/supabase';
import type { Duka } from '@/lib/types';
import { uploadKycPhoto } from '@/lib/upload';
import { colors } from '@/theme';
import { useT } from '@/lib/i18n';

const CONSENT_VERSION = '2026-11-v1';
const BUSINESS_TYPES = ['General shop', 'Groceries', 'Hardware', 'Cosmetics', 'Other'] as const;
type MemberType = 'duka' | 'rider' | 'trader' | 'chama';
const MEMBER_TYPES: { value: MemberType; label: string }[] = [
  { value: 'duka', label: 'Duka owner' },
  { value: 'rider', label: 'Rider' },
  { value: 'trader', label: 'Trader' },
  { value: 'chama', label: 'Chama member' },
];
const STEP2_TITLE: Record<MemberType, string> = { duka: 'Duka', rider: 'Riding', trader: 'Trade', chama: 'Chama' };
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
  initialType?: string | null;
  // True when a field officer fills this in for the member, on the officer's phone.
  assisted?: boolean;
  // 'complete': an approved member finishing missing ID details. Skips the work step; status stays the same.
  mode?: 'open' | 'complete';
  onSubmitted: () => void | Promise<void>;
};

// The four onboarding steps. Used by members themselves and by field officers.
export function OnboardingForm({ client, uid, initialName, initialType, assisted, mode = 'open', onSubmitted }: Props) {
  const complete = mode === 'complete';
  const supabase = client;
  const t = useT();
  const [step, setStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [fullName, setFullName] = useState(initialName ?? '');
  const [nationalId, setNationalId] = useState('');
  const [dob, setDob] = useState('');

  const [memberType, setMemberType] = useState<MemberType | null>(
    MEMBER_TYPES.some((m) => m.value === initialType) ? (initialType as MemberType) : null);
  // Rider
  const [vehicle, setVehicle] = useState<string | null>(null);
  const [ownership, setOwnership] = useState<string | null>(null);
  const [stage, setStage] = useState('');
  const [stageChair, setStageChair] = useState('');
  // Trader
  const [goods, setGoods] = useState('');
  const [market, setMarket] = useState('');
  // Chama member
  const [chamaName, setChamaName] = useState('');
  const [treasurerName, setTreasurerName] = useState('');
  const [treasurerPhone, setTreasurerPhone] = useState('');
  const [monthlySaving, setMonthlySaving] = useState('');
  const [monthsSaving, setMonthsSaving] = useState('');
  const [occupation, setOccupation] = useState('');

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
    supabase.from('member_work').select('member_type, details').eq('member_id', uid).maybeSingle().then(({ data }) => {
      const w = data as { member_type: MemberType; details: Record<string, string | number | null> } | null;
      if (!w) return;
      const d = w.details;
      const str = (k: string) => (d[k] == null ? '' : String(d[k]));
      setMemberType(w.member_type);
      setCounty(str('county')); setTown(str('town')); setYears(str('years'));
      setVehicle(str('vehicle') || null); setOwnership(str('ownership') || null); setStage(str('stage')); setStageChair(str('stage_chair'));
      if (d.daily_earnings_minor) setDailySales(String(Number(d.daily_earnings_minor) / 100));
      if (d.daily_sales_minor) setDailySales(String(Number(d.daily_sales_minor) / 100));
      setGoods(str('goods')); setMarket(str('market'));
      setChamaName(str('chama_name')); setTreasurerName(str('treasurer_name')); setTreasurerPhone(str('treasurer_phone'));
      if (d.monthly_saving_minor) setMonthlySaving(String(Number(d.monthly_saving_minor) / 100));
      setMonthsSaving(str('months_saving')); setOccupation(str('occupation'));
    });
    supabase.from('dukas').select('*').eq('owner_id', uid).maybeSingle().then(({ data }) => {
      const d = data as Duka | null;
      if (!d) return;
      setMemberType('duka');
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
      if (fullName.trim().split(/\s+/).length < 2) return setError(t('Enter the full name as on the ID.'));
      if (!/^\d{6,9}$/.test(nationalId.trim())) return setError(t('Enter the ID number (digits only).'));
      if (!parseDob(dob)) return setError(t('Enter the date of birth as DD/MM/YYYY.'));
      return setStep(complete ? 3 : 2);
    }
  }

  async function saveDuka() {
    setError(null);
    const sales = shillingsToMinor(dailySales);
    if (dukaName.trim().length < 2) return setError(t('Enter the duka name.'));
    if (!businessType) return setError(t('Choose what your duka sells.'));
    if (!county.trim() || !town.trim()) return setError(t('Enter the county and town.'));
    if (!/^\d{1,2}$/.test(years.trim())) return setError(t('Enter how many years the duka has been running.'));
    if (sales == null) return setError(t('Enter the usual daily sales in shillings.'));
    if (till.trim() && !/^\d{5,8}$/.test(till.trim())) return setError(t('A till number is 5 to 8 digits.'));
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

  async function saveWork() {
    setError(null);
    if (!memberType) return setError(assisted ? t('Choose what the member does.') : t('Choose what you do.'));
    if (memberType === 'duka') return saveDuka();
    if (!county.trim() || !town.trim()) return setError(t('Enter the county and town.'));
    let details: Record<string, unknown>;
    if (memberType === 'rider') {
      const earn = shillingsToMinor(dailySales);
      if (!vehicle) return setError(t('Choose the vehicle.'));
      if (!ownership) return setError(t('Choose whether they own, rent or are paying for it.'));
      if (stage.trim().length < 2) return setError(t('Enter the stage.'));
      if (earn == null || earn <= 0) return setError(t('Enter usual daily earnings in shillings.'));
      if (!/^\d{1,2}$/.test(years.trim())) return setError(t('Enter years riding.'));
      details = { vehicle, ownership, stage, stage_chair: stageChair, daily_earnings_minor: earn, years: years.trim(), county, town };
    } else if (memberType === 'trader') {
      const sales = shillingsToMinor(dailySales);
      if (goods.trim().length < 2) return setError(t('Enter what they sell.'));
      if (market.trim().length < 2) return setError(t('Enter the market or place.'));
      if (sales == null || sales <= 0) return setError(t('Enter usual daily sales in shillings.'));
      if (!/^\d{1,2}$/.test(years.trim())) return setError(t('Enter years trading.'));
      details = { goods, market, daily_sales_minor: sales, years: years.trim(), county, town };
    } else {
      const saving = shillingsToMinor(monthlySaving);
      const tp = normalizeKenyanPhone(treasurerPhone);
      if (chamaName.trim().length < 2) return setError(t('Enter the chama name.'));
      if (treasurerName.trim().length < 3) return setError(t('Enter the treasurer’s name.'));
      if (!tp) return setError(t('Enter the treasurer’s phone number.'));
      if (saving == null || saving <= 0) return setError(t('Enter how much is saved a month.'));
      if (!/^\d{1,3}$/.test(monthsSaving.trim())) return setError(t('Enter how many months they have saved.'));
      details = { chama_name: chamaName, treasurer_name: treasurerName, treasurer_phone: tp, monthly_saving_minor: saving,
        months_saving: monthsSaving.trim(), occupation, county, town };
    }
    setBusy(true);
    const { error: e } = await supabase.rpc('save_member_work', { p_type: memberType, p_details: details });
    setBusy(false);
    if (e) return setError(friendlyError(e));
    setStep(3);
  }

  async function takePhoto(kind: Kind) {
    setError(null);
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted) return setError(t('Allow camera access in your phone settings to continue.'));
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.6,
      cameraType: kind === 'selfie' ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
    });
    if (result.canceled) return;
    setUploading(kind);
    try {
      const path = await uploadKycPhoto(uid, kind, result.assets[0], client);
      setPhotos((p) => ({ ...p, [kind]: path }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(null);
    }
  }

  async function submit() {
    setError(null);
    if (!agreed) return setError(t('Tick the box to agree before you submit.'));
    setBusy(true);
    const { error: e } = await supabase.rpc(complete ? 'complete_kyc' : 'submit_onboarding', {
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
        {photos[kind] ? <Pill label={t('Done')} tone="good" /> : null}
      </View>
      <Body muted>{hint}</Body>
      <Button
        label={photos[kind] ? t('Retake') : t('Take photo')}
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
        <ProgressBar value={complete ? [0, 1, 1, 2, 3][step] / 3 : step / 4} />
        <Text style={{ color: colors.muted, fontWeight: '700', fontSize: 13 }}>
          {complete ? t('Step {n} of 3', { n: [0, 1, 1, 2, 3][step] }) : t('Step {n} of 4', { n: step })} · {t(['Your details', memberType ? STEP2_TITLE[memberType] : 'Work', 'Photos', complete ? 'Agree and save' : 'Agree and submit'][step - 1])}
        </Text>
      </View>
      {step === 1 && (
        <>
          <Heading>{assisted ? t('Member details') : t('Your details')}</Heading>
          <Body muted>{assisted ? t('Use the details exactly as they appear on the member’s national ID.') : t('Use the details exactly as they appear on your national ID.')}</Body>
          <Field label={t('Full name')} value={fullName} onChangeText={setFullName} autoComplete="name" autoCapitalize="words" />
          <Field label={t('ID number')} value={nationalId} onChangeText={setNationalId} keyboardType="number-pad" maxLength={9} />
          <Field label={t('Date of birth (DD/MM/YYYY)')} value={dob} onChangeText={setDob} placeholder="15/03/1990" keyboardType="numbers-and-punctuation" maxLength={10} />
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Next')} onPress={next} />
        </>
      )}

      {step === 2 && (
        <>
          <Heading>{assisted ? t('What does the member do?') : t('What do you do?')}</Heading>
          <Segmented label="" options={MEMBER_TYPES.map((m) => ({ value: m.value, label: t(m.label) }))} value={memberType} onChange={setMemberType} />

          {memberType === 'duka' && (
            <>
              <Field label={t('Duka name')} value={dukaName} onChangeText={setDukaName} autoCapitalize="words" />
              <Segmented label={t('What does the duka sell?')} options={BUSINESS_TYPES.map((b) => ({ value: b, label: t(b) }))} value={businessType} onChange={setBusinessType} />
              <Field label={t('Years in business')} value={years} onChangeText={setYears} keyboardType="number-pad" maxLength={2} />
              <Field label={t('Usual daily sales (KSh)')} value={dailySales} onChangeText={setDailySales} keyboardType="number-pad" placeholder={t('e.g. 8000')} />
              <Field label={t('M-Pesa till number (if any)')} value={till} onChangeText={setTill} keyboardType="number-pad" maxLength={8} />
              <Field label={t('Main supplier (optional)')} value={supplier} onChangeText={setSupplier} placeholder={t('e.g. Bidco distributor, Gikomba')} />
            </>
          )}

          {memberType === 'rider' && (
            <>
              <Segmented label={t('Vehicle')} options={[{ value: 'boda', label: 'Boda' }, { value: 'e-boda', label: 'E-boda' }, { value: 'tuktuk', label: 'Tuktuk' }]} value={vehicle} onChange={setVehicle} />
              <Segmented label={t('The vehicle is')} options={[{ value: 'own', label: t('Owned') }, { value: 'rent', label: t('Rented') }, { value: 'paying', label: t('Still paying') }]} value={ownership} onChange={setOwnership} />
              <Field label={t('Stage')} value={stage} onChangeText={setStage} autoCapitalize="words" placeholder={t('e.g. Junda stage')} />
              <Field label={t('Stage chair’s name (optional)')} value={stageChair} onChangeText={setStageChair} autoCapitalize="words" />
              <Field label={t('Years riding')} value={years} onChangeText={setYears} keyboardType="number-pad" maxLength={2} />
              <Field label={t('Usual daily earnings (KSh)')} value={dailySales} onChangeText={setDailySales} keyboardType="number-pad" placeholder={t('e.g. 1500')} />
            </>
          )}

          {memberType === 'trader' && (
            <>
              <Field label={t('What they sell')} value={goods} onChangeText={setGoods} placeholder={t('e.g. vegetables, second-hand clothes')} />
              <Field label={t('Market or place')} value={market} onChangeText={setMarket} autoCapitalize="words" placeholder={t('e.g. Kongowea market')} />
              <Field label={t('Years trading')} value={years} onChangeText={setYears} keyboardType="number-pad" maxLength={2} />
              <Field label={t('Usual daily sales (KSh)')} value={dailySales} onChangeText={setDailySales} keyboardType="number-pad" placeholder={t('e.g. 3000')} />
            </>
          )}

          {memberType === 'chama' && (
            <>
              <Field label={t('Chama name')} value={chamaName} onChangeText={setChamaName} autoCapitalize="words" />
              <Field label={t('Treasurer’s name')} value={treasurerName} onChangeText={setTreasurerName} autoCapitalize="words" />
              <Field label={t('Treasurer’s phone')} value={treasurerPhone} onChangeText={setTreasurerPhone} keyboardType="phone-pad" placeholder="0712 345 678" />
              <Field label={t('Saves per month (KSh)')} value={monthlySaving} onChangeText={setMonthlySaving} keyboardType="number-pad" placeholder={t('e.g. 1000')} />
              <Field label={t('Months saved so far')} value={monthsSaving} onChangeText={setMonthsSaving} keyboardType="number-pad" maxLength={3} />
              <Field label={t('Work (optional)')} value={occupation} onChangeText={setOccupation} placeholder={t('e.g. tailor, casual worker')} />
            </>
          )}

          {memberType && (
            <>
              <Field label={t('County')} value={county} onChangeText={setCounty} autoCapitalize="words" placeholder={t('e.g. Mombasa')} />
              <Field label={t('Town or area')} value={town} onChangeText={setTown} autoCapitalize="words" placeholder={t('e.g. Kisauni')} />
            </>
          )}
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={t('Save and continue')} onPress={saveWork} loading={busy} disabled={!memberType} />
          <Button label={t('Back')} variant="ghost" onPress={() => setStep(1)} />
        </>
      )}

      {step === 3 && (
        <>
          <Heading>{t('Photos')}</Heading>
          <Body muted>{t('Take clear photos in good light. Make sure all four corners of the ID are visible.')}</Body>
          {photoRow('id-front', assisted ? t('Front of their ID') : t('Front of your ID'), t('The side with the photo.'))}
          {photoRow('id-back', assisted ? t('Back of their ID') : t('Back of your ID'), t('The side with the fingerprint.'))}
          {photoRow('selfie', assisted ? t('A photo of the member') : t('A selfie'), assisted ? t('Their face, looking straight at the camera. No hat or sunglasses.') : t('Look straight at the camera. No hat or sunglasses.'))}
          {error && <ErrorText>{error}</ErrorText>}
          <Button
            label={t('Continue')}
            onPress={() => setStep(4)}
            disabled={!photos['id-front'] || !photos['id-back'] || !photos.selfie}
          />
          <Button label={t('Back')} variant="ghost" onPress={() => setStep(complete ? 1 : 2)} />
        </>
      )}

      {step === 4 && (
        <>
          <Heading>{assisted ? t('Read this to the member') : t('Your data')}</Heading>
          <Card>
            <Body>{assisted ? t('Pesara Limited collects the member’s name, ID number, date of birth, phone number, ID photos, photo and work details to confirm who they are, to decide on stock orders and to meet our legal duties under Kenyan law.') : t('Pesara Limited collects your name, ID number, date of birth, phone number, ID photos, photo and work details to confirm who you are, to decide on stock orders and to meet our legal duties under Kenyan law.')}</Body>
            <Body>{assisted ? t('We keep the member’s data secure, we do not sell it, and we only share it with partners who help us run the service or where the law requires. They can ask to see or correct their data at any time.') : t('We keep your data secure, we do not sell it, and we only share it with partners who help us run the service or where the law requires. You can ask to see or correct your data at any time.')}</Body>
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
            <Text style={{ flex: 1, fontSize: 15, color: colors.ink }}>{assisted ? t('I have read this to the member and they agree to Pesara using their data as described.') : t('I agree to Pesara using my data as described above.')}</Text>
          </Pressable>
          <Card style={{ backgroundColor: colors.greenSoft }}>
            <Body>{assisted ? t('Once approved, the member gets a Pesara member number and their own member account. Every payout and payment is recorded there.') : t('When we approve you, you get a Pesara member number and your own member account. Every payout and payment you make is recorded there, so your statement in the app matches our books.')}</Body>
          </Card>
          {error && <ErrorText>{error}</ErrorText>}
          <Button label={complete ? t('Save my details') : t('Submit for review')} variant="accent" onPress={submit} loading={busy} />
          <Button label={t('Back')} variant="ghost" onPress={() => setStep(3)} />
        </>
      )}
    </>
  );
}
