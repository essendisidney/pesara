-- Kiswahili for the payroll and employment-contract SMS.
do $$
declare d text := pg_get_functiondef('public.sms_to_swahili(text)'::regprocedure);
begin
  if position('hati yako ya mshahara' in d) > 0 then return; end if;
  d := replace(d, $r$  m := replace(m, ' Acc ', ' Akaunti ');$r$,
$r$  m := regexp_replace(m, '^Pesara: your payslip for (.+) is ready in the app\. Take-home pay (KSh [0-9,]+)\.$',
    'Pesara: hati yako ya mshahara ya \1 iko tayari kwenye app. Mshahara halisi \2.');
  m := regexp_replace(m, '^Pesara: your code to sign your employment contract is ([0-9]{6})\. It expires in 10 minutes\. Never share it with anyone else\.$',
    'Pesara: nambari yako ya kusaini mkataba wa ajira ni \1. Itaisha baada ya dakika 10. Usimpe mtu yeyote.');
  m := replace(m, ' Acc ', ' Akaunti ');$r$);
  if position('hati yako ya mshahara' in d) = 0 then raise exception 'sms patch failed'; end if;
  execute d;
end $$;
