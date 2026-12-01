-- Savings reopened at the owner's decision (1 Dec 2026), knowing the 30 Nov reason for closing them:
-- the CBK Non-Deposit Taking Credit Providers Regulations 2026 (LN 191) prohibit savings products for credit providers.
-- Officers can again add savings to a collection; confirmed savings sit in account 2300 and members withdraw to M-Pesa.
update public.express_settings set accept_savings = true, updated_at = now();
insert into public.audit_log (actor_id, action, target_type, target_id, details)
select p.id, 'settings.savings_reopened', 'express_settings', 'main',
  jsonb_build_object('note', 'Owner chose to reopen savings after being told of the LN 191 prohibition')
from public.profiles p where p.phone = '254722210711';
