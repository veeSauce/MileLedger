alter table scan_accounts add column if not exists id text;
alter table scan_accounts add column if not exists paid_at timestamptz;
alter table scan_accounts add column if not exists access_expires_at timestamptz;
alter table scan_accounts add column if not exists last_stripe_session_id text;

create unique index if not exists scan_accounts_id_idx on scan_accounts (id);
create unique index if not exists scan_accounts_stripe_session_idx on scan_accounts (last_stripe_session_id);
