create table if not exists scan_cache (
  file_hash text not null,
  document_kind text not null default '',
  payload_json jsonb not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  primary key (file_hash, document_kind)
);

create index if not exists scan_cache_expires_at_idx on scan_cache (expires_at);
