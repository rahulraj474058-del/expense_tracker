create table if not exists public.account_deletion_requests (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists account_deletion_requests_user_id_idx
  on public.account_deletion_requests(user_id);

alter table public.account_deletion_requests enable row level security;
-- No client policies: only the Edge Functions using the service role may access tokens.
