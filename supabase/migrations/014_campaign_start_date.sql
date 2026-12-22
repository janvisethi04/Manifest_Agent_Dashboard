-- Optional earliest local date (YYYY-MM-DD in campaign.timezone) before which tick/route.ts
-- skips sending even if the campaign is active.
alter table public.outreach_campaigns
  add column if not exists start_date date;
