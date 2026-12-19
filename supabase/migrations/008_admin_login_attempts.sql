-- Rate-limiting table for admin login attempts (app/actions.ts: login()).
-- Rows older than the rate-limit window are pruned on each login attempt.
create table if not exists admin_login_attempts (
  id bigint generated always as identity primary key,
  ip text not null,
  created_at timestamptz not null default now()
);
create index if not exists admin_login_attempts_ip_created_idx
  on admin_login_attempts (ip, created_at);
