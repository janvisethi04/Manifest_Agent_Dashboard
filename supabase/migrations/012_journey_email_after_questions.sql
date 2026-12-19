-- The live journey flow now collects email AFTER the 10 reflection questions instead of at
-- entry, so the very first 'journey' event for a brand-new session (fired by the first
-- answered/skipped question) has no email at all. ingest_agent_event's session-creation path
-- inserted that into participants.email directly, which is NOT NULL -- every such event failed
-- outright with a 23502 violation, which cascaded into a 503 on *every* capture() call for the
-- rest of that session (dashboard_capture.py logs each failure but the voice/board flow itself
-- is unaffected, since it never depends on this succeeding).
alter table public.participants alter column email drop not null;

create or replace function public.ingest_agent_event(source_agent text, event jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  session_row public.agent_sessions;
  participant uuid;
  external_id_value uuid := (event->>'sessionId')::uuid;
  email_value text := nullif(lower(trim(event->>'email')), '');
  event_type text := event->>'type';
begin
  perform pg_advisory_xact_lock(hashtextextended(source_agent || ':' || external_id_value, 0));
  select * into session_row from public.agent_sessions
    where agent = source_agent and external_id = external_id_value;

  if session_row.id is null then
    -- A 'journey' entry event fires before any voice 'start' event exists, so it must also be
    -- allowed to create the row (not just 'start') — otherwise it's silently dropped below.
    if event_type not in ('start', 'journey') then return null; end if;
    if email_value is not null then
      insert into public.participants(email) values(email_value)
        on conflict (email) do update set email = excluded.email returning id into participant;
    else
      -- Email isn't known yet — create a placeholder participant row now so the entry/progress
      -- events have something to attach to; the email gets learned below once a later event
      -- (PUT /api/journey/email) actually supplies it.
      insert into public.participants(email) values(null) returning id into participant;
    end if;
    insert into public.agent_sessions(agent, external_id, participant_id, questionnaire, entered_at)
      values(source_agent, external_id_value, participant, coalesce(event->'answers', '{}'::jsonb),
             (event->>'enteredAt')::timestamptz)
      returning * into session_row;
  end if;

  if email_value is not null then
    -- Learn the participant's email the first time it's actually known. Never overwrite an
    -- email that's already set to something else, to avoid misattributing data to the wrong
    -- participant (e.g. a stale/spoofed event for this session_id).
    update public.participants set email = email_value
      where id = session_row.participant_id and email is null
      and not exists (select 1 from public.participants other where other.email = email_value and other.id <> session_row.participant_id);
    if not exists (select 1 from public.participants where id = session_row.participant_id and email = email_value) then
      return null;
    end if;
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

notify pgrst, 'reload schema';
