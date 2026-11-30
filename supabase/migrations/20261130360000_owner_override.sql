-- Sidney is the owner. Until a finance team is in place he can confirm his own entries and
-- large amounts alone. Every time he does, it is written to the audit log as an owner override,
-- so the trail still shows who did what. Other admins keep the two-person rules.

create table public.owner_phones (phone text primary key);
alter table public.owner_phones enable row level security;
insert into public.owner_phones (phone) values ('254722210711');

create or replace function public.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p join public.owner_phones o on o.phone = p.phone
    where p.id = auth.uid() and p.role = 'admin' and p.status = 'active'
  );
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

create or replace function public.assert_not_own(p_member uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and p_member = auth.uid() then
    if public.is_owner() then
      insert into public.audit_log (actor_id, action, target_type, target_id, details)
      values (auth.uid(), 'owner_override.own_account', 'profile', p_member::text, '{}'::jsonb);
      return;
    end if;
    raise exception 'This is your own account or request, so another admin must do this';
  end if;
end;
$$;
revoke execute on function public.assert_not_own(uuid) from public, anon, authenticated;

do $$
declare d text;
begin
  d := pg_get_functiondef('public.review_remittance(uuid,boolean,text)'::regprocedure);
  d := replace(d, $a$  if r.entered_by = auth.uid() then
    raise exception$a$, $b$  if public.is_owner() and (r.entered_by = auth.uid() or r.amount_minor >= public.dual_approval_minor()) then
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'owner_override.remittance', 'remittance', r.id::text, jsonb_build_object('amount_minor', r.amount_minor, 'accept', p_accept));
  end if;
  if r.entered_by = auth.uid() and not public.is_owner() then
    raise exception$b$);
  d := replace(d, $a$  if r.amount_minor >= public.dual_approval_minor() then$a$,
                  $b$  if r.amount_minor >= public.dual_approval_minor() and not public.is_owner() then$b$);
  if position('owner_override.remittance' in d) = 0 or position('dual_approval_minor() and not public.is_owner()' in d) = 0 then
    raise exception 'review_remittance owner patch failed';
  end if;
  execute d;

  d := pg_get_functiondef('public.review_payment_claim(uuid,boolean,text)'::regprocedure);
  d := replace(d, $a$  if p_accept and c.amount_minor >= public.dual_approval_minor() then$a$,
                  $b$  if p_accept and c.amount_minor >= public.dual_approval_minor() and public.is_owner() then
    insert into public.audit_log (actor_id, action, target_type, target_id, details)
    values (auth.uid(), 'owner_override.payment', 'payment_claim', c.id::text, jsonb_build_object('amount_minor', c.amount_minor));
  end if;
  if p_accept and c.amount_minor >= public.dual_approval_minor() and not public.is_owner() then$b$);
  if position('owner_override.payment' in d) = 0 then raise exception 'review_payment_claim owner patch failed'; end if;
  execute d;

  d := pg_get_functiondef('public.admin_add_receipts(jsonb)'::regprocedure);
  d := replace(d, $a$      and rm.entered_by is distinct from auth.uid()
      and rm.first_approved_by is distinct from auth.uid()$a$,
                  $b$      and (public.is_owner() or (rm.entered_by is distinct from auth.uid()
                                 and rm.first_approved_by is distinct from auth.uid()))$b$);
  d := replace(d, $a$    where pc.status = 'pending' and pc.first_approved_by is distinct from auth.uid()$a$,
                  $b$    where pc.status = 'pending' and (public.is_owner() or pc.first_approved_by is distinct from auth.uid())$b$);
  if position('public.is_owner() or (rm.entered_by' in d) = 0 or position('public.is_owner() or pc.first_approved_by' in d) = 0 then
    raise exception 'admin_add_receipts owner patch failed';
  end if;
  execute d;
end $$;
