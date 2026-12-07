-- Restore the 2,000-character note limit without changing notes, tokens, or RPC permissions.
begin;
alter table public.ideas drop constraint if exists ideas_text_check;
alter table public.ideas add constraint ideas_text_check check (length(btrim(text)) between 1 and 2000);
do $$
declare definition text;
begin
  definition := pg_get_functiondef('public.capture_idea_with_token(text,text,text,text,integer,text)'::regprocedure);
  if position('not between 1 and 10000' in definition) > 0 then
    execute replace(definition, 'not between 1 and 10000', 'not between 1 and 2000');
  elsif position('not between 1 and 2000' in definition) = 0 then
    raise exception 'Unexpected capture text validation; migration rolled back';
  end if;
end $$;
commit;
