alter table scan_accounts add column if not exists email_verified boolean not null default false;

update scan_accounts
set email_verified = true
where google_sub is not null or apple_sub is not null;

create table if not exists auth_rate_limits (
  bucket text primary key,
  hits jsonb not null default '[]'::jsonb,
  failures integer not null default 0,
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);
