create function public.agent_summary(source_agent text)
returns table(total bigint, completed bigint, public_boards bigint)
language sql security definer set search_path = '' as $$
  select
    (select count(*) from public.agent_participant_directory where agent = source_agent),
    (select count(*) from public.agent_sessions where agent = source_agent and status = 'completed'),
    (select count(*) from public.agent_sessions where agent = source_agent and board_status = 'public')
$$;
revoke all on function public.agent_summary(text) from public, anon, authenticated;
grant execute on function public.agent_summary(text) to service_role;
