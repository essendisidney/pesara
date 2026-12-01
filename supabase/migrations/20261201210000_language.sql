-- English or Kiswahili per member. The app follows the member's choice, and every SMS to a member who
-- chose Kiswahili is translated on its way into the outbox, so no reminder or receipt needs two copies.

alter table public.profiles add column if not exists language text not null default 'en' check (language in ('en', 'sw'));

create or replace function public.set_my_language(p_language text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  if p_language not in ('en', 'sw') then raise exception 'Choose English or Kiswahili'; end if;
  update public.profiles set language = p_language where id = auth.uid();
end;
$$;
revoke execute on function public.set_my_language(text) from public, anon;
grant execute on function public.set_my_language(text) to authenticated;

-- Officers set it for members they register (many Express clients never open the app).
create or replace function public.set_member_language(p_member uuid, p_language text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin() or public.is_staff()) then raise exception 'Staff only'; end if;
  if p_language not in ('en', 'sw') then raise exception 'Choose English or Kiswahili'; end if;
  update public.profiles set language = p_language where id = p_member and role::text = 'member';
  if not found then raise exception 'Member not found'; end if;
end;
$$;
revoke execute on function public.set_member_language(uuid, text) from public, anon;
grant execute on function public.set_member_language(uuid, text) to authenticated;

-- Each English SMS template and its Kiswahili form. Amounts, refs, dates and pay details carry across.
create or replace function public.sms_to_swahili(p_message text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  m text := p_message;
  k constant text := '(KSh [0-9,]+(?:\.[0-9]+)?)';
  rules text[][] := array[
    array['^Pesara (ST-\w+): ' || k || ' was due on ([0-9]{2} \w+) and is still unpaid\. There is no extra charge\. Please pay to (.+), or call your officer if you need a new plan\.$',
          'Pesara \1: \2 ilipaswa kulipwa tarehe \3 na bado haijalipwa. Hakuna ada ya ziada. Tafadhali lipa kwa \4, au mpigie afisa wako kama unahitaji mpango mpya.'],
    array['^Pesara (ST-\w+): your weekly payment of ' || k || ' is due tomorrow\. Pay to (.+)\. Asante\.$',
          'Pesara \1: malipo yako ya wiki ya \2 ni kesho. Lipa kwa \3. Asante.'],
    array['^Pesara (ST-\w+): your weekly payment of ' || k || ' is due today\. Pay to (.+)\. Ignore this if you have paid\.$',
          'Pesara \1: malipo yako ya wiki ya \2 ni leo. Lipa kwa \3. Kama umeshalipa, puuza ujumbe huu.'],
    array['^Pesara: your monthly maintenance for ([0-9]+) months, ' || k || ', is due by the 5th\. Pay to (.+)\. New stock orders wait until it is paid\. No penalty is ever added\.$',
          'Pesara: ada yako ya kila mwezi ya miezi \1, \2, inapaswa kulipwa kufikia tarehe 5. Lipa kwa \3. Oda mpya za bidhaa zitasubiri hadi ilipwe. Hakuna faini yoyote.'],
    array['^Pesara: your monthly maintenance of ' || k || ', is due by the 5th\. Pay to (.+)\. New stock orders wait until it is paid\. No penalty is ever added\.$',
          'Pesara: ada yako ya kila mwezi ya \1 inapaswa kulipwa kufikia tarehe 5. Lipa kwa \2. Oda mpya za bidhaa zitasubiri hadi ilipwe. Hakuna faini yoyote.'],
    array['^Pesara: we have received your payment of ' || k || ' \(ref (\S+)\)\. Asante\.$',
          'Pesara: tumepokea malipo yako ya \1 (kumb. \2). Asante.'],
    array['^Pesara (ST-\w+) is fully paid\. Asante! Paying on time raises how much stock you can order next time\. Talk to your officer\.$',
          'Pesara \1 imelipwa yote. Asante! Kulipa kwa wakati kunaongeza kiasi cha bidhaa unachoweza kuagiza wakati ujao. Ongea na afisa wako.'],
    array['^Pesara: we have received ' || k || ' for (.+?) \((.+)\)\. Ref (\S+)\.(.*) Questions\? Talk to your field officer\.$',
          'Pesara: tumepokea \1 kwa ajili ya \2 (\3). Kumb. \4.\5 Maswali? Ongea na afisa wako.'],
    array['^Pesara Duka Stock (ST-\w+): stock of ' || k || ' from (.+?)\. Your price ' || k || ', ([0-9]+) weekly payments of about ' || k || '\. Pay ' || k || ' now \((.+?)\) to (.+)\. No extra charge for paying late\.$',
          'Pesara Duka Stock \1: bidhaa za \2 kutoka \3. Bei yako ni \4, malipo \5 ya kila wiki ya takriban \6. Lipa \7 sasa (\8) kwa \9. Hakuna ada ya ziada ukichelewa.'],
    array['^Pesara (ST-\w+): you agreed to buy this stock for ' || k || ', first weekly payment due ([0-9]{2} \w+)\. If you did not agree, tell Pesara before paying\.$',
          'Pesara \1: umekubali kununua bidhaa hizi kwa \2, malipo ya kwanza ya wiki ni tarehe \3. Kama hukukubali, iambie Pesara kabla ya kulipa.'],
    array['^Pesara: your code to sign (the guarantee|your stock agreement) is ([0-9]{6})\. It expires in 10 minutes\. Never share it with anyone else\.$',
          'Pesara: nambari yako ya kusaini \1 ni \2. Itaisha baada ya dakika 10. Usimpe mtu yeyote.'],
    array['^Pesara: you signed (the guarantee for |your stock agreement )(ST-\w+) on (.+)\. Your copy is in the app\. Asante\.$',
          'Pesara: umesaini \1\2 tarehe \3. Nakala yako iko kwenye app. Asante.']
  ];
  i int;
begin
  if p_message is null then return null; end if;
  for i in 1 .. array_length(rules, 1) loop
    if m ~ rules[i][1] then
      m := regexp_replace(m, rules[i][1], rules[i][2]);
      exit;
    end if;
  end loop;
  -- Phrases carried over inside a template.
  m := replace(m, 'deposit, fee and KSh 600 registration', 'amana, ada na usajili wa KSh 600');
  m := replace(m, '(deposit and fee)', '(amana na ada)');
  m := replace(m, ' Savings now ', ' Akiba sasa ni ');
  m := replace(m, 'nambari yako ya kusaini the guarantee', 'nambari yako ya kusaini dhamana');
  m := replace(m, 'nambari yako ya kusaini your stock agreement', 'nambari yako ya kusaini mkataba wako wa bidhaa');
  m := replace(m, 'umesaini the guarantee for ', 'umesaini dhamana ya ');
  m := replace(m, 'umesaini your stock agreement ', 'umesaini mkataba wako wa bidhaa ');
  m := replace(m, ' Acc ', ' Akaunti ');
  return m;
end;
$$;

create or replace function public.sms_language()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where phone = new.phone and language = 'sw') then
    new.message := left(public.sms_to_swahili(new.message), 480);
  end if;
  return new;
end;
$$;
revoke execute on function public.sms_language() from public, anon, authenticated;
revoke execute on function public.sms_to_swahili(text) from public, anon;
create trigger sms_outbox_language before insert on public.sms_outbox for each row execute function public.sms_language();
