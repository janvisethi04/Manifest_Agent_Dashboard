create view public.agent_participant_directory with (security_invoker = true) as
select s.agent, p.id as participant_id, p.email, count(*) as session_count, max(s.updated_at) as updated_at
from public.agent_sessions s join public.participants p on p.id = s.participant_id
group by s.agent, p.id, p.email;
revoke all on public.agent_participant_directory from anon, authenticated;
grant select on public.agent_participant_directory to service_role;
