-- Security advisor follow-up: functions that should never be called directly over the API.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.post_journal_entry(text, text, text, jsonb) from public, anon, authenticated;
-- is_admin() is used inside row level security policies for signed-in users only.
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
