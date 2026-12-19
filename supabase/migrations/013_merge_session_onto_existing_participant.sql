create or replace function public.ingest_agent_event(source_agent text, event jsonb)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  session_row public.agent_sessions;
  participant uuid;
  existing_participant uuid;
  old_participant_id uuid;
  external_id_value uuid := (event->>'sessionId')::uuid;
  email_value text := nullif(lower(trim(event->>'email')), '');
  event_type text := event->>'type';
begin
  perform pg_advisory_xact_lock(hashtextextended(source_agent || ':' || external_id_value, 0));
  select * into session_row from public.agent_sessions
    where agent = source_agent and external_id = external_id_value;

  if session_row.id is null then
    if event_type not in ('start', 'journey') then return null; end if;
    if email_value is not null then
      insert into public.participants(email) values(email_value)
        on conflict (email) do update set email = excluded.email returning id into participant;
    else
      insert into public.participants(email) values(null) returning id into participant;
    end if;
    insert into public.agent_sessions(agent, external_id, participant_id, questionnaire, entered_at)
      values(source_agent, external_id_value, participant, coalesce(event->'answers', '{}'::jsonb),
             (event->>'enteredAt')::timestamptz)
      returning * into session_row;
  end if;

  if email_value is not null then
    select id into existing_participant from public.participants
      where email = email_value and id <> session_row.participant_id;
    if existing_participant is not null then
      -- Another participant already owns this email -- e.g. the same real person returning
      -- with a fresh cookie/profile each visit, so this session started under its own brand
      -- new (initially null-email) participant. Merge this session onto the existing one
      -- instead of leaving it permanently stuck: the old update-only logic here could never
      -- claim an email already taken, so every later event for a "second visit" session
      -- silently 409'd forever once this collision happened.
      old_participant_id := session_row.participant_id;
      update public.agent_sessions set participant_id = existing_participant where id = session_row.id;
      session_row.participant_id := existing_participant;
      -- The now-empty placeholder participant (no sessions left) is harmless clutter, not a
      -- correctness problem -- clean it up if nothing else references it.
      delete from public.participants
        where id = old_participant_id and email is null
        and not exists (select 1 from public.agent_sessions where participant_id = old_participant_id);
    elsif session_row.participant_id is not null then
      update public.participants set email = email_value
        where id = session_row.participant_id and email is null;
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
