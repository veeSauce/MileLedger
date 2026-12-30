create table if not exists scan_accounts (
  contact text primary key,
  password_hash text not null,
  created_at timestamptz not null default now()
);
