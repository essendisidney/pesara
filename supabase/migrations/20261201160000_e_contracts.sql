-- Electronic contracts. The member signs the Murabaha sale agreement in the app by typing her name and
-- entering a one-time code sent by SMS to her registered phone; guarantors sign the guarantee the same
-- way from an SMS link. Each signature is sealed with the exact wording, its SHA-256 fingerprint, the time,
-- the phone, and the device details, and can't be changed afterwards. New orders can't be paid out until
-- the member has signed.

create table public.contract_templates (
  version text primary key,
  kind text not null check (kind in ('murabaha', 'guarantee')),
  body text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.contract_templates enable row level security;
create policy "staff read templates" on public.contract_templates for select to authenticated using ((select public.is_staff()));

create table public.contracts (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.stock_requests(id) on delete cascade,
  kind text not null check (kind in ('murabaha', 'guarantee')),
  template_version text not null references public.contract_templates(version),
  signer_phone text not null,
  signer_name text,
  member_id uuid references public.profiles(id),
  body text not null,
  body_sha256 text not null,
  status text not null default 'pending' check (status in ('pending', 'signed', 'void')),
  token text unique,
  code_hash text,
  code_expires_at timestamptz,
  code_sent_count int not null default 0,
  code_attempts int not null default 0,
  signed_name text,
  signed_at timestamptz,
  signed_ip text,
  signed_device text,
  signature_sha256 text,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
create unique index contracts_one_per_signer on public.contracts (request_id, kind, signer_phone) where status <> 'void';
create index contracts_request on public.contracts (request_id);
create index contracts_member on public.contracts (member_id);
create index contracts_created_by on public.contracts (created_by);
create index contracts_template on public.contracts (template_version);
alter table public.contracts enable row level security;
create policy "staff or signer read contracts" on public.contracts for select to authenticated
  using ((select public.is_officer()) or member_id = (select auth.uid()));
-- Codes and tokens never leave the database through table reads.
revoke select on public.contracts from authenticated, anon;
grant select (id, request_id, kind, template_version, signer_phone, signer_name, member_id, body, body_sha256, status,
  code_expires_at, signed_name, signed_at, signed_ip, signed_device, signature_sha256, created_at) on public.contracts to authenticated;

-- Signed contracts can't be edited or deleted.
create function public.protect_signed_contract() returns trigger language plpgsql set search_path = '' as $$
begin
  if old.status = 'signed' then raise exception 'A signed contract cannot be changed'; end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger contracts_protect before update or delete on public.contracts for each row execute function public.protect_signed_contract();

alter table public.express_settings add column if not exists contracts_required_from timestamptz;
update public.express_settings set contracts_required_from = now();

insert into public.contract_templates (version, kind, body) values
('murabaha-2026-12-v1', 'murabaha', $t$PESARA DUKA STOCK — MURABAHA SALE AGREEMENT
Agreement {{ref}} · version murabaha-2026-12-v1 · prepared {{today}}

BETWEEN
Pesara Limited, Kenya ("Pesara"), the seller, and
{{name}}, phone {{phone}}, member {{member_no}} ("the Buyer").

1. THE STOCK
Pesara buys the following stock from {{supplier}} and sells it to the Buyer:
{{items}}
Cost to Pesara: {{cost}}.
Pesara owns the stock until it is delivered to the Buyer. Where Pesara sends money to the Buyer to buy the stock on Pesara's behalf, the Buyer acts as Pesara's agent (wakil), must buy only the stock listed, must give Pesara the wholesaler's receipt, and then buys the stock from Pesara on these terms.

2. THE PRICE
The sale price is fixed at {{price}}: the cost less the Buyer's deposit ({{financed}}), plus Pesara's profit of {{markup}}. The price will never go up. No interest is charged.

3. PAID BEFORE DELIVERY
Deposit (part of the price): {{deposit}}
Processing fee (Pesara's costs of arranging the sale): {{fee}}
{{registration_line}}Paid to Paybill 522522, Account 1358798931.

4. PAYING THE PRICE
The Buyer pays {{price}} in {{weeks}} weekly payments every Friday:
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
Pesara inanunua bidhaa hizi na kukuuzia kwa bei isiyobadilika ya {{price}}. Utalipa {{weeks}} mara, kila Ijumaa. Hakuna riba wala faini ukichelewa. Lipa kupitia Paybill 522522, Akaunti 1358798931.$t$),
('guarantee-2026-12-v1', 'guarantee', $t$PESARA — GUARANTEE
Guarantee for agreement {{ref}} · version guarantee-2026-12-v1 · prepared {{today}}

I, {{guarantor_name}}, phone {{guarantor_phone}}, {{role_line}}, guarantee to Pesara Limited that {{name}} (phone {{phone}}) will pay the price of the Duka Stock bought under agreement {{ref}}: {{price}}, in {{weeks}} weekly payments, the last on {{last_due}}.

1. If {{name}} misses payments and does not agree a new plan with Pesara, Pesara may ask me to help bring the payments up to date, and I agree to pay what is overdue, up to {{price}} in total.
2. Pesara will tell me by SMS when a payment is late. No interest, fine or extra charge is ever added.
3. This guarantee ends when the price is fully paid.
4. I sign by typing my full name and entering the one-time code sent by SMS to {{guarantor_phone}}. That electronic signature has the same effect as signing on paper. Kenyan law applies.

KWA UFUPI
Ninamdhamini {{name}} kwa bei ya {{price}}. Akichelewa kulipa bila mpango mpya, nitasaidia kulipa kiasi kilichochelewa. Hakuna riba wala faini.$t$);

-- The member's contract text, filled in from the order.
create function public.render_contract(p_request uuid, p_kind text, p_guarantor_name text default null, p_guarantor_phone text default null, p_role text default null)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  r public.stock_requests;
  p public.profiles;
  t text;
  v_items text;
  v_sched text;
  v_reg bigint;
  v_last date;
begin
  select * into r from public.stock_requests where id = p_request;
  select * into p from public.profiles where id = r.member_id;
  select body into t from public.contract_templates where kind = p_kind and active order by created_at desc limit 1;
  select string_agg('- ' || (i->>'qty') || ' × ' || (i->>'name') || ' at ' || public.ksh((i->>'unit_cost_minor')::bigint), E'\n')
    into v_items from jsonb_array_elements(r.items) i;
  select string_agg('Week ' || seq || ': Friday ' || to_char(due_date, 'DD Mon YYYY') || ' — ' || public.ksh(amount_minor), E'\n' order by seq), max(due_date)
    into v_sched, v_last from public.stock_instalments where request_id = r.id;
  if v_sched is null then
    v_sched := r.instalment_count || ' weekly payments of about ' || public.ksh(ceil(r.sale_price_minor / 100.0 / r.instalment_count) * 100)
      || ', starting on the first Friday at least a week after Pesara pays for the stock';
  end if;
  select coalesce((select (b->>'amount_minor')::bigint from public.member_fees f, jsonb_array_elements(f.breakdown) b
                   where f.request_id = r.id and f.kind = 'upfront' and b->>'account_code' = '4110'), 0) into v_reg;
  t := replace(t, '{{ref}}', r.ref);
  t := replace(t, '{{today}}', to_char(public.nairobi_today(), 'DD Mon YYYY'));
  t := replace(t, '{{name}}', coalesce(p.full_name, 'the Buyer'));
  t := replace(t, '{{phone}}', p.phone);
  t := replace(t, '{{member_no}}', coalesce(p.member_no, '(not yet numbered)'));
  t := replace(t, '{{supplier}}', coalesce(r.supplier_name, 'the wholesaler'));
  t := replace(t, '{{items}}', coalesce(v_items, '- stock as agreed'));
  t := replace(t, '{{cost}}', public.ksh(r.cost_minor));
  t := replace(t, '{{financed}}', public.ksh(r.cost_minor - r.deposit_minor));
  t := replace(t, '{{markup}}', public.ksh(r.markup_minor));
  t := replace(t, '{{price}}', public.ksh(r.sale_price_minor));
  t := replace(t, '{{deposit}}', public.ksh(r.deposit_minor));
  t := replace(t, '{{fee}}', public.ksh(coalesce(r.processing_fee_minor, 0)));
  t := replace(t, '{{registration_line}}', case when v_reg > 0 then 'Registration (one-off, first order): ' || public.ksh(v_reg) || E'\n' else '' end);
  t := replace(t, '{{weeks}}', r.instalment_count::text);
  t := replace(t, '{{schedule}}', v_sched);
  t := replace(t, '{{last_due}}', coalesce(to_char(v_last, 'DD Mon YYYY'), 'the last Friday of the plan'));
  t := replace(t, '{{guarantor_name}}', coalesce(p_guarantor_name, ''));
  t := replace(t, '{{guarantor_phone}}', coalesce(p_guarantor_phone, ''));
  t := replace(t, '{{role_line}}', case p_role when 'chama' then 'as the chama treasurer' when 'treasurer' then 'as the chama treasurer'
    when 'personal' then 'as a personal guarantor' when 'household' then 'as a member of the household' else 'as guarantor' end);
  return t;
end;
$$;
revoke execute on function public.render_contract(uuid, text, text, text, text) from public, anon, authenticated;

-- Prepare (or refresh, while unsigned) the member's contract and the guarantors' guarantees for an order.
create function public.prepare_contracts(p_request uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.stock_requests;
  p public.profiles;
  g record;
  v_body text;
  v_tpl text;
  v_id uuid;
  v_token text;
  out jsonb := '[]'::jsonb;
begin
  select * into r from public.stock_requests where id = p_request;
  if r.id is null then raise exception 'Order not found'; end if;
  if not (public.is_officer() or r.member_id = auth.uid()) then raise exception 'Not allowed'; end if;
  if r.status::text not in ('offered', 'accepted', 'supplier_paid', 'delivered') or r.sale_price_minor is null then
    raise exception 'The contract is ready once the order has a price';
  end if;
  select * into p from public.profiles where id = r.member_id;

  select version into v_tpl from public.contract_templates where kind = 'murabaha' and active order by created_at desc limit 1;
  v_body := public.render_contract(r.id, 'murabaha');
  select id into v_id from public.contracts where request_id = r.id and kind = 'murabaha' and status <> 'void';
  if v_id is null then
    insert into public.contracts (request_id, kind, template_version, signer_phone, signer_name, member_id, body, body_sha256, created_by)
    values (r.id, 'murabaha', v_tpl, p.phone, p.full_name, p.id, v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), auth.uid())
    returning id into v_id;
  elsif (select status from public.contracts where id = v_id) = 'pending' then
    update public.contracts set body = v_body, body_sha256 = encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), template_version = v_tpl,
      code_hash = null, code_expires_at = null where id = v_id and body <> v_body;
  end if;
  out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'kind', 'murabaha', 'name', p.full_name, 'phone', p.phone,
    'status', (select status from public.contracts where id = v_id)));

  select version into v_tpl from public.contract_templates where kind = 'guarantee' and active order by created_at desc limit 1;
  for g in select * from public.request_guarantors where request_id = r.id and phone ~ '^254[17][0-9]{8}$' loop
    v_body := public.render_contract(r.id, 'guarantee', g.full_name, g.phone, g.role);
    select id into v_id from public.contracts where request_id = r.id and kind = 'guarantee' and signer_phone = g.phone and status <> 'void';
    if v_id is null then
      v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
      insert into public.contracts (request_id, kind, template_version, signer_phone, signer_name, body, body_sha256, token, created_by)
      values (r.id, 'guarantee', v_tpl, g.phone, g.full_name, v_body, encode(sha256(convert_to(v_body, 'UTF8')), 'hex'), v_token, auth.uid())
      returning id into v_id;
      insert into public.sms_outbox (phone, message, source_type, source_id)
      values (g.phone, 'Pesara: ' || coalesce(p.full_name, 'a member') || ' named you as guarantor for ' || public.ksh(r.sale_price_minor)
        || ' of Duka Stock (' || r.ref || '). Read and sign here: https://app.pesara.ke/sign/' || v_token, 'guarantee_link', v_id::text);
    end if;
    out := out || jsonb_build_array(jsonb_build_object('id', v_id, 'kind', 'guarantee', 'name', g.full_name, 'phone', g.phone,
      'status', (select status from public.contracts where id = v_id)));
  end loop;
  return out;
end;
$$;

-- One-time code by SMS. At most 5 codes per contract per hour.
create function public.contract_send_code_internal(c public.contracts)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_code text := lpad((abs(('x' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))::bit(32)::int) % 1000000)::text, 6, '0');
begin
  if c.status <> 'pending' then raise exception 'This contract is already signed'; end if;
  if (select count(*) from public.sms_outbox where source_type = 'contract_code' and source_id like c.id::text || ':%'
      and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Too many codes. Try again in an hour';
  end if;
  update public.contracts set code_hash = encode(sha256(convert_to(c.id::text || ':' || v_code, 'UTF8')), 'hex'),
    code_expires_at = now() + interval '10 minutes', code_attempts = 0, code_sent_count = c.code_sent_count + 1
  where id = c.id;
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (c.signer_phone, 'Pesara: your code to sign ' || case c.kind when 'guarantee' then 'the guarantee' else 'your stock agreement' end
    || ' is ' || v_code || '. It expires in 10 minutes. Never share it with anyone else.', 'contract_code', c.id::text || ':' || (c.code_sent_count + 1));
end;
$$;

create function public.contract_sign_internal(c public.contracts, p_name text, p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_name text := regexp_replace(trim(coalesce(p_name, '')), '\s+', ' ', 'g');
  v_at timestamptz := now();
begin
  if c.status <> 'pending' then raise exception 'This contract is already signed'; end if;
  if length(v_name) < 5 or position(' ' in v_name) = 0 then raise exception 'Type your full name, as on your ID'; end if;
  if c.code_hash is null or c.code_expires_at < now() then raise exception 'The code has expired. Ask for a new one'; end if;
  if c.code_attempts >= 5 then raise exception 'Too many wrong codes. Ask for a new one'; end if;
  if encode(sha256(convert_to(c.id::text || ':' || trim(coalesce(p_code, '')), 'UTF8')), 'hex') <> c.code_hash then
    update public.contracts set code_attempts = code_attempts + 1 where id = c.id;
    raise exception 'That code is not right';
  end if;
  update public.contracts set status = 'signed', signed_name = v_name, signed_at = v_at, code_hash = null,
    signed_ip = coalesce(v_headers->>'x-forwarded-for', v_headers->>'x-real-ip'), signed_device = left(v_headers->>'user-agent', 300),
    signature_sha256 = encode(sha256(convert_to(c.body_sha256 || '|' || v_name || '|' || c.signer_phone || '|' || v_at::text, 'UTF8')), 'hex')
  where id = c.id;
  insert into public.audit_log (actor_id, action, target_type, target_id, details)
  values (auth.uid(), 'contract.signed', 'contract', c.id::text,
    jsonb_build_object('kind', c.kind, 'request_id', c.request_id, 'phone', c.signer_phone, 'name', v_name, 'body_sha256', c.body_sha256));
  insert into public.sms_outbox (phone, message, source_type, source_id)
  values (c.signer_phone, 'Pesara: you signed ' || case c.kind when 'guarantee' then 'the guarantee for ' else 'your stock agreement ' end
    || (select ref from public.stock_requests where id = c.request_id) || ' on ' || to_char(v_at at time zone 'Africa/Nairobi', 'DD Mon YYYY HH24:MI')
    || '. Your copy is in the app. Asante.', 'contract_signed', c.id::text);
end;
$$;

-- Member (or an officer with the member's phone in hand) signs the Murabaha agreement in the app.
create function public.send_contract_code(p_contract uuid) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where id = p_contract for update;
  if c.id is null or c.kind <> 'murabaha' then raise exception 'Contract not found'; end if;
  if not (public.is_officer() or c.member_id = auth.uid()) then raise exception 'Not allowed'; end if;
  perform public.contract_send_code_internal(c);
end;
$$;
create function public.sign_contract(p_contract uuid, p_name text, p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where id = p_contract for update;
  if c.id is null or c.kind <> 'murabaha' then raise exception 'Contract not found'; end if;
  if not (public.is_officer() or c.member_id = auth.uid()) then raise exception 'Not allowed'; end if;
  perform public.contract_sign_internal(c, p_name, p_code);
end;
$$;

-- Guarantors sign from the SMS link, without an account. The token is the key; the code proves the phone.
create function public.contract_by_token(p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where token = p_token and length(p_token) = 64 and status <> 'void';
  if c.id is null then raise exception 'This link is not valid'; end if;
  return jsonb_build_object('kind', c.kind, 'status', c.status, 'body', c.body, 'name', c.signer_name,
    'phone_hint', '07••••' || right(c.signer_phone, 3), 'signed_at', c.signed_at, 'signed_name', c.signed_name);
end;
$$;
create function public.send_code_by_token(p_token text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where token = p_token and length(p_token) = 64 and status <> 'void' for update;
  if c.id is null then raise exception 'This link is not valid'; end if;
  perform public.contract_send_code_internal(c);
end;
$$;
create function public.sign_by_token(p_token text, p_name text, p_code text) returns void language plpgsql security definer set search_path = '' as $$
declare c public.contracts;
begin
  select * into c from public.contracts where token = p_token and length(p_token) = 64 and status <> 'void' for update;
  if c.id is null then raise exception 'This link is not valid'; end if;
  perform public.contract_sign_internal(c, p_name, p_code);
end;
$$;

-- New orders can't be paid out until the member has signed. The owner may override, and it's logged.
create function public.assert_contract_signed(p_request uuid) returns void language plpgsql security definer set search_path = '' as $$
declare
  r public.stock_requests;
  v_from timestamptz := (select contracts_required_from from public.express_settings);
begin
  select * into r from public.stock_requests where id = p_request;
  if v_from is null or r.created_at < v_from then return; end if;
  if exists (select 1 from public.contracts where request_id = r.id and kind = 'murabaha' and status = 'signed') then return; end if;
  if public.is_owner() then
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'owner_override.unsigned_payout', 'stock_request', r.id::text, jsonb_build_object('ref', r.ref));
    return;
  end if;
  raise exception 'The member has not signed the agreement yet. Open the order and ask them to sign';
end;
$$;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.mark_supplier_paid_from(uuid,text,text,bigint)'::regprocedure);
  d := replace(d, E'  v_account := public.member_account_code(r.member_id);', E'  perform public.assert_contract_signed(r.id);\n  v_account := public.member_account_code(r.member_id);');
  if d not like '%assert_contract_signed%' then raise exception 'mark_supplier_paid_from patch failed'; end if;
  execute d;
  d := pg_get_functiondef('public.mark_supplier_paid(uuid,text)'::regprocedure);
  d := regexp_replace(d, E'\nbegin\n', E'\nbegin\n  perform public.assert_contract_signed(p_request);\n');
  if d not like '%assert_contract_signed%' then raise exception 'mark_supplier_paid patch failed'; end if;
  execute d;
end $$;

revoke execute on function public.contract_send_code_internal(public.contracts) from public, anon, authenticated;
revoke execute on function public.contract_sign_internal(public.contracts, text, text) from public, anon, authenticated;
revoke execute on function public.assert_contract_signed(uuid) from public, anon, authenticated;
revoke execute on function public.protect_signed_contract() from public, anon, authenticated;
revoke execute on function public.prepare_contracts(uuid) from public, anon;
revoke execute on function public.send_contract_code(uuid) from public, anon;
revoke execute on function public.sign_contract(uuid, text, text) from public, anon;
grant execute on function public.prepare_contracts(uuid) to authenticated;
grant execute on function public.send_contract_code(uuid) to authenticated;
grant execute on function public.sign_contract(uuid, text, text) to authenticated;
grant execute on function public.contract_by_token(text) to anon, authenticated;
grant execute on function public.send_code_by_token(text) to anon, authenticated;
grant execute on function public.sign_by_token(text, text, text) to anon, authenticated;
