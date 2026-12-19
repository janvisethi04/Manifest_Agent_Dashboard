-- Funnel/drop-off tracking: records when a participant entered, their per-question
-- answered/skipped/not-reached breakdown, how a voice call ended, and whether the
-- Vision Board PNG actually rendered — none of this was tracked before this migration.
alter table public.agent_sessions add column if not exists entered_at timestamptz;
alter table public.agent_sessions add column if not exists questionnaire_progress jsonb not null default '{}'::jsonb;
alter table public.agent_sessions add column if not exists drop_off_stage text;
alter table public.agent_sessions add column if not exists drop_off_reason text;
alter table public.agent_sessions add column if not exists turn_count int;
alter table public.agent_sessions add column if not exists board_png_ready boolean not null default false;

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
    -- A 'journey' entry event fires before any voice 'start' event exists, so it must also be
    -- allowed to create the row (not just 'start') — otherwise it's silently dropped below.
    if event_type not in ('start', 'journey') then return null; end if;
    insert into public.participants(email) values(email_value)
      on conflict (email) do update set email = excluded.email returning id into participant;
    insert into public.agent_sessions(agent, external_id, participant_id, questionnaire, entered_at)
      values(source_agent, external_id_value, participant, coalesce(event->'answers', '{}'::jsonb),
             (event->>'enteredAt')::timestamptz)
      returning * into session_row;
  end if;

  if email_value is not null and not exists (
    select 1 from public.participants where id = session_row.participant_id and email = email_value
  ) then
    return null;
  end if;

  if event_type = 'start' then
    update public.agent_sessions set questionnaire = questionnaire || (event->'answers'), updated_at = now()
      where id = session_row.id and questionnaire <> questionnaire || (event->'answers');
  elsif event_type = 'journey' then
    update public.agent_sessions set
      entered_at = coalesce(entered_at, (event->>'enteredAt')::timestamptz),
      questionnaire_progress = questionnaire_progress || coalesce(event->'progress', '{}'::jsonb),
      updated_at = now()
      where id = session_row.id;
  elsif event_type = 'messages' then
    insert into public.session_messages(session_id, event_id, speaker, body)
    select session_row.id, message->>'id', message->>'speaker', message->>'text'
      from jsonb_array_elements(event->'messages') as message
      on conflict (session_id, event_id) do nothing;
    if found then update public.agent_sessions set updated_at = now() where id = session_row.id; end if;
  elsif event_type = 'status' then
    -- drop_off_stage/drop_off_reason/turn_count are diagnostic (why/how a call ended), not
    -- lifecycle state, so they always update (last-write-wins) independent of the status
    -- regression guard below, which only protects the coarse status column itself.
    update public.agent_sessions set status = event->>'status',
      drop_off_stage = coalesce(event->>'dropOffStage', drop_off_stage),
      drop_off_reason = coalesce(event->>'dropOffReason', drop_off_reason),
      turn_count = coalesce((event->>'turnCount')::int, turn_count),
      updated_at = now()
      where id = session_row.id and status <> 'completed' and status <> event->>'status';
  elsif event_type = 'board' then
    update public.agent_sessions set board_id = event->>'boardId', board_url = event->>'url',
      board_status = event->>'status', coach_url = coalesce(event->>'coachUrl', coach_url),
      board_png_ready = board_png_ready or coalesce((event->>'pngReady')::boolean, false),
      updated_at = now()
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
  d.public_board_count,
  latest.entered_at as latest_entered_at,
  latest.questionnaire_progress as latest_questionnaire_progress,
  latest.drop_off_stage as latest_drop_off_stage,
  latest.drop_off_reason as latest_drop_off_reason,
  latest.turn_count as latest_turn_count,
  latest.board_png_ready as latest_board_png_ready
from (
  select agent, participant_id, count(*) as session_count, max(updated_at) as updated_at,
    count(*) filter (where board_status = 'public') as public_board_count
  from public.agent_sessions
  group by agent, participant_id
) d
join public.participants p on p.id = d.participant_id
join lateral (
  select s.id, s.status, s.questionnaire, s.board_status, s.board_url, s.coach_url,
    s.entered_at, s.questionnaire_progress, s.drop_off_stage, s.drop_off_reason, s.turn_count,
    s.board_png_ready
  from public.agent_sessions s
  where s.agent = d.agent and s.participant_id = d.participant_id
  order by s.updated_at desc
  limit 1
) latest on true;

revoke all on public.agent_participant_directory from anon, authenticated;
grant select on public.agent_participant_directory to service_role;

notify pgrst, 'reload schema';
