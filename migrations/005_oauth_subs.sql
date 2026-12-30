alter table scan_accounts add column if not exists google_sub text;
alter table scan_accounts add column if not exists apple_sub text;

create unique index if not exists scan_accounts_google_sub_idx on scan_accounts (google_sub);
create unique index if not exists scan_accounts_apple_sub_idx on scan_accounts (apple_sub);
