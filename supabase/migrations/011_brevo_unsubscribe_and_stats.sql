-- Extends the Brevo outreach schema from 010: unsubscribe/spam tracking (missing
-- entirely before this) and campaign-level Brevo aggregated-stats sync totals (for
-- automated/MPP opens the transactional webhook can miss). Additive only — no existing
-- column/row shape changes, so 010's isolation guarantees are untouched.

alter table public.outreach_leads add column unsubscribed_at timestamptz;

alter table public.outreach_events drop constraint outreach_events_event_type_check;
alter table public.outreach_events add constraint outreach_events_event_type_check
  check (event_type in ('sent', 'delivered', 'opened', 'click', 'bounce', 'unsubscribed', 'page_visit', 'email_submitted'));

alter table public.outreach_campaigns add column brevo_synced_delivered int;
alter table public.outreach_campaigns add column brevo_synced_opens int;
alter table public.outreach_campaigns add column brevo_synced_clicks int;
alter table public.outreach_campaigns add column brevo_synced_at timestamptz;

-- create or replace can't change an existing function's argument list (uuid,text,text)
-- to (uuid,text,text,uuid) — drop the old 3-arg overload first so only the 4-arg version exists.
drop function if exists public.link_outreach_session(uuid, text, text);

-- Adds a direct lead-id match ahead of the existing email-match fallback, so a session
-- can link to its outreach lead immediately (before any email is typed into the
-- questionnaire) when the voice agent already knows the lead id from a ?lead= URL param.
create or replace function public.link_outreach_session(p_session_id uuid, p_email text, p_event_type text, p_lead_id uuid default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare
  lead_row public.outreach_leads;
  email_value text := lower(trim(p_email));
begin
  if p_lead_id is not null then
    select * into lead_row from public.outreach_leads
      where id = p_lead_id and sent_at is not null and session_id is null;
  end if;

  if lead_row.id is null then
    if email_value is null or email_value = '' then return; end if;
    select * into lead_row from public.outreach_leads
      where lower(email) = email_value and sent_at is not null and session_id is null
      order by sent_at desc
      limit 1;
  end if;
  if lead_row.id is null then return; end if;

  update public.agent_sessions
    set source = 'brevo_outreach', outreach_lead_id = lead_row.id
    where id = p_session_id;

  update public.outreach_leads
    set session_id = p_session_id, email_submitted_at = coalesce(email_submitted_at, now())
    where id = lead_row.id;

  insert into public.outreach_events(lead_id, event_type, payload)
    values (lead_row.id, 'email_submitted', jsonb_build_object('sessionId', p_session_id, 'eventType', p_event_type));
end
$$;
revoke all on function public.link_outreach_session(uuid, text, text, uuid) from public, anon, authenticated;
grant execute on function public.link_outreach_session(uuid, text, text, uuid) to service_role;

notify pgrst, 'reload schema';
