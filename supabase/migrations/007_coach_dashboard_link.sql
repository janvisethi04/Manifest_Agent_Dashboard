-- Adds a coach_url column so the admin dashboard can store the user's
-- /coach/{token} Sanctuary Dashboard link and open it with one click,
-- without the admin needing the user's email or a manual login.
alter table public.agent_sessions add column if not exists coach_url text;

create or replace function public.ingest_agent_event(source_agent text, event jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  session_row public.agent_sessions;
  participant uuid;
  external_id_value uuid := (event->>'sessionId')::uuid;
  email_value text := lower(trim(event->>'email'));
  event_type text := event->>'type';
begin
  perform pg_advisory_xact_lock(hashtextextended(source_agent || ':' || external_id_value, 0));
  select * into session_row from public.agent_sessions
    where agent = source_agent and external_id = external_id_value;

  if session_row.id is null then
    if event_type <> 'start' then return null; end if;
    insert into public.participants(email) values(email_value)
      on conflict (email) do update set email = excluded.email returning id into participant;
    insert into public.agent_sessions(agent, external_id, participant_id, questionnaire)
      values(source_agent, external_id_value, participant, event->'answers') returning * into session_row;
  end if;

  if email_value is not null and not exists (
    select 1 from public.participants where id = session_row.participant_id and email = email_value
  ) then
    return null;
  end if;

  if event_type = 'start' then
    update public.agent_sessions set questionnaire = questionnaire || (event->'answers'), updated_at = now()
      where id = session_row.id and questionnaire <> questionnaire || (event->'answers');
  elsif event_type = 'messages' then
    insert into public.session_messages(session_id, event_id, speaker, body)
    select session_row.id, message->>'id', message->>'speaker', message->>'text'
      from jsonb_array_elements(event->'messages') as message
      on conflict (session_id, event_id) do nothing;
    if found then update public.agent_sessions set updated_at = now() where id = session_row.id; end if;
  elsif event_type = 'status' then
    update public.agent_sessions set status = event->>'status', updated_at = now()
      where id = session_row.id and status <> 'completed' and status <> event->>'status';
  elsif event_type = 'board' then
    update public.agent_sessions set board_id = event->>'boardId', board_url = event->>'url',
      board_status = event->>'status', coach_url = coalesce(event->>'coachUrl', coach_url), updated_at = now()
      where id = session_row.id and (board_status <> 'public' or event->>'status' = 'public');
  end if;
  return session_row.id;
end
$$;

drop view if exists public.agent_participant_directory;
create view public.agent_participant_directory with (security_invoker = true) as
select
  d.agent,
  p.id as participant_id,
  p.email,
  coalesce(latest.questionnaire->>'user_name', '') as user_name,
  d.session_count,
  d.updated_at,
  latest.id as latest_session_id,
  latest.status as latest_status,
  exists(select 1 from public.session_messages m where m.session_id = latest.id) as has_messages,
  latest.board_status as latest_board_status,
  latest.board_url as latest_board_url,
  latest.coach_url as latest_coach_url,
  d.public_board_count
from (
  select agent, participant_id, count(*) as session_count, max(updated_at) as updated_at,
    count(*) filter (where board_status = 'public') as public_board_count
  from public.agent_sessions
  group by agent, participant_id
) d
join public.participants p on p.id = d.participant_id
join lateral (
  select s.id, s.status, s.questionnaire, s.board_status, s.board_url, s.coach_url
  from public.agent_sessions s
  where s.agent = d.agent and s.participant_id = d.participant_id
  order by s.updated_at desc
  limit 1
) latest on true;

revoke all on public.agent_participant_directory from anon, authenticated;
grant select on public.agent_participant_directory to service_role;

notify pgrst, 'reload schema';
