-- Surfaces board status/url in the participant directory so the dashboard can
-- show whether a Miro vision board exists without opening each session.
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
  d.public_board_count
from (
  select agent, participant_id, count(*) as session_count, max(updated_at) as updated_at,
    count(*) filter (where board_status = 'public') as public_board_count
  from public.agent_sessions
  group by agent, participant_id
) d
join public.participants p on p.id = d.participant_id
join lateral (
  select s.id, s.status, s.questionnaire, s.board_status, s.board_url
  from public.agent_sessions s
  where s.agent = d.agent and s.participant_id = d.participant_id
  order by s.updated_at desc
  limit 1
) latest on true;

revoke all on public.agent_participant_directory from anon, authenticated;
grant select on public.agent_participant_directory to service_role;
