-- Synthetic scratch database only, after setup.sql and the settings migrations. Fixtures roll back.
begin;
insert into auth.users(id) values ('10000000-0000-4000-8000-000000000001'), ('20000000-0000-4000-8000-000000000002') on conflict do nothing;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true) \gset
select token from public.create_agent_token('Inbox A') \gset first_
select token from public.create_agent_token('Inbox B') \gset second_
select set_config('test.first', :'first_token', true), set_config('test.second', :'second_token', true) \gset
insert into public.ideas(text, context, reviewed_at) values ('No special ending', 'Private context', null), ('Reviewed without suffix', '', now());
insert into public.ideas(text) select 'Page ' || n from generate_series(1, 101) n;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true) \gset
insert into public.ideas(text) values ('Other owner');
reset role;
-- Bind the synthetic token to a resource just as OAuth does.
update ideaqueue_private.agent_tokens set resource = 'https://iq.example/api/mcp'
  where token_hash = extensions.digest(current_setting('test.first'), 'sha256');
set local role service_role;
do $$ declare s jsonb; page jsonb; next_page jsonb; bookmark text; begin
  s := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
  if (s->>'total_count')::integer <> 103 or (s->>'new_count')::integer <> 103 or s->>'last_seen' <> '0' then raise exception 'Initial count or owner isolation failed'; end if;
  if s ? 'ideas' or s::text like '%Private context%' then raise exception 'Status leaked note contents'; end if;
  begin
    perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'acknowledge', s->>'latest_sequence');
    raise exception 'Acknowledged notes before reading';
  exception when invalid_parameter_value then null; end;
  page := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'list');
  if jsonb_array_length(page->'ideas') <> 100 or page->>'next_after' is null then raise exception 'First page failed'; end if;
  if not exists(select 1 from jsonb_array_elements(page->'ideas') i where i->>'text' = 'Reviewed without suffix' and i->>'reviewed_at' is not null) then raise exception 'Reviewed note excluded'; end if;
  if exists(select 1 from jsonb_array_elements(page->'ideas') i where i ? 'user_id' or i->>'text' = 'Other owner') then raise exception 'Owner data leaked'; end if;
  s := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
  if (s->>'new_count')::integer <> 103 then raise exception 'Reading marked notes seen'; end if;
  perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'acknowledge', page->>'through');
  s := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
  if (s->>'new_count')::integer <> 3 then raise exception 'Partial acknowledgement failed'; end if;
  next_page := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'list', page->>'next_after');
  if jsonb_array_length(next_page->'ideas') <> 3 or next_page->>'next_after' is not null then raise exception 'Last page failed'; end if;
  bookmark := next_page->>'through';
  perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'acknowledge', bookmark);
  perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'acknowledge', page->>'through');
  s := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
  if s->>'last_seen' <> bookmark or (s->>'new_count')::integer <> 0 then raise exception 'Bookmark regressed'; end if;
  s := public.agent_inbox(current_setting('test.second'), 'https://iq.example/api/mcp');
  if (s->>'new_count')::integer <> 103 then raise exception 'Bookmark leaked across connections'; end if;
  begin
    perform public.agent_inbox(current_setting('test.first'), 'https://wrong.example', 'status');
    raise exception 'Resource binding bypassed';
  exception when invalid_authorization_specification then null; end;
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true) \gset
-- Arrival is server assigned even when an import supplies an old capture date and forged sequence.
insert into public.ideas(text, created_at, arrival_sequence) values ('Old dated import', now() - interval '1 year', 0);
update public.ideas set arrival_sequence = 0, reviewed_at = now() where text = 'Old dated import';
set local role service_role;
do $$ declare s jsonb; page jsonb; begin
  s := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
  if (s->>'new_count')::integer <> 1 then raise exception 'Old dated import not detected'; end if;
  page := public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'list', s->>'last_seen');
  if jsonb_array_length(page->'ideas') <> 1 or page->'ideas'->0->>'text' <> 'Old dated import' then raise exception 'New-note read failed'; end if;
end $$;
reset role;
-- Deleting an older note must not hide the newly imported note.
delete from public.ideas where text = 'No special ending';
set local role service_role;
do $$ begin
  if (public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp')->>'new_count')::integer <> 1 then raise exception 'Deletion confused unread count'; end if;
end $$;
do $$ declare bad text; begin
  foreach bad in array array['', '01', '-1', '1.5', 'not-a-number', '9223372036854775808'] loop
    begin
      perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp', 'list', bad);
      raise exception 'Invalid cursor accepted';
    exception when invalid_parameter_value then null; end;
  end loop;
end $$;
reset role;
do $$ begin
  if has_function_privilege('anon', 'public.agent_inbox(text,text,text,text)', 'execute')
    or has_function_privilege('authenticated', 'public.agent_inbox(text,text,text,text)', 'execute') then raise exception 'Database inbox exposed'; end if;
end $$;
update ideaqueue_private.agent_tokens set revoked_at = now()
  where token_hash = extensions.digest(current_setting('test.first'), 'sha256');
set local role service_role;
do $$ begin
  begin
    perform public.agent_inbox(current_setting('test.first'), 'https://iq.example/api/mcp');
    raise exception 'Revoked token accepted';
  exception when invalid_authorization_specification then null; end;
end $$;
reset role;
update ideaqueue_private.agent_tokens set expires_at = now() - interval '1 second'
  where token_hash = extensions.digest(current_setting('test.second'), 'sha256');
set local role service_role;
do $$ begin
  begin
    perform public.agent_inbox(current_setting('test.second'), 'https://iq.example/api/mcp');
    raise exception 'Expired token accepted';
  exception when invalid_authorization_specification then null; end;
end $$;
reset role;
update ideaqueue_private.agent_tokens set expires_at = null, last_used_at = now() - interval '15 days'
  where token_hash = extensions.digest(current_setting('test.second'), 'sha256');
set local role service_role;
do $$ begin
  begin
    perform public.agent_inbox(current_setting('test.second'), 'https://iq.example/api/mcp');
    raise exception 'Inactive token accepted';
  exception when invalid_authorization_specification then null; end;
end $$;
reset role;
update ideaqueue_private.agent_tokens set last_used_at = now()
  where token_hash = extensions.digest(current_setting('test.second'), 'sha256');
update ideaqueue_private.connector_usage set hour_count = 500
  where user_id = '10000000-0000-4000-8000-000000000001' and kind = 'read';
set local role service_role;
do $$ begin
  begin
    perform public.agent_inbox(current_setting('test.second'), 'https://iq.example/api/mcp');
    raise exception 'Account quota bypassed';
  exception when sqlstate 'P0429' then null; end;
end $$;
rollback;
