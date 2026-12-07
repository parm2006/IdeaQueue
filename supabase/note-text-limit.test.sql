-- Scratch database only, after setup.sql and note-text-limit.sql. Fixtures roll back.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true) \gset
select token from public.create_shortcut_token('Text limit test') \gset limit_
select set_config('test.limit_token', :'limit_token', true) \gset
set local role anon;
select id from public.capture_idea_with_token(:'limit_token', repeat('x', 10000)) \gset saved_
select set_config('test.limit_note', :'saved_id', true) \gset
do $$ begin
  begin
    perform * from public.capture_idea_with_token(current_setting('test.limit_token'), repeat('x', 10001));
    raise exception 'Shortcut accepted 10,001 characters';
  exception when invalid_parameter_value then null; end;
end $$;
reset role;
do $$ begin
  if (select length(text) from public.ideas where id=current_setting('test.limit_note')::uuid) <> 10000 then
    raise exception 'Long note was truncated';
  end if;
end $$;
set local role authenticated;
update public.ideas set text=repeat('y', 10000) where id=:'saved_id';
do $$ begin
  begin
    update public.ideas set text=repeat('x', 10001) where id=current_setting('test.limit_note')::uuid;
    raise exception 'Database accepted 10,001 characters';
  exception when check_violation then null; end;
end $$;
rollback;
