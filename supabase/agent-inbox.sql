-- Run after agents.sql, agent-oauth.sql, and connector-limits.sql, before deploying the new API.
-- Existing notes become unread on each connection. No note contents are changed.
begin;
create sequence if not exists ideaqueue_private.idea_arrival_sequence;
revoke all on sequence ideaqueue_private.idea_arrival_sequence from public, anon, authenticated;
alter table public.ideas add column if not exists arrival_sequence bigint;
update public.ideas set arrival_sequence = nextval('ideaqueue_private.idea_arrival_sequence')
  where arrival_sequence is null;
alter table public.ideas alter column arrival_sequence set not null;
create unique index if not exists ideas_user_arrival on public.ideas(user_id, arrival_sequence);

create or replace function ideaqueue_private.assign_idea_arrival()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- Assign after the owner lock so a later sequence cannot commit before an earlier one.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 71942003));
    new.arrival_sequence := nextval('ideaqueue_private.idea_arrival_sequence');
  else
    new.arrival_sequence := old.arrival_sequence;
  end if;
  return new;
end $$;
revoke all on function ideaqueue_private.assign_idea_arrival() from public, anon, authenticated;
drop trigger if exists ideas_arrival_sequence on public.ideas;
create trigger ideas_arrival_sequence before insert or update on public.ideas
  for each row execute function ideaqueue_private.assign_idea_arrival();

alter table ideaqueue_private.agent_tokens add column if not exists last_seen_sequence bigint not null default 0;
alter table ideaqueue_private.agent_tokens add column if not exists last_delivered_sequence bigint not null default 0;

create or replace function public.agent_inbox(p_token text, p_resource text, p_action text default 'status', p_cursor text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  credential ideaqueue_private.agent_tokens%rowtype;
  cursor_value bigint := 0;
  note record;
  items jsonb := '[]'::jsonb;
  delivered bigint;
  next_after text;
  result jsonb;
begin
  if p_action is null or p_action not in ('authenticate', 'status', 'list', 'acknowledge')
    or (p_action in ('authenticate', 'status') and p_cursor is not null)
    or (p_action = 'acknowledge' and p_cursor is null) then
    raise exception using errcode = '22023', message = 'Invalid inbox request';
  end if;
  if p_cursor is not null then
    if p_cursor !~ '^(0|[1-9][0-9]{0,18})$' then
      raise exception using errcode = '22023', message = 'Invalid sequence';
    end if;
    if p_cursor::numeric > 9223372036854775807 then
      raise exception using errcode = '22023', message = 'Invalid sequence';
    end if;
    cursor_value := p_cursor::bigint;
  end if;
  if p_token is null or p_token !~ '^iqa_[a-f0-9]{64}$' or p_resource is null or p_resource = '' then
    raise exception using errcode = '28000', message = 'Invalid agent token';
  end if;
  select t.* into credential from ideaqueue_private.agent_tokens t
    where t.token_hash = extensions.digest(p_token, 'sha256') and t.revoked_at is null
      and (t.resource is null or t.resource = p_resource)
      and (t.expires_at is null or t.expires_at > now())
      and coalesce(t.last_used_at, t.created_at) > now() - interval '14 days'
    for update;
  if credential.id is null then raise exception using errcode = '28000', message = 'Invalid agent token'; end if;
  perform ideaqueue_private.consume_connector_limit(credential.user_id, 'read');
  update ideaqueue_private.agent_tokens set last_used_at = now() where id = credential.id;
  update ideaqueue_private.oauth_clients set last_used_at = now() where id = credential.client_id;

  if p_action = 'authenticate' then return '{}'::jsonb; end if;
  if p_action = 'status' then
    select jsonb_build_object(
      'total_count', count(*),
      'new_count', count(*) filter (where i.arrival_sequence > credential.last_seen_sequence),
      'last_seen', credential.last_seen_sequence::text,
      'latest_sequence', coalesce(max(i.arrival_sequence), 0)::text)
    into result from public.ideas i where i.user_id = credential.user_id;
    return result;
  end if;
  if p_action = 'acknowledge' then
    if cursor_value > credential.last_delivered_sequence then
      raise exception using errcode = '22023', message = 'Sequence has not been delivered to this connection';
    end if;
    update ideaqueue_private.agent_tokens set last_seen_sequence = greatest(last_seen_sequence, cursor_value)
      where id = credential.id returning jsonb_build_object('last_seen', last_seen_sequence::text) into result;
    return result;
  end if;

  for note in select i.* from public.ideas i
    where i.user_id = credential.user_id and i.arrival_sequence > cursor_value
    order by i.arrival_sequence limit 101
  loop
    if jsonb_array_length(items) = 100 then next_after := delivered::text; exit; end if;
    items := items || jsonb_build_array(jsonb_build_object(
      'id', note.id, 'text', note.text, 'context', note.context, 'category', note.category,
      'priority', note.priority, 'color', note.color, 'created_at', note.created_at,
      'reviewed_at', note.reviewed_at, 'sequence', note.arrival_sequence::text));
    delivered := note.arrival_sequence;
  end loop;
  if delivered is not null then
    update ideaqueue_private.agent_tokens set last_delivered_sequence = greatest(last_delivered_sequence, delivered)
      where id = credential.id;
  end if;
  return jsonb_build_object('ideas', items, 'limit', 100, 'through', delivered::text, 'next_after', next_after);
end $$;
revoke all on function public.agent_inbox(text, text, text, text) from public, anon, authenticated;
grant execute on function public.agent_inbox(text, text, text, text) to service_role;
commit;
