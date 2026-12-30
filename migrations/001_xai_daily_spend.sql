create table if not exists xai_daily_spend (
  day date primary key,
  spent_usd double precision not null default 0
);
