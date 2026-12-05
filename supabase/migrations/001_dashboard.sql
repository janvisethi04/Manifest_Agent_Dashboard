create table public.participants (
  id uuid primary key default gen_random_uuid(),
  email text not null unique
);
create table public.agent_sessions (
  id uuid primary key default gen_random_uuid(),
  agent text not null check (agent in ('speech-to-speech', 'stt-tts')),
  external_id uuid not null,
  participant_id uuid not null references public.participants(id),
  questionnaire jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('active','interrupted','completed')),
  board_id text,
  board_url text,
  board_status text not null default 'pending' check (board_status in ('pending','public','blocked','failed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (agent, external_id)
);
create index agent_sessions_by_agent on public.agent_sessions(agent, updated_at desc);
create index agent_sessions_by_participant on public.agent_sessions(participant_id);
create table public.session_messages (
  id bigint generated always as identity primary key,
  session_id uuid not null references public.agent_sessions(id) on delete cascade,
  event_id text not null,
  speaker text not null check (speaker in ('user','agent')),
  body text not null,
  created_at timestamptz not null default now(),
  unique (session_id, event_id)
);
alter table public.participants enable row level security;
alter table public.agent_sessions enable row level security;
alter table public.session_messages enable row level security;
revoke all on public.participants, public.agent_sessions, public.session_messages from anon, authenticated;
grant select on public.participants, public.agent_sessions, public.session_messages to service_role;

create function public.ingest_agent_event(source_agent text, event jsonb)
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
      board_status = event->>'status', updated_at = now()
      where id = session_row.id and (board_status <> 'public' or event->>'status' = 'public');
  end if;
  return session_row.id;
end
$$;
revoke all on function public.ingest_agent_event(text, jsonb) from public, anon, authenticated;
grant execute on function public.ingest_agent_event(text, jsonb) to service_role;
