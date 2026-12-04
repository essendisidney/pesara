-- A payment re-recorded after its first booking was reversed was skipped (the books thought it was already posted).
-- Now a source counts as booked only while it has more entries than reversals; otherwise it is booked again
-- under a fresh key (source:2, source:3 ...). A repeat call while it stands booked still does nothing.
do $$
declare d text := pg_get_functiondef('public.post_journal_internal'::regproc);
  k text := '  if v_entry is not null then
    return v_entry;
  end if;';
begin
  if position(k in d) = 0 then raise exception 'post_journal_internal changed; update this migration'; end if;
  execute replace(d, k, '  if v_entry is not null then
    if (select count(*) from public.journal_entries where source_type = p_source_type and (source_id = p_source_id or source_id like p_source_id || '':%''))
       > (select count(*) from public.journal_entries where source_type = p_source_type || ''_reversal'' and source_id = p_source_id) then
      return (select id from public.journal_entries where source_type = p_source_type and (source_id = p_source_id or source_id like p_source_id || '':%'') order by posted_at desc limit 1);
    end if;
    p_source_id := p_source_id || '':'' || (select count(*) + 1 from public.journal_entries where source_type = p_source_type and (source_id = p_source_id or source_id like p_source_id || '':%''));
    v_entry := null;
  end if;');
end $$;
