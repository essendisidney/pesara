-- Clause 2 of the stock agreement showed "the cost less the Buyer's deposit (KSh 4,250)", where KSh 4,250
-- is the cost after the deposit, not the deposit. The figures were right; the wording was wrong.
-- New template version with each number named, and unsigned agreements refreshed to it.
do $$
declare v2 text; v3 text;
begin
  if exists (select 1 from public.contract_templates where version = 'murabaha-2026-12-v3') then return; end if;
  select body into v2 from public.contract_templates where version = 'murabaha-2026-12-v2';
  if v2 is null then return; end if;
  v3 := replace(v2, $t$The sale price is fixed at {{price}}: the cost less the Buyer's deposit ({{financed}}), plus Pesara's profit of {{markup}}.$t$,
                    $t$The sale price is fixed at {{price}}: the cost of {{cost}}, less the Buyer's deposit of {{deposit}}, plus Pesara's profit of {{markup}}.$t$);
  v3 := replace(v3, 'murabaha-2026-12-v2', 'murabaha-2026-12-v3');
  if v3 = v2 or position('less the Buyer''s deposit of {{deposit}}' in v3) = 0 then raise exception 'template wording patch failed'; end if;
  update public.contract_templates set active = false where kind = 'murabaha';
  insert into public.contract_templates (version, kind, body, active) values ('murabaha-2026-12-v3', 'murabaha', v3, true);
end $$;

-- Refresh unsigned stock agreements so what members read matches their order today.
do $$
declare c record; v_body text;
begin
  for c in select id, request_id from public.contracts where kind = 'murabaha' and status = 'pending' loop
    v_body := public.render_contract(c.request_id, 'murabaha');
    update public.contracts set body = v_body, body_sha256 = encode(sha256(convert_to(v_body, 'UTF8')), 'hex'),
      template_version = 'murabaha-2026-12-v3', code_hash = null, code_expires_at = null
    where id = c.id and body <> v_body;
  end loop;
end $$;
