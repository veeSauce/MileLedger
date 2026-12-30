alter table scan_accounts add column if not exists role text;
alter table scan_accounts add column if not exists access_source text;
alter table scan_accounts add column if not exists promo_redeemed boolean not null default false;

create table if not exists promo_codes (
  code text primary key,
  days integer not null default 30,
  active boolean not null default true
);

insert into promo_codes (code, days, active)
values ('FREE30', 30, true), ('MILE30', 30, true)
on conflict (code) do nothing;

create table if not exists account_ledger (
  account_id text primary key,
  profile jsonb,
  cost_defaults jsonb,
  fleet_drivers jsonb,
  selected_driver_id text,
  trips jsonb,
  updated_at timestamptz not null default now()
);
