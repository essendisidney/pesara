-- 1. Each product gets its own agreement: Duka Stock, Asset Finance, Boda Finance and School Fees.
--    Templates can now be tied to a product; a product without its own template uses the general one.
-- 2. Agreements print the live Paybill from payment_settings (the old text still said 522522 / 1358798931).
-- 3. Officers can send Asset, Boda and School Fees requests for a client (officer_request_for_member).

alter table public.contract_templates add column if not exists product_code text references public.financing_products (code);

-- ---------- templates
update public.contract_templates set active = false where active;

insert into public.contract_templates (version, kind, product_code, body) values
('murabaha-2026-12-v4', 'murabaha', null,
$t$PESARA DUKA STOCK — MURABAHA SALE AGREEMENT
Agreement {{ref}} · version murabaha-2026-12-v4 · prepared {{today}}

BETWEEN
Pesara Limited, Kenya ("Pesara"), the seller, and
{{name}}, phone {{phone}}, member {{member_no}} ("the Buyer").

1. THE STOCK
Pesara buys the following stock from {{supplier}} and sells it to the Buyer:
{{items}}
Cost to Pesara: {{cost}}.
Pesara owns the stock until it is delivered to the Buyer. Where Pesara sends money to the Buyer to buy the stock on Pesara's behalf, the Buyer acts as Pesara's agent (wakil), must buy only the stock listed, must give Pesara the wholesaler's receipt, and then buys the stock from Pesara on these terms.

2. THE PRICE
The sale price is fixed at {{price}}: the cost of {{cost}}, less the Buyer's deposit of {{deposit}}, plus Pesara's profit of {{markup}}. The price will never go up. No interest is charged.

3. PAID BEFORE DELIVERY
Deposit (part of the price): {{deposit}}
Processing fee (Pesara's costs of arranging the sale): {{fee}}
{{registration_line}}Paid to Paybill {{paybill}}, Account {{account}}.

4. PAYING THE PRICE
The Buyer pays {{price}} in {{weeks}} weekly payments, the first 7 days after Pesara pays for the stock and then every 7 days:
{{schedule}}
The Buyer may pay early at any time. There is no penalty, fine or extra charge for paying late. If the Buyer cannot pay, the Buyer agrees to tell Pesara or the field officer so that a new plan can be agreed.

5. FEES
A monthly maintenance fee of KSh 200 keeps the Buyer's account, records and SMS receipts. No other fees apply to this agreement.

6. THE BUYER CONFIRMS
- the details above are true;
- the stock is for the Buyer's business;
- Pesara may send reminders by SMS and share payment information with the Buyer's guarantor or chama treasurer named for this order, and, after registration with the Central Bank of Kenya, with licensed credit reference bureaus.

7. SHARIAH
This is a Murabaha sale: Pesara buys the stock first and sells it at a disclosed, fixed profit. Pesara will not charge interest or late-payment penalties.

8. DISPUTES
The parties will first try to settle any dispute by talking. If that fails, it goes to mediation and then to the courts of Kenya. Kenyan law applies.

9. SIGNING
The Buyer signs by typing their full name and entering the one-time code sent by SMS to {{phone}}. That electronic signature has the same effect as signing on paper.

KWA UFUPI (SUMMARY IN KISWAHILI)
Pesara inanunua bidhaa hizi na kukuuzia kwa bei isiyobadilika ya {{price}}. Utalipa {{weeks}} mara, kila baada ya siku 7 tangu Pesara ilipe bidhaa. Hakuna riba wala faini ukichelewa. Lipa kupitia Paybill {{paybill}}, Akaunti {{account}}.$t$),

('asset-murabaha-2026-12-v1', 'murabaha', 'asset',
$t$PESARA ASSET FINANCE — MURABAHA SALE AGREEMENT
Agreement {{ref}} · version asset-murabaha-2026-12-v1 · prepared {{today}}

BETWEEN
Pesara Limited, Kenya ("Pesara"), the seller, and
{{name}}, phone {{phone}}, member {{member_no}} ("the Buyer").

1. THE ASSET
Pesara buys the following from {{supplier}} and sells it to the Buyer:
{{items}}
Cost to Pesara: {{cost}}.
Pesara pays the dealer directly and owns the asset until it is delivered to the Buyer. On delivery the Buyer checks that the asset is the one listed and works, and confirms this to the field officer, who records a photo of it in the Pesara app. Ownership passes to the Buyer on delivery.

2. THE PRICE
The sale price is fixed at {{price}}: the cost of {{cost}}, less the Buyer's deposit of {{deposit}}, plus Pesara's profit of {{markup}}. The price will never go up. No interest is charged.

3. PAID BEFORE DELIVERY
Deposit (part of the price): {{deposit}}
Processing fee (Pesara's costs of arranging the sale): {{fee}}
{{registration_line}}Paid to Paybill {{paybill}}, Account {{account}}.

4. PAYING THE PRICE
The Buyer pays {{price}} in {{weeks}} weekly payments, the first 7 days after Pesara pays the dealer and then every 7 days:
{{schedule}}
The Buyer may pay early, or pay smaller amounts more often; every payment counts towards the next amount due. There is no penalty, fine or extra charge for paying late. If the Buyer cannot pay, the Buyer agrees to tell Pesara or the field officer so that a new plan can be agreed.

5. PLEDGE OF THE ASSET (RAHN)
Until the price is fully paid, the Buyer pledges the asset to Pesara as security. The Buyer will keep it at the business premises recorded in the Pesara app and will not sell, give away, rent out or move it elsewhere without Pesara's written consent.

6. CARE OF THE ASSET
The Buyer will use the asset for the business, keep it in good working order, and tell Pesara within 3 days of any damage, theft or breakdown. Warranty claims are made to the dealer, and Pesara will help. Loss of or damage to the asset does not reduce the price owed, except by any amount paid by insurance or takaful.

7. IF PAYMENTS STOP
If no payment is made for 8 weeks and no new plan has been agreed, Pesara will give the Buyer and the guarantor 14 days' written notice. If nothing changes, the Buyer agrees that Pesara may collect the pledged asset, sell it for a fair market price and use the money to pay what is still owed, less the actual costs of collecting and selling it. Anything left over is paid back to the Buyer. Pesara will never charge interest or penalties.

8. FEES
A monthly maintenance fee of KSh 200 keeps the Buyer's account, records and SMS receipts. No other fees apply to this agreement.

9. THE BUYER CONFIRMS
- the details above are true;
- the asset is for the Buyer's business;
- Pesara may send reminders by SMS and share payment information with the Buyer's guarantor or chama treasurer named for this order, and, after registration with the Central Bank of Kenya, with licensed credit reference bureaus.

10. SHARIAH
This is a Murabaha sale: Pesara buys the asset first and sells it at a disclosed, fixed profit. Pesara will not charge interest or late-payment penalties.

11. DISPUTES
The parties will first try to settle any dispute by talking. If that fails, it goes to mediation and then to the courts of Kenya. Kenyan law applies.

12. SIGNING
The Buyer signs by typing their full name and entering the one-time code sent by SMS to {{phone}}. That electronic signature has the same effect as signing on paper.

KWA UFUPI (SUMMARY IN KISWAHILI)
Pesara inanunua kifaa hiki kutoka kwa muuzaji na kukuuzia kwa bei isiyobadilika ya {{price}}. Utalipa {{weeks}} mara, kila baada ya siku 7. Hakuna riba wala faini ukichelewa. Hadi umalize kulipa, kifaa kinabaki kama dhamana: usikiuze wala kukihamisha bila idhini ya Pesara. Ukikosa kulipa wiki 8 bila mpango mpya, Pesara inaweza kukichukua na kukiuza, na ziada yoyote itarudishwa kwako. Lipa kupitia Paybill {{paybill}}, Akaunti {{account}}.$t$),

('boda-murabaha-2026-12-v1', 'murabaha', 'boda',
$t$PESARA BODA FINANCE — MURABAHA SALE AGREEMENT
Agreement {{ref}} · version boda-murabaha-2026-12-v1 · prepared {{today}}

BETWEEN
Pesara Limited, Kenya ("Pesara"), the seller, and
{{name}}, phone {{phone}}, member {{member_no}} ("the Rider").

1. THE BODA PACKAGE
Pesara buys the following from {{supplier}} and sells it to the Rider as one package:
{{items}}
Cost to Pesara: {{cost}}.
The package includes the motorcycle, NTSA registration and number plates, a GPS tracker and its data for the full term, and insurance cover for the full term, as listed above. Pesara pays the dealer, NTSA, the tracker provider and the insurer directly. Pesara owns the package until the motorcycle is handed to the Rider; ownership then passes to the Rider.

2. THE PRICE
The sale price is fixed at {{price}}: the cost of {{cost}}, less the Rider's deposit of {{deposit}}, plus Pesara's profit of {{markup}}. The price will never go up. No interest is charged.

3. PAID BEFORE HANDOVER
Deposit (part of the price): {{deposit}}
Processing fee (Pesara's costs of arranging the sale): {{fee}}
{{registration_line}}Paid to Paybill {{paybill}}, Account {{account}}.

4. PAYING THE PRICE
The Rider pays {{price}} in {{weeks}} weekly payments, the first 7 days after Pesara pays the dealer and then every 7 days. The Rider may pay any amount on any day; daily payments count towards the weekly amount due. Schedule:
{{schedule}}
There is no penalty, fine or extra charge for paying late. If the Rider cannot pay, the Rider agrees to tell Pesara or the field officer so that a new plan can be agreed.

5. LOGBOOK AND PLEDGE
Until the price is fully paid, the logbook is registered jointly in the names of the Rider and Pesara, and the Rider pledges the motorcycle to Pesara as security (rahn). Within 14 days of the last payment, Pesara signs the transfer so that the logbook is in the Rider's name alone, at Pesara's cost.

6. RIDING AND CARE
The Rider will hold a valid riding licence, ride lawfully, service the motorcycle as the dealer advises, and keep it in good repair. The Rider will report any accident or theft to the police and to Pesara within 24 hours. The Rider will not sell, rent out or lend the motorcycle, or let another person ride it for pay, without Pesara's written consent.

7. THE TRACKER
The tracker must stay fitted and working until the price is fully paid; the Rider will not remove or interfere with it. Pesara uses its location data only to protect and recover the motorcycle, and shares it only with the police, the insurer or a court. If 3 weekly payments are missed and no new plan has been agreed after an SMS notice, Pesara may stop the engine remotely, only while the motorcycle is parked and never while it is moving, and will restart it within 24 hours of the overdue amount being paid or a new plan being agreed.

8. IF PAYMENTS STOP
If no payment is made for 8 weeks and no new plan has been agreed, Pesara will give the Rider and the guarantor 14 days' written notice. If nothing changes, the Rider agrees that Pesara may collect the motorcycle, sell it for a fair market price and use the money to pay what is still owed, less the actual costs of collecting and selling it. Anything left over is paid back to the Rider. Pesara will never charge interest or penalties.

9. INSURANCE CLAIMS
If the motorcycle is stolen or written off, the insurance or takaful payout is first used to pay what is still owed on this agreement, and anything left over goes to the Rider.

10. FEES
A monthly maintenance fee of KSh 200 keeps the Rider's account, records and SMS receipts. No other fees apply to this agreement.

11. THE RIDER CONFIRMS
- the details above are true;
- Pesara may send reminders by SMS and share payment information with the Rider's guarantor or chama treasurer named for this order, and, after registration with the Central Bank of Kenya, with licensed credit reference bureaus;
- the Rider agrees to the tracker and its use as set out in clause 7.

12. SHARIAH
This is a Murabaha sale: Pesara buys the package first and sells it at a disclosed, fixed profit. Pesara will not charge interest or late-payment penalties.

13. DISPUTES
The parties will first try to settle any dispute by talking. If that fails, it goes to mediation and then to the courts of Kenya. Kenyan law applies.

14. SIGNING
The Rider signs by typing their full name and entering the one-time code sent by SMS to {{phone}}. That electronic signature has the same effect as signing on paper.

KWA UFUPI (SUMMARY IN KISWAHILI)
Pesara inanunua boda hii pamoja na usajili, GPS na bima, na kukuuzia kwa bei isiyobadilika ya {{price}}. Utalipa {{weeks}} mara, kila baada ya siku 7; unaweza kulipa kidogo kila siku. Hakuna riba wala faini. Logbook iko kwa majina yako na ya Pesara hadi umalize kulipa, kisha inahamishiwa kwako. Usiondoe GPS. Ukikosa wiki 3 bila mpango mpya, boda inaweza kuzimwa ikiwa imesimama, na kuwashwa ndani ya saa 24 ukilipa. Lipa kupitia Paybill {{paybill}}, Akaunti {{account}}.$t$),

('school-ijara-2026-12-v1', 'murabaha', 'school_fees',
$t$PESARA SCHOOL FEES — FIXED-PRICE SERVICE AGREEMENT (IJARA)
Agreement {{ref}} · version school-ijara-2026-12-v1 · prepared {{today}}

BETWEEN
Pesara Limited, Kenya ("Pesara"), and
{{name}}, phone {{phone}}, member {{member_no}} ("the Parent").

1. THE SCHOOL FEES
Pesara pays the following school fees to {{supplier}}:
{{items}}
Cost to Pesara: {{cost}}.
Pesara pays the school directly to the school's account, against the student's admission number. Pesara does not give cash to the Parent.

2. THE PRICE
Pesara pays for the school's service first and provides it to the Parent at a fixed price of {{price}}: the cost of {{cost}}, less the Parent's deposit of {{deposit}}, plus Pesara's profit of {{markup}}. The price will never go up. No interest is charged.

3. PAID BEFORE PESARA PAYS THE SCHOOL
Deposit (part of the price): {{deposit}}
Processing fee (Pesara's costs of arranging the payment): {{fee}}
{{registration_line}}Paid to Paybill {{paybill}}, Account {{account}}.

4. PAYING THE PRICE
The Parent pays {{price}} in {{weeks}} weekly payments, the first 7 days after Pesara pays the school and then every 7 days:
{{schedule}}
The Parent may pay early at any time. There is no penalty, fine or extra charge for paying late. If the Parent cannot pay, the Parent agrees to tell Pesara or the field officer so that a new plan can be agreed.

5. THE SCHOOL
The school alone is responsible for teaching, its fees and its rules. If the school refunds any of the fees Pesara paid, the refund first reduces what is still owed on this agreement.

6. THE CHILD
Pesara will never contact the school or the child about payments, and the child's place at school does not depend on this agreement after Pesara has paid.

7. FEES
A monthly maintenance fee of KSh 200 keeps the Parent's account, records and SMS receipts. No other fees apply to this agreement.

8. THE PARENT CONFIRMS
- the details above are true;
- Pesara may send reminders by SMS and share payment information with the Parent's guarantor or chama treasurer named for this order, and, after registration with the Central Bank of Kenya, with licensed credit reference bureaus.

9. SHARIAH
This is a fixed-price service arrangement (ijara): Pesara pays for the education service first and provides it at a disclosed, fixed profit. Pesara will not charge interest or late-payment penalties.

10. DISPUTES
The parties will first try to settle any dispute by talking. If that fails, it goes to mediation and then to the courts of Kenya. Kenyan law applies.

11. SIGNING
The Parent signs by typing their full name and entering the one-time code sent by SMS to {{phone}}. That electronic signature has the same effect as signing on paper.

KWA UFUPI (SUMMARY IN KISWAHILI)
Pesara inalipa karo ya shule moja kwa moja kwa shule, na wewe unalipa bei isiyobadilika ya {{price}} kwa malipo {{weeks}}, kila baada ya siku 7. Hakuna riba wala faini. Pesara haitawasiliana na shule wala mtoto kuhusu malipo. Lipa kupitia Paybill {{paybill}}, Akaunti {{account}}.$t$),

('guarantee-2026-12-v3', 'guarantee', null,
$t$PESARA — GUARANTEE
Guarantee for agreement {{ref}} · version guarantee-2026-12-v3 · prepared {{today}}

I, {{guarantor_name}}, phone {{guarantor_phone}}, {{role_line}}, guarantee to Pesara Limited that {{name}} (phone {{phone}}) will pay the price of the {{product}} under agreement {{ref}}: {{price}}, in {{weeks}} weekly payments, the last on {{last_due}}.

1. If {{name}} misses payments and does not agree a new plan with Pesara, Pesara may ask me to help bring the payments up to date, and I agree to pay what is overdue, up to {{price}} in total.
2. Pesara will tell me by SMS when a payment is late. No interest, fine or extra charge is ever added.
3. This guarantee ends when the price is fully paid.
4. I sign by typing my full name and entering the one-time code sent by SMS to {{guarantor_phone}}. That electronic signature has the same effect as signing on paper. Kenyan law applies.

KWA UFUPI
Ninamdhamini {{name}} kwa bei ya {{price}} ({{product}}). Akichelewa kulipa bila mpango mpya, nitasaidia kulipa kiasi kilichochelewa. Hakuna riba wala faini.$t$);

-- ---------- render_contract: pick the product's template; fill Paybill and product
do $$
declare d text;
begin
  d := pg_get_functiondef('public.render_contract(uuid,text,text,text,text)'::regprocedure);
  d := replace(d, $x$select body into t from public.contract_templates where kind = p_kind and active order by created_at desc limit 1;$x$,
    $x$select body into t from public.contract_templates
    where kind = p_kind and active and (product_code is null or product_code = r.product_code)
    order by (product_code is not null) desc, created_at desc limit 1;$x$);
  d := replace(d, $x$', the first 7 days after Pesara pays for the stock and then every 7 days'$x$,
    $x$', the first 7 days after Pesara pays the seller and then every 7 days'$x$);
  d := replace(d, $x$coalesce(r.supplier_name, 'the wholesaler')$x$, $x$coalesce(r.supplier_name, 'the seller')$x$);
  d := replace(d, $x$  return t;$x$, $x$  t := replace(t, '{{paybill}}', coalesce((select paybill from public.payment_settings limit 1), '522533'));
  t := replace(t, '{{account}}', coalesce((select account_no from public.payment_settings limit 1), '8170860'));
  t := replace(t, '{{product}}', coalesce((select name from public.financing_products where code = r.product_code), 'Duka Stock'));
  return t;$x$);
  if d not like '%order by (product_code is not null) desc%' or d not like '%{{paybill}}%' or d like '%the wholesaler%' then
    raise exception 'render_contract patch failed';
  end if;
  execute d;

  d := pg_get_functiondef('public.prepare_contracts(uuid)'::regprocedure);
  d := replace(d, $x$where kind = 'murabaha' and active order by created_at desc limit 1;$x$,
    $x$where kind = 'murabaha' and active and (product_code is null or product_code = r.product_code) order by (product_code is not null) desc, created_at desc limit 1;$x$);
  d := replace(d, $x$where kind = 'guarantee' and active order by created_at desc limit 1;$x$,
    $x$where kind = 'guarantee' and active and (product_code is null or product_code = r.product_code) order by (product_code is not null) desc, created_at desc limit 1;$x$);
  d := replace(d, $x$|| ' of Duka Stock (' || r.ref || ')$x$,
    $x$|| ' of ' || coalesce((select name from public.financing_products where code = r.product_code), 'Duka Stock') || ' (' || r.ref || ')$x$);
  if (length(d) - length(replace(d, 'order by (product_code is not null) desc', ''))) / length('order by (product_code is not null) desc') <> 2
     or d like '%of Duka Stock (%' then
    raise exception 'prepare_contracts patch failed';
  end if;
  execute d;

  d := pg_get_functiondef('public.contract_send_code_internal(public.contracts)'::regprocedure);
  d := replace(d, 'your stock agreement', 'your agreement');
  if d like '%stock agreement%' then raise exception 'send code patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.contract_sign_internal(public.contracts,text,text)'::regprocedure);
  d := replace(d, 'your stock agreement', 'your agreement');
  if d like '%stock agreement%' then raise exception 'sign patch failed'; end if;
  execute d;
end $$;

-- Refresh agreements that are still waiting to be signed, so none goes out with the old Paybill or wording.
update public.contracts c set
  body = public.render_contract(c.request_id, 'murabaha'),
  body_sha256 = encode(sha256(convert_to(public.render_contract(c.request_id, 'murabaha'), 'UTF8')), 'hex'),
  template_version = (select t.version from public.contract_templates t join public.stock_requests r on r.id = c.request_id
                      where t.kind = 'murabaha' and t.active and (t.product_code is null or t.product_code = r.product_code)
                      order by (t.product_code is not null) desc, t.created_at desc limit 1),
  code_hash = null, code_expires_at = null
where c.kind = 'murabaha' and c.status = 'pending';

update public.contracts c set
  body = public.render_contract(c.request_id, 'guarantee', g.full_name, g.phone, g.role),
  body_sha256 = encode(sha256(convert_to(public.render_contract(c.request_id, 'guarantee', g.full_name, g.phone, g.role), 'UTF8')), 'hex'),
  template_version = 'guarantee-2026-12-v3',
  code_hash = null, code_expires_at = null
from public.request_guarantors g
where c.kind = 'guarantee' and c.status = 'pending' and g.request_id = c.request_id and g.phone = c.signer_phone;

-- ---------- officers send Asset, Boda and School Fees requests for a client
create or replace function public.officer_request_for_member(p_member uuid, p_product text, p_supplier_name text,
  p_supplier_payment text, p_items jsonb, p_guarantors jsonb, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.financing_products;
  m public.profiles;
  v_duka uuid;
  v_total bigint := 0;
  v_item jsonb;
  v_g jsonb;
  v_role text;
  v_id uuid;
begin
  if not public.is_officer() then raise exception 'Field officers only'; end if;
  if p_member = auth.uid() then raise exception 'You cannot place an order for yourself'; end if;
  select * into p from public.financing_products where code = p_product and active;
  if p.code is null or p.code not in ('asset', 'boda', 'school_fees') then
    raise exception 'Choose Asset Finance, Boda Finance or School Fees';
  end if;
  select * into m from public.profiles where id = p_member and status = 'active';
  if m.id is null then raise exception 'The client must be an approved member first'; end if;
  if public.member_hold_reason(p_member) is not null then raise exception '%', public.member_hold_reason(p_member); end if;
  select id into v_duka from public.dukas where owner_id = p_member;
  if v_duka is null then raise exception 'The member needs their duka details in the app first'; end if;
  if exists (select 1 from public.stock_requests where member_id = p_member and product_code = p_product
             and status::text in ('requested', 'offered', 'accepted', 'supplier_paid', 'delivered')) then
    raise exception 'This client already has an open % request', p.name;
  end if;

  if length(trim(coalesce(p_supplier_name, ''))) < 2 then
    raise exception 'Enter the %', case p_product when 'school_fees' then 'school' else 'dealer' end;
  end if;
  if length(trim(coalesce(p_supplier_payment, ''))) < 3 then
    raise exception 'Enter how Pesara pays them (till, or paybill and account)';
  end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 30 then raise exception 'Add between 1 and 30 items'; end if;
  for v_item in select * from jsonb_array_elements(p_items) loop
    if length(trim(coalesce(v_item->>'name', ''))) < 2 or coalesce((v_item->>'qty')::int, 0) <= 0
       or coalesce((v_item->>'unit_cost_minor')::bigint, 0) <= 0 then
      raise exception 'Each item needs a name, a quantity and a price';
    end if;
    v_total := v_total + (v_item->>'qty')::int * (v_item->>'unit_cost_minor')::bigint;
  end loop;
  if v_total < p.min_minor or v_total > p.max_minor then
    raise exception '% is for amounts from KSh % to KSh %', p.name,
      to_char(p.min_minor / 100, 'FM999,999,999'), to_char(p.max_minor / 100, 'FM999,999,999');
  end if;

  if jsonb_typeof(coalesce(p_guarantors, '[]'::jsonb)) <> 'array' then raise exception 'Guarantors are missing'; end if;
  foreach v_role in array p.guarantor_roles loop
    select g into v_g from jsonb_array_elements(coalesce(p_guarantors, '[]'::jsonb)) g where g->>'role' = v_role limit 1;
    if v_g is null then raise exception 'Add the client''s % guarantor', case v_role when 'chama' then 'chama' else v_role end; end if;
    if length(trim(coalesce(v_g->>'full_name', ''))) < 3 or coalesce(v_g->>'phone', '') !~ '^254[17][0-9]{8}$' then
      raise exception 'Each guarantor needs a full name and a valid phone number';
    end if;
    if v_g->>'phone' = m.phone then raise exception 'A client cannot be their own guarantor'; end if;
  end loop;

  insert into public.stock_requests (member_id, duka_id, product_code, supplier_name, supplier_payment,
                                     items, requested_total_minor, member_note, entered_by)
  values (p_member, v_duka, p_product, trim(p_supplier_name), trim(p_supplier_payment),
          p_items, v_total, nullif(trim(p_note), ''), auth.uid())
  returning id into v_id;

  insert into public.request_guarantors (request_id, role, full_name, phone, relationship)
  select v_id, g->>'role', trim(g->>'full_name'), g->>'phone', nullif(trim(g->>'relationship'), '')
  from jsonb_array_elements(coalesce(p_guarantors, '[]'::jsonb)) g
  where g->>'role' = any (p.guarantor_roles);

  perform public.log_stock(v_id, 'requested', jsonb_build_object('product', p_product, 'total_minor', v_total, 'entered_by_officer', true));
  return v_id;
end;
$$;
revoke all on function public.officer_request_for_member(uuid, text, text, text, jsonb, jsonb, text) from public, anon;
grant execute on function public.officer_request_for_member(uuid, text, text, text, jsonb, jsonb, text) to authenticated;
