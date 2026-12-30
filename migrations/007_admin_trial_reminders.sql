alter table scan_accounts add column if not exists trial_used_at timestamptz;
alter table scan_accounts add column if not exists trial_started_at timestamptz;
alter table scan_accounts add column if not exists subscription_type text;
alter table scan_accounts add column if not exists expiry_reminder_10d_sent_for timestamptz;
alter table scan_accounts add column if not exists expiry_reminder_0d_sent_for timestamptz;

update scan_accounts
set
  trial_used_at = coalesce(trial_used_at, paid_at, created_at),
  trial_started_at = coalesce(trial_started_at, paid_at, created_at)
where promo_redeemed = true
  and trial_used_at is null;

update scan_accounts
set subscription_type = 'paid'
where subscription_type is null
  and (access_source = 'stripe' or last_stripe_session_id is not null);

update scan_accounts
set subscription_type = 'trial'
where subscription_type is null
  and promo_redeemed = true;
